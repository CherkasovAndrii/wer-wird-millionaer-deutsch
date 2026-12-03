<div align="center">

# 💶 Wer wird Millionär? — Deutsch-Edition

**A "Who Wants to Be a Millionaire?" style quiz for German learners —
play solo, or run a Kahoot-like game for a whole classroom on the projector while everyone answers on their phone.**

[![Live demo](https://img.shields.io/badge/▶_Live_demo-play_now-ffb000?style=for-the-badge)](https://wer-wird-millionaer-production.up.railway.app)
[![QA report](https://img.shields.io/badge/QA_report-79_checks_passing-4be05a?style=for-the-badge)](docs/QA_REPORT.md)

![Bun](https://img.shields.io/badge/Bun-1.4-000?logo=bun&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-server-3178c6?logo=typescript&logoColor=white)
![Vanilla JS](https://img.shields.io/badge/Vanilla_JS-no_framework-f7df1e?logo=javascript&logoColor=black)
![WebSocket](https://img.shields.io/badge/WebSocket-realtime-6e40c9)
![Railway](https://img.shields.io/badge/Deployed_on-Railway-0b0d0e?logo=railway&logoColor=white)
![Playwright](https://img.shields.io/badge/Tested_with-Playwright-2ead33?logo=playwright&logoColor=white)
![Language](https://img.shields.io/badge/Game_language-Deutsch-dd0000)

<img src="docs/screenshots/menu.jpg" alt="Main menu" width="860">

</div>

---

## ✨ Highlights

- 🎯 **166 hand-written questions** across CEFR levels **A1 → C1**: grammar, vocabulary, idioms and prepositions — every one with a short German explanation.
- 📶 **Four level-based quizzes** (*Bis A2 · Bis B1 · Bis B2 · Bis C1*) that get harder question by question, like the TV show.
- 👥 **Multiplayer for up to 120 players**: lobby with a 6-digit PIN and QR code, live answer counter, speed-based scoring, leaderboard and podium.
- 📽️ **Built for the projector**: big type, fullscreen, adjustable font size and keyboard control for the host.
- 🔌 **Survives real classrooms**: phones that sleep, reload or lose Wi-Fi rejoin automatically with their score; the host can even close the tab and resume.
- 🪶 **One file, zero frameworks**: the whole app ships as a single ~97 KB Railway Function (server + embedded page).
- 🧪 **Tested like a product**: protocol, load, network-freeze, browser E2E and layout suites — see the [QA report](docs/QA_REPORT.md).

---

## 📸 Screenshots

### Multiplayer — projector

| Create a room | Lobby with PIN & QR |
| :---: | :---: |
| <img src="docs/screenshots/setup.jpg" alt="Room setup: level, number of questions, time per question"> | <img src="docs/screenshots/lobby.jpg" alt="Lobby with PIN, QR code and joined players"> |
| **Question with live countdown** | **Reveal with answer distribution** |
| <img src="docs/screenshots/host_question.jpg" alt="Question on the projector"> | <img src="docs/screenshots/host_reveal.jpg" alt="Reveal with counts per answer and explanation"> |
| **Leaderboard** | **Final podium** |
| <img src="docs/screenshots/leaderboard.jpg" alt="Leaderboard after a question"> | <img src="docs/screenshots/final.jpg" alt="Final podium"> |

### Multiplayer — phone

| Waiting in the lobby | Answering | Result | Final rank |
| :---: | :---: | :---: | :---: |
| <img src="docs/screenshots/phone_lobby.jpg" width="190" alt="Phone lobby"> | <img src="docs/screenshots/phone_question.jpg" width="190" alt="Phone question"> | <img src="docs/screenshots/phone_reveal.jpg" width="190" alt="Phone result"> | <img src="docs/screenshots/phone_final.jpg" width="190" alt="Phone final rank"> |

### Single player

<div align="center">
<img src="docs/screenshots/solo.jpg" alt="Single player with prize ladder and lifelines" width="860">
</div>

---

## 🎮 Game modes

### Single player
- 15 questions from 50 € to **1 MILLION €**, safe levels at **500 €** and **16.000 €**
- Lifelines: **50:50**, **phone a friend** 📞 and **ask the audience** 👥 (their accuracy drops as questions get harder)
- Walk away at any time; personal best is saved per quiz
- Works **offline** — just open `dist/index.html` from disk

### Multiplayer (Kahoot-style)
1. The host clicks **Mehrspieler-Spiel erstellen** and chooses the **level**, **10 or 15 questions** and the **time per question** (*Auto · 15 · 30 · 45 · 60 · 90 s*).
2. Players scan the QR code (or open the site and type the PIN) and pick a name.
3. The question appears on the projector and on every phone; answers are locked on tap.
4. The question reveals as soon as everyone has answered — or when the timer runs out.
5. After each question: answer distribution, explanation and leaderboard. At the end: podium with confetti 🎉

**Scoring:** a correct answer earns between **1000** (instant) and **500** points (last second):

```
points = round(1000 × (1 − 0.5 × min(1, answer_time / time_limit)))
```

Each player has one **50:50** joker per game. With *Auto* timing the limit depends on the level: A1/A2 20 s · B1 25 s · B2/C1 30 s.

### Host controls

| Key | Action |
| --- | --- |
| `Enter` | Press the highlighted button (start game, show leaderboard, next question) |
| `F` | Fullscreen |
| `+` / `−` | Font size |
| `A`–`D` | Choose an answer (single player) |
| Click a name in the lobby | Remove that player |

---

## 📚 Question bank

| Level | Grammar | Vocabulary | Idioms | Prepositions | **Total** |
| --- | ---: | ---: | ---: | ---: | ---: |
| A1 | 9 | 13 | 7 | 6 | **35** |
| A2 | 10 | 6 | 5 | 9 | **30** |
| B1 | 9 | 6 | 8 | 11 | **34** |
| B2 | 5 | 11 | 10 | 6 | **32** |
| C1 | 10 | 7 | 10 | 8 | **35** |
| **Total** | **43** | **43** | **40** | **40** | **166** |

| Quiz | Range | Level mix of the 15 questions |
| --- | --- | --- |
| **Bis A2** | A1 → A2 | 8 × A1 · 7 × A2 |
| **Bis B1** | A1 → B1 | 2 × A1 · 5 × A2 · 8 × B1 |
| **Bis B2** | A1 → B2 | 2 × A1 · 3 × A2 · 5 × B1 · 5 × B2 |
| **Bis C1** | A2 → C1 | 2 × A2 · 4 × B1 · 5 × B2 · 4 × C1 |

Questions are drawn at random per game without repeats, consecutive questions avoid the same category, and the four answers are shuffled every time.
The UI and all content are intentionally **German only** so the game can be shared with any learner group.

---

## 🏗️ Architecture

```mermaid
flowchart LR
    subgraph Room["Classroom"]
        P["📽️ Projector<br/>(host browser)"]
        H1["📱 Phone"]
        H2["📱 Phone"]
        H3["📱 … up to 120"]
    end

    subgraph Railway["Railway Function · Bun"]
        HTTP["HTTP<br/>/ · /health · /qr.svg"]
        WS["WebSocket /ws"]
        STATE[("Rooms in memory<br/>PIN → players, scores, timer")]
    end

    P -- "host · start · next · reveal · kick" --> WS
    H1 & H2 & H3 -- "join · answer · fifty · resume · ping" --> WS
    WS -- "state (per role)" --> P & H1 & H2 & H3
    WS <--> STATE
    P & H1 -- "page + QR code" --> HTTP
```

- **Server-authoritative:** the server holds the questions, timer and correct answers; clients only receive what their role may see (players never get the correct index before the reveal).
- **Single-file deployment:** `build.py` inlines the question bank into the page, compacts it and appends it as a comment to the server code. At start-up the server reads its own file, serves the page and evaluates the question bank — so one Railway Function is the entire app.
- **Resilience:** 20 s client pings, a 45 s server heartbeat and a 40 s idle timeout detect dead phones; `sessionStorage` keys let players and the host resume after a reload; Wake Lock keeps phone screens on.
- **Hardening:** strict input validation (PIN, names with control/invisible characters stripped, answer indices), 4 KB message limit, `__proto__`-safe lookups, every handler wrapped in `try/catch`, QR endpoint only accepts `http(s)` URLs.

### WebSocket messages

| From | Type | Purpose |
| --- | --- | --- |
| Host | `host` `{quiz, count, time}` | Create a room → `hosted {pin, hostKey}` |
| Host | `start` · `next {from, idx}` · `reveal` · `end` · `close` · `kick {name}` | Drive the game (stale `next` commands are ignored) |
| Host | `hostResume {pin, hostKey}` | Take the room back after a reload |
| Player | `join {pin, name}` → `joined {pid, key}` | Enter a lobby (re-using an offline name takes over that seat) |
| Player | `answer {i}` · `fifty` | Answer once / use the joker |
| Player | `resume {pin, pid, key}` | Rejoin after a reload |
| Both | `sync` · `ping` | Refresh state after standby / keep-alive |
| Server | `state` · `error {code, msg}` | Role-specific game state · `gone` / `kicked` / validation errors |

---

## 📁 Project structure

```
├── src/
│   ├── server-head.ts     # Bun server: HTTP, WebSocket protocol, rooms, scoring, heartbeat
│   ├── template.html      # The whole UI (single player, host, player) – HTML/CSS/JS
│   └── questions.js       # Question bank (166 questions) + quiz definitions
├── dist/                  # Build output (committed, ready to deploy)
│   ├── server.ts          # Railway Function: server + embedded page
│   └── index.html         # Standalone page (single player works from file://)
├── tests/                 # Protocol, time, load, freeze, E2E and layout suites
├── docs/
│   ├── QA_REPORT.md       # Full QA report + presentation checklist
│   └── screenshots/
├── build.py               # src/ → dist/ (inline, compact, size checks)
└── package.json
```

---

## 🚀 Getting started

**Requirements:** [Bun](https://bun.sh) ≥ 1.1 and Python 3.9+ (only for the build script and browser tests).

```bash
git clone https://github.com/CherkasovAndrii/wer-wird-millionaer-deutsch.git
cd wer-wird-millionaer-deutsch
bun install            # installs the qrcode package
python3 build.py       # src/ → dist/
bun run start          # http://localhost:3460
```

Open the URL on a laptop (host) and on a phone in the same network, or use the [live demo](https://wer-wird-millionaer-production.up.railway.app).

### Deploy to Railway

The app is designed for a **Railway Function** (Bun): create a function service and paste the contents of `dist/server.ts`.
Railway installs `qrcode` automatically and provides `PORT`. Then generate a public domain.

> Railway Functions store the source base64-encoded with a hard limit of 131,072 characters.
> `build.py` reports the size and fails above the limit (current build: 129,056).
> After deploying, check that a **new** deployment appears — an oversized upload can be reported as successful while the old version keeps running.

---

## 🧪 Testing

| Suite | Command | Checks |
| --- | --- | ---: |
| Protocol & security | `bun tests/protocol.test.ts` | 37 |
| Time per question | `bun tests/time.test.ts` | 7 |
| Load (120 players, parallel rooms, churn) | `bun tests/load.test.ts` | 6 |
| Network freeze | `bun tests/freeze.test.ts` | 1 |
| Browser E2E (Playwright + OpenCV QR decoding) | `python3 tests/e2e.py` | 28 |
| Layout of every question on 9 screen sizes | `python3 tests/ui_render.py` | sweep |

The tests expect a running server on port 3460 (`bun run start`; override with `BASE=http://host:port`).
Browser tests need `pip install -r tests/requirements.txt && playwright install chromium` (or set `CHROME=/path/to/chrome`).

**Results on the production build:** all suites green; a full 60-player game and a 120-player room ran live on Railway without errors —
question broadcast to 120 phones in **182 ms**, reveal after 120 answers in **309 ms**.
Eight defects were found and fixed along the way, including three critical deployment and crash bugs.

👉 **Read the full [QA report](docs/QA_REPORT.md)** — scope, test inventory, production measurements, defect log, risk register and the presentation checklist.

---

## ⚠️ Known limitations

- Rooms live in memory: a server restart or redeploy ends running games.
- On Railway's free plan the service sleeps when idle — open the site a few minutes before a session.
- The server runs in US East (~140 ms from Europe); scoring stays fair because latency is equal for all players.
- Automated browser tests run on Chromium; Safari was checked manually.

---

<div align="center">

Made by **Andrii Cherkasov** for German learners · 🇩🇪 Viel Spaß beim Spielen!

</div>
