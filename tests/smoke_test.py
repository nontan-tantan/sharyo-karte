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
    page.click("#vehicle-form button[type=submit]")
    page.wait_for_timeout(300)
    check("更新すると警告が消える", not page.is_visible("#detail-warning"))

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
            .flatMap((v) => v.repairs || []).filter((r) => months.includes(r.date.slice(0, 7)));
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
    page.click("#detail-warning-text button:has-text('1台にまとめる')")
    page.click("#merge-submit")
    page.wait_for_timeout(300)
    check("まとめると、もう一方のIDが「まとめる前の車両ID」に残る", "まとめる前の車両ID" in page.inner_text("#panel-basic"))
    page.click(".tab-button[data-tab=repairs]")
    check("まとめると、両方の修理の記録が残る", page.locator("#repair-list .repair-item").count() == 2)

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

    print("スマホ幅")
    page.set_viewport_size({"width": 390, "height": 844})
    page.click(".main-nav [data-view=list]")
    check("一覧が横にはみ出さない", not page.evaluate("document.documentElement.scrollWidth > innerWidth"))

    check("画面でエラーが起きていない", not errors, "; ".join(errors))
    browser.close()

print()
if failures:
    print(f"NG：{len(failures)}件 → " + "、".join(failures))
    sys.exit(1)
print("OK：すべての確認が通りました")
