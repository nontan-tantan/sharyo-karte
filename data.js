// 車両カルテ データ操作（localStorageへの保存・取得など）

const STORAGE_KEY = "vehicles";

function getVehicles() {
  const raw = localStorage.getItem(STORAGE_KEY);
  return raw ? JSON.parse(raw) : [];
}

function saveVehicles(vehicles) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(vehicles));
}

function saveVehicle(vehicle) {
  const vehicles = getVehicles();
  vehicles.push(vehicle);
  saveVehicles(vehicles);
}

function updateVehicle(vehicle) {
  const vehicles = getVehicles();
  const index = vehicles.findIndex((v) => v.id === vehicle.id);
  if (index === -1) return;
  vehicles[index] = vehicle;
  saveVehicles(vehicles);
}

function deleteVehicle(id) {
  saveVehicles(getVehicles().filter((v) => v.id !== id));
}

// 車両ID：全社通しの連番（例：V-001）。登録したあとは、部署異動があっても変えない
// 一度発行した番号は、売却・廃車・削除・統合のあとも再利用しない（欠番にする）
// 以前の採番ルールで登録した「GA-001」などのIDは、そのまま使い続ける
const VEHICLE_ID_PREFIX = "V";
const ID_COUNTER_KEY = "vehicleIdCounters";

function getIdCounters() {
  const raw = localStorage.getItem(ID_COUNTER_KEY);
  return raw ? JSON.parse(raw) : {};
}

// 現在のIDと旧ID（統合で欠番になったIDなど）をすべて含めて、使われたことのあるIDか調べる
function isVehicleIdTaken(id) {
  return getVehicles().some((v) => v.id === id || (v.formerIds || []).includes(id));
}

function parseVehicleId(id) {
  const match = /^([A-Z0-9]+)-(\d+)$/.exec(id || "");
  return match ? { prefix: match[1], number: parseInt(match[2], 10) } : null;
}

// 次の番号を返す（まだ発行済みとして記録はしない）
function getNextVehicleId() {
  const prefix = VEHICLE_ID_PREFIX;
  let max = getIdCounters()[prefix] || 0;
  getVehicles().forEach((v) => {
    [v.id, ...(v.formerIds || [])].forEach((id) => {
      const parsed = parseVehicleId(id);
      if (parsed && parsed.prefix === prefix) max = Math.max(max, parsed.number);
    });
  });
  return `${prefix}-${String(max + 1).padStart(3, "0")}`;
}

// 保存したIDを発行済みとして記録する
function recordIssuedVehicleId(id) {
  const parsed = parseVehicleId(id);
  if (!parsed) return;
  const counters = getIdCounters();
  counters[parsed.prefix] = Math.max(counters[parsed.prefix] || 0, parsed.number);
  localStorage.setItem(ID_COUNTER_KEY, JSON.stringify(counters));
}

// 売却済・廃車は保有台数や期限アラートの対象外
function isRetired(vehicle) {
  return vehicle.status === "売却済" || vehicle.status === "廃車";
}

// 登録の取り消し：誤って登録した車両は削除せず、取り消した記録を残して普段の表示から外す
function isCancelled(vehicle) {
  return !!vehicle.cancellation;
}

// cancellation に { date, time, reason, editor } を渡すと取り消し、null を渡すと元に戻す
function setVehicleCancellation(id, cancellation, historyEntry) {
  const vehicles = getVehicles();
  const vehicle = vehicles.find((v) => v.id === id);
  if (!vehicle) return;
  vehicle.cancellation = cancellation;
  vehicle.history = [historyEntry, ...(vehicle.history || [])];
  saveVehicles(vehicles);
}

// 修理の記録：1台に複数件持つ（vehicle.repairs）。追加・修正・削除はどれも変更履歴に残す
const REPAIR_CATEGORIES = ["エンジン系", "ミッション系", "ブレーキ", "足回り", "電装系", "車体・外装", "その他", "定期点検"];

// 定期点検（法定点検）：整備・修理の記録に「定期点検」として入れる。修理の回数や警告には数えない
const INSPECTION_CATEGORY = "定期点検";
const INSPECTION_INTERVALS = ["3", "6", "12"]; // か月ごと（事業用は3か月、自家用の貨物・教習車などは6か月、自家用の乗用車は12か月など）

function isInspection(repair) {
  return repair.category === INSPECTION_CATEGORY;
}

// 日付を月単位で進める（月末を超える日は、その月の末日にする。例：1月31日＋3か月＝4月30日）
function addMonths(dateString, months) {
  const [y, m, d] = dateString.split("-").map(Number);
  const total = y * 12 + (m - 1) + months;
  const ny = Math.floor(total / 12);
  const nm = (total % 12) + 1;
  const lastDay = new Date(ny, nm, 0).getDate();
  return `${ny}-${String(nm).padStart(2, "0")}-${String(Math.min(d, lastDay)).padStart(2, "0")}`;
}

// 次の定期点検の期限：前回の点検日＋間隔。間隔がない車は null、点検の記録がまだない車は { last: null }
function nextInspection(vehicle) {
  const months = Number(vehicle.inspectionMonths);
  if (!months) return null;
  const dates = (vehicle.repairs || []).filter(isInspection).map((r) => r.date).sort();
  const last = dates[dates.length - 1] || null;
  return { months, last, due: last ? addMonths(last, months) : null };
}
const REPAIR_SEVERITIES = ["軽微", "通常", "重要"];
function isHighCostRepair(repair) {
  return Number(repair.cost) >= getSettings().highCostRepair;
}

function newRepairId() {
  return `R${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

// repair.id が既存の記録と同じなら置き換え、なければ追加する。repair が null なら repairId の記録を削除する
function saveRepair(vehicleId, repair, historyEntry, repairId = repair && repair.id) {
  saveVehicleRecord(vehicleId, "repairs", repair, historyEntry, repairId);
}

// 1台に複数件持つ記録（修理・自動車税の納付・走行距離）の追加・修正・削除。どれも変更履歴に残す
function saveVehicleRecord(vehicleId, listKey, record, historyEntry, recordId = record && record.id) {
  const vehicles = getVehicles();
  const vehicle = vehicles.find((v) => v.id === vehicleId);
  if (!vehicle) return;
  const list = (vehicle[listKey] || []).filter((r) => r.id !== recordId);
  vehicle[listKey] = record ? [...list, record] : list;
  vehicle.history = [historyEntry, ...(vehicle.history || [])];
  saveVehicles(vehicles);
}

function newRecordId(prefix) {
  return `${prefix}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

function localDateString(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

// 自動車税：4月1日の持ち主に1年分かかる（年度は4月〜翌年3月、納期限は通常5月末）
// vehicle.taxPayments に { id, fiscalYear, kind, amount, paidDate, note, editor } を持つ
const TAX_KINDS = ["自動車税（種別割）", "軽自動車税（種別割）"];

function taxFiscalYear(dateString) {
  const [y, m] = dateString.split("-").map(Number);
  return m >= 4 ? y : y - 1;
}

function taxIssues(vehicle) {
  const payments = vehicle.taxPayments || [];
  if (!payments.length) return [];
  const issues = [];
  const disposalDate = vehicle.disposal && vehicle.disposal.date;
  if (isRetired(vehicle) && disposalDate) {
    // 売却・廃車した年度より後の年度の分を払っている＝払う必要がなかったおそれ
    const fy = taxFiscalYear(disposalDate);
    const after = payments.filter((p) => Number(p.fiscalYear) > fy).map((p) => `${p.fiscalYear}年度`);
    if (after.length) {
      issues.push({
        type: "tax",
        title: "売却・廃車のあとも自動車税を払っています",
        detail: `${vehicle.status === "廃車" ? "廃車日" : "売却日"}（${disposalDate.replace(/-/g, "/")}）は${fy}年度ですが、その後の${after.join("・")}の納付記録があります。自動車税は4月1日の持ち主にかかるため、払う必要がなかったおそれがあります。名義変更・抹消の手続きと還付を確認してください。`,
      });
    }
  }
  if (!isRetired(vehicle)) {
    // 記録を付けている車だけ：納期限（5月末）を過ぎても今年度の分の記録がない
    const today = localDateString();
    const fy = taxFiscalYear(today);
    const month = Number(today.slice(5, 7));
    const pastDue = month >= 6 || month <= 3;
    if (pastDue && !payments.some((p) => Number(p.fiscalYear) === fy)) {
      issues.push({
        type: "tax-missing",
        title: `${fy}年度の自動車税の納付記録がありません`,
        detail: "納期限（通常5月末）を過ぎています。納付済みなら記録を入れ、まだなら納付を確認してください。",
      });
    }
  }
  return issues;
}

// 走行距離：vehicle.mileageLogs の記録と、修理の記録に入れた走行距離の両方を、日付順に並べる
function mileageReadings(vehicle) {
  const logs = (vehicle.mileageLogs || []).map((r) => ({ date: r.date, km: Number(r.km), source: "log", record: r }));
  const fromRepairs = (vehicle.repairs || [])
    .filter((r) => r.mileage !== "" && r.mileage != null)
    .map((r) => ({ date: r.date, km: Number(r.mileage), source: "repair", record: r }));
  return [...logs, ...fromRepairs].sort((a, b) => a.date.localeCompare(b.date) || a.km - b.km);
}

function latestMileage(vehicle) {
  const readings = mileageReadings(vehicle);
  return readings.length ? readings[readings.length - 1] : null;
}

// 1か月あたりの走行距離（直近1年の記録から。30日以上離れた2つ以上の記録が必要）
function monthlyMileage(vehicle) {
  const readings = mileageReadings(vehicle).filter((r) => r.date > dateYearsAgo(1));
  if (readings.length < 2) return null;
  const first = readings[0];
  const last = readings[readings.length - 1];
  const days = (new Date(last.date) - new Date(first.date)) / 86400000;
  if (days < 30 || last.km < first.km) return null;
  return Math.round(((last.km - first.km) / days) * 30);
}

// 報告グループ：運輸局・委託元などへの報告や、部門内の管理のために、修理の実績をまとめる車両のまとまり（例：スクールバス／報告先：教育委員会）
// 車両は vehicle.reportGroups にグループのIDを持つ（複数可）。startMonth は事業年度の始まりの月（1〜12）
const REPORT_GROUPS_KEY = "reportGroups";

function getReportGroups() {
  const raw = localStorage.getItem(REPORT_GROUPS_KEY);
  return raw ? JSON.parse(raw) : [];
}

function saveReportGroups(groups) {
  localStorage.setItem(REPORT_GROUPS_KEY, JSON.stringify(groups));
}

function newGroupId() {
  return `G${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

// グループを削除し、車両からも外す
function deleteReportGroup(groupId) {
  saveReportGroups(getReportGroups().filter((g) => g.id !== groupId));
  const vehicles = getVehicles();
  vehicles.forEach((v) => {
    v.reportGroups = (v.reportGroups || []).filter((id) => id !== groupId);
  });
  saveVehicles(vehicles);
}

// その日付が入る事業年度（始まりの年で呼ぶ。10月始まりなら 2026/10/1〜2027/9/30 が「2026年度」）
function fiscalYearOf(dateString, startMonth) {
  const [y, m] = dateString.split("-").map(Number);
  return m >= startMonth ? y : y - 1;
}

// 事業年度の12か月（"YYYY-MM"）と、表示用の期間
function fiscalYearMonths(year, startMonth) {
  const months = [];
  for (let i = 0; i < 12; i++) {
    const m = ((startMonth - 1 + i) % 12) + 1;
    const y = year + Math.floor((startMonth - 1 + i) / 12);
    months.push(`${y}-${String(m).padStart(2, "0")}`);
  }
  return months;
}

function fiscalYearLabel(year, startMonth) {
  const months = fiscalYearMonths(year, startMonth);
  const fmt = (ym) => `${ym.slice(0, 4)}年${Number(ym.slice(5))}月`;
  return `${year}年度（${fmt(months[0])}〜${fmt(months[11])}）`;
}

// 報告の集計：グループの車両（登録取消は除く）の、事業年度内の修理を月別・車両別・明細にまとめる
function buildRepairReport(group, year) {
  const months = fiscalYearMonths(year, group.startMonth);
  const vehicles = getVehicles().filter((v) => !isCancelled(v) && (v.reportGroups || []).includes(group.id));
  const details = [];
  vehicles.forEach((vehicle) => {
    (vehicle.repairs || []).forEach((repair) => {
      if (months.includes(repair.date.slice(0, 7))) details.push({ vehicle, repair });
    });
  });
  details.sort((a, b) => a.repair.date.localeCompare(b.repair.date) || a.vehicle.id.localeCompare(b.vehicle.id, "ja", { numeric: true }));
  const sum = (items) => items.reduce((total, { repair }) => total + (Number(repair.cost) || 0), 0);
  // 修理と定期点検は分けて数える（点検は修理の回数に入れない）
  const split = (items) => {
    const repairs = items.filter(({ repair }) => !isInspection(repair));
    const inspections = items.filter(({ repair }) => isInspection(repair));
    return { count: repairs.length, cost: sum(repairs), inspectionCount: inspections.length, inspectionCost: sum(inspections) };
  };
  const total = split(details);
  return {
    months,
    vehicles,
    details,
    monthly: months.map((month) => ({ month, ...split(details.filter(({ repair }) => repair.date.startsWith(month))) })),
    byVehicle: vehicles.map((vehicle) => ({ vehicle, ...split(details.filter((d) => d.vehicle.id === vehicle.id)) })),
    totalCount: total.count,
    totalCost: total.cost,
    totalInspectionCount: total.inspectionCount,
    totalInspectionCost: total.inspectionCost,
  };
}

// 入力の表記ゆれをそろえる（保存時に使う）
// 英数字・記号・スペースは半角に、連続するスペースは1つにまとめ、前後のスペースは取る
const DASH_PATTERN = /[‐‑‒–—―−ー]/g;

function normalizeText(value) {
  return (value || "").normalize("NFKC").replace(/\s+/g, " ").trim();
}

// ナンバー：ハイフンの種類もそろえる（例：「札幌４００　さ　２１－８７」→「札幌400 さ 21-87」）
function formatPlate(plate) {
  return normalizeText(plate).replace(DASH_PATTERN, "-");
}

// ナンバーの比較用の文字列（スペースの有無も無視する）
function normalizePlate(plate) {
  return formatPlate(plate).replace(/\s/g, "");
}

// ナンバーの一連番号（例：「21-87」「1-23」）を4桁の数字にする（「2187」「0123」）。見つからなければ空文字
// 現場では「2187の車」のように4桁で呼ぶことが多いため、検索で使う
function plateNumberDigits(plate) {
  const match = /(\d{1,2})-(\d{2})$/.exec(formatPlate(plate).replace(/\s/g, ""));
  return match ? match[1].padStart(2, "0") + match[2] : "";
}

// 検索用の文字列：全角半角・大文字小文字・スペースの有無・ハイフンの種類を無視する
function normalizeForSearch(text) {
  return normalizeText(text).replace(/\s/g, "").replace(DASH_PATTERN, "-").toLowerCase();
}

// 同じナンバーで登録されている別の車両を返す（売却済・廃車・登録取消は対象外）
function findDuplicateVehicles(vehicle, vehicles = getVehicles(), excludeId = vehicle.id) {
  const key = normalizePlate(vehicle.plate);
  if (!key || isRetired(vehicle) || isCancelled(vehicle)) return [];
  return vehicles.filter(
    (v) => v.id !== excludeId && !isRetired(v) && !isCancelled(v) && normalizePlate(v.plate) === key
  );
}

// 警告の基準（設定）。会社や車種で適切な値が違うため、ダッシュボードの「警告の基準を変える」から変えられる
// 保存されていない項目は初期値（仮の値）を使う。修理の回数には重要度「軽微」の修理を数えない
const SETTINGS_KEY = "settings";
const DEFAULT_SETTINGS = {
  expiryAlertDays: 30, // 保険・車検の期限の何日前から知らせるか
  inspectionAlertDays: 14, // 定期点検の何日前から知らせるか（3か月ごとの点検があるため、車検・保険より短く）
  highCostRepair: 100000, // この金額（円）以上の修理を「高額」とする
  repairTotalYears: 1, // 直近1年で
  repairTotalCount: 3, // 修理が3回以上 → 更新を検討
  showAbout: true, // ダッシュボードの下に「こんな場面で使います」を出すか
  powertrainYears: 3, // 直近3年で
  powertrainCount: 2, // エンジン系・ミッション系の修理が2回以上 → 危険信号
};
const POWERTRAIN_CATEGORIES = ["エンジン系", "ミッション系"];

function getSettings() {
  const raw = localStorage.getItem(SETTINGS_KEY);
  return { ...DEFAULT_SETTINGS, ...(raw ? JSON.parse(raw) : {}) };
}

function saveSettings(settings) {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
}

// 選択肢の一覧（部署・保険会社）：設定画面で追加・名前の変更・削除ができる
const MASTERS_KEY = "masters";
const MASTER_KINDS = {
  depts: { label: "部署", defaults: ["総務部", "営業部", "工事第一課", "工事第二課", "運行管理部"] },
  insurers: { label: "保険会社", defaults: ["シマエナガ損害保険株式会社", "丹頂総合保険株式会社", "美唄PIPA保険サービス"] },
};

function getMasterList(kind) {
  const raw = localStorage.getItem(MASTERS_KEY);
  const saved = raw ? JSON.parse(raw) : {};
  return Array.isArray(saved[kind]) ? saved[kind] : [...MASTER_KINDS[kind].defaults];
}

function saveMasterList(kind, list) {
  const raw = localStorage.getItem(MASTERS_KEY);
  const saved = raw ? JSON.parse(raw) : {};
  saved[kind] = list;
  localStorage.setItem(MASTERS_KEY, JSON.stringify(saved));
}

// その名前を使っている車（登録取消の車は数えない）
function vehiclesUsingMaster(kind, name, vehicles = getVehicles()) {
  return vehicles.filter((v) => !isCancelled(v) && (kind === "depts"
    ? v.dept === name
    : v.insurance && v.insurance.active && v.insurance.company === name));
}

// 名前を変えたら、登録済みの車の部署・保険会社も新しい名前にそろえる（取消の車もそろえる）
function renameMaster(kind, oldName, newName) {
  saveMasterList(kind, getMasterList(kind).map((n) => (n === oldName ? newName : n)));
  const vehicles = getVehicles();
  let changed = 0;
  vehicles.forEach((v) => {
    if (kind === "depts" && v.dept === oldName) { v.dept = newName; changed += 1; }
    if (kind === "insurers" && v.insurance && v.insurance.company === oldName) { v.insurance.company = newName; changed += 1; }
  });
  if (changed) saveVehicles(vehicles);
  return changed;
}

// 今日から years 年前の日付（YYYY-MM-DD）
function dateYearsAgo(years) {
  const d = new Date();
  d.setFullYear(d.getFullYear() - years);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function repairAlertIssues(vehicle) {
  if (isRetired(vehicle)) return [];
  const settings = getSettings();
  const counted = (vehicle.repairs || []).filter((r) => r.severity !== "軽微" && !isInspection(r));
  const since = (years) => counted.filter((r) => r.date > dateYearsAgo(years));
  const issues = [];
  const recent = since(settings.repairTotalYears);
  if (recent.length >= settings.repairTotalCount) {
    issues.push({
      type: "repair",
      title: "修理が多い車両です（更新を検討してください）",
      detail: `直近${settings.repairTotalYears}年で、軽微なものを除く修理が${recent.length}回あります。`,
    });
  }
  const powertrain = since(settings.powertrainYears).filter((r) => POWERTRAIN_CATEGORIES.includes(r.category));
  if (powertrain.length >= settings.powertrainCount) {
    issues.push({
      type: "repair",
      title: "エンジン・ミッションの修理が続いています（危険信号）",
      detail: `直近${settings.powertrainYears}年で、エンジン系・ミッション系の修理が${powertrain.length}回あります。大きな故障や事故につながるおそれがあるため、点検や車両の更新を整備工場と相談してください。`,
    });
  }
  return issues;
}

// 車の年数：初度登録年月（YYYY-MM）から今日まで。「6年3か月」の形。分からなければ ""
function vehicleAge(firstRegistration, today = localDateString()) {
  if (!/^\d{4}-\d{2}$/.test(firstRegistration || "")) return "";
  const [y, m] = firstRegistration.split("-").map(Number);
  const [ty, tm] = today.split("-").map(Number);
  const months = (ty - y) * 12 + (tm - m);
  if (months < 0) return "";
  const years = Math.floor(months / 12);
  const rest = months % 12;
  return years ? `${years}年${rest ? `${rest}か月` : ""}` : `${rest}か月`;
}

// 年数（数字）：並べ替えやCSV用。分からなければ null
function vehicleAgeYears(firstRegistration, today = localDateString()) {
  if (!/^\d{4}-\d{2}$/.test(firstRegistration || "")) return null;
  const [y, m] = firstRegistration.split("-").map(Number);
  const [ty, tm] = today.split("-").map(Number);
  const months = (ty - y) * 12 + (tm - m);
  return months < 0 ? null : Math.round((months / 12) * 10) / 10;
}

// 整合性チェック：要確認の内容を配列で返す（問題なければ空配列）
function getVehicleIssues(vehicle, vehicles = getVehicles()) {
  const issues = [];
  if (isCancelled(vehicle)) return issues;
  if (isRetired(vehicle) && vehicle.insurance && vehicle.insurance.active) {
    issues.push({
      type: "insurance",
      title: "保険契約の終了状況を確認してください",
      detail: `車両状態が「${vehicle.status}」ですが、保険契約は「有効」のままになっています。`,
    });
  }
  findDuplicateVehicles(vehicle, vehicles).forEach((other) => {
    issues.push({
      type: "duplicate",
      duplicateId: other.id,
      title: "重複登録の疑いがあります",
      detail: `同じナンバー「${vehicle.plate}」の車両が、${other.dept}の「${other.id}」としても登録されています。`,
    });
  });
  // 自賠責が車検満了日より前に切れる：切れた日から公道を走れず、車検も受けられない
  if (!isRetired(vehicle) && vehicle.jibaisekiExpiresAt && vehicle.shakenExpiresAt && vehicle.jibaisekiExpiresAt < vehicle.shakenExpiresAt) {
    issues.push({
      type: "jibaiseki",
      title: "自賠責保険が車検満了日より前に切れます",
      detail: `自賠責保険の期限（${vehicle.jibaisekiExpiresAt.replace(/-/g, "/")}）が、車検満了日（${vehicle.shakenExpiresAt.replace(/-/g, "/")}）より前です。自賠責が切れると公道を走れないので、期限と、加入しているかを確認してください。`,
    });
  }
  issues.push(...repairAlertIssues(vehicle));
  issues.push(...taxIssues(vehicle));
  return issues;
}

// 重複登録の統合：keepId の車両を残し、removeId の車両を削除する
// 削除する車両のIDは欠番として旧IDに残し、変更履歴は日時順にまとめて引き継ぐ
function mergeVehicles(keepId, removeId, historyEntry) {
  const vehicles = getVehicles();
  const keep = vehicles.find((v) => v.id === keepId);
  const remove = vehicles.find((v) => v.id === removeId);
  if (!keep || !remove) return;

  keep.formerIds = [...(keep.formerIds || []), remove.id, ...(remove.formerIds || [])];
  // 修理の記録は両方の分を残す（同じ車両の記録なので、まとめても数は変わらない）
  keep.repairs = [...(keep.repairs || []), ...(remove.repairs || [])];
  keep.taxPayments = [...(keep.taxPayments || []), ...(remove.taxPayments || [])];
  keep.mileageLogs = [...(keep.mileageLogs || []), ...(remove.mileageLogs || [])];
  keep.reportGroups = Array.from(new Set([...(keep.reportGroups || []), ...(remove.reportGroups || [])]));
  const carriedOver = (remove.history || []).map((entry) => ({
    ...entry,
    note: `［${remove.id}の履歴］${entry.note}`,
  }));
  const sortKey = (entry) => `${entry.date} ${entry.time || ""}`;
  keep.history = [...(keep.history || []), ...carriedOver].sort((a, b) =>
    sortKey(b).localeCompare(sortKey(a))
  );
  keep.history.unshift(historyEntry);

  saveVehicles(vehicles.filter((v) => v.id !== removeId).map((v) => (v.id === keepId ? keep : v)));
}

// このアプリが保存しているデータの名前（同じサイトのほかのページのデータには触らない）
function appStorageKeys() {
  return [STORAGE_KEY, ID_COUNTER_KEY, REPORT_GROUPS_KEY, SETTINGS_KEY, MASTERS_KEY, ISSUE_ALERT_KEY, DRAFT_KEY];
}

// このアプリが保存しているデータを全部消す
function clearAllAppData() {
  appStorageKeys().forEach((key) => localStorage.removeItem(key));
  sessionStorage.removeItem("lastEditor");
}

// バックアップ：このアプリのデータを1つのファイル（JSON）にまとめる
const BACKUP_APP_NAME = "sharyo-karte";

function buildBackup() {
  const data = {};
  appStorageKeys().forEach((key) => {
    const raw = localStorage.getItem(key);
    if (raw !== null) data[key] = raw;
  });
  return { app: BACKUP_APP_NAME, version: 1, exportedAt: new Date().toISOString(), vehicleCount: getVehicles().length, data };
}

// バックアップのファイルを確かめる。問題があれば { problem }、なければ { backup, vehicleCount }
function checkBackup(text) {
  let backup;
  try {
    backup = JSON.parse(text);
  } catch (e) {
    return { problem: "ファイルを読めませんでした。車両カルテで保存したバックアップのファイル（.json）を選んでください。" };
  }
  if (!backup || backup.app !== BACKUP_APP_NAME || typeof backup.data !== "object" || backup.data === null) {
    return { problem: "車両カルテのバックアップではないようです。設定画面の「バックアップを保存」で作ったファイルを選んでください。" };
  }
  const keys = appStorageKeys();
  for (const [key, raw] of Object.entries(backup.data)) {
    if (!keys.includes(key) || typeof raw !== "string") return { problem: "バックアップの中身に、車両カルテのものではないデータが入っています。" };
    try {
      JSON.parse(raw);
    } catch (e) {
      if (key !== ISSUE_ALERT_KEY) return { problem: "バックアップの中身が壊れているようです。" };
    }
  }
  const vehicles = backup.data[STORAGE_KEY] ? JSON.parse(backup.data[STORAGE_KEY]) : [];
  if (!Array.isArray(vehicles)) return { problem: "バックアップの中身が壊れているようです。" };
  return { backup, vehicleCount: vehicles.length };
}

// バックアップから戻す：今のデータを、バックアップの中身に置き換える
function restoreBackup(backup) {
  appStorageKeys().forEach((key) => localStorage.removeItem(key));
  Object.entries(backup.data).forEach(([key, raw]) => localStorage.setItem(key, raw));
}

// 年間の車両費：年度（4月〜翌年3月）ごとに、自動車税・保険料・修理費・定期点検費を足す
// 保険料は、その年度に契約期間がかかっていれば、今の契約の年額で数える（契約ごとの支払い記録は持っていないため）
function vehicleAnnualCost(vehicle, fy) {
  const from = `${fy}-04-01`;
  const to = `${fy + 1}-03-31`;
  const inYear = (date) => date && date >= from && date <= to;
  const sum = (items, get) => items.reduce((total, item) => total + (Number(get(item)) || 0), 0);
  const tax = sum((vehicle.taxPayments || []).filter((p) => Number(p.fiscalYear) === fy), (p) => p.amount);
  const ins = vehicle.insurance || {};
  const period = ins.period || {};
  const insuranceCovers = ins.active && (!period.start || period.start <= to) && (!period.end || period.end >= from);
  const premium = insuranceCovers && ins.premium !== "" && ins.premium != null
    ? Number(ins.premium) * (ins.premiumCycle === "月払い" ? 12 : 1)
    : 0;
  const repairs = (vehicle.repairs || []).filter((r) => inYear(r.date));
  const repair = sum(repairs.filter((r) => !isInspection(r)), (r) => r.cost);
  const inspection = sum(repairs.filter(isInspection), (r) => r.cost);
  return { fy, tax, insurance: premium, repair, inspection, total: tax + premium + repair + inspection };
}

// 1日1回の要確認アラート：最後に表示した日付を記録する
const ISSUE_ALERT_KEY = "lastIssueAlertDate";

function getLastIssueAlertDate() {
  return localStorage.getItem(ISSUE_ALERT_KEY);
}

function setLastIssueAlertDate(dateString) {
  localStorage.setItem(ISSUE_ALERT_KEY, dateString);
}

// 登録・編集フォームの下書き：新規登録は "new"、編集は "edit:車両ID" のキーで1件ずつ保存する
const DRAFT_KEY = "vehicleDrafts";

function getDrafts() {
  const raw = localStorage.getItem(DRAFT_KEY);
  return raw ? JSON.parse(raw) : {};
}

function saveDraft(key, draft) {
  const drafts = getDrafts();
  drafts[key] = draft;
  localStorage.setItem(DRAFT_KEY, JSON.stringify(drafts));
}

function deleteDraft(key) {
  const drafts = getDrafts();
  delete drafts[key];
  localStorage.setItem(DRAFT_KEY, JSON.stringify(drafts));
}
