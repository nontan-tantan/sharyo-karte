// 車両カルテ CSVでの一括取込（ひな形の作成・CSVの読み込み・行ごとのチェック）

// ひな形の列。required の列は必須（車検満了日は売却済・廃車なら不要、保険の終了日は保険ありのとき必須）
// 社内車両IDは取り込むときに自動で採番する。今までの番号は「これまでの管理番号」に残す
const IMPORT_COLUMNS = [
  { key: "legacyNumber", label: "これまでの管理番号", example: "号車 12" },
  { key: "model", label: "車種", example: "【記入例】トヨタ ハイエース", required: true },
  { key: "plate", label: "ナンバー", example: "札幌400 さ 12-34", required: true },
  { key: "dept", label: "使用部署", example: "工事第一課", required: true },
  { key: "usage", label: "用途", example: "資材運搬" },
  { key: "status", label: "稼働状態", example: "稼働中", note: "空欄なら稼働中" },
  { key: "shakenExpiresAt", label: "車検満了日", example: "2027/3/31" },
  { key: "jibaisekiExpiresAt", label: "自賠責保険の期限", example: "2027/4/30" },
  { key: "inspectionMonths", label: "定期点検の間隔（か月）", example: "", note: "3／6／12（空欄なら管理しない）" },
  { key: "firstRegistration", label: "初度登録年月", example: "2021/5", note: "車検証の初度登録年月（令和3年5月なども可）" },
  { key: "condition", label: "新車／中古", example: "新車", note: "新車／中古（空欄なら分からない）" },
  { key: "ownership", label: "所有／リース", example: "所有", note: "空欄なら所有" },
  { key: "purchaseDate", label: "購入日", example: "2022/4/1" },
  { key: "leaseStart", label: "リース開始日", example: "" },
  { key: "leaseEnd", label: "リース終了日", example: "" },
  { key: "insurance", label: "保険契約", example: "あり", note: "あり／なし（空欄ならなし）" },
  { key: "insuranceCompany", label: "保険会社", example: "シマエナガ損害保険株式会社" },
  { key: "insuranceStart", label: "保険の契約開始日", example: "2026/4/1" },
  { key: "insuranceEnd", label: "保険の契約終了日", example: "2027/3/31" },
  { key: "premiumCycle", label: "保険料の支払方法", example: "年払い", note: "年払い／月払い" },
  { key: "premium", label: "保険料", example: "98400", note: "1回あたりの金額（円）" },
  // 売却済・廃車の車両だけ入力する（一覧のCSV書き出しと同じ見出し）
  { key: "disposalDate", label: "売却日・廃車日", example: "" },
  { key: "disposalPartner", label: "売却先・引取業者", example: "" },
  { key: "disposalAmount", label: "売却金額（円）", example: "", note: "売却済のときだけ" },
  { key: "disposalNote", label: "売却・廃車の理由・メモ", example: "" },
];

const IMPORT_EXAMPLE_MARK = "【記入例】";

function csvEscape(value) {
  const text = String(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

// ひな形のCSV（Excelで文字化けしないよう、先頭にBOMを付けたUTF-8）
function buildImportTemplate() {
  const rows = [IMPORT_COLUMNS.map((c) => c.label), IMPORT_COLUMNS.map((c) => c.example)];
  return "﻿" + rows.map((row) => row.map(csvEscape).join(",")).join("\r\n") + "\r\n";
}

// Excelで保存したCSV（Shift_JIS）とUTF-8のどちらも読めるようにする
function decodeCsv(buffer) {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(buffer).replace(/^﻿/, "");
  } catch (e) {
    return new TextDecoder("shift_jis").decode(buffer);
  }
}

// Excelからコピーして貼り付けた内容はタブ区切り、CSVファイルはカンマ区切り。1行目で見分ける
function parseTable(text) {
  const firstLine = text.split(/\r?\n/)[0] || "";
  return parseCsv(text, firstLine.includes("\t") ? "\t" : ",");
}

// CSVを行と列の配列にする（"" で囲まれた中のカンマ・改行にも対応）
function parseCsv(text, delimiter = ",") {
  const rows = [];
  let row = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        quoted = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      quoted = true;
    } else if (ch === delimiter) {
      row.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else {
      cell += ch;
    }
  }
  if (cell !== "" || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

// 和暦の元号と、元年の前の年（令和元年＝2019年、平成元年＝1989年）
const ERA_BASE_YEARS = { 令和: 2018, R: 2018, 平成: 1988, H: 1988 };

// 日付を YYYY-MM-DD にそろえる。読めなければ null
// 西暦（2026/4/1、2026-04-01、2026.4.1、2026年4月1日）と和暦（令和8年4月1日、R8.4.1、令和元年5月1日、平成30年4月1日）を受け付ける
function normalizeImportDate(value) {
  const text = normalizeText(value).toUpperCase();
  if (!text) return "";
  let y, m, d;
  const western = /^(\d{4})[\/\-.年](\d{1,2})[\/\-.月](\d{1,2})日?$/.exec(text);
  const japanese = /^(令和|平成|R|H)\s?(元|\d{1,2})[\/\-.年](\d{1,2})[\/\-.月](\d{1,2})日?$/.exec(text);
  if (western) {
    [y, m, d] = western.slice(1).map(Number);
  } else if (japanese) {
    const eraYear = japanese[2] === "元" ? 1 : Number(japanese[2]);
    y = ERA_BASE_YEARS[japanese[1]] + eraYear;
    m = Number(japanese[3]);
    d = Number(japanese[4]);
  } else {
    return null;
  }
  const date = new Date(y, m - 1, d);
  if (date.getFullYear() !== y || date.getMonth() !== m - 1 || date.getDate() !== d) return null;
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

// 年月を YYYY-MM にそろえる。読めなければ null（2021/5、2021-05、2021年5月、令和3年5月、R3.5）
function normalizeImportMonth(value) {
  const text = normalizeText(value).toUpperCase().replace(/月$/, "");
  if (!text) return "";
  let y, m;
  const western = /^(\d{4})[\/\-.年](\d{1,2})$/.exec(text);
  const japanese = /^(令和|平成|R|H)\s?(元|\d{1,2})[\/\-.年](\d{1,2})$/.exec(text);
  if (western) {
    [y, m] = western.slice(1).map(Number);
  } else if (japanese) {
    y = ERA_BASE_YEARS[japanese[1]] + (japanese[2] === "元" ? 1 : Number(japanese[2]));
    m = Number(japanese[3]);
  } else {
    // 日付まで書いてあれば、年月だけ使う
    const day = normalizeImportDate(value);
    return day ? day.slice(0, 7) : null;
  }
  if (m < 1 || m > 12) return null;
  return `${y}-${String(m).padStart(2, "0")}`;
}

// CSVの中身をチェックし、取り込める車両とエラー・注意のある行に分ける
// options: { depts, companies } … 選択式の項目で使える値
function checkImportRows(text, options) {
  const depts = options.depts.map(normalizeText);
  const companies = options.companies.map(normalizeText);
  const rows = parseTable(text).filter((row) => row.some((cell) => normalizeText(cell)));
  if (!rows.length) return { fatal: "CSVにデータがありません。" };

  const header = rows[0].map((cell) => normalizeText(cell));
  if (header.includes("社内車両ID") && rows.slice(1).some((row) => normalizeText(row[header.indexOf("社内車両ID")] || ""))) {
    return { fatal: "社内車両IDが入っています。今の車の情報を直すときは、上で「今の車の情報を更新」を選んでください（このままだと、同じ車がもう1台登録されてしまいます）。" };
  }
  const indexOf = {};
  // 見出しも値と同じく表記ゆれをそろえて比べる（「所有／リース」の全角スラッシュなど）
  IMPORT_COLUMNS.forEach((c) => {
    indexOf[c.key] = header.indexOf(normalizeText(c.label));
  });
  const missingColumns = IMPORT_COLUMNS.filter((c) => c.required && indexOf[c.key] === -1).map((c) => c.label);
  if (missingColumns.length) {
    return { fatal: `ひな形の列が見つかりません：${missingColumns.join("、")}。ダウンロードしたひな形の1行目（列の見出し）はそのまま使ってください。` };
  }

  const existing = getVehicles();
  const seenPlates = new Map();
  const seenLegacy = new Map();
  const vehicles = [];
  const errors = [];
  const warnings = [];

  rows.slice(1).forEach((row, i) => {
    const line = i + 2; // Excelで見たときの行番号（1行目は見出し）
    const get = (key) => (indexOf[key] === -1 ? "" : normalizeText(row[indexOf[key]] || ""));
    if (get("model").startsWith(IMPORT_EXAMPLE_MARK)) return;

    const problems = [];
    const date = (key, label) => {
      const value = normalizeImportDate(get(key));
      if (value === null) {
        problems.push(`${label}「${get(key)}」を日付として読めません（例：2027/3/31、令和9年3月31日）`);
        return "";
      }
      return value;
    };

    const status = get("status") || "稼働中";
    const ownership = get("ownership") || "所有";
    const insuranceText = get("insurance") || "なし";
    const premiumCycle = get("premiumCycle") || "年払い";
    if (!["稼働中", "休止中", "売却済", "廃車"].includes(status)) problems.push(`稼働状態「${status}」は使えません（稼働中／休止中／売却済／廃車）`);
    if (!["所有", "リース"].includes(ownership)) problems.push(`所有／リース「${ownership}」は使えません（所有／リース）`);
    if (!["あり", "なし"].includes(insuranceText)) problems.push(`保険契約「${insuranceText}」は使えません（あり／なし）`);
    if (!["年払い", "月払い"].includes(premiumCycle)) problems.push(`保険料の支払方法「${premiumCycle}」は使えません（年払い／月払い）`);
    if (get("dept") && !depts.includes(get("dept"))) problems.push(`使用部署「${get("dept")}」は登録されていません（${depts.join("／")}）`);

    const hasInsurance = insuranceText === "あり";
    const isLease = ownership === "リース";
    const vehicle = {
      id: "",
      legacyNumber: get("legacyNumber"),
      model: get("model"),
      plate: formatPlate(get("plate")),
      dept: get("dept"),
      usage: get("usage"),
      status,
      shakenExpiresAt: date("shakenExpiresAt", "車検満了日"),
      inspectionMonths: get("inspectionMonths").replace(/か月|ヶ月|ヵ月|カ月/, ""),
      jibaisekiExpiresAt: date("jibaisekiExpiresAt", "自賠責保険の期限"),
      firstRegistration: (() => {
        const ym = normalizeImportMonth(get("firstRegistration"));
        if (ym === null) problems.push(`初度登録年月「${get("firstRegistration")}」を読めません（例：2021/5、令和3年5月）`);
        return ym || "";
      })(),
      condition: get("condition"),
      ownership,
      purchaseDate: isLease ? "" : date("purchaseDate", "購入日"),
      lease: {
        start: isLease ? date("leaseStart", "リース開始日") : "",
        end: isLease ? date("leaseEnd", "リース終了日") : "",
      },
      insurance: {
        active: hasInsurance,
        company: hasInsurance ? get("insuranceCompany") : "",
        period: {
          start: hasInsurance ? date("insuranceStart", "保険の契約開始日") : "",
          end: hasInsurance ? date("insuranceEnd", "保険の契約終了日") : "",
        },
        premiumCycle: hasInsurance ? premiumCycle : "",
        premium: hasInsurance ? get("premium").replace(/[,円]/g, "") : "",
      },
      disposal: isRetired({ status })
        ? {
            date: date("disposalDate", "売却日・廃車日"),
            partner: get("disposalPartner"),
            amount: status === "売却済" ? get("disposalAmount").replace(/[,円]/g, "") : "",
            note: get("disposalNote"),
          }
        : { date: "", partner: "", amount: "", note: "" },
      formerIds: [],
      history: [],
    };

    // 登録フォームと同じ必須チェック・日付の前後チェック
    if (vehicle.condition && !["新車", "中古"].includes(vehicle.condition)) problems.push(`新車／中古「${vehicle.condition}」は使えません（新車／中古）`);
    if (vehicle.inspectionMonths && !INSPECTION_INTERVALS.includes(vehicle.inspectionMonths)) problems.push(`定期点検の間隔「${get("inspectionMonths")}」は使えません（3／6／12）`);
    if (!vehicle.model) problems.push("車種が空欄です");
    if (!vehicle.plate) problems.push("ナンバーが空欄です");
    if (!vehicle.dept) problems.push("使用部署が空欄です");
    if (!isRetired(vehicle) && !vehicle.shakenExpiresAt && !problems.some((p) => p.startsWith("車検満了日"))) problems.push("車検満了日が空欄です");
    if (hasInsurance && !vehicle.insurance.period.end && !problems.some((p) => p.startsWith("保険の契約終了日"))) problems.push("保険契約が「あり」ですが、保険の契約終了日が空欄です");
    if (hasInsurance && vehicle.insurance.company && !companies.includes(vehicle.insurance.company)) problems.push(`保険会社「${vehicle.insurance.company}」は登録されていません（${companies.join("／")}）`);
    if (hasInsurance && vehicle.insurance.premium && !/^\d+$/.test(vehicle.insurance.premium)) problems.push(`保険料「${get("premium")}」は数字で入力してください`);
    if (vehicle.disposal.amount && !/^\d+$/.test(vehicle.disposal.amount)) problems.push(`売却金額「${get("disposalAmount")}」は数字で入力してください`);
    [[vehicle.lease, "リース終了日がリース開始日より前です"], [vehicle.insurance.period, "保険の契約終了日が契約開始日より前です"]].forEach(([period, message]) => {
      if (period.start && period.end && period.end < period.start) problems.push(message);
    });

    if (problems.length) {
      errors.push({ line, label: vehicle.model || vehicle.plate || "（車種・ナンバーなし）", problems });
      return;
    }

    // 同じナンバー：取り込みは止めず、取り込み後に「要確認」として表示される
    const plateKey = normalizePlate(vehicle.plate);
    const sameInApp = findDuplicateVehicles(vehicle, existing, null);
    if (sameInApp.length) warnings.push({ line, text: `ナンバー「${vehicle.plate}」の車両が「${sameInApp[0].id}」としてすでに登録されています（取り込んだ後、確認が必要な車両として表示されます）` });
    else if (seenPlates.has(plateKey) && !isRetired(vehicle)) warnings.push({ line, text: `ナンバー「${vehicle.plate}」が${seenPlates.get(plateKey)}行目と同じです（取り込んだ後、確認が必要な車両として表示されます）` });
    if (!isRetired(vehicle)) seenPlates.set(plateKey, line);

    // これまでの管理番号が同じ：別の車両に同じ番号が付いていないか確認してもらう
    const legacyKey = normalizeForSearch(vehicle.legacyNumber);
    if (legacyKey) {
      const sameLegacy = existing.find((v) => !isCancelled(v) && normalizeForSearch(v.legacyNumber) === legacyKey);
      if (sameLegacy) warnings.push({ line, text: `これまでの管理番号「${vehicle.legacyNumber}」が「${sameLegacy.id}」と同じです` });
      else if (seenLegacy.has(legacyKey)) warnings.push({ line, text: `これまでの管理番号「${vehicle.legacyNumber}」が${seenLegacy.get(legacyKey)}行目と同じです` });
      seenLegacy.set(legacyKey, line);
    }

    vehicles.push({ line, vehicle });
  });

  return { vehicles, errors, warnings };
}

// チェック済みの車両を登録し、順に社内車両IDを振る。登録したIDの配列を返す
function importVehicles(items, historyEntry) {
  const ids = [];
  items.forEach(({ vehicle }) => {
    const v = { ...vehicle, history: [{ ...historyEntry }] };
    v.id = getNextVehicleId();
    saveVehicle(v);
    recordIssuedVehicleId(v.id);
    ids.push(v.id);
  });
  return ids;
}


// ここから：今の車の更新・自動車税・走行距離のまとめて入力
// どれも車のデータを消すことはしない。空欄は「変えない」として扱い、記録は追加だけ

// 社内車両ID（なければナンバー）で、取り込む行の車を探す
function findImportTarget(idText, plateText, vehicles) {
  const active = vehicles.filter((v) => !isCancelled(v));
  const id = normalizeText(idText).toUpperCase();
  if (id) {
    const found = active.find((v) => v.id === id || (v.formerIds || []).includes(id));
    return found ? { vehicle: found } : { problem: `社内車両ID「${id}」の車が見つかりません` };
  }
  const plateKey = normalizePlate(formatPlate(plateText));
  if (!plateKey) return { problem: "社内車両IDかナンバーを入力してください" };
  const matches = active.filter((v) => normalizePlate(v.plate) === plateKey);
  const current = matches.filter((v) => !isRetired(v));
  const pick = current.length ? current : matches;
  if (!pick.length) return { problem: `ナンバー「${plateText}」の車が見つかりません` };
  if (pick.length > 1) return { problem: `ナンバー「${plateText}」の車が${pick.length}台あります（${pick.map((v) => v.id).join("、")}）。社内車両IDで指定してください` };
  return { vehicle: pick[0] };
}

function readTable(text) {
  const rows = parseTable(text).filter((row) => row.some((cell) => normalizeText(cell)));
  if (!rows.length) return { fatal: "データがありません。" };
  const header = rows[0].map((cell) => normalizeText(cell));
  const col = (...labels) => labels.map((l) => header.indexOf(normalizeText(l))).find((i) => i !== -1) ?? -1;
  const body = rows.slice(1).map((row, i) => ({
    line: i + 2,
    get: (index) => (index === -1 ? "" : normalizeText(row[index] || "")),
    isExample: normalizeText(row.join("")).includes(IMPORT_EXAMPLE_MARK),
  }));
  return { header, col, body };
}

function vehicleLabel(v) {
  return `${v.id} ${v.model || "車種未入力"}（${v.plate}）`;
}

// 今の車の情報を更新：入力した欄だけを変え、空欄は今の値のまま
function checkUpdateRows(text, options) {
  const table = readTable(text);
  if (table.fatal) return table;
  const idCol = table.col("社内車両ID");
  const plateCol = table.col("ナンバー");
  if (idCol === -1 && plateCol === -1) return { fatal: "「社内車両ID」か「ナンバー」の列が必要です。車両一覧から書き出したCSVの見出しを、そのまま使ってください。" };
  const indexOf = {};
  IMPORT_COLUMNS.forEach((c) => (indexOf[c.key] = table.col(c.label)));
  if (!IMPORT_COLUMNS.some((c) => indexOf[c.key] !== -1 && c.key !== "plate")) {
    return { fatal: "更新する列が見つかりません。車両一覧から書き出したCSVの見出しを、そのまま使ってください。" };
  }

  const all = getVehicles();
  const items = [];
  const errors = [];
  const warnings = [];
  const unchanged = [];
  const seen = new Map();

  table.body.forEach(({ line, get, isExample }) => {
    if (isExample) return;
    const target = findImportTarget(get(idCol), get(plateCol), all);
    if (target.problem) {
      errors.push({ line, label: get(idCol) || get(plateCol) || "（IDなし）", problems: [target.problem] });
      return;
    }
    const before = target.vehicle;
    if (seen.has(before.id)) {
      errors.push({ line, label: vehicleLabel(before), problems: [`${seen.get(before.id)}行目と同じ車です（1台につき1行にしてください）`] });
      return;
    }
    seen.set(before.id, line);

    const v = structuredClone(before);
    v.lease = v.lease || { start: "", end: "" };
    v.insurance = v.insurance || { active: false, company: "", period: { start: "", end: "" }, premiumCycle: "", premium: "" };
    v.insurance.period = v.insurance.period || { start: "", end: "" };
    v.disposal = v.disposal || { date: "", partner: "", amount: "", note: "" };
    const problems = [];
    const value = (key) => get(indexOf[key]);
    const has = (key) => value(key) !== "";
    const date = (key, label) => {
      const d = normalizeImportDate(value(key));
      if (d === null) problems.push(`${label}「${value(key)}」を日付として読めません（例：2027/3/31、令和9年3月31日）`);
      return d || "";
    };
    const digits = (key, label) => {
      const n = value(key).replace(/[,円]/g, "");
      if (!/^\d+$/.test(n)) problems.push(`${label}「${value(key)}」は数字で入力してください`);
      return n;
    };
    const oneOf = (key, label, list) => {
      if (!list.includes(value(key))) problems.push(`${label}「${value(key)}」は使えません（${list.join("／")}）`);
      return value(key);
    };

    if (has("legacyNumber")) v.legacyNumber = value("legacyNumber");
    if (has("model")) v.model = value("model");
    // ナンバーで車を探したときは、ナンバーは変えない（IDで探したときだけ変える）
    if (has("plate") && get(idCol)) v.plate = formatPlate(value("plate"));
    if (has("dept")) {
      if (options.depts.includes(value("dept"))) v.dept = value("dept");
      else problems.push(`使用部署「${value("dept")}」は登録されていません（設定画面で追加できます）`);
    }
    if (has("usage")) v.usage = value("usage");
    if (has("status")) v.status = oneOf("status", "稼働状態", ["稼働中", "休止中", "売却済", "廃車"]);
    if (has("shakenExpiresAt")) v.shakenExpiresAt = date("shakenExpiresAt", "車検満了日");
    if (has("jibaisekiExpiresAt")) v.jibaisekiExpiresAt = date("jibaisekiExpiresAt", "自賠責保険の期限");
    if (has("firstRegistration")) {
      const ym = normalizeImportMonth(value("firstRegistration"));
      if (ym === null) problems.push(`初度登録年月「${value("firstRegistration")}」を読めません（例：2021/5、令和3年5月）`);
      else v.firstRegistration = ym;
    }
    if (has("condition")) v.condition = oneOf("condition", "新車／中古", ["新車", "中古"]);
    if (has("inspectionMonths")) {
      const months = value("inspectionMonths").replace(/か月|ヶ月|ヵ月|カ月/, "");
      if (months === "なし" || months === "0") v.inspectionMonths = "";
      else if (INSPECTION_INTERVALS.includes(months)) v.inspectionMonths = months;
      else problems.push(`定期点検の間隔「${value("inspectionMonths")}」は使えません（3／6／12、やめるときは「なし」）`);
    }
    if (has("ownership")) v.ownership = oneOf("ownership", "所有／リース", ["所有", "リース"]);
    if (has("purchaseDate")) v.purchaseDate = date("purchaseDate", "購入日");
    if (has("leaseStart")) v.lease.start = date("leaseStart", "リース開始日");
    if (has("leaseEnd")) v.lease.end = date("leaseEnd", "リース終了日");

    const insuranceDetails = ["insuranceCompany", "insuranceStart", "insuranceEnd", "premiumCycle", "premium"].filter(has);
    if (has("insurance")) v.insurance.active = oneOf("insurance", "保険契約", ["あり", "なし"]) === "あり";
    if (insuranceDetails.length) {
      if (value("insurance") === "なし") problems.push("保険契約が「なし」なのに、保険の内容が入っています");
      else if (!v.insurance.active) {
        v.insurance.active = true;
        warnings.push({ line, text: `${vehicleLabel(before)}：保険の内容が入っているため、保険契約を「あり」にします` });
      }
      if (has("insuranceCompany")) {
        if (options.companies.includes(value("insuranceCompany"))) v.insurance.company = value("insuranceCompany");
        else problems.push(`保険会社「${value("insuranceCompany")}」は登録されていません（設定画面で追加できます）`);
      }
      if (has("insuranceStart")) v.insurance.period.start = date("insuranceStart", "保険の契約開始日");
      if (has("insuranceEnd")) v.insurance.period.end = date("insuranceEnd", "保険の契約終了日");
      if (has("premiumCycle")) v.insurance.premiumCycle = oneOf("premiumCycle", "保険料の支払方法", ["年払い", "月払い"]);
      if (has("premium")) v.insurance.premium = digits("premium", "保険料");
    }
    if (!v.insurance.active) v.insurance = { active: false, company: "", period: { start: "", end: "" }, premiumCycle: "", premium: "" };
    else if (!v.insurance.premiumCycle) v.insurance.premiumCycle = "年払い";

    const disposalDetails = ["disposalDate", "disposalPartner", "disposalAmount", "disposalNote"].filter(has);
    if (disposalDetails.length && !isRetired(v)) problems.push("売却・廃車の内容が入っていますが、稼働状態が売却済・廃車ではありません");
    if (has("disposalDate")) v.disposal.date = date("disposalDate", "売却日・廃車日");
    if (has("disposalPartner")) v.disposal.partner = value("disposalPartner");
    if (has("disposalAmount")) v.disposal.amount = digits("disposalAmount", "売却金額");
    if (has("disposalNote")) v.disposal.note = value("disposalNote");
    if ((has("leaseStart") || has("leaseEnd")) && v.ownership !== "リース") problems.push("リースの日付が入っていますが、所有／リースが「リース」ではありません");

    if (v.insurance.active && !v.insurance.period.end && !problems.some((p) => p.startsWith("保険の契約終了日"))) problems.push("保険契約が「あり」ですが、保険の契約終了日がありません");
    [[v.lease, "リース終了日がリース開始日より前です"], [v.insurance.period, "保険の契約終了日が契約開始日より前です"]].forEach(([period, message]) => {
      if (period.start && period.end && period.end < period.start) problems.push(message);
    });

    if (problems.length) {
      errors.push({ line, label: vehicleLabel(before), problems });
      return;
    }
    const changes = describeChanges(before, v);
    if (!changes.length) {
      unchanged.push({ line, vehicle: before });
      return;
    }
    // 更新すると新しく「確認が必要」になる内容（例：廃車にしたが保険が残っている）
    const beforeIssues = getVehicleIssues(before, all).map((i) => i.title);
    getVehicleIssues(v, all).filter((i) => !beforeIssues.includes(i.title)).forEach((i) => {
      warnings.push({ line, text: `${vehicleLabel(before)}：更新すると「${i.title}」になります` });
    });
    items.push({ line, before, vehicle: v, changes });
  });

  return { items, errors, warnings, unchanged };
}

function applyVehicleUpdates(items, historyEntry) {
  const vehicles = getVehicles();
  items.forEach(({ vehicle, changes }) => {
    const index = vehicles.findIndex((v) => v.id === vehicle.id);
    if (index === -1) return;
    vehicle.history = [{ ...historyEntry, note: `${historyEntry.note}\n${changes.join("\n")}` }, ...(vehicles[index].history || [])];
    vehicles[index] = vehicle;
  });
  saveVehicles(vehicles);
}

// 年度：「2026」「2026年度」「令和8年度」「R8」を受け付ける
function normalizeFiscalYear(text) {
  const t = normalizeText(text).toUpperCase().replace(/年度?$/, "");
  if (/^\d{4}$/.test(t)) return t;
  const era = /^(令和|平成|R|H)\s?(元|\d{1,2})$/.exec(t);
  if (era) return String(ERA_BASE_YEARS[era[1]] + (era[2] === "元" ? 1 : Number(era[2])));
  return null;
}

function normalizeTaxKind(text) {
  const t = normalizeText(text);
  if (!t || t.startsWith("自動車税")) return TAX_KINDS[0];
  if (t.startsWith("軽")) return TAX_KINDS[1];
  return null;
}

// 自動車税・走行距離の記録をまとめて追加：同じ記録がもうあれば取り込まない（二重に記録しない）
function checkRecordRows(kind, text) {
  const table = readTable(text);
  if (table.fatal) return table;
  const idCol = table.col("社内車両ID");
  const plateCol = table.col("ナンバー");
  const spec = kind === "tax"
    ? { cols: { year: table.col("年度"), kind: table.col("種類"), amount: table.col("税額", "税額（円）"), paid: table.col("納付日"), note: table.col("メモ") }, required: ["year", "amount", "paid"], labels: "年度・税額・納付日" }
    : { cols: { date: table.col("日付"), km: table.col("走行距離（km）", "走行距離"), note: table.col("メモ") }, required: ["date", "km"], labels: "日付・走行距離（km）" };
  const missing = spec.required.filter((k) => spec.cols[k] === -1);
  if ((idCol === -1 && plateCol === -1) || missing.length) {
    return { fatal: `列の見出しが足りません。「社内車両ID」か「ナンバー」と、${spec.labels}の列が必要です。ひな形の1行目をそのまま使ってください。` };
  }

  const all = getVehicles();
  const items = [];
  const errors = [];
  const warnings = [];
  const skipped = [];
  const added = new Map(); // 同じCSVの中での重複を見つける

  table.body.forEach(({ line, get, isExample }) => {
    if (isExample) return;
    const c = spec.cols;
    // 記録の欄がすべて空の行（ひな形で車だけ並んでいる行）は、何もしない
    if (spec.required.every((k) => !get(c[k]))) return;
    const target = findImportTarget(get(idCol), get(plateCol), all);
    if (target.problem) {
      errors.push({ line, label: get(idCol) || get(plateCol) || "（IDなし）", problems: [target.problem] });
      return;
    }
    const v = target.vehicle;
    const problems = [];
    const blank = spec.required.filter((k) => !get(c[k]));
    if (blank.length) problems.push(`${spec.labels}をすべて入力してください`);
    let record;
    let key;
    let text;
    if (kind === "tax") {
      const fiscalYear = normalizeFiscalYear(get(c.year));
      const taxKind = normalizeTaxKind(get(c.kind));
      const amount = get(c.amount).replace(/[,円]/g, "");
      const paidDate = normalizeImportDate(get(c.paid));
      if (get(c.year) && fiscalYear === null) problems.push(`年度「${get(c.year)}」を読めません（例：2026、令和8年度）`);
      if (taxKind === null) problems.push(`種類「${get(c.kind)}」は使えません（自動車税／軽自動車税）`);
      if (get(c.amount) && !/^\d+$/.test(amount)) problems.push(`税額「${get(c.amount)}」は数字で入力してください`);
      if (get(c.paid) && paidDate === null) problems.push(`納付日「${get(c.paid)}」を日付として読めません`);
      if (problems.length) return errors.push({ line, label: vehicleLabel(v), problems });
      record = { id: newRecordId("T"), fiscalYear, kind: taxKind, amount, paidDate, note: get(c.note) };
      key = `${v.id}|${fiscalYear}|${taxKind}`;
      text = `${fiscalYear}年度 ${taxKind} ${Number(amount).toLocaleString("ja-JP")}円（納付日 ${paidDate.replace(/-/g, "/")}）`;
      const existing = (v.taxPayments || []).find((p) => p.fiscalYear === fiscalYear && p.kind === taxKind);
      if (existing) return skipped.push({ line, text: `${vehicleLabel(v)}：${fiscalYear}年度の${taxKind}はすでに記録があるため、取り込みません` });
      const disposalDate = v.disposal && v.disposal.date;
      if (isRetired(v) && disposalDate && Number(fiscalYear) > taxFiscalYear(disposalDate)) {
        warnings.push({ line, text: `${vehicleLabel(v)}：${v.status}したあとの年度の自動車税です。払う必要がなかったおそれがあります` });
      }
    } else {
      const date = normalizeImportDate(get(c.date));
      const km = get(c.km).replace(/[,\s]|km$/gi, "");
      if (get(c.date) && date === null) problems.push(`日付「${get(c.date)}」を日付として読めません`);
      if (get(c.km) && !/^\d+$/.test(km)) problems.push(`走行距離「${get(c.km)}」は数字で入力してください`);
      if (problems.length) return errors.push({ line, label: vehicleLabel(v), problems });
      record = { id: newRecordId("M"), date, km, note: get(c.note) };
      key = `${v.id}|${date}|${km}`;
      text = `${date.replace(/-/g, "/")} ${Number(km).toLocaleString("ja-JP")} km`;
      if (mileageReadings(v).some((r) => r.date === date && r.km === Number(km))) {
        return skipped.push({ line, text: `${vehicleLabel(v)}：${text}はすでに記録があるため、取り込みません` });
      }
      const odd = mileageReadings(v).find((r) => (r.date <= date && r.km > Number(km)) || (r.date > date && r.km < Number(km)));
      if (odd) warnings.push({ line, text: `${vehicleLabel(v)}：${odd.date.replace(/-/g, "/")}の記録（${odd.km.toLocaleString("ja-JP")} km）と食い違っています` });
    }
    if (added.has(key)) return skipped.push({ line, text: `${vehicleLabel(v)}：${added.get(key)}行目と同じ内容のため、取り込みません` });
    added.set(key, line);
    items.push({ line, vehicle: v, record, text });
  });
  return { items, errors, warnings, skipped };
}

function applyRecordImports(kind, items, historyEntry) {
  const listKey = kind === "tax" ? "taxPayments" : "mileageLogs";
  const name = kind === "tax" ? "自動車税の納付" : "走行距離";
  const vehicles = getVehicles();
  const byVehicle = new Map();
  items.forEach((item) => {
    if (!byVehicle.has(item.vehicle.id)) byVehicle.set(item.vehicle.id, []);
    byVehicle.get(item.vehicle.id).push(item);
  });
  byVehicle.forEach((list, id) => {
    const v = vehicles.find((x) => x.id === id);
    if (!v) return;
    v[listKey] = [...(v[listKey] || []), ...list.map((item) => ({ ...item.record, editor: historyEntry.editor }))];
    v.history = [{ ...historyEntry, note: `CSVで${name}を追加\n${list.map((item) => item.text).join("\n")}` }, ...(v.history || [])];
  });
  saveVehicles(vehicles);
  return byVehicle.size;
}
