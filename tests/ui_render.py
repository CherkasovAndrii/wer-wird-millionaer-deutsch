# Layout sweep (acceptance A14 + screen matrix): renders EVERY question on projector, single player and phone views
# at the spec's screen sizes and reports horizontal scrolling, clipped text and the sticky bar covering an answer.
import os, sys, json, tempfile
from playwright.sync_api import sync_playwright

URL = sys.argv[1] if len(sys.argv) > 1 else "http://localhost:3460/"
PROJECTOR = [(1920, 1080), (1366, 768), (1024, 768)]
PHONES = [(360, 640), (390, 844), (412, 915), (844, 390)]

CHECK_JS = """
() => {
  const out = [];
  const root = document.documentElement;
  if (root.scrollWidth > window.innerWidth + 1) out.push('horizontal scroll ' + root.scrollWidth + '>' + window.innerWidth);
  for (const el of document.querySelectorAll('.tx, .p-q, .qbox .in, .feedback, .p-btn, .banner, .summary')) {
    if (!el.offsetParent) continue;
    if (el.scrollWidth > el.clientWidth + 2) out.push('clipped: ' + el.textContent.trim().slice(0, 40));
  }
  return out;
}
"""
STICKY_JS = """
() => {
  window.scrollTo(0, document.documentElement.scrollHeight);
  const btns = [...document.querySelectorAll('#pAns .p-btn')].filter(b => b.offsetParent);
  const bar = document.querySelector('#pQuestion .p-sticky');
  if (!btns.length || !bar) return null;
  const last = btns[btns.length - 1].getBoundingClientRect(), b = bar.getBoundingClientRect();
  const submit = document.querySelector('#pSubmit').getBoundingClientRect();
  return { covered: last.bottom > b.top + 1 && b.top > 0 && last.top < b.bottom && last.bottom > b.top + 1 && document.querySelector('#pStatus').textContent !== '' ? (last.bottom - b.top) : 0, submitBottom: submit.bottom, vh: window.innerHeight };
}
"""

problems = {}
def note(view, size, msgs):
    for m in msgs:
        problems.setdefault(f"{view} {size[0]}x{size[1]}", []).append(m)

with sync_playwright() as p:
    b = p.chromium.launch(executable_path=os.environ.get("CHROME") or None)
    page = b.new_page()
    page.goto(URL)
    questions = page.evaluate("QUESTIONS.map(q => prepare(q, Math.random))")
    longest = sorted(questions, key=lambda q: len(q["question"]) + sum(len(a) for a in q["answers"]), reverse=True)[:3]
    shortest = sorted(questions, key=lambda q: len(q["question"]) + sum(len(a) for a in q["answers"]))[0]
    page.close()

    for size in PROJECTOR:
        pg = b.new_page(viewport={"width": size[0], "height": size[1]}); pg.goto(URL)
        pg.evaluate("""() => { show('host'); MP.role = 'host'; }""")
        for q in questions:
            st = {"t": "state", "role": "host", "gid": 1, "phase": "reveal", "pin": "123456", "idx": 9, "total": 10, "round": 1, "allowed": [0, 1, 2, 3],
                  "settings": {"mode": "individual", "scoring": "accuracy", "timing": "none", "seconds": 30, "route": "b1", "count": 10, "topics": [], "board": "each"},
                  "question": {"q": q["question"], "instruction": q["instruction"], "answers": q["answers"], "level": q["level"], "category": "Präpositionen", "topic": ""},
                  "correct": q["correct"], "expl": q["explanation"], "completed": q["completedSentence"], "example": q["example"], "counts": [3, 2, 4, 1], "skipped": 2,
                  "correctN": 4, "participants": 12, "answered": 10, "away": 0, "players": [], "online": 12, "groupScore": 0, "played": 9, "nextIsBoard": True, "last": False}
            pg.evaluate("st => { MP.lastKey = ''; renderHost(st); }", st)
            note("Host reveal", size, [m + f" [{q['id']}]" for m in pg.evaluate(CHECK_JS)])
        # lobby with 120 long names
        st = {"t": "state", "role": "host", "gid": 1, "phase": "lobby", "pin": "123456", "idx": 0, "total": 10, "repeat": False, "groupScore": 0, "played": 0,
              "settings": {"mode": "individual", "scoring": "accuracy", "timing": "none", "seconds": 30, "route": "only-B2", "count": 15, "topics": ["G", "W", "R", "P"], "board": "each"},
              "players": [{"name": "Maximilianeee" + str(i), "online": i % 7 != 0} for i in range(120)], "avail": {"ok": True, "fit": 15, "total": 15}, "preview": []}
        pg.evaluate("st => { MP.lastKey = ''; renderHost(st); }", st)
        note("Lobby 120 players", size, pg.evaluate(CHECK_JS))
        pg.close()

    for size in PROJECTOR + PHONES:
        pg = b.new_page(viewport={"width": size[0], "height": size[1]}, is_mobile=size[0] < 900, has_touch=size[0] < 900); pg.goto(URL)
        for q in questions:
            pg.evaluate("""q => { S = {quiz: 'c1', qs: Array(15).fill(q), level: 14, selected: null, busy: false, removed: [], used: {fifty: false, phone: false, audience: false},
                practice: false, right: 0, mistakes: [], revealed: (q.correct + 1) % 4, over: false}; show('game'); showQuestion(); renderReveal(false); }""", q)
            note("Single player", size, [m + f" [{q['id']}]" for m in pg.evaluate(CHECK_JS)])
        pg.close()

    for size in PHONES:
        pg = b.new_page(viewport={"width": size[0], "height": size[1]}, is_mobile=True, has_touch=True); pg.goto(URL)
        pg.evaluate("() => { MP.role = 'player'; }")
        for q in questions:
            base = {"t": "state", "role": "player", "gid": 1, "idx": 3, "total": 10, "round": 1, "allowed": [0, 1, 2, 3], "pin": "123456", "name": "Anna", "score": 3000, "count": 12,
                    "fiftyUsed": False, "rank": 2, "groupScore": 0, "played": 3, "participant": True, "removed": [], "answered": 5, "participants": 12,
                    "settings": {"mode": "individual", "scoring": "accuracy", "timing": "fixed", "seconds": 30, "route": "b1", "count": 10, "topics": [], "board": "each"},
                    "question": {"q": q["question"], "instruction": q["instruction"], "answers": q["answers"], "level": q["level"], "category": "Grammatik", "topic": ""}}
            pg.evaluate("st => { MP.lastKey = ''; MP.sel = null; MP.pending = null; MP.acked = null; MP.st = st; renderPlayer(st); choose(1); }", {**base, "phase": "question", "answer": None, "remainingMs": 20000, "limitMs": 30000})
            note("Phone question", size, [m + f" [{q['id']}]" for m in pg.evaluate(CHECK_JS)])
            sticky = pg.evaluate(STICKY_JS)
            if sticky and sticky["covered"] > 1: note("Phone question", size, [f"sticky bar covers last answer by {sticky['covered']:.0f}px [{q['id']}]"])
            pg.evaluate("st => { MP.lastKey = ''; renderPlayer(st); }", {**base, "phase": "reveal", "answer": 1, "correct": q["correct"], "gained": 0, "expl": q["explanation"], "completed": q["completedSentence"], "example": q["example"]})
            note("Phone reveal", size, [m + f" [{q['id']}]" for m in pg.evaluate(CHECK_JS)])
        # spec 5.6: on 360x640 a short question with four short answers and the main button fits without scrolling
        if size == (360, 640):
            pg.evaluate("st => { MP.lastKey = ''; MP.sel = null; MP.acked = null; MP.st = st; renderPlayer(st); choose(0); window.scrollTo(0, 0); }",
                        {**base, "question": {"q": shortest["question"], "instruction": "", "answers": shortest["answers"], "level": "A1", "category": "Grammatik", "topic": ""}, "phase": "question", "answer": None, "remainingMs": None, "limitMs": None})
            fits = pg.evaluate("() => document.querySelector('#pSubmit').getBoundingClientRect().bottom <= window.innerHeight")
            print(f"  360x640: short question + 4 answers + 'Antwort abgeben' fit without scrolling: {'yes' if fits else 'NO'}")
            if not fits: note("Phone question", size, ["short question does not fit on 360x640"])
            pg.screenshot(path=f"{tempfile.gettempdir()}/ui_phone_360.png")
        pg.close()

    # longest question screenshots for the visual check
    for size in [(1366, 768), (390, 844)]:
        pg = b.new_page(viewport={"width": size[0], "height": size[1]}); pg.goto(URL)
        q = longest[0]
        pg.evaluate("""q => { S = {quiz: 'c1', qs: Array(15).fill(q), level: 14, selected: null, busy: false, removed: [], used: {fifty: false, phone: false, audience: false},
            practice: false, right: 0, mistakes: [], revealed: q.correct, over: false}; show('game'); showQuestion(); renderReveal(false); }""", q)
        pg.screenshot(path=f"{tempfile.gettempdir()}/ui_longest_{size[0]}.png", full_page=True)
        pg.close()
    b.close()

total = sum(len(v) for v in problems.values())
for k, v in problems.items():
    print(f"\n[{k}] {len(v)} problem(s)")
    for m in v[:8]: print("   -", m)
print(f"\nViews checked: {len(questions)} questions × (3 projector reveal + 7 single player + 4×2 phone) sizes")
print("Total problems:", total)
sys.exit(1 if total else 0)
