import os
import pathlib
from playwright.sync_api import sync_playwright
errs=[]
with sync_playwright() as p:
    b=p.chromium.launch(executable_path=os.environ.get("CHROME") or None)
    pg=b.new_page(viewport={"width":1920,"height":1080});pg.on("pageerror",lambda e:errs.append(str(e)))
    pg.goto("http://localhost:3460/");pg.click("text=Bis B1")
    pg.click("#ll5050");print("50:50 hidden:",pg.eval_on_selector_all("#game .answer.hidden50","e=>e.length"))
    for i in range(15):
        c=pg.evaluate("S.qs[S.level].correct");pg.keyboard.press("abcd"[c]);pg.keyboard.press("Enter")
        if i==14:break
        pg.wait_for_selector("#actions .btn.gold",timeout=9000);pg.keyboard.press("Enter")
    pg.wait_for_selector("#mAgain",timeout=9000);print("Solo millionaire OK")
    # file:// mode: multiplayer hidden
    f=b.new_page();f.goto((pathlib.Path(__file__).resolve().parent.parent / "dist" / "index.html").as_uri());print("file:// multiplayer hidden:",f.is_hidden("#mpHost"))
    b.close()
print("ERRORS:",errs)
