# Single player (acceptance A12): wrong answer and safe level, walking away, lifelines, practice mode, quick mode, phone menu
import os, sys
from playwright.sync_api import sync_playwright

URL = sys.argv[1] if len(sys.argv) > 1 else "http://localhost:3460/"
results, errs = [], []


def check(name, cond, info=""):
    results.append(bool(cond))
    print(("  ✔ " if cond else "  ✘ ") + name + ("" if cond else f"  [{info}]"))


def start(pg, practice=False):
    pg.goto(URL); pg.evaluate("() => sessionStorage.clear()"); pg.reload()
    pg.click("#goSolo")
    if not pg.is_checked("#soloQuick"): pg.click("#soloQuick")
    if practice: pg.click("#soloPractice")
    pg.click("#soloGo"); pg.wait_for_selector("#game:not(.hidden)")


def play(pg, right):
    i = pg.evaluate("S.qs[S.level].correct")
    if not right: i = (i + 1) % 4 if pg.evaluate(f"!S.removed.includes({(i + 1) % 4})") else (i + 2) % 4
    pg.click(f'#sAnswers .ans[data-i="{i}"]'); pg.click("#actions [data-primary]")
    pg.wait_for_selector("#feedback:not(.hidden)")


with sync_playwright() as p:
    b = p.chromium.launch(executable_path=os.environ.get("CHROME") or None)
    pg = b.new_page(viewport={"width": 1366, "height": 768})
    pg.on("pageerror", lambda e: errs.append(str(e)))

    print("\n== Wrong answer after the first safe level ==")
    start(pg)
    for _ in range(6):
        play(pg, True); pg.click("#actions [data-primary]")
    play(pg, False)
    check("Wrong answer marked with cross and label, correct with tick", pg.locator("#sAnswers .ans.wrong .mk").count() == 1 and pg.locator("#sAnswers .ans.right .mk").count() == 1)
    pg.click("#actions [data-primary]")
    check("Safe level: 500 € after a wrong answer at question 7", "500 €" in pg.inner_text("#dialog"), pg.inner_text("#dialog"))
    check("Best score stored per quiz", pg.evaluate("JSON.parse(localStorage.getItem('wwm_best2')).b1") == 500)

    print("\n== Lifelines and walking away ==")
    start(pg)
    play(pg, True); pg.click("#actions [data-primary]")
    pg.click("#ll5050")
    gone = pg.evaluate("S.removed")
    check("50:50 removes two wrong answers", len(gone) == 2 and pg.evaluate("S.qs[S.level].correct") not in gone)
    check("50:50 can only be used once", pg.is_disabled("#ll5050"))
    pg.click("#llPhone"); pg.wait_for_function("document.querySelector('#phMsg') && document.querySelector('#phMsg').textContent.includes('es ist')", timeout=5000)
    check("Phone-a-friend answers with a letter", "es ist" in pg.inner_text("#phMsg")); pg.click("#pClose")
    pg.click("#llAudience"); check("Audience shows four bars", pg.locator("#dialog .bar").count() == 4); pg.click("#aClose")
    pg.click("#quitBtn"); check("Walking away offers the last amount (50 €)", "50 €" in pg.inner_text("#dialog")); pg.click("#mYes")
    check("Result window after walking away", "Clever ausgestiegen" in pg.inner_text("#dialog"))

    print("\n== Practice mode ==")
    start(pg, practice=True)
    play(pg, False)
    check("Practice: no elimination after a wrong answer", "weiter" in pg.inner_text("#hint").lower() and pg.is_visible("#actions [data-primary]"))
    for k in range(14):
        pg.click("#actions [data-primary]"); play(pg, k % 3 != 0)
    pg.click("#actions [data-primary]")
    txt = pg.inner_text("#dialog")
    check("Practice summary with score and the mistakes of this game", "Übung beendet" in txt and "von 15" in txt and pg.locator("#dialog .review li").count() >= 5, txt[:80])

    print("\n== Phone layout: one menu, ladder behind the amount ==")
    ph = b.new_page(viewport={"width": 360, "height": 640}, is_mobile=True, has_touch=True)
    ph.on("pageerror", lambda e: errs.append(str(e)))
    start(ph)
    check("Ladder hidden on the phone until the amount is tapped", ph.evaluate("document.querySelector('#ladder').getBoundingClientRect().left >= innerWidth - 1"))
    ph.click("#prizeBtn"); ph.wait_for_timeout(300)
    check("Tapping the amount opens the ladder", ph.evaluate("document.querySelector('#ladder').getBoundingClientRect().left < innerWidth - 50"))
    ph.click("#ladder"); ph.wait_for_timeout(300)
    ph.click("#soloMenuBtn")
    items = ph.locator("#soloMenu button").all_inner_texts()
    check("Menu holds sound, font size, fullscreen, quick mode and exit", any("Ton" in t for t in items) and any("Vollbild" in t for t in items) and any("Schnellmodus" in t for t in items) and any("Menü" in t for t in items), items)
    check("No horizontal scrolling on 360 px", ph.evaluate("document.documentElement.scrollWidth <= innerWidth"))
    b.close()

print("\nJS errors:", errs or "none")
print(f"Single player: {sum(results)} passed, {len(results) - sum(results)} failed")
sys.exit(0 if all(results) and not errs else 1)
