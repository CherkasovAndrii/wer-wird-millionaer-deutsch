<div align="center">

# 💶 Wer wird Millionär? — Deutsch-Edition

**A "Who Wants to Be a Millionaire?" style quiz for German learners.
Play the classic game alone, or run a whole lesson on the projector while everyone answers on their own phone —
individually or as one team that votes together.**

[![Live demo](https://img.shields.io/badge/▶_Live_demo-play_now-ffb800?style=for-the-badge)](https://wer-wird-millionaer-production.up.railway.app)
[![QA report](https://img.shields.io/badge/QA_report-170_checks_passing-16a66a?style=for-the-badge)](docs/QA_REPORT.md)

![Bun](https://img.shields.io/badge/Bun-1.x-000?logo=bun&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-server-3178c6?logo=typescript&logoColor=white)
![Vanilla JS](https://img.shields.io/badge/Vanilla_JS-no_framework-f7df1e?logo=javascript&logoColor=black)
![WebSocket](https://img.shields.io/badge/WebSocket-realtime-6e40c9)
![Railway](https://img.shields.io/badge/Deployed_on-Railway-0b0d0e?logo=railway&logoColor=white)
![Playwright](https://img.shields.io/badge/Tested_with-Playwright-2ead33?logo=playwright&logoColor=white)
![Language](https://img.shields.io/badge/Game_language-Deutsch-dd0000)

<img src="docs/screenshots/menu.jpg" alt="Home screen with three actions: join, create, play alone" width="860">

</div>

---

## ✨ What it does

- 🎯 **166 reviewed questions, A1 → C1** — grammar, vocabulary, idioms and prepositions, each with a German explanation, the full sentence with the inserted word highlighted and, for meaning questions, a usage example.
- 🏫 **Built for a real lesson** — the teacher opens a room on the projector, ten (or up to 120) people join by QR code, discuss the explanation after every question and play again in the same room without a new PIN.
- ⚖️ **Fair by default** — 1,000 points for every correct answer, no matter how fast. No time limit unless you want one. Equal scores share a place.
- 🚪 **Join any time** — the projector keeps a small QR + PIN in the corner during the whole game (press **J** for a big one). Latecomers join by QR or PIN, start with 0 points and play from the current or next question.
- 🤝 **Gemeinsam abstimmen** — optional team mode: everyone votes on their phone, the most popular answer becomes the group's answer, with a runoff for ties.
- 🔌 **Survives a classroom** — answers are confirmed by the server, phones that lose Wi-Fi or reload rejoin with their answer, the projector can reload mid-game, and late or duplicate events never count twice.
- 🧩 **Classic single player** — prize ladder, safe levels, 50:50 / phone / audience jokers, a quick mode, a practice mode without elimination and restore after an accidental reload.
- 🧪 **Tested like a product** — 170 automated checks plus a layout sweep of every question on nine screen sizes; see the [QA report](docs/QA_REPORT.md).

---

## 📸 Screenshots

### Teacher on the projector

| Create a room (sensible defaults) | Lobby with QR, PIN and players |
| :---: | :---: |
| <img src="docs/screenshots/setup.jpg" alt="Room setup with defaults: individual, accuracy only, no time limit, 10 questions"> | <img src="docs/screenshots/lobby.jpg" alt="Lobby with QR code, PIN, copy link and player list"> |
| **Question without a timer — answer counter instead** | **Closing early asks for confirmation** |
| <img src="docs/screenshots/host_question.jpg" alt="Question on the projector with an answer counter"> | <img src="docs/screenshots/host_confirm.jpg" alt="Confirmation dialog: answers are still missing"> |
| **Latecomers: press J for a big QR + PIN** | |
| <img src="docs/screenshots/join_running.jpg" alt="Overlay 'Jetzt mitspielen' with large PIN and QR code during a running question"> | |
| **Reveal with distribution and explanation** | **Final: podium with shared places, topics, hardest questions** |
| <img src="docs/screenshots/host_reveal.jpg" alt="Reveal with bars per answer, skipped count and explanation"> | <img src="docs/screenshots/final.jpg" alt="Final screen with podium, category bars, hardest questions and rematch buttons"> |

### Team mode — *Gemeinsam abstimmen*

| Tie → runoff between the leaders | Group answer vs. correct answer |
| :---: | :---: |
| <img src="docs/screenshots/collective_runoff.jpg" alt="Banner 'Gleichstand – Stichwahl zwischen A und B' with C and D dimmed"> | <img src="docs/screenshots/collective_reveal.jpg" alt="Reveal showing 'Eure Antwort' and 'Richtig ist' with vote bars"> |

### Phones

| Home | Lobby & rules | Choose, then confirm | Result | Runoff | Own vote vs. group | Final |
| :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| <img src="docs/screenshots/menu_phone.jpg" width="110" alt="Phone home screen"> | <img src="docs/screenshots/phone_lobby.jpg" width="110" alt="Phone lobby with rules"> | <img src="docs/screenshots/phone_question.jpg" width="110" alt="Phone question with selected answer"> | <img src="docs/screenshots/phone_reveal.jpg" width="110" alt="Phone reveal"> | <img src="docs/screenshots/phone_runoff.jpg" width="110" alt="Phone runoff with only A and B"> | <img src="docs/screenshots/phone_collective.jpg" width="110" alt="Phone shows own vote and group answer separately"> | <img src="docs/screenshots/phone_final.jpg" width="110" alt="Phone final with place and review"> |

### Single player

| Desktop | Phone |
| :---: | :---: |
| <img src="docs/screenshots/solo.jpg" alt="Single player with prize ladder" width="620"> | <img src="docs/screenshots/solo_phone.jpg" alt="Single player on a phone" width="200"> |

---

## 🏫 Running a lesson

1. **Spiel erstellen** on the laptop. The default is ready to go: *Einzeln · Nur richtige Antworten · Ohne Zeitlimit · 10 Fragen*. Press **F** for fullscreen.
2. Everyone scans the QR code (the PIN is pre-filled, they only type a name) or opens the site and types the PIN.
3. **Spiel starten.** Phones show the question; people pick an answer and confirm with **Antwort abgeben**. The projector counts *7 von 10 Antworten*.
4. The question reveals when everyone has answered — or when you press **Jetzt auflösen** (it tells you how many answers are missing).
5. Someone comes late? They scan the small QR in the corner or type the PIN — or press **J** for a large QR. The projector shows *Nora ist eingestiegen*.
6. Discuss the distribution, the full sentence and the explanation. Continue when the group is ready — nothing advances on its own.
7. At the end: **Noch eine Runde** (same PIN, same people), **Einstellungen ändern**, **Schwierige Fragen wiederholen** or **Raum schließen**.

### Room settings

| Setting | Options |
| --- | --- |
| Spielweise | **Einzeln** (everyone for themselves) · **Gemeinsam abstimmen** (one team) |
| Wertung | **Nur richtige Antworten** (1,000 per correct answer) · **Richtigkeit und Tempo** (500–1,000, the original speed formula) |
| Zeit pro Frage | **Ohne Zeitlimit** · Automatisch (20–30 s by level) · 15 · 30 · 45 · 60 · 90 s · **+15 s** button during a question (not in speed mode) |
| Niveau | Rising routes *Bis A2 / B1 / B2 / C1* or a single level *Nur A1 … Nur C1* |
| Fragen | 5 (warm-up) · 10 · 15 |
| Themen | All, or any of Grammatik / Wortschatz / Redewendungen / Präpositionen |
| Rangliste | After every question · every 5 questions · only at the end · off |

Speed scoring needs a timer, so choosing *Ohne Zeitlimit* switches to accuracy (and the screen says why); the server enforces the same rule.
If the filters leave too few questions, the setup shows *Nur 7 passende Fragen verfügbar* and offers to shorten the round — it never fills up with another level.
**Fragen ansehen** previews exactly the set that will start; later games in the same room prefer questions that have not been shown yet.

### Scoring

```ts
function points(correct, scoring, elapsedMs, limitMs) {
  if (!correct) return 0;
  if (scoring === "accuracy") return 1000;                       // time is never read
  const fraction = Math.max(0, Math.min(1, elapsedMs / limitMs)); // speed: needs a valid timer
  return Math.round(1000 * (1 - 0.5 * fraction));
}
```

Places use standard competition ranking — 3000, 3000, 2000 → places **1, 1, 3**. Answers arriving after the deadline are rejected by the server. Each player has one 50:50 joker per game; a skipped question gives 0 and is listed separately in the review.

### Team mode rules (*Gemeinsam abstimmen*)

- One person, one vote per round; the vote is locked once confirmed. Until the round closes everyone only sees how many have voted — not the distribution, not even the teacher.
- **Plurality wins**: 4 / 3 / 2 / 1 → A, even with less than half of the votes. Abstentions do not count.
- **Tie** → *Gleichstand – Stichwahl*: one runoff between the leaders only, keeping their original letters, with the full time again. Tie again → the teacher picks the group answer after a discussion (*Gruppenantwort festlegen*). No votes → *Erneut abstimmen* or *Frage überspringen*.
- Never decided by chance, speed, letter order or correctness. The group scores 1 per correct group answer: *7 von 10 richtig*.
- Participants are fixed when a question opens: a phone that drops keeps its vote and stays in the denominator; latecomers start with the next question.

### Joining a running game

| Joined while … | What happens |
| --- | --- |
| a question is open (*Einzeln*) | May still answer this question; the projector counter grows to include them |
| a question is open (*Gemeinsam*) | Votes from the next question on (the group was fixed when the vote opened) |
| a reveal, leaderboard or tie decision is shown | Phone says *Du steigst mit der nächsten Frage ein* |
| the final screen is shown | Not on the podium; plays in *Noch eine Runde* |

Latecomers start with 0 points; their review counts only the questions they took part in. A phone that disconnects rejoins under the same name with its score.

---

## 📚 Question bank

| Level | Grammatik | Wortschatz | Redewendungen | Präpositionen | **Total** |
| --- | ---: | ---: | ---: | ---: | ---: |
| A1 | 9 | 13 | 7 | 6 | **35** |
| A2 | 10 | 6 | 5 | 9 | **30** |
| B1 | 9 | 6 | 8 | 11 | **34** |
| B2 | 5 | 11 | 10 | 6 | **32** |
| C1 | 10 | 7 | 10 | 8 | **35** |
| **Total** | **43** | **43** | **40** | **40** | **166** |

Every level has at least 30 questions, so two 15-question games of *Nur B2* (or any other level) run without a repeat.

```js
{"id": "a2-g-05", "level": "A2", "category": "G", "topic": "Perfekt",
 "instruction": "Ergänze den Satz im Perfekt.",
 "question": "Er ___ gestern nach Berlin gefahren.",
 "answers": ["ist", "hat", "war", "wird"], "correctIndex": 0,
 "completedSentence": "Er **ist** gestern nach Berlin gefahren.",
 "explanation": "Verben der Bewegung bilden das Perfekt mit sein: ist gefahren.", "example": ""}
```

IDs are permanent. Answers are shuffled once per question and the correct index is recomputed. `build.py` rejects the build if an ID is duplicated, an answer set is not four distinct non-empty options, a gap question lacks its completed sentence or a meaning question lacks an example — and prints the level × topic report above.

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
    subgraph Railway["Railway service · Bun · deployed from GitHub"]
        HTTP["HTTP<br/>/ · /health · /qr.svg"]
        WS["WebSocket /ws"]
        STATE[("Rooms in memory<br/>settings · game id · participants<br/>answers / votes · results")]
    end
    P -- "host · settings · start · reveal · next · decide · again" --> WS
    H1 & H2 & H3 -- "join · answer {gid, idx, round} · resume · ping" --> WS
    WS -- "state (per role) · ack" --> P & H1 & H2 & H3
    WS <--> STATE
    P & H1 -- "page + QR code" --> HTTP
```

- **One source of truth for the rules.** `src/shared.js` (scoring, ranking, question selection, vote decisions) is inlined into the page and read back by the server at start-up, so single player, server and unit tests use the same code.
- **Server-authoritative and idempotent.** Every answer carries its game id, question and voting round; the server acknowledges it, returns the stored answer on a repeat and rejects stale or late ones. One result per question, even if the last answer, the host's close and the timer arrive at the same moment.
- **Resilience.** 20 s client pings, a 45 s server heartbeat and a 40 s idle timeout detect dead phones; `sessionStorage` lets phones and the projector resume; an unconfirmed answer is re-sent only into the same open question.
- **Hardening.** Strict validation of settings, PIN, names (control/invisible characters stripped) and answers, 4 KB message limit, prototype-safe lookups, every handler in `try/catch`.

---

## 📁 Project structure

```
├── src/
│   ├── server-head.ts     # Bun server: rooms, settings, timing, scoring, voting, rematch, heartbeat
│   ├── shared.js          # Rules shared by page, server and tests
│   ├── template.html      # Whole UI: home, setup, projector, phone, single player
│   └── questions.js       # Question bank (166 objects) + level routes
├── dist/                  # Build output (committed, deployed)
│   ├── server.ts          # Server with the page embedded
│   └── index.html         # Standalone page; single player works offline from file://
├── tests/                 # unit · protocol · classroom · time · load · freeze · e2e · solo · layout · run-all.sh
├── docs/QA_REPORT.md      # Acceptance results, defect log, risks, lesson checklist
├── build.py               # src/ → dist/ with validation and report
└── package.json
```

---

## 🚀 Getting started

**Requirements:** [Bun](https://bun.sh) ≥ 1.1 and Python 3.9+ (build script and browser tests).

```bash
git clone https://github.com/CherkasovAndrii/wer-wird-millionaer-deutsch.git
cd wer-wird-millionaer-deutsch
bun install            # qrcode
bun run dev            # build + start on http://localhost:3460
```

Open the URL on a laptop (projector) and on a phone in the same network, or use the [live demo](https://wer-wird-millionaer-production.up.railway.app).
The version is shown under *So funktioniert’s* and at `/health`.

### Deploy to Railway

Create a service from this GitHub repository. Railway detects Bun from `bun.lock`; set the start command to `bun dist/server.ts` and the health check to `/health`. Every push to `main` deploys automatically, so **don't push during a lesson** — rooms live in memory and a redeploy ends running games.

---

## 🧪 Testing

```bash
bash tests/run-all.sh      # build, start a server, run every suite, print a summary
```

| Suite | File | Checks |
| --- | --- | ---: |
| Unit — scoring, ranking, selection, vote decisions | `tests/unit.test.ts` | 18 |
| Protocol & security | `tests/protocol.test.ts` | 37 |
| Classroom — acceptance A02–A11, G01–G04, joining a running game | `tests/classroom.test.ts` | 35 |
| Time limits | `tests/time.test.ts` | 7 |
| Load — 120 players, parallel rooms, churn | `tests/load.test.ts` | 6 |
| Network freeze | `tests/freeze.test.ts` | 1 |
| Browser E2E — projector + phones | `tests/e2e.py` | 51 |
| Single player | `tests/solo.py` | 15 |
| Layout sweep — 166 questions × 9 screen sizes | `tests/ui_render.py` | 0 problems |

Browser suites need `pip install -r tests/requirements.txt && playwright install chromium` (or `CHROME=/path/to/chrome`).
👉 **Full results, the acceptance table and the lesson checklist are in the [QA report](docs/QA_REPORT.md).**

---

## ⚠️ Known limitations

- Rooms live in memory: a restart or redeploy ends running games (start a new room; old scores cannot be restored).
- On Railway's free plan the service sleeps when idle — open the site a few minutes before the lesson.
- The server runs in US East (~140 ms from Europe); fair, because latency is the same for everyone.
- Automated browser runs use Chromium with phone emulation; Safari on iPhone was not tested automatically.
- Not included: teacher remote on the phone, text-to-speech, importing a teacher's own question set.

---

<div align="center">

Made by **Andrii Cherkasov** for German learners · 🇩🇪 Viel Spaß beim Spielen!

</div>
