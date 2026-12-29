// 車両カルテ 画面ロジック（画面切り替え・登録編集フォームなど）

const views = document.querySelectorAll(".view");
let currentVehicleId = null;
let currentView = "dashboard";

function showView(name) {
  currentView = name;
  views.forEach((view) => {
    view.hidden = view.id !== `view-${name}`;
  });
  document.querySelectorAll(".nav-link").forEach((link) => {
    link.classList.toggle("is-current", link.dataset.view === name);
  });
  window.scrollTo(0, 0);
}

// スクロールしたら、固定したヘッダーの下に影を付けて内容と区別する
const appHeader = document.querySelector(".app-header");
window.addEventListener("scroll", () => {
  appHeader.classList.toggle("is-scrolled", window.scrollY > 0);
}, { passive: true });

function todayString() {
  const now = new Date();
  const mm = String(now.getMonth() + 1).padStart(2, "0");
  const dd = String(now.getDate()).padStart(2, "0");
  return `${now.getFullYear()}-${mm}-${dd}`;
}

function nowTimeString() {
  const now = new Date();
  return `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
}

// 変更履歴：編集前後で変わった項目を「〇〇を「A」から「B」に変更」の形で返す
// 比較・変更履歴に使う項目の定義 [項目名, 値の取り出し, 表示形式, 対象となる条件]
function vehicleFieldDefinitions(after) {
  const ins = (v) => v.insurance || {};
  const dis = (v) => v.disposal || {};
  return [
    ["これまでの管理番号", (v) => v.legacyNumber],
    ["報告グループ", (v) => reportGroupNames(v.reportGroups).join("、")],
    ["車種", (v) => v.model],
    ["ナンバー", (v) => v.plate],
    ["使用部署", (v) => v.dept],
    ["用途", (v) => v.usage],
    ["稼働状態", (v) => v.status],
    [after.status === "廃車" ? "廃車日" : "売却日", (v) => dis(v).date, formatDate, isRetired],
    [after.status === "廃車" ? "引取業者" : "売却先", (v) => dis(v).partner, null, isRetired],
    ["売却金額", (v) => dis(v).amount, formatYen, (v) => v.status === "売却済"],
    ["売却・廃車の理由・メモ", (v) => dis(v).note, null, isRetired],
    ["車検満了日", (v) => v.shakenExpiresAt, formatDate],
    ["自賠責保険の期限", (v) => v.jibaisekiExpiresAt, formatDate],
    ["初度登録年月", (v) => v.firstRegistration, formatMonth],
    ["新車／中古", (v) => v.condition, (v) => v || "分からない"],
    ["定期点検の間隔", (v) => (v.inspectionMonths ? `${v.inspectionMonths}か月ごと` : ""), (v) => v || "管理しない"],
    ["所有かリースか", (v) => v.ownership],
    ["購入日", (v) => v.purchaseDate, formatDate, (v) => v.ownership !== "リース"],
    ["リース開始日", (v) => v.lease && v.lease.start, formatDate, (v) => v.ownership === "リース"],
    ["リース終了日", (v) => v.lease && v.lease.end, formatDate, (v) => v.ownership === "リース"],
    ["保険契約", (v) => (ins(v).active ? "あり" : "なし")],
    ["保険会社", (v) => ins(v).company, null, (v) => ins(v).active],
    ["保険の契約開始日", (v) => ins(v).period && ins(v).period.start, formatDate, (v) => ins(v).active],
    ["保険の契約終了日", (v) => ins(v).period && ins(v).period.end, formatDate, (v) => ins(v).active],
    ["保険料の支払方法", (v) => ins(v).premiumCycle || "年払い", null, (v) => ins(v).active],
    ["保険料", (v) => ins(v).premium, formatYen, (v) => ins(v).active],
  ];
}

function showFieldValue(value, format) {
  return format ? format(value) : value || "未入力";
}

function describeChanges(before, after) {
  const changes = [];
  vehicleFieldDefinitions(after).forEach(([label, get, format, applies]) => {
    // 保存後の状態で入力欄が非表示になる項目（例：リースに変えたときの購入日）は比べない
    if (applies && !applies(after)) return;
    const oldValue = get(before) || "";
    const newValue = get(after) || "";
    if (oldValue === newValue) return;
    changes.push(`${label}を「${showFieldValue(oldValue, format)}」から「${showFieldValue(newValue, format)}」に変更`);
  });
  return changes;
}

function updateOwnershipFields() {
  const isLease = document.getElementById("ownership-lease").checked;
  document.getElementById("owned-fields").hidden = isLease;
  document.getElementById("lease-fields").hidden = !isLease;
}

// 売却済・廃車のときだけ売却・廃車の情報欄を表示し、状態に合わせて項目名を切り替える
// 稼働状態の意味（選んだ状態の説明を、プルダウンの下に出す）
const STATUS_HINTS = {
  "稼働中": "今、業務で使っている車です。",
  "休止中": "会社で保有しているが、今は使っていない車です（事故で長期の修理中〈もらい事故、自損、シカやクマとの衝突など〉、使う部署がなくなった、売却や廃車を検討中など）。ナンバーが付いている間は、車検・保険・税金がかかり続けます。",
  "売却済": "売却して、会社の車ではなくなった車です。保険の解約を忘れていないか確認しましょう。",
  "廃車": "廃車の手続きをした車です。保険の解約を忘れていないか確認しましょう。",
};
function updateStatusHint() {
  document.getElementById("status-hint").textContent = STATUS_HINTS[document.getElementById("field-status").value] || "";
}

function updateDisposalFields() {
  updateStatusHint();
  const status = document.getElementById("field-status").value;
  const isScrapped = status === "廃車";
  // 売却済・廃車の車両は、車検満了日がなくても保存できる
  document.getElementById("shaken-req").hidden = isRetired({ status });
  document.getElementById("disposal-fields").hidden = !isRetired({ status });
  document.getElementById("label-disposal-date").textContent = isScrapped ? "廃車日" : "売却日";
  document.getElementById("label-disposal-partner").textContent = isScrapped ? "引取業者" : "売却先";
  document.getElementById("row-disposal-amount").hidden = isScrapped;
  document.getElementById("field-disposal-partner").placeholder = isScrapped
    ? "例：道央リサイクルセンター株式会社"
    : "例：北斗オートセンター株式会社";
  document.getElementById("field-disposal-note").placeholder = isScrapped
    ? "例：追突事故で全損"
    : "例：車両入替のため下取り";
}

function updateInsuranceFields() {
  const hasInsurance = document.getElementById("field-has-insurance").checked;
  document.getElementById("insurance-fields").hidden = !hasInsurance;
}

function clearFormError() {
  const errorEl = document.getElementById("form-error");
  errorEl.hidden = true;
  errorEl.textContent = "";
  document.querySelectorAll("#vehicle-form .is-invalid").forEach((el) => el.classList.remove("is-invalid"));
}

// 保存時の入力エラー：該当する欄を赤くし、最初の欄に移動する
function markInvalidFields(ids) {
  ids.forEach((id) => document.getElementById(id).classList.add("is-invalid"));
  const first = document.getElementById(ids[0]);
  if (first) {
    first.scrollIntoView({ block: "center", behavior: "smooth" });
    first.focus({ preventScroll: true });
  }
}

// 確認が必要な項目：期限切れ・期限間近・要確認になる欄に色を付け、欄の下と
// フォーム上部の一覧に理由を表示する（入力のたびに見直す）
function collectFieldNotices() {
  const value = (id) => document.getElementById(id).value;
  const status = value("field-status");
  const retired = isRetired({ status });
  const hasInsurance = document.getElementById("field-has-insurance").checked;
  const notices = [];

  const expiry = (id, label, renewText) => {
    const date = value(id);
    if (retired || !date) return;
    const days = daysUntil(date);
    if (days < 0) {
      notices.push({ id, level: "danger", short: `${label}（${-days}日超過）`, text: `${label}を${-days}日過ぎています。${renewText}` });
    } else if (days <= getSettings().expiryAlertDays) {
      notices.push({ id, level: "caution", short: `${label}（${expiryBadgeText(days)}）`, text: `${label}まで${days === 0 ? "今日まで" : `あと${days}日`}です。${renewText}` });
    }
  };
  expiry("field-shaken", "車検満了日", "車検を受けたら、新しい満了日に更新してください。");
  if (hasInsurance) {
    expiry("field-insurance-end", "保険の契約終了日", "保険を更新したら、新しい契約期間を入力してください。");
  }

  if (retired && hasInsurance) {
    notices.push({
      id: "field-has-insurance",
      level: "caution",
      short: "保険契約（解約の確認）",
      text: `稼働状態が「${status}」ですが、保険契約が「あり」のままです。解約したらチェックを外してください。`,
    });
  }

  const isEditing = isEditingForm();
  const duplicates = findDuplicateVehicles(
    { plate: value("field-plate"), status },
    getVehicles(),
    isEditing ? value("field-id") : null
  );
  if (duplicates.length) {
    const other = duplicates[0];
    notices.push({
      id: "field-plate",
      level: "caution",
      short: "ナンバー（重複の疑い）",
      text: `同じナンバーの車両が、${other.dept}の「${other.id}」としても登録されています。`,
    });
  }
  return notices;
}

function noticeContainer(input) {
  return input.closest(".field-row > div") || input.closest(".field-row");
}

function updateFieldNotices() {
  document.querySelectorAll("#vehicle-form .field-notice").forEach((el) => el.remove());
  document.querySelectorAll("#vehicle-form .is-danger, #vehicle-form .is-caution").forEach((el) => {
    el.classList.remove("is-danger", "is-caution");
  });

  const notices = collectFieldNotices();
  const list = document.getElementById("form-notice-list");
  list.innerHTML = "";
  notices.forEach(({ id, level, short, text }) => {
    const input = document.getElementById(id);
    input.classList.add(`is-${level}`);
    const p = document.createElement("p");
    p.className = `field-notice is-${level}`;
    p.textContent = text;
    noticeContainer(input).appendChild(p);

    const li = document.createElement("li");
    const button = document.createElement("button");
    button.type = "button";
    button.className = `form-notice-link is-${level}`;
    button.textContent = short;
    button.addEventListener("click", () => {
      input.scrollIntoView({ block: "center", behavior: "smooth" });
      input.focus({ preventScroll: true });
    });
    li.appendChild(button);
    list.appendChild(li);
  });
  document.getElementById("form-notices").hidden = notices.length === 0;
}

function showFormError(message) {
  const errorEl = document.getElementById("form-error");
  errorEl.textContent = message;
  errorEl.hidden = false;
}

function fillForm(vehicle) {
  document.getElementById("field-legacy-number").value = vehicle.legacyNumber || "";
  document.getElementById("field-model").value = vehicle.model || "";
  document.getElementById("field-plate").value = vehicle.plate || "";
  setSelectValue(document.getElementById("field-dept"), vehicle.dept, true);
  document.getElementById("field-usage").value = vehicle.usage || "";
  document.getElementById("field-status").value = vehicle.status || "稼働中";
  document.getElementById("field-shaken").value = vehicle.shakenExpiresAt || "";
  document.getElementById("field-inspection").value = vehicle.inspectionMonths || "";
  document.getElementById("field-jibaiseki").value = vehicle.jibaisekiExpiresAt || "";
  document.getElementById("field-first-registration").value = vehicle.firstRegistration || "";
  document.getElementById("field-condition").value = vehicle.condition || "";

  const disposal = vehicle.disposal || {};
  document.getElementById("field-disposal-date").value = disposal.date || "";
  document.getElementById("field-disposal-partner").value = disposal.partner || "";
  document.getElementById("field-disposal-amount").value = disposal.amount || "";
  document.getElementById("field-disposal-note").value = disposal.note || "";

  const isLease = vehicle.ownership === "リース";
  document.getElementById(isLease ? "ownership-lease" : "ownership-owned").checked = true;
  document.getElementById("field-purchase-date").value = vehicle.purchaseDate || "";
  document.getElementById("field-lease-start").value = (vehicle.lease && vehicle.lease.start) || "";
  document.getElementById("field-lease-end").value = (vehicle.lease && vehicle.lease.end) || "";

  const hasInsurance = !!(vehicle.insurance && vehicle.insurance.active);
  document.getElementById("field-has-insurance").checked = hasInsurance;
  setSelectValue(document.getElementById("field-insurance-company"), vehicle.insurance && vehicle.insurance.company, true);
  document.getElementById("field-insurance-start").value = (vehicle.insurance && vehicle.insurance.period && vehicle.insurance.period.start) || "";
  document.getElementById("field-insurance-end").value = (vehicle.insurance && vehicle.insurance.period && vehicle.insurance.period.end) || "";
  document.getElementById("field-premium-cycle").value = (vehicle.insurance && vehicle.insurance.premiumCycle) || "年払い";
  document.getElementById("field-insurance-premium").value = (vehicle.insurance && vehicle.insurance.premium) || "";
}

// 操作者：最後に入力した部署・名前を、ブラウザのタブを閉じるまで引き継ぐ
// （共用パソコンで別の人の名前が残り続けないよう、localStorage ではなく sessionStorage に保存する）
const LAST_EDITOR_KEY = "lastEditor";

function getLastEditor() {
  try {
    const raw = sessionStorage.getItem(LAST_EDITOR_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch (e) {
    return null;
  }
}

function setLastEditor(dept, name) {
  try {
    sessionStorage.setItem(LAST_EDITOR_KEY, JSON.stringify({ dept, name }));
  } catch (e) {
    // 保存できない環境では引き継がない
  }
}

// 苗字だけと思われる短い名前（スペースなしで3文字以下）のときは、フルネームにするか確認する
// 同じ部署に同じ苗字の人がいると、変更履歴でどちらの操作か区別できなくなるため
// このタブで一度確認して使った名前は、もう聞かない
function confirmEditorName(name) {
  const last = getLastEditor();
  if (last && last.name === name) return true;
  if (/\s/.test(name) || name.length > 3) return true;
  return window.confirm(
    `入力した人の名前が「${name}」になっています。\n同じ部署に同じ苗字の方がいると、変更履歴でどなたの操作か区別できなくなります。\n\nこのまま保存しますか？（「キャンセル」を押すとフルネームに直せます）`
  );
}

// 部署・保険会社の選択肢を、設定画面の一覧から作る
function fillMasterOptions(select, names, allLabel) {
  const current = select.value;
  select.innerHTML = "";
  const items = allLabel ? [["", allLabel], ...names.map((n) => [n, n])] : names.map((n) => [n, n]);
  items.forEach(([value, label]) => {
    const option = document.createElement("option");
    option.value = value;
    option.textContent = label;
    select.appendChild(option);
  });
  if (items.some(([value]) => value === current)) select.value = current;
}

function populateMasterSelects() {
  const depts = getMasterList("depts");
  fillMasterOptions(document.getElementById("field-dept"), depts);
  fillMasterOptions(document.getElementById("field-editor-dept"), depts);
  fillMasterOptions(document.getElementById("filter-dept"), depts, "部署：すべて");
  fillMasterOptions(document.getElementById("field-insurance-company"), getMasterList("insurers"));
}

// 選択肢に値を入れる。一覧から消した部署・保険会社の車を開いたときは keepUnknown で選択肢に足して、値を消さない
function setSelectValue(select, value, keepUnknown) {
  if (value && keepUnknown && !Array.from(select.options).some((o) => o.value === value)) {
    const option = document.createElement("option");
    option.value = value;
    option.textContent = `${value}（設定の一覧にない名前）`;
    select.appendChild(option);
  }
  select.value = value || "";
  if (select.selectedIndex < 0) select.selectedIndex = 0;
}

function fillLastEditor(deptId, nameId) {
  const last = getLastEditor();
  if (!last) return;
  setSelectValue(document.getElementById(deptId), last.dept, false);
  document.getElementById(nameId).value = last.name;
}

function reportGroupNames(ids) {
  const groups = getReportGroups();
  return (ids || []).map((id) => (groups.find((g) => g.id === id) || {}).name).filter(Boolean);
}

// 登録フォームの「報告グループ」のチェック欄（選択中のグループにチェックを付ける）
function renderGroupChecks(selectedIds) {
  const box = document.getElementById("field-report-groups");
  box.innerHTML = "";
  const groups = getReportGroups();
  if (!groups.length) {
    box.textContent = "報告グループはまだありません";
    box.classList.add("is-empty");
    return;
  }
  box.classList.remove("is-empty");
  groups.forEach((group) => {
    const label = document.createElement("label");
    const input = document.createElement("input");
    input.type = "checkbox";
    input.id = `field-group-${group.id}`;
    input.value = group.id;
    input.checked = (selectedIds || []).includes(group.id);
    label.appendChild(input);
    label.appendChild(document.createTextNode(` ${group.name}`));
    box.appendChild(label);
  });
}

// 登録フォームが編集中か（新規登録か）を返す
function isEditingForm() {
  return document.getElementById("field-id").dataset.mode === "edit";
}

function enterFormMode(mode) {
  document.getElementById("vehicle-form").reset();
  clearFormError();
  const editing = mode === "edit" && currentVehicleId;
  document.getElementById("form-title").textContent = editing ? `車両の編集（${currentVehicleId}）` : "新規登録";
  fillLastEditor("field-editor-dept", "field-editor-name");

  const idField = document.getElementById("field-id");

  if (mode === "edit" && currentVehicleId) {
    const vehicle = getVehicles().find((v) => v.id === currentVehicleId);
    if (vehicle) fillForm(vehicle);
    idField.value = currentVehicleId;
    idField.dataset.mode = "edit";
  } else {
    // 新規登録：採番される予定の番号を表示する（実際の番号は保存したときに決まる）
    idField.value = getNextVehicleId();
    idField.dataset.mode = "new";
  }

  const editingVehicle = mode === "edit" && currentVehicleId ? getVehicles().find((v) => v.id === currentVehicleId) : null;
  renderGroupChecks(editingVehicle ? editingVehicle.reportGroups : []);
  updateOwnershipFields();
  updateInsuranceFields();
  updateDisposalFields();
  updateFieldNotices();

  formDraftKey = mode === "edit" && currentVehicleId ? `edit:${currentVehicleId}` : "new";
  formInitialState = readFormState();
}

// 下書き：入力のたびに自動保存し、ウィンドウを閉じても残るようにする

let formDraftKey = null;
let formInitialState = null;

function readFormState() {
  const state = {};
  document.querySelectorAll("#vehicle-form input[id], #vehicle-form select[id]").forEach((el) => {
    state[el.id] = el.type === "checkbox" || el.type === "radio" ? el.checked : el.value;
  });
  return state;
}

function writeFormState(state) {
  Object.entries(state).forEach(([id, value]) => {
    const el = document.getElementById(id);
    if (!el) return;
    if (el.type === "checkbox" || el.type === "radio") el.checked = value;
    else el.value = value;
  });
}

function isFormDirty() {
  return formInitialState !== null && JSON.stringify(readFormState()) !== JSON.stringify(formInitialState);
}

function autosaveDraft() {
  if (!formDraftKey) return;
  if (!isFormDirty()) {
    deleteDraft(formDraftKey);
    return;
  }
  const idField = document.getElementById("field-id");
  saveDraft(formDraftKey, {
    mode: isEditingForm() ? "edit" : "new",
    vehicleId: isEditingForm() ? idField.value : "",
    model: document.getElementById("field-model").value.trim(),
    savedAt: `${todayString()} ${nowTimeString()}`,
    state: readFormState(),
  });
}

function restoreDraft(draft) {
  writeFormState(draft.state);
  const idField = document.getElementById("field-id");
  // 下書きに残っている番号ではなく、今の番号を表示する
  // （編集：下書きのあとに統合でIDが変わっていることがある／新規：下書きのあとに別の車両が登録されていることがある）
  idField.value = isEditingForm() ? currentVehicleId : getNextVehicleId();
  updateOwnershipFields();
  updateInsuranceFields();
  updateDisposalFields();
  updateFieldNotices();
}

// フォームを開いたとき、下書きがあれば続きから入力するか確認する
async function offerDraftRestore() {
  const draft = getDrafts()[formDraftKey];
  if (!draft) return;
  const choice = await askChoice({
    title: "入力途中の下書きがあります",
    message: `${draft.savedAt} に保存した下書きがあります。続きから入力しますか？`,
    choices: [
      { value: "discard", label: "下書きを破棄して入力し直す", kind: "secondary" },
      { value: "restore", label: "続きから入力する", kind: "primary" },
    ],
  });
  if (choice === "restore") restoreDraft(draft);
  else if (choice === "discard") deleteDraft(formDraftKey);
}

// 入力途中でフォームを離れるときの確認。移動してよければ true を返す
async function confirmLeaveForm() {
  if (currentView !== "form" || !isFormDirty()) return true;
  const choice = await askChoice({
    title: "保存していない入力があります",
    message: "入力した内容はまだ保存されていません。下書きとして残しておくと、あとで続きから入力できます。",
    choices: [
      { value: "back", label: "入力に戻る", kind: "secondary" },
      { value: "discard", label: "破棄して移動", kind: "secondary" },
      { value: "keep", label: "下書きとして残して移動", kind: "primary" },
    ],
  });
  if (choice === "keep") {
    autosaveDraft();
  } else if (choice === "discard") {
    deleteDraft(formDraftKey);
  } else {
    return false;
  }
  formDraftKey = null;
  formInitialState = null;
  return true;
}

// フォームを閉じて元の画面（編集なら車両詳細、新規なら車両一覧）に戻る
function closeForm() {
  const isEditing = isEditingForm();
  if (isEditing) {
    openVehicleDetail(currentVehicleId);
  } else {
    renderVehicleList();
    showView("list");
  }
}

let toastTimer = null;
function showToast(message) {
  const toast = document.getElementById("toast");
  toast.textContent = message;
  toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toast.hidden = true; }, 3000);
}

const vehicleForm = document.getElementById("vehicle-form");
vehicleForm.addEventListener("input", autosaveDraft);
vehicleForm.addEventListener("change", autosaveDraft);
vehicleForm.addEventListener("input", updateFieldNotices);
vehicleForm.addEventListener("change", updateFieldNotices);
// 直し始めたら、その欄の赤枠は消す
vehicleForm.addEventListener("input", (event) => event.target.classList.remove("is-invalid"));
window.addEventListener("beforeunload", autosaveDraft);

document.getElementById("form-save-draft").addEventListener("click", () => {
  const dirty = isFormDirty();
  autosaveDraft();
  formDraftKey = null;
  formInitialState = null;
  closeForm();
  showToast(dirty ? "下書きを保存しました。ダッシュボードから続きを入力できます。" : "変更がないため、下書きは保存しませんでした。");
});

document.querySelectorAll('input[name="ownership"]').forEach((radio) => {
  radio.addEventListener("change", updateOwnershipFields);
});
document.getElementById("field-has-insurance").addEventListener("change", updateInsuranceFields);
document.getElementById("field-status").addEventListener("change", updateDisposalFields);

// 日付を年単位で進める（2月29日は、うるう年でなければ2月28日にする）
function addYears(dateString, years) {
  const [y, m, d] = dateString.split("-").map(Number);
  const lastDay = new Date(y + years, m, 0).getDate();
  return `${y + years}-${String(m).padStart(2, "0")}-${String(Math.min(d, lastDay)).padStart(2, "0")}`;
}

// 値を入れたことを、下書き・確認の表示にも伝える
function setDateValue(input, value) {
  input.value = value;
  input.dispatchEvent(new Event("input", { bubbles: true }));
  input.dispatchEvent(new Event("change", { bubbles: true }));
}

// 車検：今の満了日（空欄なら今日）から＋1年・＋2年
document.querySelectorAll("[data-shift-target]").forEach((button) => {
  button.addEventListener("click", () => {
    const input = document.getElementById(button.dataset.shiftTarget);
    setDateValue(input, addYears(input.value || todayString(), Number(button.dataset.shiftYears)));
  });
});

// 自賠責：車検満了日の1か月後（車検のときに、次の満了日より少し先まで入るため）
document.getElementById("jibaiseki-from-shaken").addEventListener("click", () => {
  const shaken = document.getElementById("field-shaken").value;
  if (!shaken) {
    showToast("先に車検満了日を入力してください。");
    return;
  }
  setDateValue(document.getElementById("field-jibaiseki"), addMonths(shaken, 1));
});

// 保険の1年更新：開始を今の終了日に、終了をその1年後に（終了日が空欄なら今日から1年）
document.getElementById("insurance-renew").addEventListener("click", () => {
  const start = document.getElementById("field-insurance-start");
  const end = document.getElementById("field-insurance-end");
  const from = end.value || todayString();
  setDateValue(start, from);
  setDateValue(end, addYears(from, 1));
});

document.getElementById("form-cancel").addEventListener("click", async () => {
  if (!(await confirmLeaveForm())) return;
  closeForm();
});

document.getElementById("vehicle-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  clearFormError();

  const idField = document.getElementById("field-id");
  const isEditing = isEditingForm();
  const id = isEditing ? idField.value : getNextVehicleId();
  const editorName = normalizeText(document.getElementById("field-editor-name").value);
  const editorDept = document.getElementById("field-editor-dept").value;
  const editor = editorName ? `${editorName}（${editorDept}）` : "";

  if (!editorName) {
    showFormError("入力した人の名前を入力してください。");
    markInvalidFields(["field-editor-name"]);
    return;
  }
  if (!confirmEditorName(editorName)) {
    document.getElementById("field-editor-name").focus();
    return;
  }


  const isLease = document.getElementById("ownership-lease").checked;
  const hasInsurance = document.getElementById("field-has-insurance").checked;

  const vehicle = {
    id,
    legacyNumber: normalizeText(document.getElementById("field-legacy-number").value),
    reportGroups: Array.from(document.querySelectorAll("#field-report-groups input:checked")).map((input) => input.value),
    model: normalizeText(document.getElementById("field-model").value),
    plate: formatPlate(document.getElementById("field-plate").value),
    dept: document.getElementById("field-dept").value,
    usage: normalizeText(document.getElementById("field-usage").value),
    status: document.getElementById("field-status").value,
    shakenExpiresAt: document.getElementById("field-shaken").value,
    inspectionMonths: document.getElementById("field-inspection").value,
    jibaisekiExpiresAt: document.getElementById("field-jibaiseki").value,
    firstRegistration: document.getElementById("field-first-registration").value,
    condition: document.getElementById("field-condition").value,
    ownership: isLease ? "リース" : "所有",
    purchaseDate: isLease ? "" : document.getElementById("field-purchase-date").value,
    lease: {
      start: isLease ? document.getElementById("field-lease-start").value : "",
      end: isLease ? document.getElementById("field-lease-end").value : "",
    },
    insurance: {
      active: hasInsurance,
      company: hasInsurance ? document.getElementById("field-insurance-company").value.trim() : "",
      period: {
        start: hasInsurance ? document.getElementById("field-insurance-start").value : "",
        end: hasInsurance ? document.getElementById("field-insurance-end").value : "",
      },
      premiumCycle: hasInsurance ? document.getElementById("field-premium-cycle").value : "",
      premium: hasInsurance ? document.getElementById("field-insurance-premium").value : "",
    },
    history: [],
  };

  // 必須項目（期限アラートに使う日付も含む）と、日付の前後をチェックする
  const missing = [
    [!vehicle.model, "車種", "field-model"],
    [!vehicle.plate, "ナンバー", "field-plate"],
    [!isRetired(vehicle) && !vehicle.shakenExpiresAt, "車検満了日", "field-shaken"],
    [hasInsurance && !vehicle.insurance.period.end, "保険の契約期間（終了）", "field-insurance-end"],
  ].filter(([isMissing]) => isMissing);
  if (missing.length) {
    showFormError(`次の項目を入力してください：${missing.map(([, label]) => label).join("、")}`);
    markInvalidFields(missing.map(([, , fieldId]) => fieldId));
    return;
  }
  const reversed = [
    [vehicle.lease, "リース終了日がリース開始日より前になっています。", "field-lease-end"],
    [vehicle.insurance.period, "保険の契約期間（終了）が契約期間（開始）より前になっています。", "field-insurance-end"],
  ].find(([period]) => period.start && period.end && period.end < period.start);
  if (reversed) {
    showFormError(reversed[1]);
    markInvalidFields([reversed[2]]);
    return;
  }

  const isSold = vehicle.status === "売却済";
  vehicle.disposal = isRetired(vehicle)
    ? {
        date: document.getElementById("field-disposal-date").value,
        partner: normalizeText(document.getElementById("field-disposal-partner").value),
        amount: isSold ? document.getElementById("field-disposal-amount").value : "",
        note: normalizeText(document.getElementById("field-disposal-note").value),
      }
    : { date: "", partner: "", amount: "", note: "" };

  // 同じナンバーの車両がすでにあれば、統合するかどうかを確認する
  let mergeTargetId = null;
  const duplicates = findDuplicateVehicles(vehicle, getVehicles(), isEditing ? id : null);
  if (duplicates.length) {
    const other = duplicates[0];
    const choice = await askChoice({
      title: "同じナンバーの車両が登録されています",
      message: `ナンバー「${other.plate}」の車両が、${other.dept}の「${other.id}」（${other.model || "車種未入力"}）としてすでに登録されています。同じ車両を重複して登録していませんか？`,
      choices: [
        { value: "back", label: "戻って修正する", kind: "secondary" },
        { value: "separate", label: "別の車両として保存", kind: "secondary" },
        { value: "merge", label: "保存して1台にまとめる", kind: "primary" },
      ],
    });
    if (choice !== "separate" && choice !== "merge") return;
    if (choice === "merge") mergeTargetId = other.id;
  }

  // 重複は上で確認済みのため、それ以外の要確認だけを確認する
  // 重複は上で確認済み。修理の多さは車両の情報を編集しても変わらないため、保存のたびには聞かない
  // 「今年度の自動車税の記録がない」も、車両の情報の編集とは関係ないため聞かない（売却・廃車後の納付は聞く）
  const issues = getVehicleIssues(vehicle).filter((issue) => !["duplicate", "repair", "tax-missing"].includes(issue.type));
  if (issues.length) {
    const lines = issues.map((issue) => `・${issue.title}\n　${issue.detail}`).join("\n");
    const ok = window.confirm(`この内容は「確認が必要」な状態になります。\n\n${lines}\n\nこのまま保存しますか？`);
    if (!ok) return;
  }

  if (isEditing) {
    const existing = getVehicles().find((v) => v.id === id);
    vehicle.history = existing ? existing.history || [] : [];
    vehicle.formerIds = existing ? existing.formerIds || [] : [];
    // フォームにない情報（修理の記録など）は、そのまま引き継ぐ
    vehicle.repairs = existing ? existing.repairs || [] : [];
    vehicle.taxPayments = existing ? existing.taxPayments || [] : [];
    vehicle.mileageLogs = existing ? existing.mileageLogs || [] : [];
    const changes = existing ? describeChanges(existing, vehicle) : [];

    vehicle.history.unshift({
      date: todayString(),
      time: nowTimeString(),
      note: changes.length ? changes.join("\n") : "内容の変更なしで保存",
      editor,
    });
    updateVehicle(vehicle);
  } else {
    vehicle.formerIds = [];
    vehicle.repairs = [];
    vehicle.taxPayments = [];
    vehicle.mileageLogs = [];
    vehicle.history = [{ date: todayString(), time: nowTimeString(), note: "新規登録", editor }];
    saveVehicle(vehicle);
  }
  recordIssuedVehicleId(vehicle.id);
  setLastEditor(editorDept, editorName);
  deleteDraft(formDraftKey);
  formDraftKey = null;
  formInitialState = null;

  openVehicleDetail(vehicle.id);
  showToast(isEditing ? `${vehicle.id} の変更を保存しました。` : `${vehicle.id} として登録しました。`);
  if (mergeTargetId) openMergeDialog(vehicle.id, mergeTargetId);
});

function statusPillClass(status) {
  if (status === "登録取消") return "status-cancelled";
  if (status === "売却済" || status === "廃車") return "status-sold";
  if (status === "休止中") return "status-paused";
  return "status-active";
}

// 車両詳細（車両カルテ）

function formatDate(dateString) {
  if (!dateString) return "未入力";
  const [y, m, d] = dateString.split("-").map(Number);
  return `${y}年${m}月${d}日`;
}

function formatMonth(ym) {
  if (!ym) return "未入力";
  const [y, m] = ym.split("-").map(Number);
  return `${y}年${m}月`;
}

function formatPeriod(start, end) {
  if (!start && !end) return "未入力";
  return `${formatDate(start)} 〜 ${formatDate(end)}`;
}

function formatYen(value) {
  if (value === "" || value == null) return "未入力";
  return `${Number(value).toLocaleString("ja-JP")}円`;
}

// 支払方法が未設定の古いデータは年払いとして扱う
function formatPremium(premium, cycle) {
  if (premium === "" || premium == null) return "未入力";
  if (cycle === "月払い") {
    return `月払い ${formatYen(premium)}（年額換算 ${formatYen(Number(premium) * 12)}）`;
  }
  return `年払い ${formatYen(premium)}`;
}

// 売却済・廃車の車両だけ、基本情報タブに売却・廃車の情報を表示する
function disposalRows(vehicle) {
  if (!isRetired(vehicle)) return [];
  const disposal = vehicle.disposal || {};
  if (vehicle.status === "廃車") {
    return [
      ["廃車日", formatDate(disposal.date)],
      ["引取業者", disposal.partner],
      ["理由・メモ", disposal.note],
    ];
  }
  return [
    ["売却日", formatDate(disposal.date)],
    ["売却先", disposal.partner],
    ["売却金額", formatYen(disposal.amount)],
    ["理由・メモ", disposal.note],
  ];
}

function fillFieldGrid(dl, rows) {
  dl.innerHTML = "";
  rows.forEach(([label, value]) => {
    const dt = document.createElement("dt");
    dt.textContent = label;
    const dd = document.createElement("dd");
    dd.textContent = value || "未入力";
    dl.appendChild(dt);
    dl.appendChild(dd);
  });
}

function showDetailTab(name) {
  document.querySelectorAll(".tab-button").forEach((button) => {
    const selected = button.dataset.tab === name;
    button.classList.toggle("is-active", selected);
    button.setAttribute("aria-selected", selected);
  });
  document.querySelectorAll(".tab-panel").forEach((panel) => {
    panel.hidden = panel.id !== `panel-${name}`;
  });
}

function renderVehicleDetail() {
  const vehicle = getVehicles().find((v) => v.id === currentVehicleId);
  if (!vehicle) return;

  document.getElementById("detail-id").textContent = vehicle.id;
  document.getElementById("detail-model").textContent = vehicle.model || "（車種未入力）";
  document.getElementById("detail-meta").textContent =
    [vehicle.plate, vehicle.dept].filter(Boolean).join("　／　");

  const cancelled = isCancelled(vehicle);
  const statusText = cancelled ? "登録取消" : vehicle.status || "";
  const statusPill = document.getElementById("detail-status");
  statusPill.className = `status-pill ${statusPillClass(statusText)}`;
  statusPill.textContent = statusText;

  // 取り消した登録は編集できないようにし、取り消しの記録と「元に戻す」を表示する
  document.getElementById("detail-cancelled").hidden = !cancelled;
  document.getElementById("detail-edit").hidden = cancelled;
  document.getElementById("detail-cancel").hidden = cancelled;
  if (cancelled) {
    const c = vehicle.cancellation;
    document.getElementById("detail-cancelled-detail").textContent =
      `${c.date} ${c.time}　${c.editor}　理由：${c.reason}`;
  }

  const issues = getVehicleIssues(vehicle);
  const warning = document.getElementById("detail-warning");
  const warningText = document.getElementById("detail-warning-text");
  warningText.innerHTML = "";

  // 期限切れ・期限間近（ダッシュボードから開いたときに、何の期限かすぐ分かるように）
  const expiries = getVehicleExpiries(vehicle);
  expiries.forEach(({ label, days, renewText, noRecord }) => {
    const strong = document.createElement("strong");
    strong.textContent = noRecord ? `確認：${label}の記録がまだありません`
      : days < 0 ? `期限切れ：${label}を${-days}日過ぎています` : `期限間近：${label}まで${days === 0 ? "今日まで" : `あと${days}日`}です`;
    const p = document.createElement("div");
    p.textContent = label.startsWith("定期点検") ? renewText : `${renewText}（「編集する」から入力できます）`;
    warningText.appendChild(strong);
    warningText.appendChild(p);
  });

  issues.forEach((issue) => {
    const strong = document.createElement("strong");
    strong.textContent = `確認が必要：${issue.title}`;
    const p = document.createElement("div");
    p.textContent = issue.detail;
    if (issue.type === "duplicate") {
      const mergeButton = document.createElement("button");
      mergeButton.type = "button";
      mergeButton.className = "btn-link warn-action";
      mergeButton.textContent = `「${issue.duplicateId}」と1台にまとめる`;
      mergeButton.addEventListener("click", () => openMergeDialog(vehicle.id, issue.duplicateId));
      p.appendChild(mergeButton);
    }
    warningText.appendChild(strong);
    warningText.appendChild(p);
  });
  warning.hidden = issues.length === 0 && expiries.length === 0;

  const formerIds = vehicle.formerIds || [];
  fillFieldGrid(document.getElementById("detail-basic"), [
    ...(formerIds.length ? [["まとめる前の車両ID", `${formerIds.join("、")}（使わなくなった番号）`]] : []),
    ...(vehicle.legacyNumber ? [["これまでの管理番号", vehicle.legacyNumber]] : []),
    ["車種", vehicle.model],
    ["ナンバー", vehicle.plate],
    ["使用部署", vehicle.dept],
    ["用途", vehicle.usage],
    ["稼働状態", vehicle.status],
    ...disposalRows(vehicle),
    ["車検満了日", formatDate(vehicle.shakenExpiresAt)],
    ["自賠責保険の期限", formatDate(vehicle.jibaisekiExpiresAt)],
  ]);

  const lease = vehicle.lease || {};
  const age = vehicleAge(vehicle.firstRegistration);
  fillFieldGrid(document.getElementById("detail-own"), [
    ["初度登録年月", vehicle.firstRegistration ? `${formatMonth(vehicle.firstRegistration)}${age ? `（${age}）` : ""}` : "未入力"],
    ["新車／中古", vehicle.condition || "分からない"],
    ...(vehicle.ownership === "リース"
      ? [["所有かリースか", "リース"], ["契約期間", formatPeriod(lease.start, lease.end)]]
      : [["所有かリースか", "所有"], ["購入日", formatDate(vehicle.purchaseDate)]]),
  ]);

  const insurance = vehicle.insurance || {};
  const period = insurance.period || {};
  fillFieldGrid(document.getElementById("detail-insurance"),
    insurance.active
      ? [
          ["契約状況", "有効"],
          ["保険会社", insurance.company],
          ["契約期間", formatPeriod(period.start, period.end)],
          ["保険料", formatPremium(insurance.premium, insurance.premiumCycle)],
        ]
      : [["契約状況", "契約なし"]]
  );

  renderHistory(vehicle.history || []);
  renderRepairs(vehicle);
  renderRecords("tax", vehicle);
  renderRecords("mileage", vehicle);
  renderVehicleCost(vehicle);

  showDetailTab("basic");
}

// 整備・修理タブ

function formatRepairLine(repair) {
  return `${repair.date.replace(/-/g, "/")} ${repair.category}「${repair.description}」${repair.cost !== "" ? `（${formatYen(repair.cost)}）` : ""}`;
}

function renderRepairs(vehicle) {
  const repairs = [...(vehicle.repairs || [])].sort((a, b) => b.date.localeCompare(a.date));
  const inspections = repairs.filter(isInspection);
  const fixes = repairs.filter((r) => !isInspection(r));
  const counted = fixes.filter((r) => r.severity !== "軽微");
  const total = repairs.reduce((sum, r) => sum + (Number(r.cost) || 0), 0);

  const summary = document.getElementById("repair-summary");
  summary.innerHTML = "";
  const main = document.createElement("p");
  main.className = "repair-summary-main";
  main.textContent = repairs.length
    ? `修理 ${counted.length}回（ほかに軽微な修理 ${fixes.length - counted.length}回）` + (inspections.length ? `　定期点検 ${inspections.length}回` : "") + `　費用の合計 ${total.toLocaleString("ja-JP")}円`
    : "修理の記録はまだありません";
  summary.appendChild(main);
  const next = nextInspection(vehicle);
  if (next) {
    const line = document.createElement("p");
    line.className = "record-summary-sub";
    line.textContent = next.last
      ? `定期点検（${next.months}か月ごと）：前回 ${formatDate(next.last)}　次回の目安 ${formatDate(next.due)}`
      : `定期点検（${next.months}か月ごと）：点検の記録がまだありません。点検を受けたら、修理箇所「定期点検」で記録してください。`;
    summary.appendChild(line);
  }
  if (counted.length) {
    const chips = document.createElement("p");
    chips.className = "repair-chips";
    REPAIR_CATEGORIES.forEach((category) => {
      const n = counted.filter((r) => r.category === category).length;
      if (!n) return;
      const chip = document.createElement("span");
      chip.textContent = `${category} ${n}回`;
      chips.appendChild(chip);
    });
    summary.appendChild(chips);
  }
  document.getElementById("repair-add").hidden = isCancelled(vehicle);

  const list = document.getElementById("repair-list");
  list.innerHTML = "";
  repairs.forEach((repair) => {
    const li = document.createElement("li");
    li.className = "repair-item";

    const top = document.createElement("div");
    top.className = "repair-top";
    const date = document.createElement("span");
    date.className = "repair-date";
    date.textContent = repair.date.replace(/-/g, "/");
    top.appendChild(date);
    const tags = [
      [repair.category, "is-category"],
      ...(isInspection(repair) ? [] : [[`重要度：${repair.severity}`, repair.severity === "重要" ? "is-danger" : repair.severity === "軽微" ? "is-muted" : ""]]),
      ...(isHighCostRepair(repair) ? [["高額", "is-danger"]] : []),
      ...(repair.accident ? [["事故による修理", "is-caution"]] : []),
    ];
    tags.forEach(([text, cls]) => {
      const tag = document.createElement("span");
      tag.className = `repair-tag ${cls}`;
      tag.textContent = text;
      top.appendChild(tag);
    });
    const cost = document.createElement("span");
    cost.className = "repair-cost";
    cost.textContent = repair.cost !== "" ? formatYen(repair.cost) : "費用 未入力";
    top.appendChild(cost);

    const desc = document.createElement("div");
    desc.className = "repair-desc";
    desc.textContent = repair.description;

    const meta = document.createElement("div");
    meta.className = "repair-meta";
    meta.textContent = [repair.shop && `整備工場：${repair.shop}`, repair.invoice && `請求書：${repair.invoice}`, `入力：${repair.editor}`]
      .filter(Boolean).join("　");

    li.appendChild(top);
    li.appendChild(desc);
    li.appendChild(meta);
    if (!isCancelled(vehicle)) {
      const actions = document.createElement("div");
      actions.className = "repair-actions";
      const edit = document.createElement("button");
      edit.type = "button";
      edit.className = "btn-link";
      edit.textContent = "修正";
      edit.addEventListener("click", () => openRepairDialog(repair));
      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "btn-link";
      remove.textContent = "削除";
      remove.addEventListener("click", () => deleteRepairRecord(repair));
      actions.appendChild(edit);
      actions.appendChild(remove);
      li.appendChild(actions);
    }
    list.appendChild(li);
  });
}

// 修理の記録の入力画面。repair を渡すと修正、渡さなければ追加
let editingRepair = null;

function fillOptions(select, values) {
  select.innerHTML = "";
  values.forEach((value) => {
    const option = document.createElement("option");
    option.textContent = value;
    select.appendChild(option);
  });
}

function openRepairDialog(repair = null) {
  editingRepair = repair;
  fillOptions(document.getElementById("repair-category"), REPAIR_CATEGORIES);
  fillOptions(document.getElementById("repair-severity"), REPAIR_SEVERITIES);
  document.getElementById("repair-title").textContent = repair ? "修理の記録を修正する" : "修理を記録する";
  document.getElementById("repair-submit").textContent = repair ? "修正を保存する" : "記録する";
  document.getElementById("repair-date").value = repair ? repair.date : todayString();
  document.getElementById("repair-category").value = repair ? repair.category : "その他";
  document.getElementById("repair-severity").value = repair ? repair.severity : "通常";
  document.getElementById("repair-description").value = repair ? repair.description : "";
  document.getElementById("repair-cost").value = repair ? repair.cost : "";
  document.getElementById("repair-shop").value = repair ? repair.shop : "";
  document.getElementById("repair-invoice").value = repair ? repair.invoice : "";
  document.getElementById("repair-accident").checked = repair ? repair.accident : false;
  document.getElementById("repair-mileage").value = repair ? repair.mileage ?? "" : "";
  document.getElementById("repair-editor-dept").innerHTML = document.getElementById("field-editor-dept").innerHTML;
  document.getElementById("repair-editor-name").value = "";
  fillLastEditor("repair-editor-dept", "repair-editor-name");
  document.getElementById("repair-error").hidden = true;
  document.getElementById("repair-dialog").showModal();
}

const REPAIR_FIELDS = [
  ["date", "実施日", (v) => v.replace(/-/g, "/")],
  ["category", "修理箇所"],
  ["severity", "重要度"],
  ["description", "修理内容"],
  ["cost", "費用", (v) => (v === "" ? "未入力" : formatYen(v))],
  ["shop", "整備工場"],
  ["invoice", "請求書の番号・メモ"],
  ["accident", "事故による修理", (v) => (v ? "はい" : "いいえ")],
  ["mileage", "走行距離", (v) => formatKm(v)],
];

function afterRepairChange(message) {
  document.getElementById("repair-dialog").close();
  renderVehicleDetail();
  showDetailTab("repairs");
  showToast(message);
}

document.getElementById("repair-add").addEventListener("click", () => openRepairDialog());
// 定期点検は修理ではないので、重要度は「軽微」にしておく（修理の回数・警告には数えない）
document.getElementById("repair-category").addEventListener("change", (event) => {
  if (isInspection({ category: event.target.value })) {
    document.getElementById("repair-severity").value = "軽微";
    if (!document.getElementById("repair-description").value) document.getElementById("repair-description").value = "定期点検";
  }
});
document.getElementById("repair-close").addEventListener("click", () => {
  document.getElementById("repair-dialog").close();
});

document.getElementById("repair-submit").addEventListener("click", () => {
  const errorEl = document.getElementById("repair-error");
  const value = (id) => document.getElementById(id).value;
  const repair = {
    id: editingRepair ? editingRepair.id : newRepairId(),
    date: value("repair-date"),
    category: value("repair-category"),
    severity: value("repair-severity"),
    description: normalizeText(value("repair-description")),
    cost: value("repair-cost"),
    shop: normalizeText(value("repair-shop")),
    invoice: normalizeText(value("repair-invoice")),
    accident: document.getElementById("repair-accident").checked,
    mileage: value("repair-mileage"),
    editor: "",
  };
  const editorName = normalizeText(value("repair-editor-name"));
  const editorDept = value("repair-editor-dept");
  const missing = [[!repair.date, "実施日"], [!repair.description, "修理内容"], [!editorName, "入力した人の名前"]]
    .filter(([isMissing]) => isMissing).map(([, label]) => label);
  if (missing.length) {
    errorEl.textContent = `次の項目を入力してください：${missing.join("、")}`;
    errorEl.hidden = false;
    return;
  }
  if (repair.cost !== "" && Number(repair.cost) < 0) {
    errorEl.textContent = "費用は0以上の数字で入力してください。";
    errorEl.hidden = false;
    return;
  }
  if (repair.mileage !== "" && !(Number(repair.mileage) >= 0)) {
    errorEl.textContent = "走行距離は0以上の数字で入力してください。";
    errorEl.hidden = false;
    return;
  }
  const vehicleNow = getVehicles().find((v) => v.id === currentVehicleId);
  if (repair.mileage !== "" && !confirmMileageOrder(vehicleNow, repair.date, Number(repair.mileage), editingRepair)) return;
  if (!confirmEditorName(editorName)) return;
  setLastEditor(editorDept, editorName);
  repair.editor = `${editorName}（${editorDept}）`;

  let note;
  if (editingRepair) {
    const changes = REPAIR_FIELDS.filter(([key]) => String(editingRepair[key] ?? "") !== String(repair[key] ?? ""))
      .map(([key, label, format = (v) => v || "未入力"]) => `${label}を「${format(editingRepair[key])}」から「${format(repair[key])}」に変更`);
    if (!changes.length) {
      document.getElementById("repair-dialog").close();
      return;
    }
    note = `修理の記録を修正：${formatRepairLine(editingRepair)}\n${changes.join("\n")}`;
  } else {
    note = `修理を記録：${formatRepairLine(repair)}`;
  }
  saveRepair(currentVehicleId, repair, { date: todayString(), time: nowTimeString(), note, editor: repair.editor });
  afterRepairChange(editingRepair ? "修理の記録を修正しました。" : "修理を記録しました。");
});

function deleteRepairRecord(repair) {
  const ok = window.confirm(`次の修理の記録を削除します。よろしいですか？\n\n${formatRepairLine(repair)}\n\n（削除したことは変更履歴に残ります）`);
  if (!ok) return;
  const last = getLastEditor();
  const editor = last ? `${last.name}（${last.dept}）` : "不明";
  saveRepair(currentVehicleId, null, {
    date: todayString(),
    time: nowTimeString(),
    note: `修理の記録を削除：${formatRepairLine(repair)}`,
    editor,
  }, repair.id);
  renderVehicleDetail();
  showDetailTab("repairs");
  showToast("修理の記録を削除しました。");
}

// 自動車税・走行距離のタブ：項目の定義（RECORD_TYPES）から、一覧と入力画面を作る

function formatKm(value) {
  return value === "" || value == null ? "未入力" : `${Number(value).toLocaleString("ja-JP")} km`;
}

function slashDate(date) {
  return date ? date.replace(/-/g, "/") : "";
}

function taxYearOptions(current) {
  const fy = taxFiscalYear(todayString());
  const years = new Set([fy - 2, fy - 1, fy, fy + 1, ...(current ? [Number(current)] : [])]);
  return Array.from(years).sort((a, b) => b - a).map((y) => [String(y), `${y}年度（${y}年4月〜${y + 1}年3月）`]);
}

// 走行距離が前後の記録と食い違う（前の記録より少ない／後の記録より多い）ときは確認する
function confirmMileageOrder(vehicle, date, km, editing) {
  const others = mileageReadings(vehicle).filter((r) => r.record !== editing && r.record.id !== (editing && editing.id));
  const before = others.filter((r) => r.date <= date && r.km > km);
  const after = others.filter((r) => r.date > date && r.km < km);
  const odd = [...before, ...after][0];
  if (!odd) return true;
  return window.confirm(`走行距離が、${slashDate(odd.date)}の記録（${formatKm(odd.km)}）と食い違っています。\n日付や数字の入力ミスがないか確認してください。\n\nメーターの交換などで正しい場合は、このまま記録できます。記録しますか？`);
}

const RECORD_TYPES = {
  tax: {
    listKey: "taxPayments",
    idPrefix: "T",
    name: "自動車税の納付",
    note: "自動車税は、毎年4月1日の持ち主に1年分かかります（年度は4月〜翌年3月、納期限は通常5月末）。リース車は、リース会社が払っていることが多いです。",
    fields: [
      { key: "fiscalYear", label: "年度", type: "select", required: true, options: (r) => taxYearOptions(r && r.fiscalYear), initial: () => String(taxFiscalYear(todayString())), format: (v) => `${v}年度` },
      { key: "kind", label: "種類", type: "select", required: true, options: () => TAX_KINDS.map((k) => [k, k]), initial: () => TAX_KINDS[0] },
      { key: "amount", label: "税額（円）", type: "number", required: true, placeholder: "例：39500", format: formatYen },
      { key: "paidDate", label: "納付日", type: "date", required: true, initial: () => todayString(), format: slashDate },
      { key: "note", label: "メモ", type: "text", wide: true, placeholder: "例：口座振替／納税通知書の番号" },
    ],
    line: (r) => `${r.fiscalYear}年度 ${r.kind} ${formatYen(r.amount)}（納付日 ${slashDate(r.paidDate)}）`,
    sorted: (vehicle) => [...(vehicle.taxPayments || [])].sort((a, b) => Number(b.fiscalYear) - Number(a.fiscalYear) || b.paidDate.localeCompare(a.paidDate)),
    item: (r) => ({ head: `${r.fiscalYear}年度`, tags: [[r.kind, "is-category"]], value: formatYen(r.amount), desc: `納付日 ${slashDate(r.paidDate)}`, meta: [r.note] }),
    summary: (vehicle) => {
      const payments = vehicle.taxPayments || [];
      if (!payments.length) return ["納付の記録はまだありません", "記録を付けると、納期限を過ぎても今年度の記録がないときや、売却・廃車のあとも払っているときに知らせます。"];
      const fy = taxFiscalYear(todayString());
      const current = payments.filter((p) => Number(p.fiscalYear) === fy);
      const total = payments.reduce((sum, p) => sum + (Number(p.amount) || 0), 0);
      return [
        current.length ? `${fy}年度：納付済（${current.map((p) => formatYen(p.amount)).join("、")}）` : `${fy}年度：納付の記録なし`,
        `記録 ${payments.length}件　合計 ${formatYen(total)}`,
      ];
    },
    check: (record, vehicle, editing) => {
      const same = (vehicle.taxPayments || []).filter((p) => p.id !== (editing && editing.id) && p.fiscalYear === record.fiscalYear && p.kind === record.kind);
      if (same.length && !window.confirm(`${record.fiscalYear}年度の${record.kind}は、すでに記録があります（${same.map((p) => formatYen(p.amount)).join("、")}）。\n二重に払っていないか確認してください。\n\n追加で記録しますか？`)) return false;
      return true;
    },
    validate: (record) => (Number(record.amount) >= 0 ? "" : "税額は0以上の数字で入力してください。"),
  },
  mileage: {
    listKey: "mileageLogs",
    idPrefix: "M",
    name: "走行距離",
    note: "メーターの累計の走行距離を記録します。給油のときや月末など、決まったタイミングで記録すると、1か月あたりの走行距離が分かります。修理の記録に入れた走行距離も、ここに並びます。",
    fields: [
      { key: "date", label: "日付", type: "date", required: true, initial: () => todayString(), format: slashDate },
      { key: "km", label: "走行距離（km）", type: "number", required: true, placeholder: "例：85230", format: formatKm },
      { key: "note", label: "メモ", type: "text", wide: true, placeholder: "例：月末の記録／給油時" },
    ],
    line: (r) => `${slashDate(r.date)} ${formatKm(r.km)}`,
    // 修理の記録に入れた走行距離も並べる（こちらは修理のタブで直す）
    sorted: (vehicle) => [...mileageReadings(vehicle)].reverse().map((reading, i, list) => ({
      ...reading.record,
      _reading: reading,
      _diff: i + 1 < list.length ? reading.km - list[i + 1].km : null,
    })),
    item: (r) => ({
      head: slashDate(r._reading.date),
      tags: r._reading.source === "repair" ? [["修理の記録から", "is-muted"]] : [],
      value: formatKm(r._reading.km),
      desc: r._diff === null ? "最初の記録" : `前回から ${r._diff >= 0 ? "+" : ""}${r._diff.toLocaleString("ja-JP")} km`,
      meta: [r._reading.source === "repair" ? `修理：${r.description}` : r.note],
      readOnly: r._reading.source === "repair",
    }),
    summary: (vehicle) => {
      const latest = latestMileage(vehicle);
      if (!latest) return ["走行距離の記録はまだありません", "オイル交換などの時期や、車の替えどきの目安になります。"];
      const monthly = monthlyMileage(vehicle);
      return [
        `最新 ${formatKm(latest.km)}（${slashDate(latest.date)}）`,
        monthly !== null ? `1か月あたり 約${monthly.toLocaleString("ja-JP")} km（直近1年の記録から）` : "",
      ];
    },
    check: (record, vehicle, editing) => confirmMileageOrder(vehicle, record.date, Number(record.km), editing),
    validate: (record) => (Number(record.km) >= 0 ? "" : "走行距離は0以上の数字で入力してください。"),
  },
};

function renderRecords(typeName, vehicle) {
  const type = RECORD_TYPES[typeName];
  const [mainText, subText] = type.summary(vehicle);
  const summary = document.getElementById(`${typeName}-summary`);
  summary.innerHTML = "";
  const main = document.createElement("p");
  main.className = "repair-summary-main";
  main.textContent = mainText;
  summary.appendChild(main);
  if (subText) {
    const sub = document.createElement("p");
    sub.className = "record-summary-sub";
    sub.textContent = subText;
    summary.appendChild(sub);
  }
  document.querySelector(`[data-record-add="${typeName}"]`).hidden = isCancelled(vehicle);

  const list = document.getElementById(`${typeName}-list`);
  list.innerHTML = "";
  type.sorted(vehicle).forEach((record) => {
    const view = type.item(record);
    const li = document.createElement("li");
    li.className = "repair-item";
    const top = document.createElement("div");
    top.className = "repair-top";
    const head = document.createElement("span");
    head.className = "repair-date";
    head.textContent = view.head;
    top.appendChild(head);
    view.tags.forEach(([text, cls]) => {
      const tag = document.createElement("span");
      tag.className = `repair-tag ${cls}`;
      tag.textContent = text;
      top.appendChild(tag);
    });
    const value = document.createElement("span");
    value.className = "repair-cost";
    value.textContent = view.value;
    top.appendChild(value);
    li.appendChild(top);
    const desc = document.createElement("div");
    desc.className = "repair-desc";
    desc.textContent = view.desc;
    li.appendChild(desc);
    const metaText = [...view.meta, record.editor && `入力：${record.editor}`].filter(Boolean).join("　");
    if (metaText) {
      const meta = document.createElement("div");
      meta.className = "repair-meta";
      meta.textContent = metaText;
      li.appendChild(meta);
    }
    if (!isCancelled(vehicle) && !view.readOnly) {
      const actions = document.createElement("div");
      actions.className = "repair-actions";
      const edit = document.createElement("button");
      edit.type = "button";
      edit.className = "btn-link";
      edit.textContent = "修正";
      edit.addEventListener("click", () => openRecordDialog(typeName, stripView(record)));
      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "btn-link";
      remove.textContent = "削除";
      remove.addEventListener("click", () => deleteRecord(typeName, stripView(record)));
      actions.append(edit, remove);
      li.appendChild(actions);
    }
    list.appendChild(li);
  });
}

// 一覧の表示用に足した項目（_reading など）を外して、保存されている記録の形に戻す
function stripView(record) {
  return Object.fromEntries(Object.entries(record).filter(([key]) => !key.startsWith("_")));
}

let editingRecord = null;
let editingRecordType = null;

function openRecordDialog(typeName, record = null) {
  const type = RECORD_TYPES[typeName];
  editingRecord = record;
  editingRecordType = typeName;
  document.getElementById("record-title").textContent = record ? `${type.name}の記録を修正する` : `${type.name}を記録する`;
  document.getElementById("record-note").textContent = type.note;
  document.getElementById("record-submit").textContent = record ? "修正を保存する" : "記録する";
  const box = document.getElementById("record-fields");
  box.innerHTML = "";
  type.fields.forEach((field) => {
    const label = document.createElement("label");
    if (field.wide) label.className = "is-wide";
    const caption = document.createElement("span");
    caption.textContent = field.label;
    if (field.required) {
      const req = document.createElement("span");
      req.className = "req";
      req.textContent = "必須";
      caption.appendChild(req);
    }
    let input;
    if (field.type === "select") {
      input = document.createElement("select");
      field.options(record).forEach(([value, text]) => {
        const option = document.createElement("option");
        option.value = value;
        option.textContent = text;
        input.appendChild(option);
      });
    } else {
      input = document.createElement("input");
      input.type = field.type;
      if (field.type === "number") {
        input.min = "0";
        input.step = "1";
      }
      if (field.placeholder) input.placeholder = field.placeholder;
    }
    input.id = `record-field-${field.key}`;
    input.value = record ? record[field.key] ?? "" : field.initial ? field.initial() : "";
    label.append(caption, input);
    box.appendChild(label);
  });
  document.getElementById("record-editor-dept").innerHTML = document.getElementById("field-editor-dept").innerHTML;
  document.getElementById("record-editor-name").value = "";
  fillLastEditor("record-editor-dept", "record-editor-name");
  document.getElementById("record-error").hidden = true;
  document.getElementById("record-dialog").showModal();
}

document.querySelectorAll("[data-record-add]").forEach((button) => {
  button.addEventListener("click", () => openRecordDialog(button.dataset.recordAdd));
});
document.getElementById("record-close").addEventListener("click", () => {
  document.getElementById("record-dialog").close();
});

document.getElementById("record-submit").addEventListener("click", () => {
  const type = RECORD_TYPES[editingRecordType];
  const errorEl = document.getElementById("record-error");
  const showError = (text) => {
    errorEl.textContent = text;
    errorEl.hidden = false;
  };
  const record = { id: editingRecord ? editingRecord.id : newRecordId(type.idPrefix), editor: "" };
  type.fields.forEach((field) => {
    const raw = document.getElementById(`record-field-${field.key}`).value;
    record[field.key] = field.type === "text" ? normalizeText(raw) : raw;
  });
  const editorName = normalizeText(document.getElementById("record-editor-name").value);
  const editorDept = document.getElementById("record-editor-dept").value;
  const missing = [...type.fields.filter((f) => f.required && record[f.key] === "").map((f) => f.label), ...(editorName ? [] : ["入力した人の名前"])];
  if (missing.length) {
    showError(`次の項目を入力してください：${missing.join("、")}`);
    return;
  }
  const problem = type.validate(record);
  if (problem) {
    showError(problem);
    return;
  }
  const vehicle = getVehicles().find((v) => v.id === currentVehicleId);
  if (!type.check(record, vehicle, editingRecord)) return;
  if (!confirmEditorName(editorName)) return;
  setLastEditor(editorDept, editorName);
  record.editor = `${editorName}（${editorDept}）`;

  let note;
  if (editingRecord) {
    const changes = type.fields
      .filter((f) => String(editingRecord[f.key] ?? "") !== String(record[f.key] ?? ""))
      .map((f) => {
        const format = f.format || ((v) => v || "未入力");
        return `${f.label}を「${format(editingRecord[f.key] ?? "")}」から「${format(record[f.key])}」に変更`;
      });
    if (!changes.length) {
      document.getElementById("record-dialog").close();
      return;
    }
    note = `${type.name}の記録を修正：${type.line(editingRecord)}\n${changes.join("\n")}`;
  } else {
    note = `${type.name}を記録：${type.line(record)}`;
  }
  saveVehicleRecord(currentVehicleId, type.listKey, record, { date: todayString(), time: nowTimeString(), note, editor: record.editor });
  document.getElementById("record-dialog").close();
  const tab = editingRecordType;
  renderVehicleDetail();
  showDetailTab(tab);
  showToast(editingRecord ? `${type.name}の記録を修正しました。` : `${type.name}を記録しました。`);
});

function deleteRecord(typeName, record) {
  const type = RECORD_TYPES[typeName];
  const ok = window.confirm(`次の${type.name}の記録を削除します。よろしいですか？\n\n${type.line(record)}\n\n（削除したことは変更履歴に残ります）`);
  if (!ok) return;
  const last = getLastEditor();
  const editor = last ? `${last.name}（${last.dept}）` : "不明";
  saveVehicleRecord(currentVehicleId, type.listKey, null, {
    date: todayString(),
    time: nowTimeString(),
    note: `${type.name}の記録を削除：${type.line(record)}`,
    editor,
  }, record.id);
  renderVehicleDetail();
  showDetailTab(typeName);
  showToast(`${type.name}の記録を削除しました。`);
}

// 年間の費用タブ：今年度と、その前の2年度
function costYears() {
  const fy = taxFiscalYear(todayString());
  return [fy, fy - 1, fy - 2];
}

const COST_ROWS = [["自動車税", "tax"], ["保険料", "insurance"], ["修理費", "repair"], ["定期点検費", "inspection"]];

function renderVehicleCost(vehicle) {
  const years = costYears();
  const costs = years.map((fy) => vehicleAnnualCost(vehicle, fy));
  const summary = document.getElementById("cost-summary");
  summary.innerHTML = "";
  const main = document.createElement("p");
  main.className = "repair-summary-main";
  main.textContent = `${years[0]}年度の車両費：${formatYen(costs[0].total)}　（${years[1]}年度：${formatYen(costs[1].total)}）`;
  summary.appendChild(main);
  const box = document.getElementById("cost-table");
  box.innerHTML = "";
  box.appendChild(reportTable(
    ["", ...years.map((fy) => `${fy}年度`)],
    COST_ROWS.map(([label, key]) => [label, ...costs.map((c) => c[key])]),
    ["合計", ...costs.map((c) => c.total)]
  ));
}

// 報告画面：1台ごとの年間の車両費（費用の多い順）
function costRanking(fy) {
  return getVehicles()
    .filter((v) => !isCancelled(v))
    .map((vehicle) => ({ vehicle, cost: vehicleAnnualCost(vehicle, fy) }))
    .filter(({ vehicle, cost }) => cost.total > 0 || !isRetired(vehicle))
    .sort((a, b) => b.cost.total - a.cost.total || a.vehicle.id.localeCompare(b.vehicle.id, "ja", { numeric: true }));
}

function renderCostPanel() {
  const select = document.getElementById("cost-year");
  const current = select.value;
  select.innerHTML = "";
  costYears().forEach((fy) => {
    const option = document.createElement("option");
    option.value = String(fy);
    option.textContent = `${fy}年度（${fy}年4月〜${fy + 1}年3月）`;
    select.appendChild(option);
  });
  if (costYears().map(String).includes(current)) select.value = current;
  const fy = Number(select.value);
  const rows = costRanking(fy);
  const body = document.getElementById("cost-body");
  body.innerHTML = "";
  if (!rows.length) {
    const empty = document.createElement("p");
    empty.className = "item-empty";
    empty.textContent = "車両がまだ登録されていません。";
    body.appendChild(empty);
    return;
  }
  const total = (key) => rows.reduce((t, r) => t + r.cost[key], 0);
  const table = reportTable(
    ["車両ID", "車種", "ナンバー", "稼働状態", "車の年数", "自動車税", "保険料", "修理費", "定期点検費", "合計（円）"],
    rows.map(({ vehicle, cost }) => [vehicle.id, vehicle.model, vehicle.plate, vehicle.status, vehicleAge(vehicle.firstRegistration) || "—", cost.tax, cost.insurance, cost.repair, cost.inspection, cost.total]),
    ["合計", `${rows.length}台`, "", "", "", total("tax"), total("insurance"), total("repair"), total("inspection"), total("total")]
  );
  // 売却済・廃車なのに費用がかかっている車は、薄くせずに目立たせたいので行に印を付ける
  table.querySelectorAll("tbody tr").forEach((tr, i) => {
    const row = rows[i];
    if (row && isRetired(row.vehicle)) tr.classList.add("is-retired");
    if (row) {
      tr.style.cursor = "pointer";
      tr.addEventListener("click", () => openVehicleDetail(row.vehicle.id));
    }
  });
  body.appendChild(table);
}

document.getElementById("cost-year").addEventListener("change", renderCostPanel);
document.getElementById("cost-csv").addEventListener("click", () => {
  const fy = Number(document.getElementById("cost-year").value);
  const rows = costRanking(fy);
  const csv = [
    ["年度", `${fy}年度（${fy}年4月〜${fy + 1}年3月）`],
    ["作成日", todayString().replace(/-/g, "/")],
    ["注記", "保険料は、その年度に契約期間がかかっていれば、今の契約の年額で数えています"],
    [],
    ["車両ID", "これまでの管理番号", "車種", "ナンバー", "使用部署", "稼働状態", "車の年数（年）", "自動車税（円）", "保険料（円）", "修理費（円）", "定期点検費（円）", "合計（円）"],
    ...rows.map(({ vehicle, cost }) => [vehicle.id, vehicle.legacyNumber || "", vehicle.model, vehicle.plate, vehicle.dept, vehicle.status, vehicleAgeYears(vehicle.firstRegistration) ?? "", cost.tax, cost.insurance, cost.repair, cost.inspection, cost.total]),
  ];
  downloadText(`車両カルテ_年間の車両費_${fy}年度.csv`, toCsv(csv));
  showToast(`${rows.length}台分の年間の車両費を書き出しました。`);
});

function renderHistory(history) {
  document.getElementById("history-count").textContent = `全${history.length}件`;
  const list = document.getElementById("history-list");
  list.innerHTML = "";

  if (!history.length) {
    const li = document.createElement("li");
    li.className = "item-empty";
    li.textContent = "変更履歴はまだありません";
    list.appendChild(li);
    return;
  }

  history.forEach((entry) => {
    const li = document.createElement("li");
    li.className = "history-item";

    const meta = document.createElement("div");
    meta.className = "meta";
    const when = document.createElement("span");
    when.textContent = entry.time ? `${entry.date} ${entry.time}` : entry.date;
    const who = document.createElement("span");
    who.textContent = `入力：${entry.editor || "不明"}`;
    meta.appendChild(when);
    meta.appendChild(who);

    const note = document.createElement("div");
    note.className = "note";
    note.textContent = entry.note;

    li.appendChild(meta);
    li.appendChild(note);
    list.appendChild(li);
  });
}

function openVehicleDetail(id) {
  currentVehicleId = id;
  renderVehicleDetail();
  showView("detail");
}

document.querySelectorAll(".tab-button").forEach((button) => {
  button.addEventListener("click", () => showDetailTab(button.dataset.tab));
});

// 保険会社の絞り込み：登録画面の選択肢と、登録済みの車の保険会社を合わせて並べる
const NO_INSURER = "__none__";
function populateInsurerFilter() {
  const select = document.getElementById("filter-insurer");
  const current = select.value;
  const fromForm = Array.from(document.querySelectorAll("#field-insurance-company option")).map((o) => o.value);
  const fromData = getVehicles().map((v) => v.insurance && v.insurance.active ? v.insurance.company : "").filter(Boolean);
  const companies = Array.from(new Set([...fromForm, ...fromData]));
  select.innerHTML = "";
  [["", "保険会社：すべて"], ...companies.map((c) => [c, c]), [NO_INSURER, "保険契約なし"]].forEach(([value, label]) => {
    const option = document.createElement("option");
    option.value = value;
    option.textContent = label;
    select.appendChild(option);
  });
  select.value = [...companies, NO_INSURER].includes(current) ? current : "";
}

// 年間の保険料（月払いは12倍して年額に換算）。保険がない・未入力なら null
function annualPremium(v) {
  const ins = v.insurance || {};
  if (!ins.active || ins.premium === "" || ins.premium == null) return null;
  return Number(ins.premium) * (ins.premiumCycle === "月払い" ? 12 : 1);
}

function populateUsageFilter() {
  const select = document.getElementById("filter-usage");
  const current = select.value;
  select.innerHTML = "";

  const allOption = document.createElement("option");
  allOption.value = "";
  allOption.textContent = "用途：すべて";
  select.appendChild(allOption);

  const usages = Array.from(new Set(getVehicles().map((v) => v.usage).filter(Boolean))).sort();
  usages.forEach((usage) => {
    const option = document.createElement("option");
    option.value = usage;
    option.textContent = usage;
    select.appendChild(option);
  });

  if (usages.includes(current)) select.value = current;
}

function createCell(text, className) {
  const td = document.createElement("td");
  td.className = className;
  td.textContent = text || "";
  return td;
}

// 一覧の並べ替え。日付や管理番号が空の車両（売却済・廃車の車検も）は後ろに回す
function sortVehicles(vehicles, order) {
  const byText = (a, b) => a.localeCompare(b, "ja", { numeric: true });
  const lastIfEmpty = (get, compare) => (a, b) => {
    const x = get(a);
    const y = get(b);
    if (!x || !y) return (x ? 0 : 1) - (y ? 0 : 1) || byText(a.id, b.id);
    return compare(x, y) || byText(a.id, b.id);
  };
  const active = (v) => !isRetired(v);
  const sorters = {
    id: (a, b) => byText(a.id, b.id),
    shaken: lastIfEmpty((v) => (active(v) ? v.shakenExpiresAt : ""), byText),
    insurance: lastIfEmpty(
      (v) => (active(v) && v.insurance && v.insurance.active && v.insurance.period ? v.insurance.period.end : ""),
      byText
    ),
    legacy: lastIfEmpty((v) => v.legacyNumber || "", byText),
    dept: (a, b) => byText(a.dept || "", b.dept || "") || byText(a.id, b.id),
  };
  vehicles.sort(sorters[order] || sorters.id);
}

// 一覧の車検満了日：期限が近い・切れているときは日数の印を付ける
function createShakenCell(vehicle) {
  const td = document.createElement("td");
  td.className = "col-shaken";
  if (isRetired(vehicle) || !vehicle.shakenExpiresAt) {
    td.textContent = isRetired(vehicle) ? "―" : "未入力";
    return td;
  }
  const date = document.createElement("span");
  date.textContent = vehicle.shakenExpiresAt.replace(/-/g, "/");
  td.appendChild(date);
  const days = daysUntil(vehicle.shakenExpiresAt);
  if (days <= getSettings().expiryAlertDays && !isCancelled(vehicle)) {
    const badge = document.createElement("span");
    badge.className = days < 0 ? "item-badge is-overdue" : "item-badge";
    badge.textContent = expiryBadgeText(days);
    td.appendChild(badge);
  }
  return td;
}

// 車両一覧の今の絞り込み・並び順で、表示する車両を返す（一覧の表示とCSVの書き出しで共通）
function filterListVehicles() {
  const dept = document.getElementById("filter-dept").value;
  const usage = document.getElementById("filter-usage").value;
  const insurer = document.getElementById("filter-insurer").value;
  const status = document.getElementById("filter-status").value;
  const ownership = document.getElementById("filter-ownership").value;
  const attention = document.getElementById("filter-attention").value;
  const keyword = normalizeForSearch(document.getElementById("filter-keyword").value);

  const allVehicles = getVehicles();
  const showCancelled = status === "登録取消";
  const listed = allVehicles.filter((v) => isCancelled(v) === showCancelled);
  const vehicles = listed.filter((v) => {
    if (dept && v.dept !== dept) return false;
    if (usage && v.usage !== usage) return false;
    if (insurer === NO_INSURER && v.insurance && v.insurance.active) return false;
    if (insurer && insurer !== NO_INSURER && !(v.insurance && v.insurance.active && v.insurance.company === insurer)) return false;
    if (status && !showCancelled && v.status !== status) return false;
    if (ownership && v.ownership !== ownership) return false;
    if (attention === "issue" && !getVehicleIssues(v, allVehicles).length) return false;
    if (attention === "expiry" && !getVehicleExpiries(v).length) return false;
    if (keyword) {
      const haystack = normalizeForSearch(`${v.id} ${(v.formerIds || []).join(" ")} ${v.legacyNumber || ""} ${v.model} ${v.plate}`);
      // ナンバーの4桁（「2187」「123」）でも見つかるよう、ハイフンを除いた形と4桁の一連番号でも比べる
      const digits = plateNumberDigits(v.plate);
      const plainKeyword = keyword.replace(/-/g, "");
      const found = haystack.includes(keyword)
        || haystack.replace(/-/g, "").includes(plainKeyword)
        || (/^\d+$/.test(plainKeyword) && digits.includes(plainKeyword));
      if (!found) return false;
    }
    return true;
  });
  sortVehicles(vehicles, document.getElementById("sort-order").value);
  return { allVehicles, listed, vehicles, showCancelled };
}

function renderVehicleList() {
  populateUsageFilter();
  populateInsurerFilter();
  const { allVehicles, listed, vehicles, showCancelled } = filterListVehicles();

  const tbody = document.getElementById("vehicle-table-body");
  tbody.innerHTML = "";

  vehicles.forEach((v) => {
    const tr = document.createElement("tr");
    const idTd = createCell(v.id, "col-id");
    if (v.legacyNumber) {
      const legacy = document.createElement("span");
      legacy.className = "legacy-number";
      legacy.textContent = v.legacyNumber;
      idTd.appendChild(legacy);
    }
    tr.appendChild(idTd);
    tr.appendChild(createCell(v.model, "col-model"));
    tr.appendChild(createCell(v.plate, "col-plate"));
    tr.appendChild(createCell(v.dept, "col-dept"));
    tr.appendChild(createCell(v.usage, "col-usage"));
    tr.appendChild(createShakenCell(v));

    const statusText = isCancelled(v) ? "登録取消" : v.status || "";
    const statusTd = document.createElement("td");
    statusTd.className = "col-status";
    const pill = document.createElement("span");
    pill.className = `status-pill ${statusPillClass(statusText)}`;
    pill.textContent = statusText;
    statusTd.appendChild(pill);
    tr.appendChild(statusTd);

    const flagTd = document.createElement("td");
    flagTd.className = "flag-cell col-flag";
    const issues = getVehicleIssues(v, allVehicles);
    if (issues.length) {
      const flag = document.createElement("span");
      flag.className = "issue-flag";
      flag.textContent = "⚠ 要確認";
      flag.title = issues.map((issue) => issue.title).join("\n");
      flagTd.appendChild(flag);
    }
    tr.appendChild(flagTd);

    tr.addEventListener("click", () => openVehicleDetail(v.id));
    tbody.appendChild(tr);
  });

  document.getElementById("list-result-count").textContent = showCancelled
    ? `登録を取り消した車両　${vehicles.length}件を表示`
    : `全${listed.length}件中　${vehicles.length}件を表示`;
  renderPremiumSummary(vehicles);
}

// 保険会社で絞り込んだとき：表示中の車の年間保険料の合計（請求書との突き合わせ用）
function renderPremiumSummary(vehicles) {
  const box = document.getElementById("list-premium-summary");
  const insurer = document.getElementById("filter-insurer").value;
  if (!insurer || insurer === NO_INSURER || !vehicles.length) {
    box.hidden = true;
    return;
  }
  const amounts = vehicles.map(annualPremium);
  const total = amounts.reduce((sum, a) => sum + (a || 0), 0);
  const missing = amounts.filter((a) => a === null).length;
  const retired = vehicles.filter((v) => isRetired(v)).length;
  box.innerHTML = "";
  box.hidden = false;
  const main = document.createElement("span");
  const bold = (text) => { const b = document.createElement("b"); b.textContent = text; return b; };
  main.append(`${insurer}：`, bold(`${vehicles.length}台`), "、年間の保険料の合計（月払いは年額に換算）", bold(formatYen(total)));
  box.appendChild(main);
  const notes = [];
  if (missing) notes.push([`保険料が未入力の車が${missing}台あります（合計に入っていません）`, false]);
  if (retired) notes.push([`このうち${retired}台は売却済・廃車です。保険が解約されているか確認してください`, true]);
  notes.forEach(([text, warn]) => {
    box.appendChild(document.createElement("br"));
    const span = document.createElement("span");
    if (warn) span.className = "is-warn";
    span.textContent = text;
    box.appendChild(span);
  });
}

["filter-dept", "filter-usage", "filter-insurer", "filter-status", "filter-ownership", "filter-attention", "sort-order"].forEach((id) => {
  document.getElementById(id).addEventListener("change", renderVehicleList);
});
document.getElementById("filter-keyword").addEventListener("input", renderVehicleList);

document.querySelectorAll("[data-view]").forEach((el) => {
  el.addEventListener("click", async () => {
    if (!(await confirmLeaveForm())) return;
    const target = el.dataset.view;

    if (target === "form") {
      enterFormMode(el.dataset.mode || "new");
      showView("form");
      offerDraftRestore();
      return;
    }

    if (target === "list") {
      renderVehicleList();
    }

    if (target === "report") {
      renderReportView();
      renderCostPanel();
    }

    if (target === "settings") {
      renderSettingsView();
    }

    if (target === "dashboard") {
      renderDashboard();
    }

    showView(target);
  });
});

// ダッシュボード

// 今日から期限日までの日数（過ぎていればマイナス）
function daysUntil(dateString) {
  const [y, m, d] = dateString.split("-").map(Number);
  const target = new Date(y, m - 1, d);
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((target - today) / (24 * 60 * 60 * 1000));
}

function expiryBadgeText(days) {
  if (days < 0) return `${-days}日超過`;
  if (days === 0) return "今日まで";
  return `あと${days}日`;
}

// 1台の車両の、期限切れ・30日以内の期限を返す（売却済・廃車・登録取消は対象外）
function getVehicleExpiries(vehicle) {
  if (isRetired(vehicle) || isCancelled(vehicle)) return [];
  const insurance = vehicle.insurance || {};
  return [
    ["車検満了日", vehicle.shakenExpiresAt, "車検を受けたら、新しい満了日に更新してください。"],
    ["保険の契約終了日", insurance.active && insurance.period ? insurance.period.end : "", "保険を更新したら、新しい契約期間を入力してください。"],
    ["自賠責保険の期限", vehicle.jibaisekiExpiresAt, "自賠責保険を更新したら、新しい期限を入力してください。"],
  ]
    .filter(([, date]) => date)
    .map(([label, date, renewText]) => ({ label, days: daysUntil(date), renewText }))
    .filter(({ days }) => days <= getSettings().expiryAlertDays)
    .concat(inspectionExpiry(vehicle));
}

// 定期点検：期限が近い・過ぎている、または点検の記録がまだない
function inspectionExpiry(vehicle) {
  const next = nextInspection(vehicle);
  if (!next) return [];
  const renewText = "点検を受けたら、「整備・修理」に修理箇所「定期点検」として記録してください。";
  if (!next.last) return [{ label: "定期点検", days: null, renewText, noRecord: true }];
  const days = daysUntil(next.due);
  return days <= getSettings().inspectionAlertDays ? [{ label: `定期点検（${next.months}か月）の時期`, days, renewText, due: next.due }] : [];
}

// 期限日が30日以内か過ぎている車両を、期限の近い順に返す（売却済・廃車・登録取消は除く）
function getExpiringVehicles(vehicles, getDate) {
  const alertDays = getSettings().expiryAlertDays;
  return vehicles
    .filter((v) => !isRetired(v) && !isCancelled(v))
    .map((v) => ({ vehicle: v, date: getDate(v) }))
    .filter((item) => item.date)
    .map((item) => ({ ...item, days: daysUntil(item.date) }))
    .filter((item) => item.days <= alertDays)
    .sort((a, b) => a.days - b.days);
}

// 定期点検：間隔を決めている車があるときだけ表示する。記録がない車は「記録なし」として先頭に
function renderInspectionPanel(vehicles) {
  const managed = vehicles.filter((v) => !isRetired(v) && !isCancelled(v) && nextInspection(v));
  document.getElementById("inspection-panel").hidden = managed.length === 0;
  const items = managed
    .map((vehicle) => ({ vehicle, item: inspectionExpiry(vehicle)[0] }))
    .filter(({ item }) => item)
    .sort((a, b) => (a.item.noRecord ? -Infinity : a.item.days) - (b.item.noRecord ? -Infinity : b.item.days));
  const list = document.getElementById("inspection-list");
  list.innerHTML = "";
  document.getElementById("inspection-count").textContent = `${items.length}件`;
  if (!items.length) {
    renderEmptyRow(list);
    return;
  }
  items.forEach(({ vehicle, item }) => {
    const next = nextInspection(vehicle);
    const li = document.createElement("li");
    const row = document.createElement("button");
    row.type = "button";
    row.className = "item-row";
    const main = document.createElement("div");
    main.className = "item-main";
    const id = document.createElement("div");
    id.className = "id";
    id.textContent = vehicle.id;
    const name = document.createElement("div");
    name.className = "name";
    name.textContent = vehicle.model || "（車種未入力）";
    const sub = document.createElement("div");
    sub.className = "sub";
    sub.textContent = `${[vehicle.dept, vehicle.usage].filter(Boolean).join(" ／ ")}　${next.months}か月ごと　` +
      (next.last ? `前回：${formatDate(next.last)}　次回：${formatDate(next.due)}` : "点検の記録がまだありません");
    main.append(id, name, sub);
    const badge = document.createElement("span");
    badge.className = item.noRecord || item.days < 0 ? "item-badge is-overdue" : "item-badge";
    badge.textContent = item.noRecord ? "記録なし" : expiryBadgeText(item.days);
    row.append(main, badge);
    row.addEventListener("click", () => openVehicleDetail(vehicle.id));
    li.appendChild(row);
    list.appendChild(li);
  });
}

function renderEmptyRow(list) {
  const li = document.createElement("li");
  li.className = "item-empty";
  li.textContent = "該当する車両はありません";
  list.appendChild(li);
}

function renderExpiryList(listId, countId, items, dateLabel) {
  const list = document.getElementById(listId);
  list.innerHTML = "";
  document.getElementById(countId).textContent = `${items.length}件`;
  if (!items.length) {
    renderEmptyRow(list);
    return;
  }

  items.forEach(({ vehicle, date, days, label }) => {
    const li = document.createElement("li");
    const row = document.createElement("button");
    row.type = "button";
    row.className = "item-row";

    const main = document.createElement("div");
    main.className = "item-main";
    const id = document.createElement("div");
    id.className = "id";
    id.textContent = vehicle.id;
    const name = document.createElement("div");
    name.className = "name";
    name.textContent = vehicle.model || "（車種未入力）";
    const sub = document.createElement("div");
    sub.className = "sub";
    sub.textContent = `${[vehicle.dept, vehicle.usage].filter(Boolean).join(" ／ ")}　${label || dateLabel}：${formatDate(date)}`;
    main.appendChild(id);
    main.appendChild(name);
    main.appendChild(sub);

    const badge = document.createElement("span");
    badge.className = days < 0 ? "item-badge is-overdue" : "item-badge";
    badge.textContent = expiryBadgeText(days);

    row.appendChild(main);
    row.appendChild(badge);
    row.addEventListener("click", () => openVehicleDetail(vehicle.id));
    li.appendChild(row);
    list.appendChild(li);
  });
}

function renderIssueList(flagged) {
  const list = document.getElementById("issues-list");
  list.innerHTML = "";
  document.getElementById("issues-count").textContent = `${flagged.length}件`;
  if (!flagged.length) {
    renderEmptyRow(list);
    return;
  }

  flagged.forEach(({ vehicle, issues }) => {
    const li = document.createElement("li");
    const row = document.createElement("button");
    row.type = "button";
    row.className = "item-row";

    const icon = document.createElement("span");
    icon.className = "alert-icon";
    icon.textContent = "!";

    const text = document.createElement("div");
    text.className = "alert-text";
    const name = document.createElement("div");
    name.className = "name";
    name.textContent = `${vehicle.id}　${vehicle.model || "（車種未入力）"}${vehicle.dept ? `（${vehicle.dept}）` : ""}`;
    text.appendChild(name);
    issues.forEach((issue) => {
      const desc = document.createElement("div");
      desc.className = "desc";
      desc.textContent = `${issue.detail}${issue.title}。`;
      text.appendChild(desc);
    });

    row.appendChild(icon);
    row.appendChild(text);
    row.addEventListener("click", () => openVehicleDetail(vehicle.id));
    li.appendChild(row);
    list.appendChild(li);
  });
}

// 編集の下書きの車両が、統合でIDが変わっていても見つけられるようにする
function findVehicleForDraft(vehicleId, vehicles) {
  return vehicles.find((v) => v.id === vehicleId || (v.formerIds || []).includes(vehicleId));
}

function renderDrafts(vehicles) {
  const notice = document.getElementById("draft-notice");
  const list = document.getElementById("draft-list");
  list.innerHTML = "";

  const entries = Object.entries(getDrafts()).filter(([key, draft]) => {
    if (draft.mode !== "edit") return true;
    if (findVehicleForDraft(draft.vehicleId, vehicles)) return true;
    deleteDraft(key); // 車両が見つからない下書きは片付ける
    return false;
  });
  notice.hidden = entries.length === 0;

  entries.forEach(([key, draft]) => {
    const li = document.createElement("li");
    li.className = "draft-item";

    const text = document.createElement("div");
    const name = document.createElement("div");
    name.className = "draft-name";
    name.textContent = draft.mode === "edit"
      ? `${draft.vehicleId}　${draft.model || "（車種未入力）"} の編集`
      : `新規登録　${draft.model || "（車種未入力）"}`;
    const when = document.createElement("div");
    when.className = "draft-when";
    when.textContent = `${draft.savedAt} に保存`;
    text.appendChild(name);
    text.appendChild(when);

    const actions = document.createElement("div");
    actions.className = "draft-actions";
    const discard = document.createElement("button");
    discard.type = "button";
    discard.className = "btn-link";
    discard.textContent = "破棄";
    discard.addEventListener("click", () => {
      if (!window.confirm("この下書きを破棄します。よろしいですか？")) return;
      deleteDraft(key);
      renderDashboard();
    });
    const resume = document.createElement("button");
    resume.type = "button";
    resume.className = "btn btn-primary btn-small";
    resume.textContent = "続きを入力";
    resume.addEventListener("click", () => {
      if (draft.mode === "edit") {
        currentVehicleId = findVehicleForDraft(draft.vehicleId, getVehicles()).id;
      }
      enterFormMode(draft.mode);
      showView("form");
      restoreDraft(draft);
      // 車両IDが変わっていた場合は、新しいIDの下書きとして保存し直す
      if (key !== formDraftKey) deleteDraft(key);
      autosaveDraft();
    });
    actions.appendChild(discard);
    actions.appendChild(resume);

    li.appendChild(text);
    li.appendChild(actions);
    list.appendChild(li);
  });
}

function renderDashboard() {
  const vehicles = getVehicles();
  renderDrafts(vehicles);
  const hasVehicles = vehicles.some((v) => !isCancelled(v));
  document.getElementById("getting-started").hidden = hasVehicles;
  // 使う場面の説明：まだ車両がないときは一番上に開いて置く。
  // 車両を登録したあとは、毎日見る人の邪魔にならないよう、閉じて一番下に移す（読みたいときだけ開ける）
  const about = document.getElementById("about-app");
  const wasAtTop = !about.classList.contains("is-bottom");
  if (!hasVehicles) {
    document.getElementById("getting-started").before(about);
    about.classList.remove("is-bottom");
    about.open = true;
  } else if (wasAtTop) {
    document.querySelector("#view-dashboard .settings-link").before(about);
    about.classList.add("is-bottom");
    about.open = false;
  }
  // 設定で「表示しない」にした人には、車両があるときは出さない
  about.hidden = hasVehicles && !getSettings().showAbout;
  document.getElementById("start-sample").hidden = typeof addSampleVehicles !== "function";
  const owned = vehicles.filter((v) => !isRetired(v) && !isCancelled(v));

  // 任意保険と自賠責保険を、1つのリストにまとめる（どちらの期限かは行に書く）
  const insuranceItems = [
    ...getExpiringVehicles(vehicles, (v) => (v.insurance && v.insurance.active && v.insurance.period ? v.insurance.period.end : ""))
      .map((item) => ({ ...item, label: "保険終了日" })),
    ...getExpiringVehicles(vehicles, (v) => v.jibaisekiExpiresAt).map((item) => ({ ...item, label: "自賠責の期限" })),
  ].sort((a, b) => a.days - b.days);
  const shakenItems = getExpiringVehicles(vehicles, (v) => v.shakenExpiresAt);
  const flagged = vehicles
    .map((v) => ({ vehicle: v, issues: getVehicleIssues(v, vehicles) }))
    .filter((item) => item.issues.length);

  document.getElementById("sum-owned").textContent = owned.length;
  document.getElementById("sum-active").textContent = owned.filter((v) => v.status === "稼働中").length;
  document.getElementById("sum-paused").textContent = owned.filter((v) => v.status === "休止中").length;
  document.getElementById("sum-insurance").textContent = insuranceItems.length;
  document.getElementById("sum-shaken").textContent = shakenItems.length;
  document.getElementById("sum-issues").textContent = flagged.length;
  const hint = `${getSettings().expiryAlertDays}日以内または期限切れ`;
  document.getElementById("hint-insurance").textContent = hint;
  document.getElementById("hint-shaken").textContent = hint;

  // 期限・要確認が0件のときは注意の色を使わず、要確認のアイコンはチェックにする
  [["sum-insurance", insuranceItems], ["sum-shaken", shakenItems], ["sum-issues", flagged]].forEach(([id, items]) => {
    document.getElementById(id).closest(".summary-item").classList.toggle("is-zero", items.length === 0);
  });
  document.getElementById("sum-issues-icon").setAttribute("href", flagged.length ? "#i-alert" : "#i-check");

  renderExpiryList("insurance-list", "insurance-count", insuranceItems, "保険終了日");
  renderExpiryList("shaken-list", "shaken-count", shakenItems, "車検満了日");
  renderInspectionPanel(vehicles);
  renderIssueList(flagged);
}

// 1日1回の要確認アラート（その日に初めて開いたときだけ表示）

function showDailyIssueAlert() {
  const today = todayString();
  if (getLastIssueAlertDate() === today) return;

  const allVehicles = getVehicles();
  const flagged = allVehicles.filter((v) => getVehicleIssues(v, allVehicles).length);
  if (!flagged.length) return;

  const dialog = document.getElementById("issue-alert");
  const list = document.getElementById("issue-alert-list");
  list.innerHTML = "";

  flagged.forEach((v) => {
    const li = document.createElement("li");
    const button = document.createElement("button");
    button.type = "button";
    button.className = "issue-alert-item";

    const name = document.createElement("span");
    name.className = "issue-alert-name";
    name.textContent = `${v.id}　${v.model || "（車種未入力）"}　${v.plate || ""}`;
    const titles = document.createElement("span");
    titles.className = "issue-alert-titles";
    titles.textContent = getVehicleIssues(v, allVehicles).map((issue) => issue.title).join(" ／ ");

    button.appendChild(name);
    button.appendChild(titles);
    button.addEventListener("click", () => {
      dialog.close();
      openVehicleDetail(v.id);
    });
    li.appendChild(button);
    list.appendChild(li);
  });

  setLastIssueAlertDate(today);
  dialog.showModal();
}

document.getElementById("issue-alert-close").addEventListener("click", () => {
  document.getElementById("issue-alert").close();
});

// 選択肢つきの確認ダイアログ。選んだ value を返す（Escキーで閉じたときは null）
function askChoice({ title, message, choices }) {
  const dialog = document.getElementById("choice-dialog");
  document.getElementById("choice-title").textContent = title;
  document.getElementById("choice-message").textContent = message;
  const actions = document.getElementById("choice-actions");
  actions.innerHTML = "";

  return new Promise((resolve) => {
    choices.forEach(({ value, label, kind }) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = `btn btn-${kind || "secondary"}`;
      button.textContent = label;
      button.addEventListener("click", () => {
        dialog.close();
        resolve(value);
      });
      actions.appendChild(button);
    });
    dialog.addEventListener("cancel", () => resolve(null), { once: true });
    dialog.showModal();
  });
}

// 重複登録の統合

let mergePair = null;

function registeredDate(vehicle) {
  const history = vehicle.history || [];
  return history.length ? history[history.length - 1].date : "";
}

function openMergeDialog(idA, idB) {
  const vehicles = getVehicles();
  const a = vehicles.find((v) => v.id === idA);
  const b = vehicles.find((v) => v.id === idB);
  if (!a || !b) return;
  mergePair = [a, b];

  // 初期値は先に登録されていたほうを残す
  const defaultKeepId = (registeredDate(b) || "9999") < (registeredDate(a) || "9999") ? b.id : a.id;

  const options = document.getElementById("merge-options");
  options.innerHTML = "";
  mergePair.forEach((v) => {
    const label = document.createElement("label");
    label.className = "merge-option";
    const radio = document.createElement("input");
    radio.type = "radio";
    radio.name = "merge-keep";
    radio.value = v.id;
    radio.checked = v.id === defaultKeepId;
    const text = document.createElement("span");
    const title = document.createElement("strong");
    title.textContent = `${v.id} を残す`;
    const sub = document.createElement("span");
    sub.className = "merge-option-sub";
    sub.textContent = `${v.dept}　${v.model || "（車種未入力）"}　${v.plate}　登録日：${registeredDate(v) || "不明"}`;
    text.appendChild(title);
    text.appendChild(sub);
    label.appendChild(radio);
    label.appendChild(text);
    options.appendChild(label);
  });

  // 内容が違う項目を一覧にする
  const diffs = vehicleFieldDefinitions(a).filter(([, get, format]) =>
    showFieldValue(get(a) || "", format) !== showFieldValue(get(b) || "", format)
  );
  const diffBox = document.getElementById("merge-diffs");
  diffBox.innerHTML = "";
  const caption = document.createElement("p");
  caption.className = "merge-caption";
  caption.textContent = diffs.length
    ? "内容が異なる項目（まとめた後は「残す車両」の内容になります。必要ならまとめた後に編集してください）"
    : "2台の登録内容は、車両ID以外すべて同じです。";
  diffBox.appendChild(caption);
  if (diffs.length) {
    const table = document.createElement("table");
    table.className = "merge-table";
    const head = document.createElement("tr");
    ["項目", a.id, b.id].forEach((text) => {
      const th = document.createElement("th");
      th.textContent = text;
      head.appendChild(th);
    });
    table.appendChild(head);
    diffs.forEach(([label, get, format]) => {
      const tr = document.createElement("tr");
      [label, showFieldValue(get(a) || "", format), showFieldValue(get(b) || "", format)].forEach((text) => {
        const td = document.createElement("td");
        td.textContent = text;
        tr.appendChild(td);
      });
      table.appendChild(tr);
    });
    diffBox.appendChild(table);
  }

  // 操作者の部署プルダウンは登録フォームと同じ選択肢を使う
  const deptSelect = document.getElementById("merge-editor-dept");
  deptSelect.innerHTML = document.getElementById("field-editor-dept").innerHTML;
  document.getElementById("merge-editor-name").value = "";
  fillLastEditor("merge-editor-dept", "merge-editor-name");
  document.getElementById("merge-error").hidden = true;

  document.getElementById("merge-dialog").showModal();
}

document.getElementById("merge-cancel").addEventListener("click", () => {
  document.getElementById("merge-dialog").close();
});

document.getElementById("merge-submit").addEventListener("click", () => {
  const errorEl = document.getElementById("merge-error");
  const editorName = normalizeText(document.getElementById("merge-editor-name").value);
  if (!editorName) {
    errorEl.textContent = "入力した人の名前を入力してください。";
    errorEl.hidden = false;
    return;
  }
  if (!confirmEditorName(editorName)) {
    document.getElementById("merge-editor-name").focus();
    return;
  }
  const editorDept = document.getElementById("merge-editor-dept").value;
  const editor = `${editorName}（${editorDept}）`;
  setLastEditor(editorDept, editorName);
  const keepId = document.querySelector('input[name="merge-keep"]:checked').value;
  const remove = mergePair.find((v) => v.id !== keepId);

  mergeVehicles(keepId, remove.id, {
    date: todayString(),
    time: nowTimeString(),
    note: `${remove.dept}の「${remove.id}」を1台にまとめた（同じナンバーの重複登録のため。「${remove.id}」は使わなくなった番号）`,
    editor,
  });

  document.getElementById("merge-dialog").close();
  openVehicleDetail(keepId);
});

// 登録の取り消し／取り消しを元に戻す（理由と操作者を変更履歴に残す）

function openCancelDialog() {
  const vehicle = getVehicles().find((v) => v.id === currentVehicleId);
  if (!vehicle) return;
  const restoring = isCancelled(vehicle);
  document.getElementById("cancel-title").textContent = restoring ? "取り消しを元に戻す" : "登録の取り消し";
  document.getElementById("cancel-note").textContent = restoring
    ? `「${vehicle.id}」の登録を元に戻し、一覧やダッシュボードに再び表示します。`
    : `「${vehicle.id}」（${vehicle.model || "車種未入力"}）の登録を取り消します。間違えて登録した車両に使ってください。取り消した車両は一覧やダッシュボードに表示されなくなりますが、記録は残り、あとから元に戻せます。売却・廃車した車両は、取り消さずに稼働状態を変更してください。`;
  document.getElementById("cancel-reason-label").textContent = restoring ? "元に戻す理由（任意）" : "取り消す理由";
  document.getElementById("cancel-reason").placeholder = restoring ? "例：誤って取り消したため" : "例：二重に登録したため";
  document.getElementById("cancel-reason").value = "";
  const submit = document.getElementById("cancel-submit");
  submit.textContent = restoring ? "元に戻す" : "取り消す";
  submit.dataset.restoring = restoring ? "1" : "";

  const deptSelect = document.getElementById("cancel-editor-dept");
  deptSelect.innerHTML = document.getElementById("field-editor-dept").innerHTML;
  document.getElementById("cancel-editor-name").value = "";
  fillLastEditor("cancel-editor-dept", "cancel-editor-name");
  document.getElementById("cancel-error").hidden = true;
  document.getElementById("cancel-dialog").showModal();
}

document.getElementById("detail-cancel").addEventListener("click", openCancelDialog);
document.getElementById("detail-restore").addEventListener("click", openCancelDialog);
document.getElementById("cancel-close").addEventListener("click", () => {
  document.getElementById("cancel-dialog").close();
});

document.getElementById("cancel-submit").addEventListener("click", (event) => {
  const restoring = !!event.currentTarget.dataset.restoring;
  const errorEl = document.getElementById("cancel-error");
  const reason = normalizeText(document.getElementById("cancel-reason").value);
  const editorName = normalizeText(document.getElementById("cancel-editor-name").value);
  const editorDept = document.getElementById("cancel-editor-dept").value;
  const missing = [[!restoring && !reason, "取り消す理由"], [!editorName, "入力した人の名前"]]
    .filter(([isMissing]) => isMissing).map(([, label]) => label);
  if (missing.length) {
    errorEl.textContent = `次の項目を入力してください：${missing.join("、")}`;
    errorEl.hidden = false;
    return;
  }
  if (!confirmEditorName(editorName)) {
    document.getElementById("cancel-editor-name").focus();
    return;
  }
  const editor = `${editorName}（${editorDept}）`;
  setLastEditor(editorDept, editorName);
  const entry = { date: todayString(), time: nowTimeString(), editor };

  if (restoring) {
    setVehicleCancellation(currentVehicleId, null, {
      ...entry,
      note: reason ? `登録の取り消しを元に戻す（理由：${reason}）` : "登録の取り消しを元に戻す",
    });
    showToast("登録の取り消しを元に戻しました。");
  } else {
    setVehicleCancellation(currentVehicleId, { ...entry, reason }, { ...entry, note: `登録を取り消し（理由：${reason}）` });
    deleteDraft(`edit:${currentVehicleId}`);
    showToast("登録を取り消しました。車両一覧の稼働状態で「登録取消」を選ぶと確認できます。");
  }
  document.getElementById("cancel-dialog").close();
  renderVehicleDetail();
});

// CSVでの一括取込：ひな形のダウンロード → ファイルの読み込みとチェック → 確認して取り込む

let importChecked = null;

function selectOptions(id) {
  return Array.from(document.getElementById(id).options).map((option) => option.value);
}

// 取り込みの種類ごとの説明・ひな形・ボタンの文言
const IMPORT_MODE_TEXT = {
  add: {
    title: "ひな形をダウンロードして、今の台帳から車両を貼り付けます",
    text: "1行目（列の見出し）は変えずに、2行目以降に1台ずつ入力してください。「【記入例】」の行は取り込まれません。",
    template: "ひな形（CSV）をダウンロード",
    submit: "取り込む",
  },
  update: {
    title: "今の車両一覧を書き出して、変えたい欄だけ直します",
    text: "社内車両IDで車を見分けます（IDの列がなければナンバー）。直した欄だけが変わり、空欄にした欄は今のまま残ります。保険会社からの一覧を貼るときは、「社内車両ID」か「ナンバー」と、変えたい列の見出しだけあれば大丈夫です。",
    template: "今の車両一覧を書き出す（CSV）",
    submit: "更新する",
  },
  tax: {
    title: "車が並んだひな形をダウンロードして、税額と納付日を入れます",
    text: "列：社内車両ID・ナンバー・年度・種類（自動車税／軽自動車税）・税額・納付日・メモ。税額と納付日が空欄の行は何もしません。同じ年度の記録がもうある車は取り込みません。",
    template: "自動車税のひな形（今の車入り）をダウンロード",
    submit: "記録を追加する",
  },
  mileage: {
    title: "車が並んだひな形をダウンロードして、日付と走行距離を入れます",
    text: "列：社内車両ID・ナンバー・日付・走行距離（km）・メモ。空欄の行は何もしません。同じ日付・同じ距離の記録がもうある車は取り込みません。",
    template: "走行距離のひな形（今の車入り）をダウンロード",
    submit: "記録を追加する",
  },
};

function importMode() {
  return document.querySelector('input[name="import-mode"]:checked').value;
}

function updateImportModeText() {
  const t = IMPORT_MODE_TEXT[importMode()];
  document.getElementById("import-step1-title").textContent = t.title;
  document.getElementById("import-step1-text").textContent = t.text;
  document.getElementById("import-template").textContent = t.template;
  document.getElementById("import-submit").textContent = t.submit;
}

document.querySelectorAll('input[name="import-mode"]').forEach((radio) => {
  radio.addEventListener("change", () => {
    resetImportDialog();
    updateImportModeText();
  });
});

// keepFile：ファイルを選び直したときは、選んだファイル名の表示を残す
function resetImportDialog(keepFile = false) {
  importChecked = null;
  if (!keepFile) {
    document.getElementById("import-file").value = "";
    document.getElementById("import-paste").value = "";
  }
  document.getElementById("import-result").hidden = true;
  document.getElementById("import-error").hidden = true;
  document.getElementById("import-submit").disabled = true;
}

document.getElementById("open-import").addEventListener("click", () => {
  resetImportDialog();
  updateImportModeText();
  const deptSelect = document.getElementById("import-editor-dept");
  deptSelect.innerHTML = document.getElementById("field-editor-dept").innerHTML;
  document.getElementById("import-editor-name").value = "";
  fillLastEditor("import-editor-dept", "import-editor-name");
  document.getElementById("import-dialog").showModal();
});

document.getElementById("import-close").addEventListener("click", () => {
  document.getElementById("import-dialog").close();
});

document.getElementById("import-template").addEventListener("click", () => {
  const mode = importMode();
  const all = getVehicles();
  const current = all.filter((v) => !isCancelled(v));
  const day = todayString();
  if (mode === "add") {
    downloadText("車両カルテ_取込ひな形.csv", buildImportTemplate());
  } else if (mode === "update") {
    downloadText(`車両カルテ_更新用_車両一覧_${day}.csv`, toCsv(vehicleExportRows(current, all)));
  } else if (mode === "tax") {
    // 所有している車（リース車はリース会社が払うことが多いので外す）。種類は前回の記録に合わせる
    const fy = taxFiscalYear(day);
    const rows = current.filter((v) => !isRetired(v) && v.ownership !== "リース").map((v) => {
      const last = [...(v.taxPayments || [])].sort((a, b) => Number(b.fiscalYear) - Number(a.fiscalYear))[0];
      return [v.id, v.plate, v.model, String(fy), last ? last.kind : TAX_KINDS[0], "", "", ""];
    });
    downloadText(`車両カルテ_自動車税_${fy}年度.csv`, toCsv([["社内車両ID", "ナンバー", "車種（確認用）", "年度", "種類", "税額", "納付日", "メモ"], ...rows]));
  } else {
    const rows = current.filter((v) => !isRetired(v)).map((v) => [v.id, v.plate, v.model, "", "", ""]);
    downloadText(`車両カルテ_走行距離_${day}.csv`, toCsv([["社内車両ID", "ナンバー", "車種（確認用）", "日付", "走行距離（km）", "メモ"], ...rows]));
  }
});

// 文字列をファイルとしてダウンロードする（CSVはExcelで文字化けしないよう、先頭にBOMを付けたUTF-8）
function downloadText(filename, text) {
  const blob = new Blob([text], { type: "text/csv" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = filename;
  link.click();
  URL.revokeObjectURL(link.href);
}

function toCsv(rows) {
  return "\uFEFF" + rows.map((row) => row.map((cell) => csvEscape(cell ?? "")).join(",")).join("\r\n") + "\r\n";
}

// 車両一覧のCSV書き出し：取り込みのひな形と同じ見出しの列を先に並べ、別のブラウザへの引っ越しにも使えるようにする
function vehicleExportRows(vehicles, allVehicles) {
  const yesNo = (value) => (value ? "あり" : "なし");
  const extraHeaders = ["保険料の年額（円）", "修理回数", "修理費用の合計（円）", "次の定期点検", "最新の走行距離（km）", "走行距離の記録日", "今年度の自動車税（円）", "報告グループ", "確認が必要な内容", "登録取消"];
  const thisTaxYear = taxFiscalYear(todayString());
  const header = ["社内車両ID", ...IMPORT_COLUMNS.map((c) => c.label), ...extraHeaders];
  const rows = vehicles.map((v) => {
    const ins = v.insurance || {};
    const period = ins.period || {};
    const lease = v.lease || {};
    const disposal = v.disposal || {};
    const repairs = v.repairs || [];
    const slash = (date) => (date ? date.replace(/-/g, "/") : "");
    const values = {
      legacyNumber: v.legacyNumber || "",
      model: v.model,
      plate: v.plate,
      dept: v.dept,
      usage: v.usage,
      status: v.status,
      shakenExpiresAt: slash(v.shakenExpiresAt),
      inspectionMonths: v.inspectionMonths || "",
      jibaisekiExpiresAt: slash(v.jibaisekiExpiresAt),
      firstRegistration: v.firstRegistration ? v.firstRegistration.replace("-", "/") : "",
      condition: v.condition || "",
      ownership: v.ownership,
      purchaseDate: slash(v.purchaseDate),
      leaseStart: slash(lease.start),
      leaseEnd: slash(lease.end),
      insurance: yesNo(ins.active),
      insuranceCompany: ins.active ? ins.company : "",
      insuranceStart: ins.active ? slash(period.start) : "",
      insuranceEnd: ins.active ? slash(period.end) : "",
      premiumCycle: ins.active ? ins.premiumCycle || "年払い" : "",
      premium: ins.active ? ins.premium : "",
      disposalDate: slash(disposal.date),
      disposalPartner: disposal.partner || "",
      disposalAmount: disposal.amount || "",
      disposalNote: disposal.note || "",
    };
    const annualValue = annualPremium(v);
    const annual = annualValue === null ? "" : annualValue;
    return [
      v.id,
      ...IMPORT_COLUMNS.map((c) => values[c.key]),
      annual,
      repairs.filter((r) => !isInspection(r)).length,
      repairs.filter((r) => !isInspection(r)).reduce((sum, r) => sum + (Number(r.cost) || 0), 0),
      nextInspection(v) && nextInspection(v).due ? slash(nextInspection(v).due) : "",
      latestMileage(v) ? latestMileage(v).km : "",
      latestMileage(v) ? slash(latestMileage(v).date) : "",
      (v.taxPayments || []).filter((p) => Number(p.fiscalYear) === thisTaxYear).reduce((sum, p) => sum + (Number(p.amount) || 0), 0) || "",
      reportGroupNames(v.reportGroups).join("、"),
      getVehicleIssues(v, allVehicles).map((issue) => issue.title).join("／"),
      isCancelled(v) ? "取消" : "",
    ];
  });
  return [header, ...rows];
}

document.getElementById("export-list").addEventListener("click", () => {
  const { allVehicles, vehicles } = filterListVehicles();
  if (!vehicles.length) {
    showToast("書き出す車両がありません。絞り込みの条件を確認してください。");
    return;
  }
  // ファイル名に絞り込みの条件（部署・保険会社）を入れて、何回か書き出してもどれがどれか分かるようにする
  const dept = document.getElementById("filter-dept").value;
  const insurer = document.getElementById("filter-insurer").value;
  const conditions = [dept, insurer === NO_INSURER ? "保険契約なし" : insurer].filter(Boolean).map((c) => c.replace(/[\/:*?"<>|\s]/g, ""));
  downloadText(`車両カルテ_車両一覧_${[...conditions, todayString()].join("_")}.csv`, toCsv(vehicleExportRows(vehicles, allVehicles)));
  showToast(`${vehicles.length}台分をCSVで書き出しました。`);
});

// 報告画面

function renderGroupList() {
  const list = document.getElementById("group-list");
  list.innerHTML = "";
  const groups = getReportGroups();
  const vehicles = getVehicles().filter((v) => !isCancelled(v));
  if (!groups.length) {
    const li = document.createElement("li");
    li.className = "item-empty";
    li.textContent = "報告グループはまだありません。「＋ グループを作る」から作成し、車両の編集画面で、そのグループに入れる車両を選んでください。";
    list.appendChild(li);
    return;
  }
  groups.forEach((group) => {
    const li = document.createElement("li");
    const row = document.createElement("button");
    row.type = "button";
    row.className = "item-row";
    const main = document.createElement("div");
    main.className = "item-main group-main";
    const name = document.createElement("div");
    name.className = "name";
    name.textContent = group.name;
    const sub = document.createElement("div");
    sub.className = "sub";
    const count = vehicles.filter((v) => (v.reportGroups || []).includes(group.id)).length;
    sub.textContent = `報告先：${group.reportTo || "未入力"}　事業年度：${group.startMonth}月始まり　車両：${count}台`;
    main.appendChild(name);
    main.appendChild(sub);
    const edit = document.createElement("span");
    edit.className = "group-edit";
    edit.textContent = "修正";
    row.appendChild(main);
    row.appendChild(edit);
    row.addEventListener("click", () => openGroupDialog(group));
    li.appendChild(row);
    list.appendChild(li);
  });
}

function reportYearOptions(group) {
  const vehicles = getVehicles().filter((v) => (v.reportGroups || []).includes(group.id));
  const current = fiscalYearOf(todayString(), group.startMonth);
  let earliest = current;
  vehicles.forEach((v) => (v.repairs || []).forEach((r) => {
    earliest = Math.min(earliest, fiscalYearOf(r.date, group.startMonth));
  }));
  const years = [];
  for (let y = current; y >= Math.min(earliest, current - 1); y--) years.push(y);
  return years;
}

function renderReportView() {
  renderGroupList();
  const groups = getReportGroups();
  const groupSelect = document.getElementById("report-group");
  const yearSelect = document.getElementById("report-year");
  document.getElementById("report-bar").hidden = groups.length === 0;
  if (!groups.length) {
    document.getElementById("report-body").innerHTML = "";
    return;
  }
  const currentGroup = groupSelect.value;
  groupSelect.innerHTML = "";
  groups.forEach((g) => {
    const option = document.createElement("option");
    option.value = g.id;
    option.textContent = g.name;
    groupSelect.appendChild(option);
  });
  if (groups.some((g) => g.id === currentGroup)) groupSelect.value = currentGroup;
  const group = groups.find((g) => g.id === groupSelect.value);

  const currentYear = yearSelect.value;
  yearSelect.innerHTML = "";
  reportYearOptions(group).forEach((y) => {
    const option = document.createElement("option");
    option.value = y;
    option.textContent = fiscalYearLabel(y, group.startMonth);
    yearSelect.appendChild(option);
  });
  if (Array.from(yearSelect.options).some((o) => o.value === currentYear)) yearSelect.value = currentYear;

  renderReportBody(group, Number(yearSelect.value));
}

function reportTable(headers, rows, footer) {
  const wrap = document.createElement("div");
  wrap.className = "table-wrap";
  const table = document.createElement("table");
  table.className = "report-table";
  const thead = document.createElement("thead");
  const headRow = document.createElement("tr");
  headers.forEach((text, i) => {
    const th = document.createElement("th");
    th.textContent = text;
    if (typeof rows[0]?.[i] === "number" || (footer && typeof footer[i] === "number")) th.className = "is-num";
    headRow.appendChild(th);
  });
  thead.appendChild(headRow);
  table.appendChild(thead);
  const tbody = document.createElement("tbody");
  [...rows, ...(footer ? [footer] : [])].forEach((cells, r) => {
    const tr = document.createElement("tr");
    if (footer && r === rows.length) tr.className = "is-total";
    cells.forEach((cell) => {
      const td = document.createElement("td");
      if (typeof cell === "number") {
        td.className = "is-num";
        td.textContent = cell.toLocaleString("ja-JP");
      } else {
        td.textContent = cell ?? "";
      }
      tr.appendChild(td);
    });
    tbody.appendChild(tr);
  });
  table.appendChild(tbody);
  wrap.appendChild(table);
  return wrap;
}

function renderReportBody(group, year) {
  const body = document.getElementById("report-body");
  body.innerHTML = "";
  const report = buildRepairReport(group, year);
  const monthLabel = (ym) => `${ym.slice(0, 4)}年${Number(ym.slice(5))}月`;

  const summary = document.createElement("div");
  summary.className = "report-summary";
  [
    ["対象の車両", `${report.vehicles.length}台`],
    ["修理回数", `${report.totalCount}回`],
    ["修理費用の合計", `${report.totalCost.toLocaleString("ja-JP")}円`],
    ...(report.totalInspectionCount ? [["定期点検", `${report.totalInspectionCount}回　${report.totalInspectionCost.toLocaleString("ja-JP")}円`]] : []),
  ].forEach(([label, value]) => {
    const item = document.createElement("div");
    item.className = "report-summary-item";
    item.innerHTML = "<span></span><strong></strong>";
    item.querySelector("span").textContent = label;
    item.querySelector("strong").textContent = value;
    summary.appendChild(item);
  });
  body.appendChild(summary);

  const note = document.createElement("p");
  note.className = "view-note report-note";
  note.textContent = `${group.name}（報告先：${group.reportTo || "未入力"}）　${fiscalYearLabel(year, group.startMonth)}。修理回数は軽微な修理も含め、修理の実施日で数えています。定期点検は修理と分けて数えています。`;
  body.appendChild(note);

  if (!report.vehicles.length) {
    const empty = document.createElement("p");
    empty.className = "item-empty";
    empty.textContent = "このグループに入っている車両がありません。車両の編集画面の「報告グループ」で選んでください。";
    body.appendChild(empty);
    return;
  }

  const section = (title, content) => {
    const panel = document.createElement("div");
    panel.className = "panel report-panel";
    const head = document.createElement("div");
    head.className = "panel-head";
    const h2 = document.createElement("h2");
    h2.textContent = title;
    head.appendChild(h2);
    panel.appendChild(head);
    panel.appendChild(content);
    body.appendChild(panel);
  };

  section("月別", reportTable(
    ["月", "修理回数", "修理費用（円）", "定期点検の回数", "定期点検の費用（円）"],
    report.monthly.map((m) => [monthLabel(m.month), m.count, m.cost, m.inspectionCount, m.inspectionCost]),
    ["合計", report.totalCount, report.totalCost, report.totalInspectionCount, report.totalInspectionCost]
  ));
  section("車両別", reportTable(
    ["車両ID", "これまでの管理番号", "車種", "ナンバー", "修理回数", "修理費用（円）", "定期点検の回数", "定期点検の費用（円）"],
    report.byVehicle.map(({ vehicle, count, cost, inspectionCount, inspectionCost }) => [vehicle.id, vehicle.legacyNumber || "", vehicle.model, vehicle.plate, count, cost, inspectionCount, inspectionCost]),
    ["合計", "", "", "", report.totalCount, report.totalCost, report.totalInspectionCount, report.totalInspectionCost]
  ));
  if (report.details.length) {
    section("明細", reportTable(
      ["実施日", "車両ID", "ナンバー", "修理箇所", "修理内容", "費用（円）", "請求書の番号・メモ"],
      report.details.map(({ vehicle, repair }) => [
        repair.date.replace(/-/g, "/"), vehicle.id, vehicle.plate, repair.category, repair.description,
        repair.cost === "" ? "未入力" : Number(repair.cost), repair.invoice,
      ])
    ));
  }
}

function selectedReport() {
  const group = getReportGroups().find((g) => g.id === document.getElementById("report-group").value);
  const year = Number(document.getElementById("report-year").value);
  return group ? { group, year, report: buildRepairReport(group, year) } : null;
}

document.getElementById("report-group").addEventListener("change", () => {
  document.getElementById("report-year").value = "";
  renderReportView();
});
document.getElementById("report-year").addEventListener("change", renderReportView);

document.getElementById("report-csv-summary").addEventListener("click", () => {
  const selected = selectedReport();
  if (!selected) return;
  const { group, year, report } = selected;
  const rows = [
    ["報告グループ", group.name],
    ["報告先", group.reportTo || ""],
    ["事業年度", fiscalYearLabel(year, group.startMonth)],
    ["作成日", todayString().replace(/-/g, "/")],
    [],
    ["月別"],
    ["月", "修理回数", "修理費用（円）", "定期点検の回数", "定期点検の費用（円）"],
    ...report.monthly.map((m) => [`${m.month.slice(0, 4)}年${Number(m.month.slice(5))}月`, m.count, m.cost, m.inspectionCount, m.inspectionCost]),
    ["合計", report.totalCount, report.totalCost, report.totalInspectionCount, report.totalInspectionCost],
    [],
    ["車両別"],
    ["車両ID", "これまでの管理番号", "車種", "ナンバー", "修理回数", "修理費用（円）", "定期点検の回数", "定期点検の費用（円）"],
    ...report.byVehicle.map(({ vehicle, count, cost, inspectionCount, inspectionCost }) => [vehicle.id, vehicle.legacyNumber || "", vehicle.model, vehicle.plate, count, cost, inspectionCount, inspectionCost]),
    ["合計", "", "", "", report.totalCount, report.totalCost, report.totalInspectionCount, report.totalInspectionCost],
  ];
  downloadText(`${group.name}_${year}年度_集計.csv`, toCsv(rows));
});

document.getElementById("report-csv-detail").addEventListener("click", () => {
  const selected = selectedReport();
  if (!selected) return;
  const { group, year, report } = selected;
  const rows = [
    ["実施日", "車両ID", "これまでの管理番号", "車種", "ナンバー", "修理箇所", "重要度", "修理内容", "費用（円）", "整備工場", "請求書の番号・メモ", "事故による修理"],
    ...report.details.map(({ vehicle, repair }) => [
      repair.date.replace(/-/g, "/"), vehicle.id, vehicle.legacyNumber || "", vehicle.model, vehicle.plate,
      repair.category, repair.severity, repair.description, repair.cost, repair.shop, repair.invoice, repair.accident ? "はい" : "",
    ]),
  ];
  downloadText(`${group.name}_${year}年度_明細.csv`, toCsv(rows));
});

// 報告グループの作成・修正・削除
let editingGroup = null;

function openGroupDialog(group = null) {
  editingGroup = group;
  const monthSelect = document.getElementById("group-start-month");
  monthSelect.innerHTML = "";
  for (let m = 1; m <= 12; m++) {
    const option = document.createElement("option");
    option.value = m;
    option.textContent = `${m}月`;
    monthSelect.appendChild(option);
  }
  document.getElementById("group-title").textContent = group ? "報告グループを修正する" : "報告グループを作る";
  document.getElementById("group-name").value = group ? group.name : "";
  document.getElementById("group-report-to").value = group ? group.reportTo : "";
  monthSelect.value = group ? group.startMonth : 4;
  document.getElementById("group-delete").hidden = !group;
  document.getElementById("group-error").hidden = true;
  document.getElementById("group-dialog").showModal();
}

document.getElementById("group-add").addEventListener("click", () => openGroupDialog());
document.getElementById("group-close").addEventListener("click", () => {
  document.getElementById("group-dialog").close();
});

document.getElementById("group-submit").addEventListener("click", () => {
  const name = normalizeText(document.getElementById("group-name").value);
  const errorEl = document.getElementById("group-error");
  const groups = getReportGroups();
  if (!name) {
    errorEl.textContent = "グループの名前を入力してください。";
    errorEl.hidden = false;
    return;
  }
  if (groups.some((g) => g.name === name && (!editingGroup || g.id !== editingGroup.id))) {
    errorEl.textContent = `「${name}」という名前のグループはすでにあります。`;
    errorEl.hidden = false;
    return;
  }
  const group = {
    id: editingGroup ? editingGroup.id : newGroupId(),
    name,
    reportTo: normalizeText(document.getElementById("group-report-to").value),
    startMonth: Number(document.getElementById("group-start-month").value),
  };
  saveReportGroups(editingGroup ? groups.map((g) => (g.id === group.id ? group : g)) : [...groups, group]);
  document.getElementById("group-dialog").close();
  renderReportView();
  showToast(editingGroup ? "報告グループを修正しました。" : "報告グループを作りました。車両の編集画面で、このグループに入れる車両を選んでください。");
});

document.getElementById("group-delete").addEventListener("click", () => {
  if (!editingGroup) return;
  const ok = window.confirm(`報告グループ「${editingGroup.name}」を削除します。車両からもこのグループが外れます（修理の記録は消えません）。よろしいですか？`);
  if (!ok) return;
  deleteReportGroup(editingGroup.id);
  document.getElementById("group-dialog").close();
  renderReportView();
  showToast("報告グループを削除しました。");
});

function renderImportList(containerId, title, kind, items) {
  const box = document.getElementById(containerId);
  box.innerHTML = "";
  if (!items.length) return;
  const heading = document.createElement("p");
  heading.className = `import-list-title is-${kind}`;
  heading.textContent = title;
  const list = document.createElement("ul");
  list.className = `import-list is-${kind}`;
  items.forEach((text) => {
    const li = document.createElement("li");
    li.textContent = text;
    list.appendChild(li);
  });
  box.appendChild(heading);
  box.appendChild(list);
}

// 読み込んだ内容をチェックして、取り込む前の確認を表示する
function checkImportText(text) {
  const mode = importMode();
  const errorEl = document.getElementById("import-error");
  const options = { depts: getMasterList("depts"), companies: getMasterList("insurers") };
  const result = mode === "add" ? checkImportRows(text, options)
    : mode === "update" ? checkUpdateRows(text, options)
    : checkRecordRows(mode, text);
  if (result.fatal) {
    errorEl.textContent = result.fatal;
    errorEl.hidden = false;
    return;
  }
  importChecked = { mode, ...result };
  const errorLines = result.errors.map(({ line, label, problems }) => `${line}行目（${label}）：${problems.join("／")}`);
  const warningLines = result.warnings.map(({ line, text }) => `${line}行目：${text}`);
  const errorNote = result.errors.length ? `　／　エラーのある行：${result.errors.length}行（取り込みません。直して読み込み直してください）` : "";
  let count;
  let summary;
  let previewTitle;
  let previewLines;
  let extra = [];
  if (mode === "add") {
    count = result.vehicles.length;
    summary = `取り込める車両：${count}台`;
    previewTitle = "取り込まれる車両";
    previewLines = result.vehicles.map(({ line, vehicle }) => `${line}行目：${vehicle.model}　${vehicle.plate}　${vehicle.dept}` + (vehicle.legacyNumber ? `　（これまでの管理番号：${vehicle.legacyNumber}）` : ""));
  } else if (mode === "update") {
    count = result.items.length;
    summary = `更新する車両：${count}台　／　変更なし：${result.unchanged.length}台`;
    previewTitle = "変わる内容（ここに出ていない欄は変わりません）";
    previewLines = result.items.map(({ line, before, changes }) => `${line}行目：${before.id} ${before.model}（${before.plate}）\n${changes.map((c) => `・${c}`).join("\n")}`);
  } else {
    count = result.items.length;
    summary = `追加する記録：${count}件` + (result.skipped.length ? `　／　取り込まない行：${result.skipped.length}行` : "");
    previewTitle = "追加する記録（今までの記録はそのまま残ります）";
    previewLines = result.items.map(({ line, vehicle, text }) => `${line}行目：${vehicle.id} ${vehicle.model}（${vehicle.plate}）　${text}`);
    extra = result.skipped.map(({ line, text }) => `${line}行目：${text}`);
  }
  document.getElementById("import-summary").textContent = summary + errorNote;
  renderImportList("import-errors", "エラーのある行", "danger", errorLines);
  renderImportList("import-warnings", mode === "add" ? "確認してほしい行（取り込みはされます）" : "確認してほしいこと", "caution", [...warningLines, ...extra]);
  renderImportList("import-preview", previewTitle, "ok", previewLines);
  document.getElementById("import-result").hidden = false;
  document.getElementById("import-submit").disabled = count === 0;
}

document.getElementById("import-file").addEventListener("change", async (event) => {
  const file = event.target.files[0];
  resetImportDialog(true);
  document.getElementById("import-paste").value = "";
  if (!file) return;
  checkImportText(decodeCsv(await file.arrayBuffer()));
});

document.getElementById("import-paste-read").addEventListener("click", () => {
  const text = document.getElementById("import-paste").value;
  resetImportDialog(true);
  document.getElementById("import-file").value = "";
  if (!text.trim()) {
    const errorEl = document.getElementById("import-error");
    errorEl.textContent = "貼り付ける欄が空です。Excelで範囲を選んでコピーし、貼り付けてください。";
    errorEl.hidden = false;
    return;
  }
  checkImportText(text);
});

document.getElementById("import-submit").addEventListener("click", () => {
  if (!importChecked) return;
  const { mode } = importChecked;
  const errorEl = document.getElementById("import-error");
  const editorName = normalizeText(document.getElementById("import-editor-name").value);
  const editorDept = document.getElementById("import-editor-dept").value;
  if (!editorName) {
    errorEl.textContent = "入力した人の名前を入力してください。";
    errorEl.hidden = false;
    return;
  }
  if (!confirmEditorName(editorName)) return;
  setLastEditor(editorDept, editorName);
  const entry = { date: todayString(), time: nowTimeString(), editor: `${editorName}（${editorDept}）` };
  const skipped = importChecked.errors.length;
  const skippedNote = skipped ? `エラーのあった${skipped}行は取り込んでいません。` : "";
  let message;
  if (mode === "add") {
    if (!importChecked.vehicles.length) return;
    const ids = importVehicles(importChecked.vehicles, { ...entry, note: "CSVでまとめて取り込み" });
    message = `${ids.length}台を取り込みました。`;
  } else if (mode === "update") {
    if (!importChecked.items.length) return;
    applyVehicleUpdates(importChecked.items, { ...entry, note: "CSVでまとめて更新" });
    message = `${importChecked.items.length}台の情報を更新しました（変更履歴に残っています）。`;
  } else {
    if (!importChecked.items.length) return;
    const n = applyRecordImports(mode, importChecked.items, entry);
    message = `${n}台に${importChecked.items.length}件の${mode === "tax" ? "自動車税の納付" : "走行距離"}を追加しました。`;
  }
  document.getElementById("import-dialog").close();
  renderVehicleList();
  showToast(message + skippedNote);
});

// 警告の基準の設定

const SETTING_FIELDS = [
  ["setting-expiry-days", "expiryAlertDays", "期限の何日前から"],
  ["setting-inspection-days", "inspectionAlertDays", "定期点検の何日前から"],
  ["setting-high-cost", "highCostRepair", "高額修理の金額"],
  ["setting-total-years", "repairTotalYears", "修理が多い：直近の年数"],
  ["setting-total-count", "repairTotalCount", "修理が多い：回数"],
  ["setting-powertrain-years", "powertrainYears", "エンジン・ミッション：直近の年数"],
  ["setting-powertrain-count", "powertrainCount", "エンジン・ミッション：回数"],
];

function fillSettingsForm(settings) {
  SETTING_FIELDS.forEach(([id, key]) => {
    document.getElementById(id).value = settings[key];
  });
}

// 説明の表示・非表示は、チェックを変えたらすぐ保存する（警告の基準の「保存する」とは別）
document.getElementById("setting-show-about").addEventListener("change", (event) => {
  saveSettings({ ...getSettings(), showAbout: event.target.checked });
  showToast(event.target.checked ? "ダッシュボードに説明を表示します。" : "ダッシュボードの説明を表示しないようにしました。");
});

// バックアップ：保存した日時は、このブラウザに覚えておく（設定の一部として）
document.getElementById("backup-save").addEventListener("click", () => {
  const backup = buildBackup();
  const stamp = todayString();
  const blob = new Blob([JSON.stringify(backup, null, 2)], { type: "application/json" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = `車両カルテ_バックアップ_${stamp}.json`;
  link.click();
  URL.revokeObjectURL(link.href);
  saveSettings({ ...getSettings(), lastBackupAt: `${stamp} ${nowTimeString()}` });
  renderBackupInfo();
  showToast(`車両${backup.vehicleCount}台分のバックアップを保存しました。`);
});

document.getElementById("backup-file").addEventListener("change", async (event) => {
  const file = event.target.files[0];
  event.target.value = "";
  if (!file) return;
  const result = checkBackup(await file.text());
  if (result.problem) {
    window.alert(result.problem);
    return;
  }
  const when = result.backup.exportedAt ? new Date(result.backup.exportedAt).toLocaleString("ja-JP") : "不明";
  const ok = window.confirm(`このバックアップ（${when}に保存、車両${result.vehicleCount}台）で、今のデータ（車両${getVehicles().length}台）を置き換えます。\n今のデータは消えます。残したい場合は、先に「バックアップを保存」をしてください。\n\n戻しますか？`);
  if (!ok) return;
  restoreBackup(result.backup);
  window.alert(`バックアップから戻しました（車両${result.vehicleCount}台）。画面を読み込み直します。`);
  window.location.reload();
});

function renderBackupInfo() {
  const last = getSettings().lastBackupAt;
  document.getElementById("backup-last").textContent = last ? `最後にバックアップを保存した日時（このブラウザ）：${last}` : "このブラウザでは、まだバックアップを保存していません。";
}

document.getElementById("reset-data").addEventListener("click", () => {
  const count = getVehicles().length;
  if (!window.confirm(`このブラウザに保存されている車両${count}台と、記録・報告グループ・設定をすべて消して、最初の状態に戻します。
消したデータは元に戻せません。よろしいですか？`)) return;
  if (!window.confirm("本当に消しますか？（もう一度確認しています）")) return;
  clearAllAppData();
  window.location.reload();
});

function renderSettingsView() {
  renderBackupInfo();
  fillSettingsForm(getSettings());
  document.getElementById("setting-show-about").checked = getSettings().showAbout;
  document.getElementById("settings-error").hidden = true;
  renderMasterPanels();
}

document.getElementById("settings-default").addEventListener("click", () => {
  fillSettingsForm(DEFAULT_SETTINGS);
});

document.getElementById("settings-submit").addEventListener("click", () => {
  const errorEl = document.getElementById("settings-error");
  const settings = {};
  const invalid = [];
  SETTING_FIELDS.forEach(([id, key, label]) => {
    const value = Number(normalizeText(document.getElementById(id).value));
    if (!Number.isInteger(value) || value < 1) invalid.push(label);
    settings[key] = value;
  });
  if (invalid.length) {
    errorEl.textContent = `1以上の整数で入力してください：${invalid.join("、")}`;
    errorEl.hidden = false;
    return;
  }
  errorEl.hidden = true;
  saveSettings({ ...getSettings(), ...settings });
  showToast("警告の基準を保存しました。");
});

// 部署・保険会社の一覧：追加・名前の変更・削除
function renderMasterPanels() {
  const vehicles = getVehicles();
  document.querySelectorAll("[data-master]").forEach((panel) => {
    const kind = panel.dataset.master;
    const names = getMasterList(kind);
    panel.querySelector("[data-master-count]").textContent = `${names.length}件`;
    const list = panel.querySelector("[data-master-list]");
    list.innerHTML = "";
    names.forEach((name) => {
      const uses = vehiclesUsingMaster(kind, name, vehicles).length;
      const li = document.createElement("li");
      const label = document.createElement("span");
      label.className = "master-name";
      label.textContent = name;
      const count = document.createElement("span");
      count.className = "master-uses";
      count.textContent = `${uses}台`;
      const rename = document.createElement("button");
      rename.type = "button";
      rename.className = "btn-link";
      rename.textContent = "名前を変える";
      rename.addEventListener("click", () => renameMasterItem(kind, name));
      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "btn-link is-danger";
      remove.textContent = "削除";
      remove.addEventListener("click", () => deleteMasterItem(kind, name));
      li.append(label, count, rename, remove);
      list.appendChild(li);
    });
  });
}

function masterNameProblem(kind, name, except) {
  if (!name) return "名前を入力してください。";
  if (getMasterList(kind).some((n) => n === name && n !== except)) return `「${name}」はすでにあります。`;
  return "";
}

function afterMasterChange() {
  populateMasterSelects();
  renderMasterPanels();
}

document.querySelectorAll("[data-master-add]").forEach((form) => {
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const kind = form.closest("[data-master]").dataset.master;
    const input = form.querySelector("input");
    const name = normalizeText(input.value).trim();
    const problem = masterNameProblem(kind, name);
    if (problem) {
      showToast(problem);
      return;
    }
    saveMasterList(kind, [...getMasterList(kind), name]);
    input.value = "";
    afterMasterChange();
    showToast(`${MASTER_KINDS[kind].label}「${name}」を追加しました。`);
  });
});

function renameMasterItem(kind, oldName) {
  const label = MASTER_KINDS[kind].label;
  const input = window.prompt(`${label}「${oldName}」の新しい名前を入力してください。\nこの${label}の車も、まとめて新しい名前になります。`, oldName);
  if (input === null) return;
  const newName = normalizeText(input).trim();
  if (newName === oldName) return;
  const problem = masterNameProblem(kind, newName, oldName);
  if (problem) {
    window.alert(problem);
    return;
  }
  const changed = renameMaster(kind, oldName, newName);
  afterMasterChange();
  showToast(`「${oldName}」を「${newName}」に変えました${changed ? `（車${changed}台も変更）` : ""}。`);
}

function deleteMasterItem(kind, name) {
  const label = MASTER_KINDS[kind].label;
  const uses = vehiclesUsingMaster(kind, name).length;
  if (uses) {
    window.alert(`${label}「${name}」は、今${uses}台の車で使われているため削除できません。\n先にその車の${label}を変えてください。名前が変わっただけなら「名前を変える」を使ってください。`);
    return;
  }
  if (getMasterList(kind).length <= 1) {
    window.alert(`${label}は1つ以上必要です。`);
    return;
  }
  if (!window.confirm(`${label}「${name}」を選択肢から削除します。よろしいですか？`)) return;
  saveMasterList(kind, getMasterList(kind).filter((n) => n !== name));
  afterMasterChange();
  showToast(`${label}「${name}」を削除しました。`);
}

// 動作確認用：サンプルデータの追加（sample-data.js を外したときはボタンごと無効）
document.getElementById("add-sample").addEventListener("click", () => {
  if (typeof addSampleVehicles !== "function") return;
  const ok = window.confirm("動作確認用のサンプル車両17台を追加します。今あるデータはそのまま残ります。よろしいですか？");
  if (!ok) return;
  const ids = addSampleVehicles();
  renderDashboard();
  window.alert(`サンプル車両を${ids.length}台追加しました（${ids[0]}〜${ids[ids.length - 1]}）。`);
});

// はじめにの案内：取り込みは車両一覧の取り込み画面を開く／お試しはサンプルデータの追加と同じ
document.getElementById("start-import").addEventListener("click", () => {
  renderVehicleList();
  showView("list");
  document.getElementById("open-import").click();
});
document.getElementById("start-sample").addEventListener("click", () => {
  document.getElementById("add-sample").click();
});

populateMasterSelects();
renderDashboard();
showView("dashboard");
showDailyIssueAlert();
