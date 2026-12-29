"""車両カルテの主な操作をブラウザで通しで確認するスクリプト。

使い方（Python と Playwright、Google Chrome が必要）:
    python tests/smoke_test.py

すべて通れば最後に「OK」と表示する。どこかで期待と違えば、その内容を表示して終了する。
"""
import pathlib
import sys
import tempfile

from playwright.sync_api import sync_playwright

APP = (pathlib.Path(__file__).resolve().parent.parent / "index.html").as_uri()
failures = []


def check(label, ok, detail=""):
    print(("  ok   " if ok else "  NG   ") + label + (f"（{detail}）" if detail and not ok else ""))
    if not ok:
        failures.append(label)


def leave_form(page):
    page.click("#form-cancel")
    if page.is_visible("#choice-dialog[open]"):
        page.click("#choice-actions button:has-text('破棄して移動')")


with sync_playwright() as p:
    browser = p.chromium.launch(channel="chrome")
    page = browser.new_context(viewport={"width": 1280, "height": 900}, timezone_id="Asia/Tokyo", accept_downloads=True).new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    # ダイアログは基本「OK」。テストで中身を確かめたいときは dialog_hooks に処理を積む（1回ごとに1つ使う）
    dialog_hooks = []
    page.on("dialog", lambda d: dialog_hooks.pop(0)(d) if dialog_hooks else d.accept())
    page.goto(APP)

    print("はじめに・サンプルデータ")
    check("0台のとき「はじめに」が出る", page.is_visible("#getting-started"))
    page.click("#start-sample")
    check("サンプル追加で「はじめに」が消える", not page.is_visible("#getting-started"))
    check("保有台数が14台", page.inner_text("#sum-owned") == "14", page.inner_text("#sum-owned"))
    page.reload()
    if page.is_visible("#issue-alert"):
        page.click("#issue-alert-close")

    print("一覧の並べ替え・絞り込み")
    page.click(".main-nav [data-view=list]")
    page.select_option("#sort-order", "shaken")
    first = page.inner_text("#vehicle-table-body tr >> nth=0")
    check("車検満了日の近い順で、期限切れの車が先頭", "超過" in first, first.replace("	", " "))
    page.select_option("#sort-order", "id")
    page.select_option("#filter-attention", "issue")
    # 6台＋（6月〜3月は）今年度の自動車税の記録がない1台。数は日付で変わるので、画面の計算と照らし合わせる
    need = page.evaluate("getVehicles().filter((v) => !isCancelled(v) && getVehicleIssues(v).length).length")
    check("「確認が必要な車両だけ」で、修理の多い車・税金の記録がない車を含めて絞り込める", need >= 6 and f"{need}件を表示" in page.inner_text("#list-result-count"), f"{need} / {page.inner_text('#list-result-count')}")
    with page.expect_download() as download:
        page.click("#export-list")
    exported = pathlib.Path(download.value.path()).read_bytes().decode("utf-8-sig").strip().splitlines()
    check("「確認が必要な車両だけ」の一覧をCSVで書き出せる", len(exported) == need + 1 and exported[0].startswith("社内車両ID,これまでの管理番号"), f"{len(exported)}行")
    page.select_option("#filter-attention", "")
    insurer = "シマエナガ損害保険株式会社"
    page.select_option("#filter-insurer", insurer)
    expected = page.evaluate("""(name) => {
      const vs = getVehicles().filter((v) => !isCancelled(v) && v.insurance && v.insurance.active && v.insurance.company === name);
      return { count: vs.length, total: vs.reduce((s, v) => s + (annualPremium(v) || 0), 0) };
    }""", insurer)
    summary = page.inner_text("#list-premium-summary")
    check("保険会社で絞り込むと、その会社の車だけになる", f"{expected['count']}件を表示" in page.inner_text("#list-result-count"), page.inner_text("#list-result-count"))
    check("保険会社で絞り込むと、年間保険料の合計が出る", page.is_visible("#list-premium-summary") and f"{expected['total']:,}円" in summary and f"{expected['count']}台" in summary, summary)
    with page.expect_download() as download:
        page.click("#export-list")
    check("書き出したファイル名に保険会社が入る", insurer in download.value.suggested_filename, download.value.suggested_filename)
    page.select_option("#filter-insurer", "")
    check("保険会社が「すべて」なら合計は出ない", not page.is_visible("#list-premium-summary"))
    for word, vid in (("2187", "V-001"), ("21 87", "V-001"), ("415", "V-002"), ("0415", "V-002")):
        page.fill("#filter-keyword", word)
        page.dispatch_event("#filter-keyword", "input")
        rows = page.inner_text("#vehicle-table-body")
        check(f"ナンバーの数字「{word}」で{vid}が見つかる", vid in rows, page.inner_text("#list-result-count"))
    page.fill("#filter-keyword", "")
    page.dispatch_event("#filter-keyword", "input")
    page.click(".main-nav [data-view=dashboard]")

    print("登録・入力チェック")
    page.click(".main-nav [data-view=list]")
    page.click("#view-list [data-mode=new]")
    check("新規登録のIDは自動採番（入力不可）", page.get_attribute("#field-id", "readonly") is not None)
    page.fill("#field-editor-name", "試験 花子")
    page.click("#vehicle-form button[type=submit]")
    check("必須項目が空なら保存しない", page.is_visible("#view-form"))
    check("足りない欄が赤くなる", "field-model" in page.eval_on_selector_all(".is-invalid", "els => els.map(e => e.id)"))
    page.fill("#field-model", "テスト車")
    page.fill("#field-plate", "札幌５００　あ　１－２３")
    page.fill("#field-shaken", "2028-06-01")
    page.fill("#field-insurance-start", "2027-01-01")
    page.fill("#field-insurance-end", "2026-01-01")
    page.click("#vehicle-form button[type=submit]")
    check("保険の終了日が開始日より前なら保存しない", page.is_visible("#view-form"))
    page.fill("#field-insurance-end", "2028-01-01")
    page.click("#vehicle-form button[type=submit]")
    page.wait_for_timeout(300)
    new_id = page.inner_text("#detail-id")
    check("保存すると車両カルテが開く", page.is_visible("#view-detail"))
    check("「登録しました」と表示される", "登録しました" in page.inner_text("#toast"))
    check("ナンバーの全角・スペースがそろう", "札幌500 あ 1-23" in page.inner_text("#detail-meta"), page.inner_text("#detail-meta"))

    print("期限の警告")
    page.click("#view-detail [data-view=dashboard]")
    page.click("#shaken-list .item-row >> nth=0")
    check("期限切れの車両カルテに警告が出る", "期限切れ" in page.inner_text("#detail-warning-text"))
    page.click("#detail-edit")
    check("編集画面で期限切れの欄に色が付く", page.is_visible("#form-notices"))
    page.fill("#field-shaken", "2029-01-01")
    check("車検だけ直して自賠責が古いままだと、自賠責の注意が残る", page.evaluate("getVehicleIssues({ ...getVehicles()[0], status: '稼働中', shakenExpiresAt: '2029-01-01', jibaisekiExpiresAt: '2027-01-26' }).some((i) => i.type === 'jibaiseki')"))
    page.click("#jibaiseki-from-shaken")
    check("「車検満了日の1か月後にする」で自賠責の期限が入る", page.input_value("#field-jibaiseki") == "2029-02-01", page.input_value("#field-jibaiseki"))
    page.click("#vehicle-form button[type=submit]")
    page.wait_for_timeout(300)
    check("更新すると警告が消える", not page.is_visible("#detail-warning"))
    page.click("#detail-edit")
    page.click("[data-shift-target=field-shaken][data-shift-years='2']")
    check("車検の「＋2年」で、今の満了日の2年後になる", page.input_value("#field-shaken") == "2031-01-01", page.input_value("#field-shaken"))
    page.click("[data-shift-target=field-shaken][data-shift-years='1']")
    check("続けて「＋1年」を押すと、さらに1年進む", page.input_value("#field-shaken") == "2032-01-01", page.input_value("#field-shaken"))
    if page.is_visible("#field-insurance-end"):
        old_end = page.input_value("#field-insurance-end")
        page.click("#insurance-renew")
        check("保険の「1年更新」で、開始が今の終了日・終了がその1年後になる", page.input_value("#field-insurance-start") == old_end and page.input_value("#field-insurance-end") == page.evaluate(f"addYears('{old_end}', 1)"), page.input_value("#field-insurance-end"))
    check("うるう日の1年後は2月28日", page.evaluate("addYears('2028-02-29', 1)") == "2029-02-28")
    leave_form(page)

    print("修理の多い車の警告")
    page.click(".main-nav [data-view=list]")
    page.click("#vehicle-table-body tr:has-text('V-011')")
    check("修理が多い車に警告が出る", "修理が多い車両です" in page.inner_text("#detail-warning-text"))
    page.click(".main-nav [data-view=list]")
    page.click("#vehicle-table-body tr:has-text('V-003')")
    check("エンジン・ミッションの修理が続く車に危険信号が出る", "エンジン・ミッションの修理が続いています" in page.inner_text("#detail-warning-text"))
    page.click("#detail-edit")
    page.fill("#field-editor-name", "試験 花子")
    confirms = []
    dialog_hooks.append(lambda d: (confirms.append(d.message), d.accept()))
    page.click("#vehicle-form button[type=submit]")
    page.wait_for_timeout(300)
    check("修理の多さは、保存のたびには確認しない", not any("修理" in m for m in confirms), " / ".join(confirms))

    print("警告の基準の設定")
    page.click(".header-settings")
    check("右上の「設定」で設定画面が開く", page.is_visible("#view-settings"))
    page.fill("#setting-total-count", "0")
    page.click("#settings-submit")
    check("0回のような基準は保存しない", page.is_visible("#settings-error"))
    page.fill("#setting-total-count", "4")
    page.click("#settings-submit")
    page.wait_for_timeout(200)
    page.click(".main-nav [data-view=list]")
    page.click("#vehicle-table-body tr:has-text('V-011')")
    check("基準を「4回以上」にすると、3回の車には警告が出ない", "修理が多い車両です" not in page.inner_text("#detail-warning-text"))
    page.click(".header-settings")
    page.click("#settings-default")
    page.click("#settings-submit")
    page.wait_for_timeout(200)
    page.click(".main-nav [data-view=dashboard]")
    check("初期値に戻すと、期限のカードの説明も30日に戻る", page.inner_text("#hint-shaken").startswith("30日"))

    print("説明の表示")
    page.click(".main-nav [data-view=dashboard]")
    check("車両があると、説明はダッシュボードの下で閉じている", page.evaluate("document.getElementById('about-app').classList.contains('is-bottom') && !document.getElementById('about-app').open"))
    page.click(".header-settings")
    page.uncheck("#setting-show-about")
    page.click(".main-nav [data-view=dashboard]")
    check("設定で外すと、説明を表示しない", not page.is_visible("#about-app"))
    page.click(".header-settings")
    page.check("#setting-show-about")
    page.click(".main-nav [data-view=dashboard]")
    check("設定で戻すと、また表示する", page.is_visible("#about-app"))

    print("設定：部署・保険会社の一覧")
    page.click(".header-settings")
    depts = "[data-master=depts]"
    page.fill(f"{depts} [data-master-add] input", "貸切バス部")
    page.click(f"{depts} [data-master-add] button")
    check("部署を追加すると、登録画面の選択肢にも出る", "貸切バス部" in page.eval_on_selector_all("#field-dept option", "os => os.map(o => o.value)"))
    used = page.evaluate("vehiclesUsingMaster('depts', '総務部').length")
    alerts = []
    dialog_hooks.clear()  # 前の確認で使われなかった処理を残さない
    dialog_hooks.append(lambda d: (alerts.append(d.message), d.accept()))
    page.click(f"{depts} li:has-text('総務部') .is-danger")
    page.wait_for_timeout(200)
    check("車が使っている部署は削除できない", alerts and "削除できません" in alerts[0] and "総務部" in page.inner_text(depts), " / ".join(alerts))
    dialog_hooks.append(lambda d: d.accept("総務課"))
    page.click(f"{depts} li:has-text('総務部') .btn-link:not(.is-danger)")
    page.wait_for_timeout(200)
    renamed = page.evaluate("[vehiclesUsingMaster('depts', '総務課').length, vehiclesUsingMaster('depts', '総務部').length]")
    check("部署の名前を変えると、その部署の車も新しい名前になる", renamed == [used, 0] and used > 0, f"{renamed} / {used}")
    dialog_hooks.append(lambda d: d.accept())
    page.click(f"{depts} li:has-text('貸切バス部') .is-danger")
    page.wait_for_timeout(200)
    check("使っていない部署は削除できる", "貸切バス部" not in page.inner_text(depts))
    dialog_hooks.append(lambda d: d.accept("総務部"))
    page.click(f"{depts} li:has-text('総務課') .btn-link:not(.is-danger)")
    page.wait_for_timeout(200)

    print("整備・修理")
    page.click(".main-nav [data-view=list]")
    page.click("#vehicle-table-body tr:has-text('V-003')")
    page.click(".tab-button[data-tab=repairs]")
    check("サンプルの修理の記録が出る", page.locator("#repair-list .repair-item").count() == 3)
    check("重要・高額の印が付く", "高額" in page.inner_text("#repair-list") and "重要度：重要" in page.inner_text("#repair-list"))
    page.click("#repair-add")
    page.click("#repair-submit")
    check("修理内容が空なら記録しない", page.is_visible("#repair-error"))
    page.select_option("#repair-category", "ブレーキ")
    page.fill("#repair-description", "ブレーキホース交換")
    page.fill("#repair-cost", "120000")
    page.click("#repair-submit")
    page.wait_for_timeout(200)
    check("記録すると一覧に増える", page.locator("#repair-list .repair-item").count() == 4)
    check("合計が増える", "566,000円" in page.inner_text("#repair-summary"), page.inner_text("#repair-summary"))
    page.click("#repair-list .repair-item >> nth=0 >> button:has-text('修正')")
    page.fill("#repair-cost", "110000")
    page.click("#repair-submit")
    page.wait_for_timeout(200)
    page.click(".tab-button[data-tab=history]")
    check("修正が変更履歴に残る", "費用を「120,000円」から「110,000円」に変更" in page.inner_text("#history-list"))
    page.click("#detail-edit")
    page.fill("#field-usage", "巡回・点検")
    page.click("#vehicle-form button[type=submit]")
    page.wait_for_timeout(300)
    page.click(".tab-button[data-tab=repairs]")
    check("車両を編集しても修理の記録は残る", page.locator("#repair-list .repair-item").count() == 4)
    kept = page.evaluate("(() => { const v = getVehicles().find((x) => x.id === 'V-003'); return [(v.mileageLogs || []).length, (v.taxPayments || []).length]; })()")
    check("車両を編集しても走行距離・自動車税の記録は残る", kept[0] == 6 and kept[1] >= 1, str(kept))
    page.click("#repair-list .repair-item >> nth=0 >> button:has-text('削除')")
    page.wait_for_timeout(200)
    check("削除すると一覧から消える", page.locator("#repair-list .repair-item").count() == 3)

    print("走行距離")
    page.click(".tab-button[data-tab=mileage]")
    latest = page.evaluate("latestMileage(getVehicles().find((v) => v.id === 'V-003')).km")
    check("サンプルの走行距離の記録と、1か月あたりの距離が出る", f"{latest:,} km" in page.inner_text("#mileage-summary") and "1か月あたり" in page.inner_text("#mileage-summary"), page.inner_text("#mileage-summary"))
    page.click("[data-record-add=mileage]")
    page.fill("#record-field-km", str(latest - 1000))
    msgs = []
    dialog_hooks.clear()
    dialog_hooks.append(lambda d: (msgs.append(d.message), d.dismiss()))
    page.click("#record-submit")
    page.wait_for_timeout(200)
    check("前の記録より少ない走行距離は確認が出る", msgs and "食い違って" in msgs[0], " / ".join(msgs))
    page.fill("#record-field-km", str(latest + 500))
    page.click("#record-submit")
    page.wait_for_timeout(200)
    check("走行距離を記録すると最新が変わる", f"{latest + 500:,} km" in page.inner_text("#mileage-summary"), page.inner_text("#mileage-summary"))
    page.click(".tab-button[data-tab=repairs]")
    page.click("#repair-add")
    page.fill("#repair-description", "オイル交換")
    page.select_option("#repair-severity", "軽微")
    page.fill("#repair-mileage", str(latest + 800))
    page.click("#repair-submit")
    page.wait_for_timeout(200)
    page.click(".tab-button[data-tab=mileage]")
    check("修理の記録に入れた走行距離も並ぶ", "修理の記録から" in page.inner_text("#mileage-list") and f"{latest + 800:,} km" in page.inner_text("#mileage-summary"))

    print("自動車税")
    page.click(".tab-button[data-tab=tax]")
    page.click("[data-record-add=tax]")
    page.fill("#record-field-amount", "20500")
    fy = page.evaluate("taxFiscalYear(todayString())")
    page.select_option("#record-field-fiscalYear", str(fy + 1))
    page.click("#record-submit")
    page.wait_for_timeout(200)
    check("自動車税の納付を記録できる", f"{fy + 1}年度" in page.inner_text("#tax-list"), page.inner_text("#tax-list"))
    check("記録すると変更履歴に残る", page.evaluate("getVehicles().find((v) => v.id === 'V-003').history[0].note").startswith("自動車税の納付を記録"))
    # 売却・廃車の年度より後の分を払っていたら知らせる（きっかけの「廃車後も払い続けていた」）
    issue = page.evaluate("""() => {
      const v = structuredClone(getVehicles().find((x) => x.id === 'V-003'));
      v.status = '廃車'; v.disposal = { date: `${taxFiscalYear(todayString())}-04-10` };
      return getVehicleIssues(v).map((i) => i.title);
    }""")
    check("廃車のあとの年度の自動車税を払っていたら知らせる", any("廃車のあとも自動車税" in t for t in issue), " / ".join(issue))
    missing = page.evaluate("getVehicleIssues(getVehicles().find((v) => v.id === 'V-014')).map((i) => i.type)")
    month = int(page.evaluate("todayString().slice(5, 7)"))
    check("納期限を過ぎて今年度の記録がない車を知らせる（4・5月は知らせない）", ("tax-missing" in missing) == (month not in (4, 5)), str(missing))

    print("定期点検")
    page.click(".main-nav [data-view=dashboard]")
    panel = page.inner_text("#inspection-panel")
    check("ダッシュボードに、点検の時期を過ぎた車・近い車が出る", page.is_visible("#inspection-panel") and "V-011" in panel and "V-009" in panel and "V-015" not in panel, panel[:200])
    page.click("#inspection-list .item-row:has-text('V-011')")
    check("車両カルテに点検の時期を過ぎた警告が出る", "定期点検（3か月）の時期を" in page.inner_text("#detail-warning-text"), page.inner_text("#detail-warning-text")[:120])
    v11 = page.evaluate("getVehicles().find((v) => v.id === 'V-011')")
    page.click(".tab-button[data-tab=repairs]")
    page.click("#repair-add")
    page.select_option("#repair-category", "定期点検")
    check("修理箇所を定期点検にすると、重要度が軽微になる", page.input_value("#repair-severity") == "軽微")
    page.fill("#repair-cost", "18700")
    page.click("#repair-submit")
    page.wait_for_timeout(200)
    check("点検を記録すると、次の点検が3か月後になる", page.evaluate("nextInspection(getVehicles().find((v) => v.id === 'V-011')).due") == page.evaluate("addMonths(todayString(), 3)"))
    check("点検は修理の多さの警告に数えない", page.evaluate("repairAlertIssues(getVehicles().find((v) => v.id === 'V-011')).length") == page.evaluate("repairAlertIssues({ ...getVehicles().find((v) => v.id === 'V-011'), repairs: getVehicles().find((v) => v.id === 'V-011').repairs.filter((r) => !isInspection(r)) }).length"))
    check("月末の日付も正しく進む", page.evaluate("addMonths('2026-11-30', 3)") == "2027-02-28")

    print("報告")
    page.click(".main-nav [data-view=report]")
    check("サンプルの報告グループが3つある", page.locator("#group-list li").count() == 3)
    page.select_option("#report-group", label="しまえなが町 路線バス（委託）")
    page.select_option("#report-year", index=1)
    # サンプルの修理の日付は「今日から何日前」で決まるため、正解の数字は日付で変わる。修理の記録から数え直した値と比べる
    expected = page.evaluate("""() => {
        const group = getReportGroups().find((g) => g.name === "しまえなが町 路線バス（委託）");
        const year = Number(document.getElementById("report-year").value);
        const months = fiscalYearMonths(year, group.startMonth);
        const repairs = getVehicles().filter((v) => (v.reportGroups || []).includes(group.id))
            .flatMap((v) => v.repairs || []).filter((r) => months.includes(r.date.slice(0, 7)) && !isInspection(r));
        return { count: repairs.length, cost: repairs.reduce((t, r) => t + (Number(r.cost) || 0), 0) };
    }""")
    summary_text = page.inner_text(".report-summary")
    check("前の年度の修理回数と費用が集計される",
          expected["count"] > 0 and f"{expected['count']}回" in summary_text and f"{expected['cost']:,}円" in summary_text, summary_text)
    with page.expect_download() as download:
        page.click("#report-csv-summary")
    summary_csv = pathlib.Path(download.value.path()).read_bytes().decode("utf-8-sig")
    check("集計のCSVに月別・車両別の合計が入る", f"合計,{expected['count']},{expected['cost']}" in summary_csv)

    print("登録の取り消し")
    page.click(".main-nav [data-view=list]")
    page.click(f"#vehicle-table-body tr:has-text('{new_id}')")
    page.click("#detail-cancel")
    page.fill("#cancel-reason", "試験のため")
    page.click("#cancel-submit")
    page.wait_for_timeout(200)
    check("取り消すと「登録取消」になる", page.inner_text("#detail-status") == "登録取消")
    page.click(".main-nav [data-view=list]")
    check("取り消した車両は一覧に出ない", new_id not in page.inner_text("#vehicle-table-body"))

    print("重複の統合")
    page.click("#vehicle-table-body tr:has-text('V-015')")
    both = page.evaluate("getVehicles().filter((v) => ['V-009', 'V-015'].includes(v.id)).reduce((n, v) => n + (v.repairs || []).length, 0)")
    page.click("#detail-warning-text button:has-text('1台にまとめる')")
    page.click("#merge-submit")
    page.wait_for_timeout(300)
    check("まとめると、もう一方のIDが「まとめる前の車両ID」に残る", "まとめる前の車両ID" in page.inner_text("#panel-basic"))
    page.click(".tab-button[data-tab=repairs]")
    check("まとめると、両方の修理の記録が残る", page.locator("#repair-list .repair-item").count() == both)

    print("CSVの一括取込")
    csv = (
        "これまでの管理番号,車種,ナンバー,使用部署,稼働状態,車検満了日,所有／リース,リース開始日,リース終了日,保険契約,売却日・廃車日,売却先・引取業者,売却金額（円）\r\n"
        "号車 1,日野 ポンチョ,札幌200 か 1-01,運行管理部,稼働中,令和10年1月1日,リース,R7.1.1,2030/1/1,なし,,,\r\n"
        "号車 2,,札幌200 か 1-02,運行管理部,稼働中,2028/1/1,所有,,,なし,,,\r\n"
        "号車 3,日野 リエッセ,札幌200 か 1-03,運行管理部,売却済,,所有,,,なし,令和8年10月1日,北斗オートセンター,\"350,000\"\r\n"
    ).encode("cp932")
    with tempfile.NamedTemporaryFile(suffix=".csv", delete=False) as f:
        f.write(csv)
    page.click(".main-nav [data-view=list]")
    page.click("#open-import")
    page.set_input_files("#import-file", f.name)
    page.wait_for_timeout(300)
    check("取り込める行とエラーの行を分ける", "取り込める車両：2台" in page.inner_text("#import-summary"), page.inner_text("#import-summary"))
    page.click("#import-submit")
    page.wait_for_timeout(300)
    imported = page.evaluate("getVehicles().find(v => v.legacyNumber === '号車 1')")
    check("取り込んだ車両がリースとして入る", bool(imported) and imported["ownership"] == "リース")
    check("和暦の日付が読める", bool(imported) and imported["shakenExpiresAt"] == "2028-01-01" and imported["lease"]["start"] == "2025-01-01")
    sold = page.evaluate("getVehicles().find(v => v.legacyNumber === '号車 3')")
    check("売却の情報も取り込める", bool(sold) and sold["disposal"]["date"] == "2026-10-01" and sold["disposal"]["amount"] == "350000")

    print("CSVでまとめて更新・記録の追加（貼り付け）")
    before = page.evaluate("(() => { const v = getVehicles().find((x) => x.id === 'V-001'); return { end: v.insurance.period.end, model: v.model, shaken: v.shakenExpiresAt, repairs: (v.repairs || []).length, tax: (v.taxPayments || []).length }; })()")
    def paste_import(mode, text):
        page.click("#open-import")
        page.check(f"input[name=import-mode][value={mode}]")
        page.fill("#import-paste", text)
        page.click("#import-paste-read")
        page.wait_for_timeout(200)
    # Excelから貼り付けたタブ区切り。保険の終了日と保険料だけ。空欄は変えない
    paste_import("update", "社内車両ID\t車種\t保険の契約終了日\t保険料\nV-001\t\t2028/5/26\t101200\nV-002\t\t\t\nV-999\t\t2028/1/1\t1\n")
    summary = page.inner_text("#import-summary")
    preview = page.inner_text("#import-preview")
    check("更新：変わる車・変わらない車・エラーを分けて見せる", "更新する車両：1台" in summary and "変更なし：1台" in summary and "エラーのある行：1行" in summary, summary)
    check("更新：取り込む前に、変わる内容を見せる", "保険の契約終了日" in preview and "2028年5月26日" in preview and "101,200円" in preview, preview)
    page.click("#import-submit")
    page.wait_for_timeout(300)
    after = page.evaluate("(() => { const v = getVehicles().find((x) => x.id === 'V-001'); return { end: v.insurance.period.end, premium: v.insurance.premium, model: v.model, shaken: v.shakenExpiresAt, repairs: (v.repairs || []).length, tax: (v.taxPayments || []).length, note: v.history[0].note }; })()")
    check("更新：入力した欄だけ変わる", after["end"] == "2028-05-26" and after["premium"] == "101200", str(after))
    check("更新：空欄の欄や記録は消えない", after["model"] == before["model"] and after["shaken"] == before["shaken"] and after["repairs"] == before["repairs"] and after["tax"] == before["tax"], f"{before} / {after}")
    check("更新：変更履歴に残る", after["note"].startswith("CSVでまとめて更新"), after["note"][:40])
    # 自動車税：税額・納付日が空の行は何もしない。同じ年度がもうある車は取り込まない
    fy = page.evaluate("taxFiscalYear(todayString())")
    has_fy = page.evaluate(f"getVehicles().find((v) => v.id === 'V-001').taxPayments.some((p) => p.fiscalYear === '{fy}')")
    paste_import("tax", f"社内車両ID\tナンバー\t年度\t種類\t税額\t納付日\nV-001\t\t{fy}\t自動車税\t16000\t{fy}/5/20\nV-014\t\t{fy}\t自動車税\t16000\t{fy}/5/20\nV-006\t\t{fy}\t\t\t\n")
    summary = page.inner_text("#import-summary")
    check("自動車税：同じ年度の記録がある車は取り込まない", (f"追加する記録：{1 if has_fy else 2}件" in summary) and (("取り込まない行：1行" in summary) == has_fy), summary)
    page.click("#import-submit")
    page.wait_for_timeout(300)
    counts = page.evaluate("['V-001', 'V-014'].map((id) => getVehicles().find((v) => v.id === id).taxPayments.length)")
    check("自動車税：記録が追加され、今までの記録も残る", counts[0] == before["tax"] + (0 if has_fy else 1) and counts[1] >= 2, str(counts))
    # 走行距離：ナンバーでも車を見つけられる
    plate = page.evaluate("getVehicles().find((v) => v.id === 'V-001').plate")
    paste_import("mileage", f"ナンバー\t日付\t走行距離（km）\n{plate}\t2099/1/1\t999999\n")
    check("走行距離：ナンバーで車を見つけて追加できる", "追加する記録：1件" in page.inner_text("#import-summary"), page.inner_text("#import-summary"))
    page.click("#import-submit")
    page.wait_for_timeout(300)
    check("走行距離：記録が追加される", page.evaluate("latestMileage(getVehicles().find((v) => v.id === 'V-001')).km") == 999999)
    # 書き出した一覧を「追加」で取り込むと二重登録になるので止める
    page.click("#open-import")
    page.check("input[name=import-mode][value=add]")
    page.fill("#import-paste", "社内車両ID\t車種\tナンバー\t使用部署\nV-001\tトヨタ ハイエース\t札幌400 さ 21-87\t総務部\n")
    page.click("#import-paste-read")
    page.wait_for_timeout(200)
    check("社内車両IDの入ったCSVは「追加」で取り込まず、更新を案内する", "今の車の情報を更新" in page.inner_text("#import-error"))
    page.click("#import-close")

    print("スマホ幅")
    page.set_viewport_size({"width": 390, "height": 844})
    page.click(".main-nav [data-view=list]")
    check("一覧が横にはみ出さない", not page.evaluate("document.documentElement.scrollWidth > innerWidth"))

    print("自賠責・初度登録年月")
    check("自賠責が車検より前に切れる車を知らせる", "自賠責保険が車検満了日より前に切れます" in " ".join(page.evaluate("getVehicleIssues(getVehicles().find((v) => v.id === 'V-002')).map((i) => i.title)")))
    check("車の年数を出す", page.evaluate("vehicleAge('2020-03', '2026-12-29')") == "6年9か月" and page.evaluate("vehicleAge('2026-10', '2026-12-29')") == "2か月")
    check("初度登録年月は和暦も読める", page.evaluate("[normalizeImportMonth('令和3年5月'), normalizeImportMonth('2021/5'), normalizeImportMonth('R3.5'), normalizeImportMonth('13月')]") == ["2021-05", "2021-05", "2021-05", None])

    print("年間の車両費")
    page.click(".main-nav [data-view=report]")
    fy = page.evaluate("taxFiscalYear(todayString())")
    ranking = page.evaluate(f"costRanking({fy}).map((r) => [r.vehicle.id, r.cost.total])")
    first_row = page.inner_text(".cost-panel tbody tr >> nth=0")
    check("報告画面に、1台ごとの年間の車両費が多い順に出る", ranking[0][0] in first_row and f"{ranking[0][1]:,}" in first_row and all(ranking[i][1] >= ranking[i + 1][1] for i in range(len(ranking) - 1)), first_row.replace("\t", " "))
    v = page.evaluate(f"(() => {{ const v = getVehicles().find((x) => x.id === 'V-011'); return vehicleAnnualCost(v, {fy}); }})()")
    expected_repair = page.evaluate(f"getVehicles().find((x) => x.id === 'V-011').repairs.filter((r) => !isInspection(r) && r.date >= '{fy}-04-01' && r.date <= '{fy + 1}-03-31').reduce((t, r) => t + (Number(r.cost) || 0), 0)")
    check("年間の車両費：修理費は修理だけ、点検は別に数える", v["repair"] == expected_repair and v["total"] == v["tax"] + v["insurance"] + v["repair"] + v["inspection"], str(v))
    with page.expect_download() as download:
        page.click("#cost-csv")
    cost_csv = pathlib.Path(download.value.path()).read_bytes().decode("utf-8-sig")
    check("年間の車両費をCSVで書き出せる", "合計（円）" in cost_csv and ranking[0][0] in cost_csv)
    page.click(".cost-panel tbody tr:has-text('V-011')")
    page.click(".tab-button[data-tab=cost]")
    check("車両カルテの「年間の費用」タブに、3年度分の表が出る", f"{fy}年度" in page.inner_text("#cost-table") and f"{fy - 2}年度" in page.inner_text("#cost-table") and f"{v['total']:,}" in page.inner_text("#cost-table"))

    print("バックアップと戻し")
    page.click(".header-settings")
    before_count = page.evaluate("getVehicles().length")
    with page.expect_download() as download:
        page.click("#backup-save")
    backup_path = download.value.path()
    check("バックアップを保存すると、保存した日時が出る", "最後にバックアップを保存した日時" in page.inner_text("#backup-last"))
    page.evaluate("saveVehicles(getVehicles().slice(0, 1))")
    page.set_input_files("#backup-file", str(backup_path))
    page.wait_for_timeout(800)
    check("バックアップから戻すと、車両の数が元に戻る", page.evaluate("getVehicles().length") == before_count, str(page.evaluate("getVehicles().length")))
    bad = pathlib.Path(tempfile.gettempdir()) / "not-a-backup.json"
    bad.write_text('{"hello": 1}', encoding="utf-8")
    msgs = []
    dialog_hooks.clear()
    dialog_hooks.append(lambda d: (msgs.append(d.message), d.accept()))
    page.click(".header-settings")
    page.set_input_files("#backup-file", str(bad))
    page.wait_for_timeout(300)
    check("車両カルテのバックアップでないファイルは戻さない", msgs and "バックアップではない" in msgs[0] and page.evaluate("getVehicles().length") == before_count, " / ".join(msgs))

    print("お試し版の注意・データを消す")
    page.set_viewport_size({"width": 1280, "height": 900})
    check("お試し版の注意が出ている", "お試し版です" in page.inner_text(".trial-note"))
    page.evaluate("localStorage.setItem('other-page-data', 'keep')")
    page.click(".header-settings")
    page.click("#reset-data")
    page.wait_for_timeout(500)
    check("データを消すと、車両が0台になり「はじめに」に戻る", page.evaluate("getVehicles().length") == 0 and page.is_visible("#getting-started"))
    check("同じサイトのほかのページのデータは消さない", page.evaluate("localStorage.getItem('other-page-data')") == "keep")

    check("画面でエラーが起きていない", not errors, "; ".join(errors))
    browser.close()

print()
if failures:
    print(f"NG：{len(failures)}件 → " + "、".join(failures))
    sys.exit(1)
print("OK：すべての確認が通りました")
