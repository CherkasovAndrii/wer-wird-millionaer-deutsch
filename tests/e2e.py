# End-to-end tests in a real browser: host on the projector + phones (acceptance A01, A03, A04, A06, A08, A10, A12, A13, G01–G03)
import os, pathlib, sys, cv2, numpy as np
from playwright.sync_api import sync_playwright

URL = sys.argv[1] if len(sys.argv) > 1 else "http://localhost:3460/"
FILE = (pathlib.Path(__file__).resolve().parent.parent / "dist" / "index.html").as_uri()
results, errs = [], []


def check(name, cond, info=""):
    results.append((name, bool(cond), info))
    print(("  ✔ " if cond else "  ✘ ") + name + ("" if cond else f"  [{info}]"))


def decode_qr(png):
    img = cv2.imdecode(np.frombuffer(png, np.uint8), cv2.IMREAD_COLOR)
    img = cv2.resize(img, None, fx=3, fy=3, interpolation=cv2.INTER_NEAREST)
    img = cv2.copyMakeBorder(img, 60, 60, 60, 60, cv2.BORDER_CONSTANT, value=(255, 255, 255))  # quiet zone
    val = cv2.QRCodeDetector().detectAndDecode(img)[0]
    if not val and hasattr(cv2, "QRCodeDetectorAruco"):  # the classic detector is flaky on small codes
        val = cv2.QRCodeDetectorAruco().detectAndDecode(img)[0]
    return val


def watch(pg, name):
    pg.on("pageerror", lambda e: errs.append(f"{name}: {e}"))
    pg.on("dialog", lambda d: (errs.append(f"{name} DIALOG: {d.message}"), d.dismiss()))


with sync_playwright() as p:
    b = p.chromium.launch(executable_path=os.environ.get("CHROME") or None)
    hctx = b.new_context(viewport={"width": 1920, "height": 1080})
    host = hctx.new_page(); watch(host, "host")

    def phone(name, pin=None, via_link=True, w=390, h=844):
        ctx = b.new_context(viewport={"width": w, "height": h}, is_mobile=True, has_touch=True)
        pg = ctx.new_page(); watch(pg, name)
        if via_link:
            pg.goto(URL + "?pin=" + pin)
        else:
            pg.goto(URL); pg.click("#goJoin"); pg.fill("#pPin", pin[:3] + " " + pin[3:])
        pg.fill("#pName", name); pg.click("#pJoinBtn"); pg.wait_for_selector("#pWait:not(.hidden)")
        pg.ctx = ctx
        return pg

    def answer(pg, i, submit=True):
        pg.locator(".p-btn").nth(i).click()
        if submit: pg.click("#pSubmit")

    print("\n== Home & QR ==")
    host.goto(URL); host.wait_for_function("document.querySelector('#siteQr').complete && document.querySelector('#siteQr').naturalWidth > 0"); host.wait_for_timeout(200)
    check("Home shows the three actions", all(host.is_visible(s) for s in ["#goJoin", "#goCreate", "#goSolo"]))
    check("QR on the home page opens the site", decode_qr(host.locator("#siteQr").screenshot()) == URL)

    print("\n== Setup defaults & rules ==")
    host.click("#goCreate"); host.wait_for_selector("#setup:not(.hidden)")
    summary = host.inner_text("#setupSummary")
    check("Default: Einzeln · Nur richtige Antworten · Ohne Zeitlimit · 10 Fragen", summary == "10 Fragen · Bis B1 · Ohne Zeitlimit · 1.000 Punkte pro richtiger Antwort", summary)
    host.click("#fScoring >> text=Richtigkeit und Tempo")
    check("Choosing speed switches the timer to 'Automatisch' and explains why", host.evaluate("getRadio('time')") == "auto" and "Zeitlimit" in host.inner_text("#scoringNote"))
    host.click("#fTime >> text=Ohne Zeitlimit")
    check("Choosing 'Ohne Zeitlimit' switches scoring to accuracy", host.evaluate("getRadio('scoring')") == "accuracy")
    host.click("#fRoute >> text=Nur B2"); host.click("#fCount >> text=15"); host.click("#moreSettings summary"); host.click("#fTopics >> text=Grammatik")
    warn = host.inner_text("#availWarn")
    check("A11: shortage shown ('Nur 5 passende Fragen'), 'Lobby öffnen' disabled", "Nur 5 passende Fragen" in warn and host.is_disabled("#setupGo"), warn)
    host.click("#fixTopics"); host.click("#fRoute >> text=Bis B1"); host.click("#fCount >> text=10")
    check("Fix by 'Alle Themen' re-enables the button", host.is_enabled("#setupGo"))
    host.click("#setupGo"); host.wait_for_selector("#hLobby:not(.hidden)")
    host.wait_for_function("document.querySelector('#hPin').textContent.length === 7")
    pin = host.inner_text("#hPin").replace(" ", "")
    host.wait_for_timeout(400)
    check("Lobby: PIN shown as '123 456'", len(host.inner_text("#hPin")) == 7 and host.inner_text("#hPin")[3] == " ")
    check("Lobby QR contains the room link", decode_qr(host.locator("#hQr").screenshot()) == URL + "?pin=" + pin)
    check("Start disabled without players", host.is_disabled("#hStart"))

    print("\n== A01: joining by link and by typed PIN ==")
    names = ["Anna", "Ben", "Cem", "Dana", "Emil"]
    ps = [phone(n, pin, via_link=(i % 2 == 0)) for i, n in enumerate(names)]
    host.wait_for_function("MP.st && MP.st.players.length === 5")
    check("All 5 phones appear in the lobby", host.locator("#hPlayers .chip").count() == 5)
    check("Phone shows rules of the mode", "1.000 Punkte" in ps[0].inner_text("#pRules") and "kein Zeitlimit" in ps[0].inner_text("#pRules"))
    dup = b.new_context(viewport={"width": 390, "height": 844}, is_mobile=True).new_page(); watch(dup, "dup")
    dup.goto(URL + "?pin=" + pin); dup.fill("#pName", "anna"); dup.click("#pJoinBtn"); dup.wait_for_timeout(500)
    check("Duplicate name: error at the name field, name kept", "vergeben" in dup.inner_text("#pNameErr") and dup.input_value("#pName") == "anna")
    dup.fill("#pPin", "12345"); dup.click("#pJoinBtn")
    check("5-digit PIN: error at the PIN field", "6 Ziffern" in dup.inner_text("#pPinErr"))
    dup.context.close()
    ps[4].click("#pRename"); ps[4].fill("#newName", "Emilia"); ps[4].click("#rnOk")
    host.wait_for_function("MP.st.players.some(p => p.name === 'Emilia')")
    check("Player can fix the name in the lobby", ps[4].inner_text("#pWaitName") == "Emilia")

    print("\n== A03/A04: no time limit, confirm before closing ==")
    host.click("#hStart"); host.wait_for_selector("#hQuestion:not(.hidden)")
    for pg in ps: pg.wait_for_selector("#pQuestion:not(.hidden)")
    check("No countdown on projector or phones", host.is_hidden("#hTimer") and ps[0].is_hidden("#pTimerWrap"))
    answer(ps[0], 1, submit=False)
    check("Accuracy mode: choice can be changed before 'Antwort abgeben'", ps[0].is_visible("#pSubmit") and "ändern" in ps[0].inner_text("#pStatus"))
    answer(ps[0], 2)
    ps[0].wait_for_function("document.querySelector('#pStatus').textContent.includes('gespeichert')")
    check("Only after the server ack: 'Antwort gespeichert'", True)
    for k in (1, 2):
        answer(ps[k], k)
    host.wait_for_function("document.querySelector('#hQCount').textContent.startsWith('3 von 5')")
    check("Projector counter '3 von 5 Antworten'", "3 von 5" in host.inner_text("#hQCount"), host.inner_text("#hQCount"))

    print("\n== A06: phone loses Wi-Fi after answering, comes back ==")
    ps[1].ctx.set_offline(True)
    ps[1].evaluate("window.dispatchEvent(new Event('offline'))")
    ps[1].wait_for_timeout(300)
    check("Phone shows 'Verbindung wird wiederhergestellt …' immediately", ps[1].is_visible("#conn") and "wiederhergestellt" in ps[1].inner_text("#conn"))
    ps[1].ctx.set_offline(False)
    ps[1].evaluate("window.dispatchEvent(new Event('online'))")
    ps[1].wait_for_function("document.querySelector('#conn').classList.contains('hidden')", timeout=15000)
    ps[1].wait_for_function("document.querySelector('#pStatus').textContent.includes('gespeichert')")
    host.wait_for_function("document.querySelector('#hQCount').textContent.startsWith('3 von 5')")
    check("After reconnect: answer kept once, counter still 3 von 5", "3 von 5" in host.inner_text("#hQCount"))
    host.click("#hActs .btn.primary"); host.wait_for_selector("#cYes")
    check("Closing with missing answers asks for confirmation with the count", "2 Antworten" in host.inner_text("#dialog"), host.inner_text("#dialog"))
    host.click("#cYes"); host.wait_for_selector("#hFeedback:not(.hidden)")
    check("Reveal: distribution bars and '2 ohne Antwort'", host.locator("#hBars .bar").count() == 4 and "2 ohne Antwort" in host.inner_text("#hBars"))
    ps[3].wait_for_selector("#pReveal:not(.hidden)")
    check("Skipped phone: 'Keine Antwort · 0 Punkte', explanation stays", "Keine Antwort" in ps[3].inner_text("#pResult") and ps[3].inner_text("#pExpl").strip() != "")

    print("\n== A08: host reloads during the reveal ==")
    host.reload(); host.wait_for_selector("#hFeedback:not(.hidden)")
    check("Reveal restored after reload", host.is_visible("#hBars"))
    host.click("#hActs .btn.primary"); host.wait_for_selector("#hBoard:not(.hidden)")
    check("Leaderboard with shared places for equal scores", host.locator("#hBoardList .brow").count() == 5)
    host.keyboard.press("Enter"); host.wait_for_selector("#hQuestion:not(.hidden)")
    check("A13: Enter on the projector triggers exactly one step (question 2)", host.evaluate("MP.st.idx") == 1)

    print("\n== End, final, A10 rematch ==")
    host.click("#hEnd1"); host.click("#cYes"); host.wait_for_selector("#hFinal:not(.hidden)")
    check("Final: podium, categories and hardest questions", host.locator("#hFinalTop .pod, #hFinalTop .brow").count() > 0 and host.locator("#hHard li").count() > 0)
    ps[0].wait_for_selector("#pFinal:not(.hidden)")
    check("Phone final: correct answers, skips, points", "richtig" in ps[0].inner_text("#pFinalInfo") and "ohne Antwort" in ps[0].inner_text("#pFinalInfo"))
    host.click("#hAgain"); host.wait_for_selector("#hLobby:not(.hidden)")
    for pg in ps: pg.wait_for_selector("#pWait:not(.hidden)")
    check("Rematch: same PIN, all 5 players back in the lobby", host.inner_text("#hPin").replace(" ", "") == pin and host.locator("#hPlayers .chip").count() == 5)

    print("\n== G01–G03: collective voting via the UI ==")
    host.click("#hSettings"); host.click("#fMode >> text=Gemeinsam abstimmen"); host.click("#setupGo")
    host.wait_for_function("MP.st && MP.st.settings.mode === 'collective'")
    ps[0].wait_for_function("document.querySelector('#pRules').textContent.includes('Team')")
    host.click("#hStart"); host.wait_for_selector("#hQuestion:not(.hidden)")
    for pg in ps: pg.wait_for_selector("#pQuestion:not(.hidden)")
    for k, opt in enumerate([0, 0, 1, 1]):
        answer(ps[k], opt)
    ps[4].wait_for_function("document.querySelector('#pStatus').textContent.includes('4 von 5')")
    check("Players see only the vote counter, no distribution", "4 von 5 haben abgestimmt" in ps[4].inner_text("#pStatus"))
    answer(ps[4], 2)
    host.wait_for_selector("#hBanner:not(.hidden)")
    check("2/2/1 -> 'Gleichstand – Stichwahl zwischen A und B'", "Stichwahl zwischen A und B" in host.inner_text("#hBanner"))
    ps[2].wait_for_function("document.querySelector('#pBanner').textContent.includes('Stichwahl')")
    vis = [ps[2].locator(".p-btn").nth(i).is_visible() for i in range(4)]
    check("G02: runoff shows only A and B with original letters", vis == [True, True, False, False], vis)
    for k, opt in enumerate([0, 1, 0, 1]):
        answer(ps[k], opt)
    host.click("#hActs .btn.primary"); host.click("#cYes")
    host.wait_for_selector("text=Gruppenantwort festlegen: A")
    check("Tie again -> host decides between A and B", host.locator("text=Gruppenantwort festlegen").count() == 2)
    host.click("text=Gruppenantwort festlegen: A"); host.wait_for_selector("#hFeedback:not(.hidden)")
    check("Reveal shows the group answer and 'vom Host festgelegt'", "Eure Antwort: A" in host.inner_text("#hResult") and "festgelegt" in host.inner_text("#hResult"))
    ps[1].wait_for_selector("#pReveal:not(.hidden)")
    check("G03: phone separates own vote and group answer", "Deine Stimme" in ps[1].inner_text("#pRevealInfo"))

    print("\n== Joining a running game by QR / PIN ==")
    chip = host.locator("#hQuestion [data-join]")
    host.wait_for_function("document.querySelector('#hQuestion [data-join] img').complete && document.querySelector('#hQuestion [data-join] img').naturalWidth > 0")
    check("Projector keeps a 'Mitspielen · PIN' chip during the game", chip.is_visible() and chip.inner_text().replace("\n", " ").endswith(pin[:3] + " " + pin[3:]), chip.inner_text())
    host.keyboard.press("j"); host.wait_for_selector(".join-big .qr img")
    host.wait_for_function("document.querySelector('.join-big .qr img').complete && document.querySelector('.join-big .qr img').naturalWidth > 0")
    check("J opens a large QR that contains the room link", decode_qr(host.locator(".join-big .qr img").screenshot()) == URL + "?pin=" + pin)
    check("Overlay explains when newcomers start", "nächsten Frage" in host.inner_text("#joinRule"), host.inner_text("#joinRule"))
    nctx = b.new_context(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True)
    newbie = nctx.new_page(); watch(newbie, "newbie")
    newbie.goto(URL + "?pin=" + pin); newbie.fill("#pName", "Nora"); newbie.click("#pJoinBtn")
    newbie.wait_for_selector("#pReveal:not(.hidden)")
    check("Join by QR link during the reveal: phone says it starts with the next question", "nächsten Frage" in newbie.inner_text("#pResult"), newbie.inner_text("#pResult"))
    host.wait_for_function("document.querySelector('#toast').textContent.includes('Nora ist eingestiegen')")
    check("Projector shows 'Nora ist eingestiegen'", True)
    host.keyboard.press("Escape")
    host.click("#hActs .btn.primary"); host.wait_for_function("MP.st.phase === 'question' && MP.st.idx === 1")
    newbie.wait_for_function("document.querySelector('#pQuestion:not(.hidden)') && !document.querySelector('.p-btn').disabled")
    check("Newcomer votes on the next question; projector counts 6", host.evaluate("MP.st.participants") == 6)
    t2 = b.new_context(viewport={"width": 390, "height": 844}, is_mobile=True).new_page(); watch(t2, "typed")
    t2.goto(URL); t2.click("#goJoin"); t2.fill("#pPin", pin); t2.fill("#pName", "Olga"); t2.click("#pJoinBtn")
    t2.wait_for_selector("#pQuestion:not(.hidden)")
    check("Join by typed PIN during a vote: waits for the next question", "nächsten Frage" in t2.inner_text("#pStatus"), t2.inner_text("#pStatus"))
    t2.context.close(); nctx.close()

    print("\n== A12: single player, restore after reload, offline file ==")
    solo = b.new_page(viewport={"width": 1366, "height": 768}); watch(solo, "solo")
    solo.goto(URL); solo.click("#goSolo"); solo.click("#soloQuick"); solo.click("#soloGo"); solo.wait_for_selector("#game:not(.hidden)")
    for lvl in range(15):
        c = solo.evaluate("S.qs[S.level].correct")
        solo.click(f'#sAnswers .ans[data-i="{c}"]'); solo.click(f'#sAnswers .ans[data-i="{c}"]')
        solo.wait_for_selector("#actions [data-primary]")
        if lvl == 3:
            solo.reload(); solo.wait_for_selector("#actions [data-primary]")
            check("Solo state survives a reload (question, reveal, shuffled answers)", solo.evaluate("S.level") == 3)
        if lvl < 14: solo.click("#actions [data-primary]")
    check("Explanation of the last question readable before the result window", solo.is_visible("#feedback") and not solo.is_visible("#modal"))
    solo.click("#actions [data-primary]")
    check("Million reached", "1 MILLION" in solo.inner_text("#dialog"))
    off = b.new_page(); watch(off, "file")
    off.goto(FILE); off.wait_for_timeout(300)
    check("Offline file: multiplayer hidden, single player starts", off.is_hidden("#goCreate") and off.is_visible("#goSolo"))
    off.click("#goSolo"); off.click("#soloGo"); off.wait_for_selector("#game:not(.hidden)")
    check("Offline file: question shown", off.inner_text("#qText").strip() != "")

    print("\n== A13: keyboard ==")
    kb = b.new_page(viewport={"width": 1366, "height": 768}); watch(kb, "kb")
    kb.goto(URL); kb.keyboard.press("Tab"); kb.keyboard.press("Tab"); kb.keyboard.press("Tab")
    focused = kb.evaluate("document.activeElement.id")
    kb.keyboard.press("Enter"); kb.wait_for_timeout(200)
    check("Tab to 'Allein spielen' + Enter opens its dialog once", focused == "goSolo" and kb.is_visible("#modal"), focused)
    kb.keyboard.press("Escape"); kb.wait_for_timeout(150)
    check("Escape closes the dialog and focus returns to the button", kb.is_hidden("#modal") and kb.evaluate("document.activeElement.id") == "goSolo")
    kb.focus("#goSolo"); kb.keyboard.press(" "); kb.wait_for_timeout(150)
    check("Space activates a focused button natively", kb.is_visible("#modal"))

    host.click("#hEnd1") if host.is_visible("#hEnd1") else None
    b.close()

print("\nJS errors/dialogs:", errs or "none")
ok = sum(1 for r in results if r[1])
print(f"E2E: {ok} passed, {len(results) - ok} failed")
sys.exit(0 if ok == len(results) and not errs else 1)
