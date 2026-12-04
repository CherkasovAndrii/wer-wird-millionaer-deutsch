// Wer wird Millionär? – Deutsch-Edition · Bun server
// Single player runs in the browser. This server hosts multiplayer rooms (PIN/QR lobby, phones answer, projector shows).
// The web page is embedded in the comment at the end of this file (see build.py); questions and shared logic are read from it.
import QRCode from "qrcode";

const src = await Bun.file(import.meta.path).text();
const a = src.indexOf("<!DOCTYPE", src.lastIndexOf("/*")), b = src.lastIndexOf("</html>");
const HTML = a >= 0 && b > a ? src.slice(a, b + 7) : "<h1>Fehler: Seite nicht gefunden</h1>";
const q0 = HTML.indexOf("const CATS"), q1 = HTML.indexOf("</script>", q0);
const L: any = new Function(HTML.slice(q0, q1) + "\nreturn { CATS, QUESTIONS, QUIZZES, BUILD, levelSequence, availability, pickQuestions, prepare, points, rankPlayers, tallyVotes, decideVote, shuffled, TOPIC_KEYS };")();
const { CATS, QUESTIONS, QUIZZES, BUILD } = L;

type Mode = "individual" | "collective";
type Settings = { mode: Mode; scoring: "accuracy" | "speed"; timing: "none" | "auto" | "fixed"; seconds: number; route: string; count: number; topics: string[]; board: "each" | "five" | "end" | "off" };
type Player = { id: string; key: string; name: string; score: number; ws: any; online: boolean; joined: number; answer: number | null; answerMs: number; gained: number;
  fiftyUsed: boolean; removed: number[]; correct: number; skips: number; log: any[]; from: number };
type Room = { pin: string; hostKey: string; host: any; settings: Settings; gid: number; qs: any[]; avail: any; repeat: boolean; phase: string; idx: number; round: number;
  allowed: number[]; qStart: number; deadline: number | null; limitMs: number | null; timer: any; last: number; players: Map<string, Player>; participants: Set<string>;
  votes: Map<string, number>; round1: any; leaders: number[]; results: any[]; groupScore: number; shown: Set<string> };

const MAX_PLAYERS = 120;
const FIXED = [15, 30, 45, 60, 90];
const AUTO: Record<string, number> = { A1: 20000, A2: 20000, B1: 25000, B2: 30000, C1: 30000 };
const DEFAULTS: Settings = { mode: "individual", scoring: "accuracy", timing: "none", seconds: 30, route: "b1", count: 10, topics: [], board: "each" };
const BADCH = new RegExp("[" + [[0, 31], [127, 159], [8203, 8207], [8232, 8238], [8288, 8303], [65279, 65279]].map(([x, y]) => String.fromCharCode(x) + "-" + String.fromCharCode(y)).join("") + "]", "g");
const rooms = new Map<string, Room>();

function rid(): string { return [...crypto.getRandomValues(new Uint8Array(12))].map(x => x.toString(16).padStart(2, "0")).join(""); }
function send(ws: any, obj: any) { try { if (ws) ws.send(JSON.stringify(obj)); } catch {} }
function cleanName(v: any): string { return String(v || "").replace(BADCH, "").replace(/\s+/g, " ").trim().slice(0, 16); }

// Settings are validated on the server too: speed scoring needs a timer, collective play ignores scoring.
function normSettings(raw: any, base: Settings = DEFAULTS): Settings {
  const s: Settings = { ...base, topics: [...base.topics] };
  if (raw && typeof raw === "object") {
    if (raw.mode === "individual" || raw.mode === "collective") s.mode = raw.mode;
    if (raw.scoring === "accuracy" || raw.scoring === "speed") s.scoring = raw.scoring;
    if (["none", "auto", "fixed"].includes(raw.timing)) s.timing = raw.timing;
    if (FIXED.includes(raw.seconds)) s.seconds = raw.seconds;
    if (typeof raw.route === "string" && L.levelSequence(QUIZZES, raw.route, 15)) s.route = raw.route;
    if ([5, 10, 15].includes(raw.count)) s.count = raw.count;
    if (Array.isArray(raw.topics)) { const t = L.TOPIC_KEYS.filter((k: string) => raw.topics.includes(k)); s.topics = t.length === 4 ? [] : t; }
    if (["each", "five", "end", "off"].includes(raw.board)) s.board = raw.board;
  }
  if (s.timing === "none" || s.mode === "collective") s.scoring = "accuracy";
  return s;
}
// Protocol of the first version: { quiz, count, time } = speed scoring with automatic or fixed time.
function legacySettings(m: any): Settings {
  return normSettings({ mode: "individual", scoring: "speed", timing: FIXED.includes(m.time) ? "fixed" : "auto", seconds: m.time,
    route: typeof m.quiz === "string" && Object.hasOwn(QUIZZES, m.quiz) ? m.quiz : "b1", count: m.count === 10 ? 10 : 15, board: "each" });
}
function routeLabel(route: string): string {
  if (route.startsWith("only-")) return "Nur " + route.slice(5);
  const q = QUIZZES[route]; return q ? q.name + " (" + q.range + ")" : route;
}

function buildSet(r: Room) {
  const s = r.settings, seq = L.levelSequence(QUIZZES, s.route, s.count);
  r.repeat = false;
  r.avail = L.availability(QUESTIONS, seq, s.topics);
  r.qs = r.avail.ok ? L.pickQuestions(QUESTIONS, seq, s.topics, r.shown) || [] : [];
}
function limitFor(r: Room): number | null {
  const s = r.settings;
  if (s.timing === "none") return null;
  return s.timing === "fixed" ? s.seconds * 1000 : AUTO[r.qs[r.idx].level] || 25000;
}
// Index of the first question a newly joined player takes part in.
function entryIdx(r: Room): number {
  if (r.phase === "lobby") return 0;
  if (r.phase === "question" && r.settings.mode === "individual") return r.idx;
  if (r.phase === "final") return r.qs.length;
  return r.idx + 1;
}
function onlineIds(r: Room): string[] { return [...r.players.values()].filter(p => p.online).map(p => p.id); }

function startQuestion(r: Room) {
  r.phase = "question"; r.round = 1; r.allowed = [0, 1, 2, 3]; r.round1 = null; r.leaders = [];
  r.participants = new Set(onlineIds(r));
  for (const p of r.players.values()) { p.answer = null; p.answerMs = 0; p.gained = 0; p.removed = []; }
  openRound(r);
}
function openRound(r: Room) {
  r.votes = new Map();
  r.qStart = Date.now();
  r.limitMs = limitFor(r);
  r.deadline = r.limitMs === null ? null : r.qStart + r.limitMs;
  armTimer(r);
  broadcast(r);
}
function armTimer(r: Room) {
  clearTimeout(r.timer); r.timer = null;
  if (r.deadline !== null) r.timer = setTimeout(() => closeRound(r), Math.max(0, r.deadline - Date.now()) + 50);
}

// One result per question. Guarded by phase, so a simultaneous last answer, host close and timer resolve once.
function closeRound(r: Room) {
  if (r.phase !== "question") return;
  clearTimeout(r.timer); r.timer = null;
  const q = r.qs[r.idx];
  if (r.settings.mode === "individual") {
    let correctN = 0, answered = 0;
    const counts = [0, 0, 0, 0];
    for (const p of r.players.values()) {
      const part = r.participants.has(p.id);
      const ok = p.answer === q.correct;
      p.gained = ok ? L.points(true, r.settings.scoring, p.answerMs, r.limitMs) : 0;
      p.score += p.gained;
      if (p.answer !== null) { counts[p.answer]++; answered++; }
      if (ok) { p.correct++; correctN++; }
      if (part && p.answer === null) p.skips++;
      if (part || p.answer !== null) p.log.push({ idx: r.idx, id: q.id, answer: p.answer, ok, gained: p.gained });
    }
    const size = r.participants.size;
    r.results[r.idx] = { idx: r.idx, id: q.id, category: q.category, counts, answered, participants: size, skipped: size - answered, correctN, share: size ? correctN / size : 0 };
    r.phase = "reveal";
    return broadcast(r);
  }
  const { counts, total } = L.tallyVotes(r.votes.values(), r.allowed);
  const d = L.decideVote(counts, r.allowed);
  if (d.kind === "winner") return finalizeGroup(r, d.choice, "vote", counts, total);
  if (d.kind === "tie" && r.round === 1) {
    r.round1 = { counts, total, leaders: d.leaders };
    r.round = 2; r.allowed = d.leaders;
    return openRound(r);
  }
  if (d.kind === "tie") { r.leaders = d.leaders; (r as any).lastTally = { counts, total }; r.phase = "decide"; return broadcast(r); }
  // nobody voted
  if (r.round === 1) { r.phase = "empty"; (r as any).lastTally = { counts, total }; return broadcast(r); }
  r.leaders = r.round1 ? r.round1.leaders : []; (r as any).lastTally = { counts, total }; r.phase = "decide"; broadcast(r);
}
function finalizeGroup(r: Room, choice: number | null, by: string, counts: number[], total: number) {
  const q = r.qs[r.idx];
  const correct = choice !== null && choice === q.correct;
  if (correct) r.groupScore++;
  const first = r.round1 ? r.round1 : { counts, total };
  r.results[r.idx] = { idx: r.idx, id: q.id, category: q.category, choice, correct, by, round: r.round, counts, voters: total, participants: r.participants.size,
    skipped: r.participants.size - total, counts1: first.counts, voters1: first.total, share1: first.total ? first.counts[q.correct] / first.total : 0,
    votes: Object.fromEntries(r.votes) };
  r.phase = "reveal";
  broadcast(r);
}

function showBoard(r: Room): boolean {
  const s = r.settings;
  return s.mode === "individual" && (s.board === "each" || (s.board === "five" && (r.idx + 1) % 5 === 0));
}
function hardIds(r: Room): string[] {
  return r.results.filter(x => x && (r.settings.mode === "collective" ? !x.correct : x.share < 0.5)).map(x => x.id);
}
function hardest(r: Room): any[] {
  const list = r.results.filter(Boolean);
  const sorted = r.settings.mode === "collective"
    ? list.slice().sort((x, y) => Number(x.correct) - Number(y.correct) || x.share1 - y.share1)
    : list.slice().sort((x, y) => x.share - y.share);
  return sorted.slice(0, 3).map(x => { const q = r.qs[x.idx]; return { q: q.question, answer: q.answers[q.correct], level: q.level, category: CATS[q.category],
    share: r.settings.mode === "collective" ? x.share1 : x.share, correct: x.correct, choice: x.choice !== undefined && x.choice !== null ? q.answers[x.choice] : null }; });
}
function categoryStats(r: Room): any[] {
  const st: Record<string, { right: number; total: number }> = {};
  for (const x of r.results) {
    if (!x) continue;
    const c = (st[x.category] ||= { right: 0, total: 0 });
    if (r.settings.mode === "collective") { c.total++; if (x.correct) c.right++; }
    else { c.total += x.participants; c.right += x.correctN; }
  }
  return Object.entries(st).map(([k, v]) => ({ category: CATS[k], right: v.right, total: v.total }));
}

function questionPayload(q: any) {
  return { q: q.question, instruction: q.instruction, answers: q.answers, level: q.level, category: CATS[q.category], topic: q.topic };
}
function solution(q: any) { return { correct: q.correct, expl: q.explanation, completed: q.completedSentence, example: q.example }; }
function common(r: Room) {
  return { t: "state", gid: r.gid, phase: r.phase, pin: r.pin, settings: r.settings, quizLabel: routeLabel(r.settings.route), idx: r.idx, total: r.qs.length,
    repeat: r.repeat, groupScore: r.groupScore, played: r.results.filter(Boolean).length };
}
function liveRound(r: Room, v: any) {
  const q = r.qs[r.idx];
  v.question = questionPayload(q);
  v.round = r.round; v.allowed = r.allowed;
  if (r.round1) v.runoff = { leaders: r.round1.leaders };
  if (r.phase === "question") {
    v.remainingMs = r.deadline === null ? null : Math.max(0, r.deadline - Date.now());
    v.limitMs = r.limitMs;
  }
}

function hostView(r: Room, ranked?: any[]) {
  const ps = [...r.players.values()];
  const v: any = { ...common(r), role: "host", players: ps.map(p => ({ name: p.name, online: p.online, from: p.from || 0 })), online: ps.filter(p => p.online).length };
  if (r.phase === "lobby") {
    v.avail = { ok: r.avail.ok, fit: r.avail.fit, total: r.avail.total };
    v.preview = r.qs.map(q => ({ q: q.question, level: q.level, category: CATS[q.category], answer: q.answers[q.correct] }));
  }
  if (["question", "reveal", "decide", "empty"].includes(r.phase)) {
    liveRound(r, v);
    const ids = [...r.participants];
    v.participants = ids.length;
    // numerator and denominator always describe the same group: the participants fixed when the question opened
    v.answered = r.settings.mode === "collective" ? r.votes.size : ids.filter(id => { const x = r.players.get(id); return !!x && x.answer !== null; }).length;
    v.away = ids.filter(id => !r.players.get(id)?.online).length;
    v.canExtend = r.phase === "question" && r.deadline !== null && (r.settings.mode === "collective" || r.settings.scoring === "accuracy");
  }
  if (r.phase === "decide" || r.phase === "empty") { v.leaders = r.leaders; v.tally = (r as any).lastTally; }
  if (r.phase === "reveal") {
    const q = r.qs[r.idx], res = r.results[r.idx];
    Object.assign(v, solution(q));
    v.counts = res.counts; v.skipped = res.skipped;
    if (r.settings.mode === "collective") v.group = { choice: res.choice, correct: res.correct, by: res.by, round: res.round, voters: res.voters };
    else v.correctN = res.correctN;
    v.nextIsBoard = r.idx < r.qs.length - 1 && showBoard(r);
    v.last = r.idx >= r.qs.length - 1;
  }
  if (r.phase === "board" || r.phase === "final") {
    ranked = ranked || L.rankPlayers(ps);
    // someone who joined after the last question has not played yet and waits for the next round
    v.board = ranked.filter((p: any) => (p.from || 0) < r.qs.length).map((p: any) => ({ name: p.name, score: p.score, gained: p.gained, place: p.place, correct: p.correct, skips: p.skips, online: p.online }));
  }
  if (r.phase === "final") {
    v.hardest = hardest(r); v.categories = categoryStats(r); v.hardCount = hardIds(r).length;
    v.skippedQuestions = r.results.filter(x => x && r.settings.mode === "collective" && x.choice === null).length;
  }
  return v;
}

function playerView(r: Room, p: Player, ranked?: any[]) {
  const v: any = { ...common(r), role: "player", name: p.name, score: p.score, count: r.players.size, fiftyUsed: p.fiftyUsed, from: p.from || 0 };
  if (r.settings.mode === "individual" && r.settings.board !== "off" && r.phase !== "lobby") {
    ranked = ranked || L.rankPlayers([...r.players.values()]);
    v.rank = ranked.find((x: any) => x.id === p.id)?.place;
  }
  if (["question", "reveal", "decide", "empty"].includes(r.phase)) {
    liveRound(r, v);
    v.participant = r.participants.has(p.id);
    if (r.settings.mode === "collective") {
      v.vote = r.votes.has(p.id) ? r.votes.get(p.id) : (r.phase === "reveal" && r.results[r.idx]?.votes[p.id] !== undefined ? r.results[r.idx].votes[p.id] : null);
      v.answered = r.votes.size; v.participants = r.participants.size;
    } else { v.answer = p.answer; v.removed = p.removed; }
  }
  if (r.phase === "reveal") {
    const q = r.qs[r.idx], res = r.results[r.idx];
    Object.assign(v, solution(q));
    if (r.settings.mode === "collective") { v.group = { choice: res.choice, correct: res.correct, by: res.by }; v.counts = res.counts; }
    else v.gained = p.gained;
  }
  if (r.phase === "final") {
    v.correctCount = p.correct; v.skips = p.skips;
    v.review = p.log.filter(x => !x.ok).map(x => { const q = r.qs[x.idx]; return { q: q.question, answers: q.answers, yours: x.answer, correct: q.correct, expl: q.explanation, completed: q.completedSentence }; });
    if (r.settings.mode === "collective") {
      const mine = r.results.filter(x => x && x.votes[p.id] !== undefined);
      v.myRight = mine.filter(x => x.votes[p.id] === r.qs[x.idx].correct).length; v.myVotes = mine.length;
      v.review = r.results.filter(x => x && (!x.correct || (x.votes[p.id] !== undefined && x.votes[p.id] !== r.qs[x.idx].correct))).map(x => {
        const q = r.qs[x.idx]; return { q: q.question, answers: q.answers, yours: x.votes[p.id] ?? null, group: x.choice, correct: q.correct, expl: q.explanation, completed: q.completedSentence }; });
    }
  }
  return v;
}

function broadcast(r: Room) {
  const ranked = r.settings.mode === "individual" && r.phase !== "lobby" ? L.rankPlayers([...r.players.values()]) : undefined;
  send(r.host, hostView(r, ranked));
  for (const p of r.players.values()) if (p.online) send(p.ws, playerView(r, p, ranked));
}
// After an answer only the host (counter) and the answering player need an update; in collective play everyone sees the vote counter.
function afterAnswer(r: Room, p: Player) {
  const ids = [...r.participants];
  const done = r.settings.mode === "collective"
    ? ids.length > 0 && ids.every(id => r.votes.has(id))
    : (() => { const on = ids.map(id => r.players.get(id)!).filter(x => x && x.online); return on.length > 0 && on.every(x => x.answer !== null); })();
  if (done) return closeRound(r);
  if (r.settings.mode === "collective") return broadcast(r);
  send(r.host, hostView(r));
  if (p.online) send(p.ws, playerView(r, p));
}

function resetForGame(r: Room) {
  clearTimeout(r.timer); r.timer = null;
  r.gid++; r.phase = "lobby"; r.idx = 0; r.round = 1; r.results = []; r.groupScore = 0; r.participants = new Set(); r.votes = new Map(); r.round1 = null; r.leaders = [];
  r.deadline = null; r.limitMs = null;
  for (const p of r.players.values()) Object.assign(p, { score: 0, answer: null, answerMs: 0, gained: 0, fiftyUsed: false, removed: [], correct: 0, skips: 0, log: [], from: 0 });
}
function closeRoom(r: Room, msg: string) {
  clearTimeout(r.timer);
  for (const p of r.players.values()) send(p.ws, { t: "error", code: "gone", msg });
  rooms.delete(r.pin);
}
function cleanup() {
  const limit = Date.now() - 3 * 3600 * 1000;
  for (const r of rooms.values()) if (r.last < limit) closeRoom(r, "Das Spiel ist abgelaufen.");
}
function newPin(): string {
  for (;;) { const pin = String(100000 + Math.floor(Math.random() * 900000)); if (!rooms.has(pin)) return pin; }
}

function onMessage(ws: any, raw: any) {
  try { handle(ws, raw); } catch (e) { console.error("Error while handling a message:", e); }
}
process.on("uncaughtException", e => console.error("uncaughtException:", e));
process.on("unhandledRejection", e => console.error("unhandledRejection:", e));
// Heartbeat: clients ping every 20 s. Anyone silent for 45 s (dead zone, standby) is marked offline.
setInterval(() => {
  const now = Date.now();
  for (const r of rooms.values()) for (const p of r.players.values()) {
    if (p.online && p.ws && now - (p.ws.data?.lastSeen || 0) > 45000) {
      p.online = false;
      try { p.ws.close(); } catch {}
      try { if (r.phase === "question" && r.settings.mode === "individual") afterAnswer(r, p); else send(r.host, hostView(r)); } catch {}
    }
  }
}, 5000);

function attach(r: Room, p: Player, ws: any) {
  p.ws = ws; p.online = true;
  ws.data.role = "player"; ws.data.pin = r.pin; ws.data.pid = p.id;
  // In individual play a (re)joining phone may still answer the open question; in collective play it starts with the next one.
  if (r.phase === "question" && r.settings.mode === "individual") r.participants.add(p.id);
}

function handle(ws: any, raw: any) {
  ws.data.lastSeen = Date.now();
  let m: any;
  try { m = JSON.parse(String(raw)); } catch { return; }
  if (!m || typeof m.t !== "string") return;
  const d = ws.data;
  if (m.t === "ping") return send(ws, { t: "pong" });
  if (m.t === "host") {
    cleanup();
    const settings = m.settings ? normSettings(m.settings) : legacySettings(m);
    const r: Room = { pin: newPin(), hostKey: rid(), host: ws, settings, gid: 1, qs: [], avail: null, repeat: false, phase: "lobby", idx: 0, round: 1, allowed: [0, 1, 2, 3],
      qStart: 0, deadline: null, limitMs: null, timer: null, last: Date.now(), players: new Map(), participants: new Set(), votes: new Map(), round1: null, leaders: [],
      results: [], groupScore: 0, shown: new Set() };
    buildSet(r);
    rooms.set(r.pin, r);
    d.role = "host"; d.pin = r.pin;
    send(ws, { t: "hosted", pin: r.pin, hostKey: r.hostKey });
    return broadcast(r);
  }
  if (m.t === "hostResume") {
    const r = rooms.get(String(m.pin));
    if (!r || r.hostKey !== m.hostKey) return send(ws, { t: "error", code: "gone", msg: "Das Spiel existiert nicht mehr." });
    r.host = ws; d.role = "host"; d.pin = r.pin;
    send(ws, { t: "hosted", pin: r.pin, hostKey: r.hostKey });
    return broadcast(r);
  }
  if (m.t === "join") {
    const r = rooms.get(String(m.pin || "").replace(/\D/g, ""));
    if (!r) return send(ws, { t: "error", code: "pin", msg: "Kein Spiel mit dieser PIN gefunden." });
    const name = cleanName(m.name);
    if (!name) return send(ws, { t: "error", code: "name", msg: "Bitte gib einen Namen ein." });
    const same = [...r.players.values()].find(p => p.name.toLowerCase() === name.toLowerCase());
    if (same && same.online) return send(ws, { t: "error", code: "name", msg: "Dieser Name ist schon vergeben." });
    if (same) {
      attach(r, same, ws);
      send(ws, { t: "joined", pin: r.pin, pid: same.id, key: same.key, name: same.name });
      return broadcast(r);
    }
    if (r.players.size >= MAX_PLAYERS) return send(ws, { t: "error", code: "full", msg: "Das Spiel ist voll." });
    const p: Player = { id: rid(), key: rid(), name, score: 0, ws, online: true, joined: Date.now(), answer: null, answerMs: 0, gained: 0, fiftyUsed: false, removed: [],
      correct: 0, skips: 0, log: [], from: entryIdx(r) };
    r.players.set(p.id, p);
    attach(r, p, ws);
    r.last = Date.now();
    send(ws, { t: "joined", pin: r.pin, pid: p.id, key: p.key, name });
    return broadcast(r);
  }
  if (m.t === "resume") {
    const r = rooms.get(String(m.pin));
    const p = r && r.players.get(String(m.pid));
    if (!r || !p || p.key !== m.key) return send(ws, { t: "error", code: "gone", msg: "Das Spiel existiert nicht mehr." });
    attach(r, p, ws);
    return broadcast(r);
  }
  const r = d.pin ? rooms.get(d.pin) : undefined;
  if (!r) { if (m.t === "sync" && d.role) send(ws, { t: "error", code: "gone", msg: "Das Spiel existiert nicht mehr." }); return; }
  r.last = Date.now();
  if (m.t === "sync") {
    if (d.role === "host" && r.host === ws) return send(ws, hostView(r));
    const sp = r.players.get(d.pid);
    if (sp && sp.ws === ws) send(ws, playerView(r, sp));
    return;
  }
  if (d.role === "host" && r.host === ws) return hostCommand(r, ws, m);
  if (d.role === "player") {
    const p = r.players.get(d.pid);
    if (!p || p.ws !== ws) return;
    return playerCommand(r, p, ws, m);
  }
}

// A command is only valid for the question (and voting round) it was sent for.
function current(r: Room, m: any): boolean {
  return (m.idx === undefined || m.idx === r.idx) && (m.gid === undefined || m.gid === r.gid) && (m.round === undefined || m.round === r.round);
}

function hostCommand(r: Room, ws: any, m: any) {
  const t = m.t;
  if (t === "settings" && r.phase === "lobby") { r.settings = normSettings(m.settings, r.settings); buildSet(r); return broadcast(r); }
  if (t === "reshuffle" && r.phase === "lobby") { buildSet(r); return broadcast(r); }
  if (t === "start" && r.phase === "lobby") {
    if (!onlineIds(r).length || !r.qs.length) return send(ws, hostView(r));
    for (const q of r.qs) r.shown.add(q.id);
    r.idx = 0; r.results = []; return startQuestion(r);
  }
  if (t === "reveal") { if (r.phase === "question" && current(r, m)) closeRound(r); return; }
  if (t === "extend") {
    if (r.phase === "question" && current(r, m) && r.deadline !== null && (r.settings.mode === "collective" || r.settings.scoring === "accuracy")) {
      r.deadline += 15000; r.limitMs = (r.limitMs || 0) + 15000; armTimer(r); broadcast(r);
    }
    return;
  }
  if (t === "decide") {
    if (r.phase === "decide" && current(r, { ...m, round: undefined }) && r.leaders.includes(m.choice)) {
      const lt = (r as any).lastTally || { counts: [0, 0, 0, 0], total: 0 };
      finalizeGroup(r, m.choice, "host", lt.counts, lt.total);
    }
    return;
  }
  if (t === "revote") { if (r.phase === "empty" && current(r, { ...m, round: undefined })) { r.phase = "question"; r.round = 1; r.allowed = [0, 1, 2, 3]; r.round1 = null; openRound(r); } return; }
  if (t === "skip") {
    if ((r.phase === "empty" || r.phase === "decide") && current(r, { ...m, round: undefined })) { const lt = (r as any).lastTally || { counts: [0, 0, 0, 0], total: 0 }; finalizeGroup(r, null, "skip", lt.counts, lt.total); }
    return;
  }
  if (t === "next") {
    if (m.from !== undefined && (m.from !== r.phase || m.idx !== r.idx)) return;
    if (r.phase === "reveal") {
      if (r.idx >= r.qs.length - 1) { r.phase = "final"; return broadcast(r); }
      if (showBoard(r)) { r.phase = "board"; return broadcast(r); }
      r.idx++; return startQuestion(r);
    }
    if (r.phase === "board") { r.idx++; return startQuestion(r); }
    return;
  }
  if (t === "end") { if (r.phase !== "lobby" && r.phase !== "final") { clearTimeout(r.timer); r.phase = "final"; broadcast(r); } return; }
  if (t === "again") { if (r.phase === "final") { resetForGame(r); if (m.settings) r.settings = normSettings(m.settings, r.settings); buildSet(r); broadcast(r); } return; }
  if (t === "repeat") {
    if (r.phase !== "final") return;
    const ids = hardIds(r);
    if (!ids.length) return;
    resetForGame(r);
    r.qs = ids.map(id => L.prepare(QUESTIONS.find((q: any) => q.id === id)));
    r.repeat = true; r.avail = { ok: true, fit: r.qs.length, total: r.qs.length };
    return broadcast(r);
  }
  if (t === "close") return closeRoom(r, "Der Host hat das Spiel beendet.");
  if (t === "kick" && r.phase === "lobby") {
    const k = [...r.players.values()].find(x => x.name === m.name);
    if (k) { send(k.ws, { t: "error", code: "kicked", msg: "Du wurdest vom Host aus dem Spiel entfernt." }); r.players.delete(k.id); broadcast(r); }
  }
}

function ack(ws: any, m: any, ok: boolean, extra: any = {}) {
  send(ws, { t: "ack", gid: m.gid, idx: m.idx, round: m.round, ok, ...extra });
}

function playerCommand(r: Room, p: Player, ws: any, m: any) {
  if (m.t === "rename") {
    if (r.phase !== "lobby") return send(ws, { t: "error", code: "rename", msg: "Der Name kann nur vor dem Start geändert werden." });
    const name = cleanName(m.name);
    if (!name) return send(ws, { t: "error", code: "rename", msg: "Bitte gib einen Namen ein." });
    if ([...r.players.values()].some(x => x !== p && x.name.toLowerCase() === name.toLowerCase())) return send(ws, { t: "error", code: "rename", msg: "Dieser Name ist schon vergeben." });
    p.name = name;
    send(ws, { t: "joined", pin: r.pin, pid: p.id, key: p.key, name });
    return broadcast(r);
  }
  if (m.t === "answer") {
    if (r.phase !== "question" || !current(r, m)) { ack(ws, m, false, { reason: "stale" }); return send(ws, playerView(r, p)); }
    if (r.deadline !== null && Date.now() > r.deadline) return ack(ws, m, false, { reason: "late" });
    const i = m.i;
    if (r.settings.mode === "collective") {
      if (!r.participants.has(p.id)) return ack(ws, m, false, { reason: "next" });
      if (r.votes.has(p.id)) return ack(ws, m, true, { i: r.votes.get(p.id) });
      if (!Number.isInteger(i) || !r.allowed.includes(i)) return ack(ws, m, false, { reason: "invalid" });
      r.votes.set(p.id, i);
      ack(ws, m, true, { i });
      return afterAnswer(r, p);
    }
    if (p.answer !== null) return ack(ws, m, true, { i: p.answer });
    if (!Number.isInteger(i) || i < 0 || i > 3 || p.removed.includes(i)) return ack(ws, m, false, { reason: "invalid" });
    p.answer = i;
    p.answerMs = Date.now() - r.qStart;
    r.participants.add(p.id);
    ack(ws, m, true, { i });
    return afterAnswer(r, p);
  }
  if (m.t === "fifty") {
    if (r.settings.mode !== "individual" || r.phase !== "question" || !current(r, m) || p.fiftyUsed || p.answer !== null) return;
    const q = r.qs[r.idx];
    p.fiftyUsed = true;
    p.removed = L.shuffled([0, 1, 2, 3].filter(i => i !== q.correct), Math.random).slice(0, 2);
    send(ws, playerView(r, p));
  }
}

function onClose(ws: any) {
  try {
    const d = ws.data, r = d.pin ? rooms.get(d.pin) : undefined;
    if (!r) return;
    if (d.role === "host" && r.host === ws) { r.host = null; return; }
    const p = d.pid ? r.players.get(d.pid) : undefined;
    if (p && p.ws === ws) {
      p.online = false;
      if (r.phase === "question" && r.settings.mode === "individual") afterAnswer(r, p); else broadcast(r);
    }
  } catch (e) { console.error("Error while closing a connection:", e); }
}

Bun.serve({
  port: Number(Bun.env.PORT) || 3000,
  async fetch(req, server) {
    const url = new URL(req.url);
    if (url.pathname === "/ws") {
      if (server.upgrade(req, { data: { role: "", pin: "", pid: "" } })) return;
      return new Response("WebSocket erwartet", { status: 400 });
    }
    if (url.pathname === "/health") return new Response("ok " + BUILD);
    if (url.pathname === "/qr.svg") {
      const data = url.searchParams.get("d") || "";
      if (!/^https?:\/\//.test(data) || data.length > 300) return new Response("Ungültig", { status: 400 });
      let svg = "";
      try { svg = await QRCode.toString(data, { type: "svg", margin: 1, errorCorrectionLevel: "M" }); } catch { return new Response("Fehler", { status: 500 }); }
      return new Response(svg, { headers: { "content-type": "image/svg+xml", "cache-control": "public, max-age=86400" } });
    }
    return new Response(HTML, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-cache" } });
  },
  websocket: {
    idleTimeout: 40,
    maxPayloadLength: 4096,
    open(ws: any) { ws.data.lastSeen = Date.now(); },
    message: onMessage,
    close: onClose,
  },
});
console.log("WWM running · build", BUILD, "· page", HTML.length, "chars ·", QUESTIONS.length, "questions");
