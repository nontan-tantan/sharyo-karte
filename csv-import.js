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

// CSVを行と列の配列にする（"" で囲まれた中のカンマ・改行にも対応）
function parseCsv(text) {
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
    } else if (ch === ",") {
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

// CSVの中身をチェックし、取り込める車両とエラー・注意のある行に分ける
// options: { depts, companies } … 選択式の項目で使える値
function checkImportRows(text, options) {
  const depts = options.depts.map(normalizeText);
  const companies = options.companies.map(normalizeText);
  const rows = parseCsv(text).filter((row) => row.some((cell) => normalizeText(cell)));
  if (!rows.length) return { fatal: "CSVにデータがありません。" };

  const header = rows[0].map((cell) => normalizeText(cell));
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
