# QA Report — Wer wird Millionär? (Deutsch-Edition) · Classroom edition 2.0

| | |
| --- | --- |
| **Build under test** | `2026-12-04-a817bbb` (shown at `/health` and under *So funktioniert’s*) |
| **Runtime** | Bun 1.4.4 on Railway, deployed from GitHub `main`, region US East |
| **Live URL** | https://wer-wird-millionaer-production.up.railway.app |
| **Scope** | Classroom specification P0 + P1, the optional team mode *Gemeinsam abstimmen* and joining a running game by QR/PIN; regression of single player |
| **Result** | ✅ **Release candidate** — all automated suites pass, all 18 acceptance cases and the join-a-running-game checks pass; real-device rehearsal still recommended (see *Risks*) |

---

## 1. Summary

| Area | Result |
| --- | --- |
| Automated checks | **170 / 170 passing** in 8 suites + layout sweep with **0 problems** |
| Acceptance A01–A14 (classroom) | **14 / 14 passed** |
| Acceptance G01–G04 (team mode) | **4 / 4 passed** |
| Joining a running game (J01–J05) | **5 / 5 passed** |
| Live run on production | 10 phones, individual → team rematch, all checks passed |
| Server errors during all runs | **0** |
| Broadcast latency on production (Europe → US East) | ~145–195 ms |

---

## 2. Test suites

Run everything with `bash tests/run-all.sh` (builds, starts a local server, runs every suite, prints a summary).

| Suite | Type | Checks | Result |
| --- | --- | ---: | :---: |
| `unit.test.ts` — scoring, ranking (1, 1, 3), question selection, every vote distribution from the spec | Unit | 18 | ✅ |
| `protocol.test.ts` — join (also after the final), PIN, names, validation, prototype keys, payload limit, kick, close | Protocol / security | 37 | ✅ |
| `classroom.test.ts` — acceptance A02–A11, G01–G04 and joining a running game on the WebSocket protocol | Integration | 35 | ✅ |
| `time.test.ts` — fixed / automatic / no limit, late answers, +15 s | Integration | 7 | ✅ |
| `load.test.ts` — 120 players in one room, parallel rooms, connect/disconnect churn | Load | 6 | ✅ |
| `freeze.test.ts` — client that stops responding without closing | Resilience | 1 | ✅ |
| `e2e.py` — projector + phones in real Chromium (QR decode, offline/online, reloads, keyboard, joining mid-game) | Browser E2E | 51 | ✅ |
| `solo.py` — single player: ladder, jokers, safe levels, quick and practice mode, restore | Browser E2E | 15 | ✅ |
| `ui_render.py` — all 166 questions on 1920×1080, 1366×768, 1024×768, 844×390, 412×915, 390×844, 360×640 (+ projector/phone views) | Layout | sweep | ✅ 0 problems |

---

## 3. Acceptance — classroom (A01–A14)

| ID | Scenario | Expected | How verified | Result |
| --- | --- | --- | --- | :---: |
| A01 | 10 players join by QR and by PIN | Everyone in the right room, projector shows 10 | E2E (QR decoded from the screen) + live on production | ✅ |
| A02 | Accuracy mode, correct after 1 s and after 29 s (limit 30 s) | Both get 1,000 and share the place | classroom.test | ✅ |
| A03 | No timer, wait > 90 s, then answer | Question stays open, no countdown, 1,000 points | classroom.test + production | ✅ |
| A04 | Close the question at 7 of 10 answers | Confirmation, 3 skipped with 0, game continues | classroom.test + E2E dialog + production | ✅ |
| A05 | Original speed mode | 750 at half the limit, 0 when wrong, automatic time works | classroom.test, time.test | ✅ |
| A06 | Disconnect a phone after answering, reconnect | Answer stored exactly once, counter correct | classroom.test + E2E offline/online + production | ✅ |
| A07 | Phone locked before answering, opened after the next question | Current question shown, old answer not applied to it | classroom.test (stale `gid/idx/round` rejected) + E2E | ✅ |
| A08 | Reload the projector during a question and during the reveal | Correct phase and results restored | classroom.test + E2E | ✅ |
| A09 | Double "Weiter" + closing at the same time as the last answer | No skipped question, no double points | classroom.test (`next{from,idx}` guard, single close) | ✅ |
| A10 | End the game and start a rematch | Same PIN, everyone stays, scores and jokers reset | classroom.test + production (10 players) | ✅ |
| A11 | Filter with too few questions | Available count shown, impossible start blocked | classroom.test + E2E setup warning | ✅ |
| A12 | Single player to the million; wrong answer, walk away, jokers, offline file | Classic mechanics unchanged | solo.py + E2E (`file://`) | ✅ |
| A13 | Menu with Tab, Enter, Space; open and close a dialog | Focus visible, action runs once | E2E keyboard checks (focus trap, focus return, native Space) | ✅ |
| A14 | Longest questions and answers on phone and projector | Text fully readable, buttons don't overlap | ui_render sweep, 0 problems | ✅ |

## 4. Acceptance — team mode (G01–G04)

| ID | Scenario | Expected | How verified | Result |
| --- | --- | --- | --- | :---: |
| G01 | Every vote distribution from the spec (4/3/2/1, 5/5 → runoff, tie again → teacher decides, 2/6/1/1, no votes) | Exactly one group result per question | unit.test (all cases) + classroom.test + production | ✅ |
| G02 | Reload a phone during the runoff | Only the leaders are selectable, with their original letters | classroom.test + E2E | ✅ |
| G03 | Personally correct while the group is wrong | Phone shows own and group result separately, group gets 0 | classroom.test + production | ✅ |
| G04 | Switch from team mode to individual via rematch | Personal scores, leaderboard settings and jokers restored | classroom.test + production (10 phones, both directions) | ✅ |

## 4a. Joining a running game (J01–J05)

| ID | Scenario | Expected | How verified | Result |
| --- | --- | --- | --- | :---: |
| J01 | Projector during a question, leaderboard and final | Small QR + PIN stays visible; **J** opens a large QR that decodes to the room link | E2E (QR decoded from the overlay) | ✅ |
| J02 | Join during an open question, *Einzeln* | Newcomer can answer this question, is counted (*x von 3*), auto-reveal waits for them | classroom.test | ✅ |
| J03 | Join during the reveal by QR link | Phone: *Willkommen im Spiel – Du steigst mit der nächsten Frage ein*; projector toast *… ist eingestiegen*; newcomer plays the next question; review counts only own questions | classroom.test + E2E | ✅ |
| J04 | Join by typed PIN during a team vote | Waits for the next question (vote rejected with reason `next`), then votes; projector counts them | classroom.test + E2E | ✅ |
| J05 | Join on the final screen | Accepted, not on the podium, plays in *Noch eine Runde* | classroom.test + protocol.test | ✅ |

---

## 5. Production run

A scripted class of 10 phones against the live URL:

- Joined by link with pre-filled PIN; no timer; *Wird gesendet …* → *Antwort gespeichert*; counter *7 von 10 Antworten*; early close produced 3 skipped answers.
- Ranks always matched the scores; accuracy scores were multiples of 1,000.
- Rematch with the same PIN and all 10 players; switch individual → team mode.
- Team mode: runoff, teacher decision, 2/6/1/1 → B, no votes → skip, separate own/group result, team final.
- *Raum schließen* notified every phone.

**Open observation.** The first production script stalled once right after a rematch, with no server error logged. A local reproduction and a second production run (with client pings enabled) passed. The most likely cause is the test harness (background tab without pings), but this was **not proven**.

---

## 6. Defects found and fixed in this release

| # | Defect | Fix |
| --- | --- | --- |
| 1 | 50:50 crashed on the server — a helper from `shared.js` was not exported | Added to the export list; covered by classroom.test |
| 2 | Route `__proto__` was accepted through the object prototype | Own-property check for routes |
| 3 | The build's comment stripper broke the regular expression for bold text | Stripping limited to CSS; regex written without comment-like sequences; build assert |
| 4 | Projector never reached the lobby after creating a room | Render skipped only while the settings are being edited |
| 5 | Small QR on the home screen not decodable by the test | Decoder fallback; QR itself unchanged and readable by phones |
| 6 | Logo text hyphenated and too large on narrow phones | Fixed width, no hyphenation, smaller text below 420 px |
| 7 | Projector content not centred; score shown twice; solo jokers cramped on phones | Layout fixes, confirmed by the layout sweep |
| 8 | Latecomers could not find the PIN once the game had started (QR only in the lobby); joining on the final screen was refused | QR + PIN chip on every projector screen, **J** overlay, join allowed in every phase |
| 9 | Phone reveal: long answer + "✓ richtig · deine Antwort" clipped on 360 px | Mark wraps to a second line; sweep back to 0 problems |

---

## 7. Risks and limitations

| Risk | Impact | Mitigation |
| --- | --- | --- |
| Rooms live in memory | A redeploy or restart ends running games | Don't push to `main` during a lesson; start a new room if it happens |
| Free plan sleeps when idle | First load after a break is slow | Open the site a few minutes before the lesson |
| Server in US East | ~140–200 ms delay from Europe | Equal for everyone; scoring by default ignores time |
| Browser tests use Chromium with phone emulation | Safari/iPhone and real school Wi-Fi not tested | Dress rehearsal with 3–4 real phones, including an iPhone |
| Not implemented (spec "later") | — | Teacher remote on the phone, text-to-speech, own question import, snapshot restore after restart |

---

## 8. Lesson checklist

- [ ] Open the site 5 minutes before; check the version under *So funktioniert’s*.
- [ ] Projector: fullscreen (**F**), QR readable from the back row.
- [ ] One test phone joins before the class does.
- [ ] Defaults: *Einzeln · Nur richtige Antworten · Ohne Zeitlimit · 10 Fragen* — change only if needed.
- [ ] If Wi-Fi is weak: phones may reconnect; answers already sent are kept.
- [ ] No deploys during the lesson.
