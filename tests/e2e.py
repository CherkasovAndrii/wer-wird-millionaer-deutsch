import os
import pathlib
# End-to-end tests in a real browser (host on the projector + phones)
import sys, time, cv2, numpy as np
from playwright.sync_api import sync_playwright
URL = sys.argv[1] if len(sys.argv) > 1 else "http://localhost:3460/"
results = []
def check(name, cond, info=""):
    results.append((name, bool(cond), info)); print(("  ✔ " if cond else "  ✘ ") + name + ("" if cond else f"  [{info}]"))
def decode_qr(png_bytes):
    img = cv2.imdecode(np.frombuffer(png_bytes, np.uint8), cv2.IMREAD_COLOR)
    val, pts, _ = cv2.QRCodeDetector().detectAndDecode(img)
    return val

with sync_playwright() as p:
    b = p.chromium.launch(executable_path=os.environ.get("CHROME") or None)
    errs = []
    hc = b.new_context(viewport={"width": 1920, "height": 1080}); host = hc.new_page()
    host.on("pageerror", lambda e: errs.append("host: " + str(e)))
    host.on("dialog", lambda d: (errs.append("DIALOG: " + d.message), d.dismiss()))
    host.goto(URL); host.wait_for_timeout(500)

    print("\n== QR codes ==")
    v = decode_qr(host.locator(".qrCard img").screenshot())
    check("QR in the menu is readable and opens the site", v == URL, v)

    print("\n== Lobby via the UI ==")
    host.click("#mpHost"); host.click("#msQuiz [data-q=b1]"); host.click("#msCount [data-c='10']"); host.click("#msGo")
    host.wait_for_selector("#hPin:not(:empty)"); pin = host.inner_text("#hPin").replace(" ", "")
    host.wait_for_timeout(500)
    v = decode_qr(host.locator("#hQr").screenshot())
    check("QR in the lobby is readable and contains the PIN", v == URL + "?pin=" + pin, v)
    check("Lobby shows the PIN large (6 digits)", len(pin) == 6 and pin.isdigit(), pin)

    phones = {}
    def phone(name, via_qr=True, w=390, h=844):
        c = b.new_context(viewport={"width": w, "height": h}, is_mobile=True, has_touch=True)
        pg = c.new_page(); pg.on("pageerror", lambda e, n=name: errs.append(n + ": " + str(e)))
        pg.on("dialog", lambda d: (errs.append("DIALOG: " + d.message), d.dismiss()))
        if via_qr: pg.goto(URL + "?pin=" + pin)
        else: pg.goto(URL); pg.click("#mpJoin"); pg.fill("#pPin", pin)
        pg.fill("#pName", name); pg.click("#pJoinBtn")
        phones[name] = (c, pg); return pg
    anna = phone("Anna"); ben = phone("Ben", via_qr=False); xss = phone("<img src=x onerror=alert(1)>")
    troll = phone("Troll")
    for pg in (anna, ben, xss, troll): pg.wait_for_selector("#pWait:not(.hidden)", timeout=5000)
    host.wait_for_timeout(400)
    chips = host.inner_text("#hChips")
    check("All 4 names appear live in the lobby", all(n in chips for n in ["Anna", "Ben", "Troll", "<img src=x onerr"]), chips)
    check("XSS name is shown as text, no script executed", host.locator("#hChips img").count() == 0 and not any("DIALOG" in e for e in errs))
    # kick via UI
    host.locator("#hChips .chip", has_text="Troll").click(); host.click("#kYes")
    troll.wait_for_selector("#pJoin:not(.hidden)", timeout=4000)
    check("Kick by clicking the name: Troll is removed and sees a notice", "entfernt" in troll.inner_text("#pErr"), troll.inner_text("#pErr"))
    host.wait_for_timeout(300)
    check("Troll disappears from the lobby", "Troll" not in host.inner_text("#hChips"))
    # duplicate name via UI
    dup = phone("anna"); dup.wait_for_timeout(700)
    check("Duplicate name shows an error on the phone", "vergeben" in dup.inner_text("#pErr"), dup.inner_text("#pErr"))
    # wrong PIN
    c = b.new_context(viewport={"width": 390, "height": 844}); bad = c.new_page(); bad.goto(URL); bad.click("#mpJoin")
    bad.fill("#pPin", "12345"); bad.fill("#pName", "X"); bad.click("#pJoinBtn")
    check("5-digit PIN is caught in the browser already", "6 Ziffern" in bad.inner_text("#pErr"))
    bad.fill("#pPin", "000000"); bad.click("#pJoinBtn"); bad.wait_for_timeout(600)
    check("Unknown PIN shows an error", "PIN" in bad.inner_text("#pErr"), bad.inner_text("#pErr"))
    # keyboard: typing "f" in the name field must not toggle fullscreen
    bad.fill("#pName", ""); bad.type("#pName", "Ffff+-")
    check("Typing f/+/- in the name field triggers no shortcuts", bad.input_value("#pName") == "Ffff+-" and bad.evaluate("scale") == 1)

    print("\n== Game ==")
    host.click("#hStart")
    for pg in (anna, ben, xss): pg.wait_for_selector("#pQuestion:not(.hidden)", timeout=5000)
    check("Question appears on projector and phones", host.inner_text("#hQText") == anna.inner_text("#pQText"))
    t1 = host.inner_text("#hTimer"); host.wait_for_timeout(1300); t2 = host.inner_text("#hTimer")
    check("Countdown runs on the projector", int(t2) < int(t1), f"{t1}->{t2}")
    # Ben loses network in the middle of a question
    bc = phones["Ben"][0]
    bc.set_offline(True); ben.wait_for_timeout(2500)
    anna.locator(".pBtn").nth(0).click(); xss.locator(".pBtn").nth(1).click()
    t0 = time.time(); host.wait_for_selector("#hQuestion:not(.hidden) #hFeedback:not(.hidden)", timeout=30000)
    check("Network lost without logout: reveal no later than the timer", time.time() - t0 < 25, round(time.time() - t0, 1))
    bc.set_offline(False)
    ben.wait_for_selector("#pReveal:not(.hidden)", timeout=10000)
    check("Ben is back in the game automatically after the network returns (reveal visible)", "Zeit abgelaufen" in ben.inner_text("#pResult") or "falsch" in ben.inner_text("#pResult"), ben.inner_text("#pResult"))
    # double-click on leaderboard
    host.locator("#hGo").dblclick(); host.wait_for_timeout(700)
    check("Double-click on \"Rangliste →\" shows the leaderboard (not skipped)", host.is_visible("#hBoard"), "board hidden")
    xs = host.inner_text("#hBoardList")
    check("XSS name shown as text in the leaderboard", host.locator("#hBoardList img").count() == 0 and "<img" in xs)
    # Enter key drives the host
    host.keyboard.press("Enter"); host.wait_for_selector("#hQuestion:not(.hidden)", timeout=4000)
    check("Enter on the laptop starts the next question", host.inner_text("#hQInfo").startswith("Frage 2"), host.inner_text("#hQInfo"))
    # 50:50 + fast double tap
    anna.click("#pFifty"); anna.wait_for_timeout(500)
    gone = anna.locator(".pBtn.gone").count()
    check("50:50 hides 2 answers on the phone", gone == 2, gone)
    vis = anna.locator(".pBtn:not(.gone)")
    vis.nth(0).click(); vis.nth(1).click(force=True)
    anna.wait_for_timeout(300)
    check("A second tap does not change the answer", anna.locator(".pBtn.sel").count() == 1)
    # host tab is closed (crash) and reopened
    host.close()
    host = hc.new_page(); host.on("pageerror", lambda e: errs.append("host2: " + str(e))); host.goto(URL); host.wait_for_timeout(500)
    check("After closing the host tab, \"resume game\" appears", host.is_visible("#mpResume"), "no button")
    host.click("#mpResume"); host.wait_for_selector("#host:not(.hidden)", timeout=5000)
    check("Host is back in the running game (question 2)", "Frage 2" in host.inner_text("#host"), host.inner_text("#host")[:80])
    for pg in (ben, xss):
        pg.locator(".pBtn:not(.gone)").nth(0).click()
    host.wait_for_selector("#hFeedback:not(.hidden)", timeout=25000)
    check("Game continues normally after host recovery", True)
    # phone reloads
    anna.reload(); anna.wait_for_selector("#pReveal:not(.hidden)", timeout=5000)
    check("Phone reload: player stays in the game with score", "Punkte" in anna.inner_text("#pRevealInfo"))
    # end game
    host.click("#hGo"); host.wait_for_selector("#hBoard:not(.hidden)"); host.click("#hEnd")
    host.wait_for_selector("#hFinal:not(.hidden)", timeout=4000)
    for pg in (anna, ben, xss): pg.wait_for_selector("#pFinal:not(.hidden)", timeout=4000)
    check("\"Spiel beenden\" shows podium on projector and rank on phones", "Platz" in anna.inner_text("#pFinalRank"))
    host.click("#hMenu"); host.wait_for_selector("#start:not(.hidden)")
    host.wait_for_timeout(500)
    check("After \"Zum Menü\" the resume button is gone", not host.is_visible("#mpResume"))
    check("Players stay on their result after the room is closed", anna.is_visible("#pFinal"))

    print("\n== Single player offline (file) ==")
    f = b.new_page(); f.goto((pathlib.Path(__file__).resolve().parent.parent / "dist" / "index.html").as_uri()); f.wait_for_timeout(300)
    check("Without server: multiplayer hidden, single player starts", f.is_hidden("#mpHost") and (f.click("text=Bis A2") or True) and f.is_visible("#game"))
    b.close()

print("\nJS errors/dialogs:", errs or "none")
ok = sum(1 for r in results if r[1]); print(f"E2E: {ok} passed, {len(results)-ok} failed")
