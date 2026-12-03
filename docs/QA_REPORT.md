# QA Report — Wer wird Millionär? (Deutsch-Edition)

| | |
| --- | --- |
| **Build under test** | `dist/server.ts` — Railway Function, Bun 1.4.4, region US East |
| **Production URL** | <https://wer-wird-millionaer-production.up.railway.app> |
| **Test date** | 3 December 2026 |
| **Tester** | Andrii Cherkasov |
| **Verdict** | ✅ **Ready for the live classroom presentation** — no open defects |

---

## 1. Summary

The game was tested at five levels (protocol, load, browser E2E, layout, live production) to make sure a room
full of people on their phones can play without problems.

- **79 automated checks pass** on the final build (37 protocol · 7 time-limit · 6 load · 28 E2E · 1 network-freeze), plus a layout sweep of every question on 9 screen sizes and a single-player smoke run.
- A **full 60-player game** and a **120-player room** ran on production without a single server error.
- **8 defects** were found and fixed, 3 of them critical (they would have broken the presentation).
- What remains are **environment risks** (in-memory rooms, free-plan sleep, venue Wi-Fi), mitigated by the checklist in §7.

### Key numbers (production, Railway)

| Metric | Result |
| --- | --- |
| Question broadcast to 60 players | 149–207 ms (one outlier 895 ms), median 153 ms |
| Question broadcast to 120 players | 182 ms |
| Reveal after all 120 players answered | 309 ms |
| Round-trip ping (Germany → US East) | ~143 ms |
| One phone connecting | ~0.45 s |
| Room capacity | 120 players; the 121st sees *„Das Spiel ist voll.“* |

### Key numbers (local server, same build)

| Metric | Result |
| --- | --- |
| 120 players joining in parallel | 131 ms total |
| 120 simultaneous answers → reveal at every client | p50 18 ms · p95 18 ms · max 18 ms |
| Full game, 80 players × 10 questions | reveal p95 3 ms · max 17 ms |
| Server memory under load (5 rooms × 40 players) | 42–46 MB |
| Frozen connection (TCP open, no data) detected | after 40 s |

---

## 2. Scope and approach

**In scope:** WebSocket protocol, multiplayer game logic and scoring, reconnection, security of user input,
performance under load, UI on projector and phone sizes, single-player mode, question content, deployment.

**Out of scope:** automated Safari/WebKit runs (checked manually only), accessibility audit, persistence across
server restarts (not supported by design — rooms live in memory).

**Environments**

| Environment | Used for |
| --- | --- |
| Local Bun server (`bun dist/server.ts`) | Protocol, time, load, freeze, E2E and layout suites |
| Headless Chrome via Playwright | E2E, layout rendering, single player, screenshots |
| Production on Railway, driven from a real browser | Smoke, load, UI flows, deployment verification |

---

## 3. Test inventory

| Suite | File | Checks | What it covers | Result |
| --- | --- | ---: | --- | --- |
| Protocol | `tests/protocol.test.ts` | 37 | HTTP + QR endpoint, lobby, joining, duplicate / invisible / overlong names, kick, host-only commands, malformed and oversized messages, `__proto__` payloads, scoring, 50:50, double-click guards, drop-out and resume, host reload, late join, sync after standby, timeout reveal, full game, all 4 levels × 10/15 questions | ✅ 37/37 |
| Time limit | `tests/time.test.ts` | 7 | Every host-selectable limit (15/30/45/60/90 s), rejection of invalid values, early reveal, timeout reveal, score relative to the chosen limit | ✅ 7/7 |
| Load | `tests/load.test.ts` | 6 | 120 parallel joins + 121st rejected, 120 simultaneous answers, 80 × 10 full game with random timing, 5 parallel rooms × 40 players, churn (30 of 60 drop and return), server health | ✅ 6/6 |
| Network freeze | `tests/freeze.test.ts` | 1 | TCP proxy that silently stops forwarding: server must mark the phone offline and stop waiting for it | ✅ 40 s |
| E2E (browser) | `tests/e2e.py` | 28 | QR codes decoded with OpenCV, lobby via UI, XSS name, kick, duplicate name, PIN validation, keyboard shortcuts vs. text input, countdown, network loss, double-clicks, Enter key, 50:50, host tab crash + resume, phone reload, end game, offline `file://` mode | ✅ 28/28 |
| Layout | `tests/ui_render.py` | all 166 questions × all views | Overflow / clipped text on 4 projector sizes (1920×1080 → 1024×768) and 5 phone sizes (320×568 → 844×390 landscape), lobby with 120 long names, leaderboard, podium | ✅ 1 minor finding (R-7) |
| Single player | `tests/solo.py` | smoke | 15-question run to the million, 50:50, offline `file://` mode | ✅ |
| Content review | manual | 166 questions | One unambiguous answer, distractors of similar length, difficulty matches CEFR level | ~30 questions rewritten |
| Production | manual + scripted in browser | — | Smoke, 60- and 120-player load, two parallel rooms, real UI flows, deployed source compared byte-by-byte with the tested build | ✅ |

---

## 4. Production results (detail)

- **60 players × 10 questions.** Every round counted all 60 answers; final ranks 1–60 with no duplicates; leaderboard sorted.
  When the host closed the room, all 60 phones received *„Der Host hat das Spiel beendet.“*
- **120 players + second room.** 120 joined, the 121st was rejected; a parallel *Bis B2* room was unaffected.
- **Input validation.** A case-variant of a taken name (`tester1` vs `Tester1`) and a name made only of invisible
  characters were both rejected.
- **Real UI, two tabs (host + player).** Join via QR link, 50:50, answer, reload of *both* host and player
  mid-game (score and used joker kept), auto-reveal on timeout, early end, return to menu.
- **Idle connections.** Healthy but silent connections stay open for 200+ s (the browser answers protocol pings).
  Only dead connections are dropped.
- **Time per question (after the feature was added).** A 30 s room really runs 30 s per question; an invalid value
  (`7`) falls back to automatic timing.

> **False alarm worth knowing:** opening 60 sockets *from one browser* took 26 s. Browsers open WebSocket
> handshakes to the same host one at a time (RFC 6455 §4.1), ~455 ms each. At the presentation everyone uses their own
> phone, so each person connects in ~0.45 s.

---

## 5. Defects found and fixed

| # | Severity | Defect | Impact | Fix |
| --- | --- | --- | --- | --- |
| D-1 | 🔴 Critical | The deploy tool turned `​…` escapes in a regex into real invisible characters (incl. U+2028) → `SyntaxError` on start | Site completely down (~8 min during testing) | Character class is built with `String.fromCharCode`; `build.py` now fails if any `\uXXXX` escape is present; deployed source is diffed against the build |
| D-2 | 🔴 Critical | Source larger than ~128 KB base64 was silently **not** deployed — Railway reported success but kept the old version | Fixes never reached production | Build compaction (now 129,056 of 131,072); `build.py` asserts the limit; every deploy is verified by a new deployment ID + source diff |
| D-3 | 🔴 Critical | A message with `quiz: "__proto__"` crashed the whole server process | One prankster ends the game for everyone | `Object.hasOwn` lookups, `try/catch` around every message, global error handlers |
| D-4 | 🟠 High | A phone that froze without closing the socket stayed "online", so every question waited for the full timer | Each round drags on | Server heartbeat (45 s) + `idleTimeout` 40 s |
| D-5 | 🟠 High | Answers like `{i: null}` or `[1]` were accepted | Wrong counts and scores | `Number.isInteger` + range 0–3 check |
| D-6 | 🟡 Medium | With many players the podium pushed the *„Zum Menü“* button off the projector screen | Host cannot finish the game | Compact podium, 5 rows below it instead of 7 |
| D-7 | 🟡 Medium | A double-click on *„Weiter“* could skip a question | Lost question | Commands carry the current phase and index; stale ones are ignored |
| D-8 | 🟡 Medium | ~30 questions had an ambiguous answer or a giveaway (correct option visibly longest) | Disputes in the room, easy guessing | Options rewritten and length-balanced |

---

## 6. Known risks and limitations

| # | Risk | Likelihood | Effect | Mitigation |
| --- | --- | --- | --- | --- |
| R-1 | Restart or deploy during a game | Low | Rooms are in memory → the game is lost, players see *„Das Spiel existiert nicht mehr.“* | No deploys on presentation day; a new lobby takes ~1 min |
| R-2 | Free-plan sleep | Medium | First request after idling is a cold start of a few seconds | Open the site 5–10 min before starting |
| R-3 | Venue Wi-Fi (captive portal / client isolation) | Medium | WebSockets may be blocked | Fall back to mobile data; test from a phone in the room beforehand |
| R-4 | Latency to US East | Always | +~143 ms per action; fair, because it is equal for everyone | Acceptable; region could be moved to Europe |
| R-5 | Same name re-used while the owner is offline | Low | Someone else could take over that seat and score | Ask for unique names; host sees everyone and can kick in the lobby |
| R-6 | Safari / iPhone not covered by automation | — | Standard APIs only, but no WebKit run | One manual iPhone pass in the dress rehearsal |
| R-7 | Phone in landscape | Low | On one long question answer D is 8 px below the fold (page scrolls) | Hold the phone upright |
| R-8 | Code size budget | — | ~2 KB left before the Railway Function limit | Move to a GitHub-based deploy before adding larger features |

---

## 7. Presentation checklist

**The day before**
- [ ] Dress rehearsal on 2–3 own devices (incl. an iPhone): join via QR, answer, final
- [ ] Open the site from a phone in the actual room (Wi-Fi and mobile data)
- [ ] Check the laptop on the projector; pick the font size with A− / A+
- [ ] Do not change code or press *Redeploy* until the presentation is over

**10 minutes before**
- [ ] Open the site — this wakes the server
- [ ] Laptop: disable sleep and notifications
- [ ] Press **F** (fullscreen), create the lobby, choose level, 10/15 questions and time per question
- [ ] Scan the QR code with your own phone and confirm you land in the lobby

**During the game**
- [ ] Start once the player counter stops growing
- [ ] Ask players to keep the phone upright and the tab open
- [ ] Someone dropped out: reopening the same tab resumes automatically; a closed tab → join again with the same name
- [ ] If everyone has answered, the question reveals by itself; *„Jetzt auflösen“* is for stragglers

**If something goes wrong**
- [ ] Host laptop restarted: open the site and press *„Laufendes Mehrspieler-Spiel fortsetzen“*
- [ ] Site unreachable: check Railway status; after a restart create a new lobby (the old one is gone)
- [ ] Wi-Fi blocks the game: everyone switches to mobile data

---

## 8. How to reproduce

```bash
bun install
python3 build.py
PORT=3460 bun dist/server.ts &          # tests expect the server on :3460 (override with BASE=...)

bun tests/protocol.test.ts              # 37 checks
bun tests/time.test.ts                  # 7 checks (~25 s, waits for a real timeout)
SERVER_PID=$(pgrep -f dist/server.ts) bun tests/load.test.ts   # 6 checks + RAM readings
bun tests/freeze.test.ts                # ~45 s

pip install -r tests/requirements.txt && playwright install chromium
python3 tests/e2e.py                    # 28 checks
python3 tests/ui_render.py              # layout of every question on 9 screen sizes
```
