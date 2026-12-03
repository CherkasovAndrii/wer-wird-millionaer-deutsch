"""Build script.

Combines the sources in src/ into two deployable files:
  dist/index.html  - standalone page (single player works offline from file://)
  dist/server.ts   - Bun server with the page embedded in a trailing comment

The question bank and the shared game logic (src/shared.js) are inlined into the page; the server reads both
back from it at start-up, so the browser and the server always use the same questions and the same rules.
The build fails if the question bank is invalid and prints a report per level and category.
"""
import base64
import hashlib
import json
import pathlib
import re
import sys
from collections import Counter
from datetime import date

ROOT = pathlib.Path(__file__).parent
SRC, DIST = ROOT / "src", ROOT / "dist"
LEVELS = ["A1", "A2", "B1", "B2", "C1"]
CATS = {"G": "Grammatik", "W": "Wortschatz", "R": "Redewendungen", "P": "Präpositionen"}

questions_js = (SRC / "questions.js").read_text(encoding="utf-8")
shared_js = (SRC / "shared.js").read_text(encoding="utf-8")
template = (SRC / "template.html").read_text(encoding="utf-8")
server_src = (SRC / "server-head.ts").read_text(encoding="utf-8")

# ---------- validate the question bank ----------
body = questions_js[questions_js.index("const QUESTIONS = [") + len("const QUESTIONS = ["):questions_js.index("\n];")]
questions = [json.loads(line.rstrip(",")) for line in body.strip().split("\n") if line.strip()]
errors, ids, texts = [], set(), Counter()
for q in questions:
    where = q.get("id", "?")
    if not re.fullmatch(r"[a-c][12]-[gwrp]-\d{2,3}", where): errors.append(f"{where}: invalid id")
    if where in ids: errors.append(f"{where}: duplicate id")
    ids.add(where)
    if q.get("level") not in LEVELS: errors.append(f"{where}: invalid level")
    if q.get("category") not in CATS: errors.append(f"{where}: invalid category")
    ans = q.get("answers", [])
    if len(ans) != 4 or any(not str(a).strip() for a in ans) or len(set(ans)) != 4: errors.append(f"{where}: needs 4 distinct non-empty answers")
    if q.get("correctIndex") not in (0, 1, 2, 3): errors.append(f"{where}: correctIndex must be 0-3")
    if not str(q.get("question", "")).strip(): errors.append(f"{where}: empty question")
    if not str(q.get("explanation", "")).strip(): errors.append(f"{where}: missing explanation")
    if "___" in q.get("question", ""):
        if "**" not in q.get("completedSentence", ""): errors.append(f"{where}: gap question needs completedSentence with **insert**")
    elif not q.get("example"): errors.append(f"{where}: meaning question needs an example")
    texts[re.sub(r"[^a-zäöüß0-9]+", " ", q.get("question", "").lower()).strip()] += 1
errors += [f"duplicate wording: {t}" for t, n in texts.items() if n > 1]
if errors:
    print("Question bank is invalid:\n  " + "\n  ".join(errors))
    sys.exit(1)

grid = Counter((q["level"], q["category"]) for q in questions)
print(f"Question bank: {len(questions)} questions")
print("        " + "".join(f"{CATS[c][:11]:>13}" for c in CATS) + "        Total")
for lv in LEVELS:
    print(f"  {lv}    " + "".join(f"{grid[(lv, c)]:>13}" for c in CATS) + f"{sum(grid[(lv, c)] for c in CATS):>13}")
topics = Counter(q.get("topic") or "-" for q in questions)
print("Topics: " + ", ".join(f"{t} {n}" for t, n in topics.most_common()))

# ---------- assemble the page ----------
digest = hashlib.sha1((questions_js + shared_js + template + server_src).encode("utf-8")).hexdigest()[:7]
build_id = f"{date.today().isoformat()}-{digest}"
data = questions_js.rstrip("\n") + "\n" + shared_js.rstrip("\n") + f'\nconst BUILD = "{build_id}";'
html = template.replace("__DATA__", data)
# CSS comments are removed: the page is stored inside a /* ... */ comment of server.ts
st, en = html.index("<style>"), html.index("</style>")
html = html[:st] + re.sub(r"/\*.*?\*/", "", html[st:en], flags=re.S) + html[en:]
assert "*/" not in html and "/*" not in html, "comment markers found in HTML"
cyrillic = re.findall(r"[А-Яа-яЁёІіЇїЄє]", html)
assert not cyrillic, f"Cyrillic characters found: {len(cyrillic)}"


def compact(page: str) -> str:
    lines = []
    for line in page.split("\n"):
        stripped = line.strip()
        if stripped.startswith("// ") and not stripped.startswith("// ="):
            continue
        if stripped:
            lines.append(stripped)
    page = "\n".join(lines)
    start, end = page.index("<style>") + 7, page.index("</style>")
    css = page[start:end].replace("\n", "")
    css = re.sub(r"\s*([{};,>])\s*", r"\1", css).replace(";}", "}")
    return page[:start] + css + page[end:]


html = compact(html)
DIST.mkdir(exist_ok=True)
(DIST / "index.html").write_text(html, encoding="utf-8")

head = "\n".join(l.strip() for l in server_src.split("\n") if l.strip() and not l.strip().startswith("//"))
server = head + "\n/*\n" + html + "*/\n"
# Unicode escapes like ​ get turned into raw characters by some deploy tools (U+2028 breaks the parser).
assert "\\u" not in server, "\\uXXXX escape found - build such strings with String.fromCharCode instead"
(DIST / "server.ts").write_text(server, encoding="utf-8")

b64 = len(base64.b64encode(server.encode("utf-8")))
print(f"Build {build_id}")
print(f"dist/index.html  {len(html.encode()):>7,} bytes")
print(f"dist/server.ts   {len(server.encode()):>7,} bytes  (deployed from GitHub, no size limit; base64 {b64:,})")
