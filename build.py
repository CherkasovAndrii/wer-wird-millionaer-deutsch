"""Build script.

Combines the sources in src/ into two deployable files:
  dist/index.html  - standalone page (single player works offline from file://)
  dist/server.ts   - single-file Railway Function (Bun): server code + the page embedded in a trailing comment

Railway Functions store the source base64-encoded with a hard limit of 131,072 characters,
so the page is compacted (indentation, blank lines and `// ` comments removed, CSS minified).
"""
import base64
import pathlib
import re

ROOT = pathlib.Path(__file__).parent
SRC, DIST = ROOT / "src", ROOT / "dist"
RAILWAY_LIMIT = 131_072

questions = (SRC / "questions.js").read_text(encoding="utf-8")
template = (SRC / "template.html").read_text(encoding="utf-8")
html = template.replace("__QUESTIONS__", questions.rstrip("\n"))

# The page lives inside a /* ... */ comment of server.ts, so it must not contain comment markers.
assert "*/" not in html and "/*" not in html, "comment markers found in HTML"
# The game is German-only by design; catch accidental Cyrillic text.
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

server_lines = (SRC / "server-head.ts").read_text(encoding="utf-8").split("\n")
head = "\n".join(l.strip() for l in server_lines if l.strip() and not l.strip().startswith("//"))
server = head + "\n/*\n" + html + "*/\n"
# Unicode escapes like ​ get turned into raw characters by some deploy tools (U+2028 breaks the parser).
assert "\\u" not in server, "\\uXXXX escape found - build such strings with String.fromCharCode instead"
(DIST / "server.ts").write_text(server, encoding="utf-8")

b64 = len(base64.b64encode(server.encode("utf-8")))
print(f"dist/index.html  {len(html.encode()):>7,} bytes")
print(f"dist/server.ts   {len(server.encode()):>7,} bytes  (base64 {b64:,} of {RAILWAY_LIMIT:,} allowed)")
assert b64 <= RAILWAY_LIMIT, "server.ts is too large for a Railway Function"
