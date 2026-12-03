#!/usr/bin/env bash
# Full regression run: build, start a local server, run every suite, print a summary.
# Usage: bash tests/run-all.sh        (set CHROME=/path/to/chrome to use a system Chrome for the browser suites)
set -u
cd "$(dirname "$0")/.."
PORT=${PORT:-3460}
export BASE="http://localhost:$PORT"
python3 build.py || exit 1
PORT=$PORT bun dist/server.ts > /tmp/wwm-test-server.log 2>&1 &
SERVER=$!
trap 'kill $SERVER 2>/dev/null' EXIT
for i in $(seq 1 50); do curl -s "$BASE/health" >/dev/null && break; sleep 0.2; done
export SERVER_PID=$SERVER

declare -a NAMES RESULTS
run() {
  local name="$1"; shift
  echo; echo "########## $name"
  if "$@"; then RESULTS+=("PASS"); else RESULTS+=("FAIL"); fi
  NAMES+=("$name")
}
run "Unit"            bun tests/unit.test.ts
run "Protocol"        bun tests/protocol.test.ts
run "Classroom"       bun tests/classroom.test.ts
run "Time"            bun tests/time.test.ts
run "Load"            bun tests/load.test.ts
run "Network freeze"  bun tests/freeze.test.ts
run "Browser E2E"     python3 tests/e2e.py "$BASE/"
run "Single player"   python3 tests/solo.py "$BASE/"
run "Layout sweep"    python3 tests/ui_render.py "$BASE/"

echo; echo "========== Summary"
FAILED=0
for i in "${!NAMES[@]}"; do printf "  %-16s %s\n" "${NAMES[$i]}" "${RESULTS[$i]}"; [ "${RESULTS[$i]}" = "FAIL" ] && FAILED=1; done
if grep -q "Error" /tmp/wwm-test-server.log; then echo "  Server log contains errors:"; grep -m5 "Error" /tmp/wwm-test-server.log; FAILED=1; else echo "  Server log: no errors"; fi
exit $FAILED
