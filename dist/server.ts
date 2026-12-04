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
/*
<!DOCTYPE html>
<html lang="de">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#060B24">
<title>Wer wird Millionär? – Deutsch-Edition</title>
<link rel="icon" href="data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'><circle cx='50' cy='50' r='46' fill='%23101B44' stroke='%23FFB800' stroke-width='6'/><text x='50' y='66' font-size='46' text-anchor='middle' fill='%23FFB800' font-family='Arial' font-weight='900'>€</text></svg>">
<style>:root{--bg:#060B24;--panel:#101B44;--card:#152553;--card2:#1B2E66;--text:#F5F7FF;--muted:#AAB7D8;--line:rgba(170,183,216,.30);--gold:#FFB800;--gold-ink:#1A1200;--focus:#648BFF;--ok:#16A66A;--ok-ink:#E9FFF4;--bad:#E5484D;--bad-ink:#FFF1F1;--hex-line:#8FA6E8;--hex1:#0D1C55;--hex2:#060E33;--scale:1;--radius:12px;--safe-b:env(safe-area-inset-bottom,0px)}body.hc{--bg:#FFFFFF;--panel:#EEF1FA;--card:#FFFFFF;--card2:#E3E8F7;--text:#0A1030;--muted:#3A4568;--line:#8C97B8;--gold:#FFB800;--gold-ink:#1A1200;--focus:#2449D8;--ok:#0B7A4B;--ok-ink:#FFFFFF;--bad:#C1272D;--bad-ink:#FFFFFF;--hex-line:#1F3A8A;--hex1:#FFFFFF;--hex2:#EEF1FA}*{box-sizing:border-box;margin:0;padding:0}html{font-size:calc(var(--scale) * clamp(16px,0.55vw + 0.9vh,28px));background:var(--bg)}body{font-family:system-ui,-apple-system,"Segoe UI",Roboto,Inter,Arial,sans-serif;color:var(--text);background:var(--bg);min-height:100vh;min-height:100dvh;line-height:1.4;-webkit-tap-highlight-color:transparent;overflow-wrap:break-word;hyphens:auto}button,input,select{font:inherit;color:inherit}button{cursor:pointer;background:none;border:none}:focus-visible{outline:3px solid var(--focus);outline-offset:3px}.num{font-variant-numeric:tabular-nums}.hidden{display:none!important}.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}.muted{color:var(--muted)}svg.i{width:1.25em;height:1.25em;flex:none;stroke:currentColor;fill:none;stroke-width:2;stroke-linecap:round;stroke-linejoin:round;vertical-align:-.2em}.btn{display:inline-flex;align-items:center;justify-content:center;gap:.5rem;min-height:44px;padding:.6rem 1.2rem;border-radius:999px;border:2px solid var(--line);background:var(--card);font-weight:700;transition:background .15s,border-color .15s}.btn:hover:not(:disabled){border-color:var(--focus)}.btn.primary{background:var(--gold);border-color:var(--gold);color:var(--gold-ink)}.btn.primary:hover:not(:disabled){filter:brightness(1.06);border-color:var(--gold)}.btn.ghost{background:transparent}.btn.danger{border-color:var(--bad);color:var(--text)}.btn.big{font-size:1.15rem;padding:.8rem 1.6rem}.btn:disabled{opacity:.45;cursor:not-allowed}.icon-btn{display:inline-flex;align-items:center;justify-content:center;gap:.35rem;min-width:44px;min-height:44px;padding:0 .6rem;border-radius:999px;border:2px solid var(--line);background:var(--card);font-weight:700}.icon-btn:hover{border-color:var(--focus)}.row{display:flex;gap:.75rem;flex-wrap:wrap;align-items:center}.center{display:flex;flex-direction:column;align-items:center;text-align:center}.card{background:var(--panel);border:1px solid var(--line);border-radius:var(--radius);padding:1.25rem}h1,h2,h3{line-height:1.2}#conn{position:fixed;left:0;right:0;top:0;z-index:90;background:var(--bad);color:var(--bad-ink);text-align:center;padding:.5rem 1rem;font-weight:700}#toast{position:fixed;left:50%;bottom:calc(1.5rem + var(--safe-b));transform:translateX(-50%);z-index:95;background:var(--card2);color:var(--text);border:1px solid var(--line);border-radius:999px;padding:.6rem 1.2rem;font-weight:700;box-shadow:0 8px 24px rgba(0,0,0,.35)}.modal{position:fixed;inset:0;z-index:80;background:rgba(3,6,20,.72);display:flex;align-items:center;justify-content:center;padding:1rem}.dialog{width:min(40rem,100%);max-height:calc(100dvh - 2rem);overflow:auto;background:var(--panel);border:1px solid var(--line);border-radius:16px;padding:1.5rem}.dialog h2{font-size:1.5rem;margin-bottom:.6rem}.dialog p{margin:.4rem 0}.dialog .actions{display:flex;gap:.75rem;flex-wrap:wrap;justify-content:flex-end;margin-top:1.2rem}#home{min-height:100dvh;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:1.5rem;padding:2rem 1rem calc(2rem + var(--safe-b))}.logo{width:min(9.5rem,42vw);aspect-ratio:1;border-radius:50%;background:radial-gradient(circle at 50% 40%,#1D3A9E,#0B1A5C 70%);border:4px solid var(--gold);display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;padding:0 .8rem}body.hc .logo{background:#0B1A5C}.logo b{font-size:1.3rem;hyphens:none;-webkit-hyphens:none;word-break:keep-all;line-height:1;font-weight:900;font-style:italic;color:var(--gold);letter-spacing:.02em}.logo span{margin-top:.4rem;font-size:.62rem;letter-spacing:.14em;text-transform:uppercase;color:#C9D6FF}.tagline{font-size:1.15rem;color:var(--muted);text-align:center}.actions3{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:1rem;width:min(62rem,100%)}.action{display:flex;flex-direction:column;align-items:flex-start;gap:.35rem;text-align:left;padding:1.25rem;border-radius:16px;border:2px solid var(--line);background:var(--panel);min-height:8rem;transition:border-color .15s,transform .15s}.action:hover{border-color:var(--focus)}.action .t{font-size:1.3rem;font-weight:800;display:flex;align-items:center;gap:.5rem}.action .d{color:var(--muted);font-size:.95rem}.action.primary{background:var(--gold);border-color:var(--gold);color:var(--gold-ink)}.action.primary .d{color:#3D2E00}.home-foot{display:flex;flex-wrap:wrap;gap:1.25rem;align-items:flex-start;justify-content:center;width:min(62rem,100%)}.howto{flex:1;min-width:16rem}.howto summary{cursor:pointer;font-weight:700;min-height:44px;display:flex;align-items:center}.howto ul{margin:.5rem 0 0 1.2rem;color:var(--muted)}.howto li{margin:.25rem 0}.qr-card{background:#fff;color:#000;border-radius:12px;padding:.6rem;text-align:center;width:9.5rem}.qr-card img{width:100%;display:block;aspect-ratio:1}.qr-card small{display:block;font-size:.7rem;word-break:break-all}.tools{display:flex;gap:.5rem;flex-wrap:wrap;justify-content:center}.screen{min-height:100dvh;padding:1.25rem 1.25rem calc(1.5rem + var(--safe-b));display:flex;flex-direction:column;gap:1rem;max-width:72rem;margin:0 auto}.screen-head{display:flex;align-items:center;justify-content:space-between;gap:1rem;flex-wrap:wrap}.screen-head h1{font-size:1.8rem}fieldset{border:none;display:flex;flex-direction:column;gap:.5rem}legend{font-weight:800;margin-bottom:.4rem;font-size:1.05rem}.seg{display:flex;flex-wrap:wrap;gap:.5rem}.seg label{position:relative}.seg input{position:absolute;opacity:0;width:1px;height:1px}.seg span{display:inline-flex;align-items:center;gap:.4rem;min-height:44px;padding:.5rem 1rem;border-radius:999px;border:2px solid var(--line);background:var(--card);font-weight:700;cursor:pointer}.seg input:checked+span{border-color:var(--gold);background:var(--card2);box-shadow:inset 0 0 0 1px var(--gold)}.seg input:checked+span::before{content:"✓";font-weight:900;color:var(--gold)}.seg input:focus-visible+span{outline:3px solid var(--focus);outline-offset:2px}.seg input:disabled+span{opacity:.45;cursor:not-allowed}.setup-grid{display:grid;grid-template-columns:1fr 1fr;gap:1.25rem}.note{color:var(--muted);font-size:.95rem}.note.warn{color:var(--text);background:rgba(229,72,77,.14);border:1px solid var(--bad);border-radius:10px;padding:.6rem .8rem}details.more summary{cursor:pointer;font-weight:800;min-height:44px;display:flex;align-items:center}.summary{font-size:1.15rem;font-weight:700;padding:.8rem 1rem;border-radius:12px;background:var(--card);border:1px solid var(--line)}.field{display:flex;flex-direction:column;gap:.35rem;font-weight:700}.field input{min-height:52px;font-size:1.4rem;padding:.5rem .9rem;border-radius:12px;border:2px solid var(--line);background:#fff;color:#0A1030;font-weight:700;text-align:center;width:100%}.field input[aria-invalid=true]{border-color:var(--bad)}.field .err{color:var(--bad);font-weight:700;font-size:.95rem;min-height:1.2rem}body:not(.hc) .field .err{color:#FF8A8E}#game{min-height:100dvh;display:grid;grid-template-columns:1fr minmax(15rem,19rem)}.stage{display:flex;flex-direction:column;min-height:100dvh;padding:1rem 1.25rem 1.25rem;gap:.75rem;min-width:0}.solo-top{display:flex;align-items:center;justify-content:space-between;gap:.75rem;flex-wrap:wrap}.lifelines{display:flex;gap:.5rem;flex-wrap:wrap}.ll{min-height:48px;min-width:4.6rem;padding:0 .9rem;border-radius:999px;border:2px solid var(--hex-line);background:var(--card);font-weight:800;display:inline-flex;align-items:center;justify-content:center;gap:.35rem;position:relative}.ll:disabled{opacity:.4;cursor:not-allowed}.ll.used{text-decoration:line-through}.prize{display:flex;flex-direction:column;align-items:center;padding:.35rem 1.5rem;border-radius:12px;border:2px solid var(--gold);background:var(--panel);min-width:12rem}.prize .lbl{font-size:.85rem;font-weight:700;color:var(--muted);text-transform:uppercase;letter-spacing:.06em}.prize .amt{font-size:2.4rem;font-weight:900;color:var(--gold);line-height:1.1;white-space:nowrap}body.hc .prize .amt{color:#8A5A00}.prize .meta{font-size:.85rem;color:var(--muted)}.qa{flex:1;display:flex;flex-direction:column;justify-content:center;gap:.9rem}.hint{min-height:1.6rem;text-align:center;font-weight:800;font-size:1.25rem;color:var(--gold)}body.hc .hint{color:#8A5A00}.instr{text-align:center;color:var(--muted);font-weight:700}.hex{--cut:1.4rem;position:relative;padding:2px;background:var(--hex-line);clip-path:polygon(var(--cut) 0,calc(100% - var(--cut)) 0,100% 50%,calc(100% - var(--cut)) 100%,var(--cut) 100%,0 50%)}.hex>.in{clip-path:polygon(var(--cut) 0,calc(100% - var(--cut)) 0,100% 50%,calc(100% - var(--cut)) 100%,var(--cut) 100%,0 50%);background:linear-gradient(180deg,var(--hex1),var(--hex2));height:100%;display:flex;align-items:center;gap:.6rem;padding:.6rem calc(var(--cut) + .5rem)}.hex.qbox{--cut:2rem}.hex.qbox>.in{min-height:6rem;justify-content:center;text-align:center;font-size:1.9rem;font-weight:800;line-height:1.25}.grid4{display:grid;grid-template-columns:1fr 1fr;gap:.8rem 1.2rem}.ans{width:100%;text-align:left;font-weight:700;font-size:1.45rem}.ans>.in{min-height:3.8rem;line-height:1.2}.ans .l{color:var(--gold);font-weight:900;flex:none}body.hc .ans .l{color:#8A5A00}.ans .tx{flex:1;min-width:0}.ans .mk{flex:none;display:inline-flex;align-items:center;gap:.25rem;font-size:.85rem;font-weight:800;padding:.1rem .55rem;border-radius:999px;background:rgba(0,0,0,.35);color:#fff}.ans:not(:disabled):hover>.in{background:var(--card2)}.ans.sel{background:var(--gold)}.ans.sel>.in{box-shadow:inset 0 0 0 2px var(--gold)}.ans.locked{background:var(--gold)}.ans.locked>.in{background:var(--gold);color:var(--gold-ink)}.ans.locked .l{color:var(--gold-ink)}.ans.right{background:var(--ok)}.ans.right>.in{background:var(--ok);color:var(--ok-ink)}.ans.right .l{color:var(--ok-ink)}.ans.wrong{background:var(--bad)}.ans.wrong>.in{background:var(--bad);color:var(--bad-ink)}.ans.wrong .l{color:var(--bad-ink)}.ans.dim{opacity:.45}.ans.gone{visibility:hidden}.ans:disabled{cursor:default}.feedback{max-width:52rem;width:100%;margin:0 auto;background:var(--panel);border:1px solid var(--line);border-radius:12px;padding:.8rem 1rem;font-size:1.1rem}.feedback .ft{font-weight:900;margin-bottom:.25rem}.feedback .ok{color:var(--ok)}.feedback .bad{color:var(--bad)}body:not(.hc) .feedback .ok{color:#4BE08A}body:not(.hc) .feedback .bad{color:#FF8A8E}.feedback .ex{color:var(--muted);margin-top:.3rem}.feedback strong{color:var(--gold)}body.hc .feedback strong{color:#8A5A00}.acts{display:flex;gap:.75rem;justify-content:center;flex-wrap:wrap;min-height:3rem;align-items:center}.ladder{background:var(--panel);border-left:1px solid var(--line);padding:1rem .8rem;display:flex;flex-direction:column;justify-content:center}.ladder h2{font-size:.8rem;letter-spacing:.14em;text-transform:uppercase;color:var(--muted);text-align:center;margin-bottom:.5rem}.ladder ol{list-style:none;display:flex;flex-direction:column-reverse;gap:.1rem}.ladder li{display:flex;align-items:center;padding:.2rem .7rem;border-radius:999px;font-weight:700;font-size:1.1rem;color:var(--gold)}body.hc .ladder li{color:#8A5A00}.ladder li .n{width:1.8rem;color:var(--muted)}.ladder li .lv{margin-left:auto;margin-right:.5rem;font-size:.7rem;color:var(--muted);border:1px solid var(--line);border-radius:6px;padding:0 .3rem}.ladder li.safe{color:var(--text)}.ladder li.done{opacity:.45}.ladder li.cur{background:var(--gold);color:var(--gold-ink)}.ladder li.cur .n,.ladder li.cur .lv{color:var(--gold-ink);border-color:var(--gold-ink)}.menu-pop{position:absolute;right:0;top:calc(100% + .4rem);z-index:40;background:var(--panel);border:1px solid var(--line);border-radius:12px;padding:.5rem;display:flex;flex-direction:column;gap:.25rem;min-width:14rem;box-shadow:0 12px 32px rgba(0,0,0,.4)}.menu-pop button{display:flex;align-items:center;gap:.6rem;min-height:44px;padding:.4rem .7rem;border-radius:8px;text-align:left;font-weight:700}.menu-pop button:hover{background:var(--card)}.menu-wrap{position:relative}#host [data-view]:not(.hidden){display:flex;flex-direction:column;gap:1rem;flex:1}#host .qa{flex:1;justify-content:center}.host-bar{display:flex;align-items:center;justify-content:space-between;gap:1rem}.host-bar .info{font-size:1.2rem;font-weight:800}.host-bar .count{font-size:1.4rem;font-weight:900;text-align:right}.host-tools{display:flex;gap:.4rem;align-items:center}.join-chip{display:inline-flex;align-items:center;gap:.5rem;background:#fff;color:#111;border:2px solid var(--gold);border-radius:12px;padding:.2rem .7rem .2rem .2rem;font:inherit;font-weight:900;font-size:1.45rem;cursor:pointer;line-height:1.1;text-align:left}.join-chip img{width:3.4rem;height:3.4rem;display:block}.join-chip small{display:block;font-size:.75rem;font-weight:700;color:#444}.join-chip:focus-visible{outline:3px solid var(--gold);outline-offset:2px}#hLobby .join-chip,.join-chip:not([data-ready]){display:none}.join-big{text-align:center;display:flex;flex-direction:column;align-items:center;gap:.7rem}.join-big .qr{background:#fff;padding:.7rem;border-radius:14px;width:min(24rem,52vh,70vw)}.join-big .qr img{width:100%;display:block;aspect-ratio:1}.join-big .pin{font-size:3.6rem}.lobby{display:grid;grid-template-columns:auto 1fr;gap:1.5rem;align-items:start}.join-card{background:var(--panel);border:1px solid var(--line);border-radius:16px;padding:1.25rem;text-align:center;display:flex;flex-direction:column;gap:.6rem;align-items:center}.join-card .qr{background:#fff;padding:.6rem;border-radius:12px;width:min(17rem,60vw)}.join-card .qr img{width:100%;display:block;aspect-ratio:1}.pin{font-size:4rem;font-weight:900;letter-spacing:.06em;color:var(--gold);line-height:1;border-radius:12px;padding:.2rem .6rem}body.hc .pin{color:#8A5A00}.players{display:flex;flex-wrap:wrap;gap:.5rem;align-content:flex-start;max-height:46vh;overflow:auto;padding:.2rem}.chip{display:inline-flex;align-items:center;gap:.4rem;min-height:44px;padding:.4rem 1rem;border-radius:999px;background:var(--card);border:1px solid var(--line);font-weight:700;font-size:1.1rem}.chip.off{opacity:.55;border-style:dashed}.chip.off::after{content:"abwesend";font-size:.75rem;color:var(--muted);font-weight:700}button.chip:hover{border-color:var(--bad)}.timer{width:5rem;height:5rem;border-radius:50%;border:4px solid var(--gold);display:flex;align-items:center;justify-content:center;font-size:2.2rem;font-weight:900}.timer.low{border-color:var(--bad);color:var(--bad)}.banner{text-align:center;font-weight:800;font-size:1.25rem;padding:.6rem 1rem;border-radius:12px;background:var(--card);border:1px solid var(--gold)}.bars{display:flex;flex-direction:column;gap:.35rem;max-width:52rem;width:100%;margin:0 auto}.bar{display:grid;grid-template-columns:2rem 1fr 7rem;align-items:center;gap:.6rem;font-weight:700}.bar .track{height:1.1rem;border-radius:999px;background:var(--card);overflow:hidden;border:1px solid var(--line)}.bar .fill{height:100%;background:var(--muted);border-radius:999px;transition:width .25s}.bar.right .fill{background:var(--ok)}.bar.group .fill{background:var(--gold)}.bar .v{text-align:right}.result-line{display:flex;gap:1.5rem;justify-content:center;flex-wrap:wrap;font-size:1.3rem;font-weight:800}.board{display:flex;flex-direction:column;gap:.45rem;width:min(46rem,100%);margin:0 auto}.brow{display:grid;grid-template-columns:3rem 1fr auto auto;gap:.8rem;align-items:center;padding:.5rem 1rem;border-radius:12px;background:var(--panel);border:1px solid var(--line);font-size:1.3rem;font-weight:700}.brow .pl{color:var(--gold);font-weight:900}body.hc .brow .pl{color:#8A5A00}.brow .nm{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.brow .gn{color:var(--ok);font-size:1rem}body:not(.hc) .brow .gn{color:#4BE08A}.podium{display:flex;justify-content:center;align-items:flex-end;gap:1rem;flex-wrap:wrap}.pod{width:12rem;text-align:center}.pod .names{font-size:1.3rem;font-weight:900;overflow-wrap:anywhere}.pod .sc{color:var(--muted)}.pod .blk{margin-top:.4rem;border-radius:12px 12px 0 0;display:flex;justify-content:center;padding-top:.4rem;font-size:2.2rem;font-weight:900;color:#1A1200}.pod.p1 .blk{height:7rem;background:#FFC93C}.pod.p2 .blk{height:5rem;background:#D6DCEC}.pod.p3 .blk{height:3.6rem;background:#E3A36F}.final-grid{display:grid;grid-template-columns:1fr 1fr;gap:1rem;width:min(64rem,100%);margin:0 auto}.final-grid h3{margin-bottom:.5rem}.hard li{margin:.35rem 0 .35rem 1.2rem}.big-score{font-size:3.4rem;font-weight:900;color:var(--gold);text-align:center}body.hc .big-score{color:#8A5A00}.phone{min-height:100dvh;display:flex;flex-direction:column;padding:1rem 1rem calc(1rem + var(--safe-b));max-width:34rem;margin:0 auto;gap:.8rem}.p-head{display:flex;justify-content:space-between;align-items:center;font-weight:800;gap:.5rem}.progress{height:.5rem;border-radius:999px;background:var(--card);overflow:hidden}.progress>div{height:100%;background:var(--gold);width:0}.p-timer{height:.5rem;border-radius:999px;background:var(--card);overflow:hidden}.p-timer>div{height:100%;background:var(--focus);transition:width .2s linear}.p-q{font-size:1.25rem;font-weight:800;text-align:center;padding:.8rem;border-radius:12px;background:var(--panel);border:1px solid var(--line)}.p-ans{display:flex;flex-direction:column;gap:.6rem}.p-btn{display:flex;align-items:center;gap:.6rem;min-height:3.6rem;padding:.7rem 1rem;border-radius:12px;border:2px solid var(--line);background:var(--card);font-size:1.15rem;font-weight:700;text-align:left;width:100%}.p-btn .l{color:var(--gold);font-weight:900;flex:none;width:1.6rem}body.hc .p-btn .l{color:#8A5A00}#pRAns .p-btn{flex-wrap:wrap;row-gap:.2rem}#pRAns .p-btn .tx{flex:1 1 9rem;min-width:0}.p-btn .mk{margin-left:auto;font-size:.85rem;font-weight:800;flex:none}.p-btn.sel{border-color:var(--gold);box-shadow:inset 0 0 0 2px var(--gold)}.p-btn.right{border-color:var(--ok);background:var(--ok);color:var(--ok-ink)}.p-btn.right .l{color:var(--ok-ink)}.p-btn.wrong{border-color:var(--bad);background:var(--bad);color:var(--bad-ink)}.p-btn.wrong .l{color:var(--bad-ink)}.p-btn.gone{display:none}.p-btn:disabled{cursor:default}.p-status{text-align:center;font-weight:800;min-height:1.5rem}.p-sticky{position:sticky;bottom:0;padding:.6rem 0 calc(.2rem + var(--safe-b));background:linear-gradient(180deg,transparent,var(--bg) 35%);display:flex;flex-direction:column;gap:.5rem}.p-big{text-align:center;padding:1.2rem 1rem;border-radius:16px;font-size:1.8rem;font-weight:900}.p-big small{display:block;font-size:1.05rem;font-weight:700;margin-top:.3rem}.p-big.ok{background:var(--ok);color:var(--ok-ink)}.p-big.bad{background:var(--bad);color:var(--bad-ink)}.p-big.neutral{background:var(--panel);border:1px solid var(--line)}.p-info{text-align:center}.p-info b{color:var(--gold)}body.hc .p-info b{color:#8A5A00}.rules{background:var(--panel);border:1px solid var(--line);border-radius:12px;padding:.8rem 1rem}.review li{list-style:none;border-top:1px solid var(--line);padding:.7rem 0}.review .rq{font-weight:800}.confetti{position:fixed;top:-12px;width:10px;height:14px;z-index:60;pointer-events:none;animation:fall linear forwards}@keyframes fall{to{transform:translateY(110vh) rotate(720deg)}}.flash{animation:flash .3s steps(1) 4}@keyframes flash{50%{filter:brightness(.6)}}@media (prefers-reduced-motion:reduce){*{transition:none!important;animation:none!important}}@media (max-width:1150px){#game{grid-template-columns:1fr 14rem}.ladder li{font-size:1rem}}@media (max-width:900px){html{font-size:calc(var(--scale) * 16px)}.logo{width:min(9.5rem,46vw);padding:0 .4rem}.logo b{font-size:1.1rem}.actions3{grid-template-columns:1fr}.action{min-height:0}.action.primary-desktop{background:var(--panel);border-color:var(--line);color:var(--text)}.action.primary-desktop .d{color:var(--muted)}.action.primary-phone{background:var(--gold);border-color:var(--gold);color:var(--gold-ink)}.action.primary-phone .d{color:#3D2E00}.qr-card{display:none}#game{grid-template-columns:1fr}.ladder{position:fixed;right:0;top:0;bottom:0;width:min(19rem,86vw);z-index:50;transform:translateX(105%);transition:transform .2s;border-left:1px solid var(--line)}.ladder.open{transform:none;box-shadow:-10px 0 40px rgba(0,0,0,.5)}.stage{padding:.7rem .8rem calc(1rem + var(--safe-b));gap:.6rem}.solo-top{display:grid;grid-template-columns:1fr auto;gap:.5rem}.solo-top .lifelines{grid-column:1/-1;order:3}.prize{min-width:0;align-items:flex-start;padding:.3rem .8rem;cursor:pointer}.prize .amt{font-size:1.7rem}.qa{justify-content:flex-start;gap:.6rem}.hex{--cut:.9rem}.hex.qbox{--cut:1.1rem}.hex.qbox>.in{min-height:4.5rem;font-size:1.25rem}.grid4{grid-template-columns:1fr;gap:.55rem}.ans{font-size:1.1rem}.ans>.in{min-height:3.1rem}.setup-grid,.final-grid,.lobby{grid-template-columns:1fr}.pin{font-size:3rem}.hint{font-size:1.05rem}}@media (min-width:901px){.action.primary-phone{background:var(--panel)}}@media (max-width:420px){.ll span{display:none}.ll{min-width:3.2rem;padding:0 .7rem}.lifelines{flex-wrap:nowrap}}</style>
</head>
<body>
<svg width="0" height="0" style="position:absolute" aria-hidden="true">
<symbol id="i-users" viewBox="0 0 24 24"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6"/><path d="M16 4.6a3.5 3.5 0 0 1 0 6.8"/><path d="M18 14.3c2.2.7 3.5 2.8 3.5 5.7"/></symbol>
<symbol id="i-phone" viewBox="0 0 24 24"><path d="M5 3h4l2 5-2.5 1.5a11 11 0 0 0 6 6L16 13l5 2v4a2 2 0 0 1-2 2A17 17 0 0 1 3 5a2 2 0 0 1 2-2z"/></symbol>
<symbol id="i-chart" viewBox="0 0 24 24"><path d="M4 20V10"/><path d="M10 20V4"/><path d="M16 20v-7"/><path d="M22 20H2"/></symbol>
<symbol id="i-mobile" viewBox="0 0 24 24"><rect x="6" y="2" width="12" height="20" rx="2.5"/><path d="M11 18h2"/></symbol>
<symbol id="i-play" viewBox="0 0 24 24"><path d="M7 4l13 8-13 8z"/></symbol>
<symbol id="i-copy" viewBox="0 0 24 24"><rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1"/></symbol>
<symbol id="i-check" viewBox="0 0 24 24"><path d="M4 12.5l5 5L20 6.5"/></symbol>
<symbol id="i-x" viewBox="0 0 24 24"><path d="M6 6l12 12"/><path d="M18 6L6 18"/></symbol>
<symbol id="i-max" viewBox="0 0 24 24"><path d="M4 9V4h5"/><path d="M20 9V4h-5"/><path d="M4 15v5h5"/><path d="M20 15v5h-5"/></symbol>
<symbol id="i-vol" viewBox="0 0 24 24"><path d="M4 9h4l5-4v14l-5-4H4z"/><path d="M16.5 8.5a5 5 0 0 1 0 7"/></symbol>
<symbol id="i-mute" viewBox="0 0 24 24"><path d="M4 9h4l5-4v14l-5-4H4z"/><path d="M17 9l4 6"/><path d="M21 9l-4 6"/></symbol>
<symbol id="i-menu" viewBox="0 0 24 24"><path d="M4 7h16"/><path d="M4 12h16"/><path d="M4 17h16"/></symbol>
<symbol id="i-contrast" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 3v18a9 9 0 0 0 0-18z" fill="currentColor"/></symbol>
<symbol id="i-list" viewBox="0 0 24 24"><path d="M9 6h11"/><path d="M9 12h11"/><path d="M9 18h11"/><path d="M4 6h.01"/><path d="M4 12h.01"/><path d="M4 18h.01"/></symbol>
<symbol id="i-link" viewBox="0 0 24 24"><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/></symbol>
<symbol id="i-clock" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></symbol>
<symbol id="i-refresh" viewBox="0 0 24 24"><path d="M20 12a8 8 0 1 1-2.3-5.7L20 8.6"/><path d="M20 3v5.6h-5.6"/></symbol>
<symbol id="i-door" viewBox="0 0 24 24"><path d="M14 3h5a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1h-5"/><path d="M10 16l4-4-4-4"/><path d="M14 12H3"/></symbol>
<symbol id="i-plus" viewBox="0 0 24 24"><path d="M12 5v14"/><path d="M5 12h14"/></symbol>
</svg>
<div id="live" class="sr" aria-live="polite"></div>
<div id="conn" class="hidden" role="status"></div>
<div id="toast" class="hidden" role="status"></div>
<!-- ======================= HOME ======================= -->
<main id="home">
<div class="logo" aria-hidden="true"><b>WER WIRD<br>MILLIONÄR?</b><span>Deutsch-Edition</span></div>
<h1 class="sr">Wer wird Millionär? – Deutsch-Edition</h1>
<p class="tagline">Deutsch üben – allein oder gemeinsam im Kurs</p>
<div class="actions3">
<button class="action mpOnly primary-phone" id="goJoin"><span class="t"><svg class="i"><use href="#i-mobile"/></svg>Spiel beitreten</span><span class="d">PIN eingeben und mit dem Handy mitspielen.</span></button>
<button class="action mpOnly primary primary-desktop" id="goCreate"><span class="t"><svg class="i"><use href="#i-users"/></svg>Spiel erstellen</span><span class="d">Für den Kurs: Fragen auf dem Beamer, Antworten per Handy.</span></button>
<button class="action" id="goSolo"><span class="t"><svg class="i"><use href="#i-play"/></svg>Allein spielen</span><span class="d">Klassisches Spiel mit Gewinnleiter und Jokern.</span></button>
</div>
<button class="btn primary hidden" id="hostResume"></button>
<div class="home-foot">
<details class="howto">
<summary>So funktioniert’s</summary>
<ul>
<li><b>Allein spielen:</b> 15 Fragen von leicht bis schwer, Sicherheitsstufen bei 500 € und 16.000 €, Joker 50:50, Telefon und Publikum. Du kannst jederzeit aussteigen.</li>
<li><b>Gemeinsam:</b> Die Lehrkraft erstellt ein Spiel. Ihr scannt den QR-Code oder gebt die PIN ein und antwortet auf dem Handy.</li>
<li><b>Wertung:</b> Standard sind 1.000 Punkte pro richtiger Antwort – egal wie schnell. Optional zählt auch das Tempo.</li>
<li><b>Gemeinsam abstimmen:</b> Die ganze Gruppe spielt als ein Team. Die Antwort mit den meisten Stimmen zählt.</li>
<li><b>Tastatur:</b> A–D wählen · Enter bestätigen / weiter · F Vollbild · + / − Schriftgröße</li>
<li class="muted">Version <span id="buildId"></span></li>
</ul>
</details>
<div class="qr-card mpOnly"><img id="siteQr" alt="QR-Code zur Seite"><small id="siteUrl"></small></div>
</div>
<div class="tools">
<button class="icon-btn" data-zoom="-1" aria-label="Schrift kleiner">A−</button>
<button class="icon-btn" data-zoom="1" aria-label="Schrift größer">A+</button>
<button class="icon-btn" data-contrast aria-label="Hoher Kontrast"><svg class="i"><use href="#i-contrast"/></svg></button>
<button class="icon-btn" data-fs aria-label="Vollbild"><svg class="i"><use href="#i-max"/></svg></button>
</div>
</main>
<!-- ======================= SOLO ======================= -->
<section id="game" class="hidden" aria-label="Einzelspiel">
<div class="stage">
<div class="solo-top">
<button class="prize" id="prizeBtn" aria-label="Gewinnleiter anzeigen">
<span class="lbl num" id="sLabel">Frage 1 von 15</span>
<span class="amt num" id="sAmount">50 €</span>
<span class="meta" id="sMeta"></span>
</button>
<div class="lifelines">
<button class="ll" id="ll5050" aria-label="Joker 50:50">50:50</button>
<button class="ll" id="llPhone" aria-label="Telefonjoker" title="Telefonjoker"><svg class="i"><use href="#i-phone"/></svg><span>Telefon</span></button>
<button class="ll" id="llAudience" aria-label="Publikumsjoker" title="Publikumsjoker"><svg class="i"><use href="#i-chart"/></svg><span>Publikum</span></button>
<button class="ll" id="quitBtn">Aussteigen</button>
</div>
<div class="menu-wrap">
<button class="icon-btn" id="soloMenuBtn" aria-haspopup="true" aria-expanded="false" aria-label="Einstellungen"><svg class="i"><use href="#i-menu"/></svg></button>
<div class="menu-pop hidden" id="soloMenu" role="menu">
<button role="menuitem" id="muteBtn"><svg class="i"><use href="#i-vol"/></svg><span>Ton aus</span></button>
<button role="menuitem" data-zoom="1"><span aria-hidden="true">A+</span>Schrift größer</button>
<button role="menuitem" data-zoom="-1"><span aria-hidden="true">A−</span>Schrift kleiner</button>
<button role="menuitem" data-fs><svg class="i"><use href="#i-max"/></svg>Vollbild</button>
<button role="menuitem" data-contrast><svg class="i"><use href="#i-contrast"/></svg>Hoher Kontrast</button>
<button role="menuitem" id="quickBtn"><svg class="i"><use href="#i-clock"/></svg><span>Schnellmodus: aus</span></button>
<button role="menuitem" id="homeBtn"><svg class="i"><use href="#i-door"/></svg>Zum Menü</button>
</div>
</div>
</div>
<div class="qa">
<div class="hint" id="hint" aria-live="polite"></div>
<p class="instr hidden" id="sInstr"></p>
<div class="hex qbox"><div class="in" id="qText"></div></div>
<div class="grid4" id="sAnswers">
<button class="hex ans" data-i="0"><span class="in"><span class="l">A:</span><span class="tx"></span></span></button>
<button class="hex ans" data-i="1"><span class="in"><span class="l">B:</span><span class="tx"></span></span></button>
<button class="hex ans" data-i="2"><span class="in"><span class="l">C:</span><span class="tx"></span></span></button>
<button class="hex ans" data-i="3"><span class="in"><span class="l">D:</span><span class="tx"></span></span></button>
</div>
<div class="feedback hidden" id="feedback"></div>
<div class="acts" id="actions"></div>
</div>
</div>
<aside class="ladder" id="ladder"><h2>Gewinnleiter</h2><ol id="ladderList"></ol></aside>
</section>
<!-- ======================= SETUP (host) ======================= -->
<section id="setup" class="hidden" aria-labelledby="setupTitle">
<div class="screen">
<div class="screen-head"><h1 id="setupTitle">Spiel erstellen</h1><button class="btn ghost" id="setupBack">Zurück</button></div>
<div class="setup-grid">
<div class="card">
<fieldset><legend>Spielweise</legend><div class="seg" id="fMode">
<label><input type="radio" name="mode" value="individual"><span>Einzeln</span></label>
<label><input type="radio" name="mode" value="collective"><span>Gemeinsam abstimmen</span></label></div>
<p class="note" id="modeNote"></p>
</fieldset>
</div>
<div class="card">
<fieldset><legend>Niveau</legend><div class="seg" id="fRoute"></div></fieldset>
</div>
<div class="card">
<fieldset id="fsScoring"><legend>Wertung</legend><div class="seg" id="fScoring">
<label><input type="radio" name="scoring" value="accuracy"><span>Nur richtige Antworten</span></label>
<label><input type="radio" name="scoring" value="speed"><span>Richtigkeit und Tempo</span></label></div>
<p class="note" id="scoringNote"></p>
</fieldset>
</div>
<div class="card">
<fieldset><legend>Zeit pro Frage</legend><div class="seg" id="fTime">
<label><input type="radio" name="time" value="none"><span>Ohne Zeitlimit</span></label>
<label><input type="radio" name="time" value="auto"><span>Automatisch</span></label>
<label><input type="radio" name="time" value="15"><span>15 s</span></label>
<label><input type="radio" name="time" value="30"><span>30 s</span></label>
<label><input type="radio" name="time" value="45"><span>45 s</span></label>
<label><input type="radio" name="time" value="60"><span>60 s</span></label>
<label><input type="radio" name="time" value="90"><span>90 s</span></label></div>
<p class="note">Automatisch: je nach Niveau 20–30 s.</p>
</fieldset>
</div>
<div class="card">
<fieldset><legend>Fragen</legend><div class="seg" id="fCount">
<label><input type="radio" name="count" value="5"><span>5 · Aufwärmen</span></label>
<label><input type="radio" name="count" value="10"><span>10</span></label>
<label><input type="radio" name="count" value="15"><span>15</span></label></div>
</fieldset>
</div>
<div class="card">
<details class="more" id="moreSettings"><summary>Weitere Einstellungen</summary>
<fieldset style="margin-top:.6rem"><legend>Themen</legend><div class="seg" id="fTopics">
<label><input type="checkbox" name="topic" value="G"><span>Grammatik</span></label>
<label><input type="checkbox" name="topic" value="W"><span>Wortschatz</span></label>
<label><input type="checkbox" name="topic" value="R"><span>Redewendungen</span></label>
<label><input type="checkbox" name="topic" value="P"><span>Präpositionen</span></label></div>
<p class="note">Nichts ausgewählt = alle Themen.</p>
</fieldset>
<fieldset style="margin-top:.8rem" id="fsBoard"><legend>Rangliste</legend><div class="seg" id="fBoard">
<label><input type="radio" name="board" value="each"><span>Nach jeder Frage</span></label>
<label><input type="radio" name="board" value="five"><span>Alle 5 Fragen</span></label>
<label><input type="radio" name="board" value="end"><span>Nur am Ende</span></label>
<label><input type="radio" name="board" value="off"><span>Aus</span></label></div>
</fieldset>
</details>
</div>
</div>
<p class="note warn hidden" id="availWarn" role="alert"></p>
<div class="summary num" id="setupSummary" aria-live="polite"></div>
<div class="row" style="justify-content:flex-end">
<button class="btn big primary" id="setupGo">Lobby öffnen</button>
</div>
</div>
</section>
<!-- ======================= HOST (projector) ======================= -->
<section id="host" class="hidden" aria-label="Spielleitung">
<div class="screen">
<!-- lobby -->
<div data-view id="hLobby" class="hidden">
<div class="screen-head"><h1>Lobby</h1><div class="host-tools" data-tools></div></div>
<div class="lobby">
<div class="join-card">
<div>Öffnet <b id="hUrl"></b> und gebt die PIN ein:</div>
<button class="pin num" id="hPin" aria-label="PIN kopieren"></button>
<div class="qr"><img id="hQr" alt="QR-Code zum Beitreten"></div>
<div class="muted">… oder scannt einfach den QR-Code.</div>
<button class="btn" id="copyLink"><svg class="i"><use href="#i-link"/></svg>Link kopieren</button>
</div>
<div style="display:flex;flex-direction:column;gap:.9rem">
<div class="summary num" id="hSummary"></div>
<div class="row"><button class="btn" id="hSettings">Einstellungen ändern</button><button class="btn" id="hPreview"><svg class="i"><use href="#i-list"/></svg>Fragen ansehen</button></div>
<p class="note warn hidden" id="hAvail"></p>
<h2 id="hCount" class="num" style="font-size:1.3rem"></h2>
<div class="players" id="hPlayers"></div>
<p class="note hidden" id="hKickHint">Tipp: Auf einen Namen tippen, um die Person zu entfernen.</p>
</div>
</div>
<div class="acts"><button class="btn big primary" id="hStart" data-primary>Spiel starten</button><button class="btn ghost danger" id="hClose1">Raum schließen</button></div>
</div>
<!-- question / reveal / decide / empty -->
<div data-view id="hQuestion" class="hidden">
<div class="host-bar"><div class="info num" id="hQInfo"></div><div id="hTimerWrap"><div class="timer num" id="hTimer" aria-hidden="true"></div></div><div class="count num" id="hQCount"></div></div>
<div class="banner hidden" id="hBanner"></div>
<div class="qa">
<p class="instr hidden" id="hInstr"></p>
<div class="hex qbox"><div class="in" id="hQText"></div></div>
<div class="grid4" id="hAnswers"></div>
<div class="bars hidden" id="hBars"></div>
<div class="result-line hidden num" id="hResult"></div>
<div class="feedback hidden" id="hFeedback"></div>
</div>
<div class="acts" id="hActs"></div>
<div class="row" style="justify-content:space-between"><div class="host-tools" data-tools></div><button class="btn ghost" id="hEnd1">Spiel beenden</button></div>
</div>
<!-- leaderboard -->
<div data-view id="hBoard" class="hidden">
<div class="screen-head"><h1 id="hBoardTitle" class="num"></h1><div class="host-tools" data-tools></div></div>
<div class="board" id="hBoardList"></div>
<div class="acts"><button class="btn big primary" id="hNext" data-primary>Nächste Frage</button><button class="btn ghost" id="hEnd2">Spiel beenden</button></div>
</div>
<!-- final -->
<div data-view id="hFinal" class="hidden">
<div class="screen-head"><h1>Endergebnis</h1><div class="host-tools" data-tools></div></div>
<div id="hFinalTop"></div>
<div class="final-grid">
<div class="card"><h3>Nach Themen</h3><div class="bars" id="hCats"></div></div>
<div class="card"><h3>Die schwierigsten Fragen</h3><ol class="hard" id="hHard"></ol></div>
</div>
<div class="acts">
<button class="btn big primary" id="hAgain" data-primary><svg class="i"><use href="#i-refresh"/></svg>Noch eine Runde</button>
<button class="btn" id="hChange">Einstellungen ändern</button>
<button class="btn" id="hRepeat">Schwierige Fragen wiederholen</button>
<button class="btn ghost danger" id="hClose2">Raum schließen</button>
</div>
</div>
</div>
</section>
<!-- ======================= PLAYER (phone) ======================= -->
<section id="player" class="hidden" aria-label="Mitspielen">
<div class="phone">
<div data-view id="pJoin" class="hidden">
<h1 style="font-size:1.6rem;margin-bottom:.8rem">Spiel beitreten</h1>
<form id="joinForm" novalidate style="display:flex;flex-direction:column;gap:.8rem">
<label class="field">Spiel-PIN<input id="pPin" inputmode="numeric" autocomplete="off" maxlength="9" placeholder="123 456" aria-describedby="pPinErr"><span class="err" id="pPinErr"></span></label>
<label class="field">Dein Name<input id="pName" maxlength="16" autocomplete="nickname" placeholder="z. B. Anna" aria-describedby="pNameErr"><span class="err" id="pNameErr"></span></label>
<button class="btn big primary" type="submit" id="pJoinBtn">Beitreten</button>
<button class="btn ghost" type="button" id="pBack">Zurück</button>
</form>
</div>
<div data-view id="pWait" class="hidden">
<div class="p-big neutral"><span id="pWaitName"></span><small>Du bist dabei!</small></div>
<div class="row" style="justify-content:center"><button class="btn" id="pRename">Name ändern</button></div>
<div class="rules" id="pRules"></div>
<p class="p-info num" id="pWaitInfo"></p>
</div>
<div data-view id="pQuestion" class="hidden">
<div class="p-head num"><span id="pQInfo"></span><span id="pScore"></span></div>
<div class="progress" aria-hidden="true"><div id="pProg"></div></div>
<div class="p-timer hidden" id="pTimerWrap" aria-hidden="true"><div id="pTimer"></div></div>
<div class="banner hidden" id="pBanner"></div>
<p class="instr hidden" id="pInstr"></p>
<div class="p-q" id="pQText"></div>
<div class="p-ans" id="pAns" role="group" aria-label="Antworten"></div>
<div class="p-sticky">
<div class="p-status" id="pStatus" aria-live="polite"></div>
<button class="btn big primary hidden" id="pSubmit">Antwort abgeben</button>
<button class="btn hidden" id="pResend">Erneut senden</button>
<button class="btn ghost hidden" id="pFifty">50:50-Joker</button>
</div>
</div>
<div data-view id="pReveal" class="hidden">
<div class="p-head num"><span id="pRInfo"></span><span id="pRScore"></span></div>
<div class="p-big" id="pResult"></div>
<p class="p-info" id="pRevealInfo"></p>
<div class="p-q" id="pRQ"></div>
<div class="p-ans" id="pRAns"></div>
<div class="feedback" id="pExpl"></div>
</div>
<div data-view id="pBoard" class="hidden">
<div class="p-big neutral num" id="pRank"></div>
<p class="p-info">Gleich geht es weiter …</p>
</div>
<div data-view id="pFinal" class="hidden">
<div class="p-big neutral num" id="pFinalRank"></div>
<p class="p-info num" id="pFinalInfo"></p>
<button class="btn" id="pReviewBtn">Fehler ansehen</button>
<p class="p-info muted">Bleib hier – vielleicht startet gleich eine neue Runde.</p>
<button class="btn ghost" id="pDone">Zum Menü</button>
</div>
</div>
</section>
<div class="modal hidden" id="modal"><div class="dialog" id="dialog" role="dialog" aria-modal="true" aria-labelledby="dlgTitle"></div></div>
<script>
const CATS = {G: "Grammatik", W: "Wortschatz", R: "Redewendungen", P: "Präpositionen"};
const QUESTIONS = [
{"id": "a1-g-01", "level": "A1", "category": "G", "topic": "Konjugation", "instruction": "", "question": "Ich ___ aus Italien.", "answers": ["komme", "kommst", "kommt", "kommen"], "correctIndex": 0, "completedSentence": "Ich **komme** aus Italien.", "explanation": "1. Person Singular: ich komme.", "example": ""},
{"id": "a1-g-02", "level": "A1", "category": "G", "topic": "Artikel", "instruction": "", "question": "___ Buch liegt auf dem Tisch.", "answers": ["Das", "Der", "Die", "Den"], "correctIndex": 0, "completedSentence": "**Das** Buch liegt auf dem Tisch.", "explanation": "Buch ist neutral: das Buch.", "example": ""},
{"id": "a1-g-03", "level": "A1", "category": "G", "topic": "Konjugation", "instruction": "", "question": "Wir ___ heute ins Kino.", "answers": ["gehen", "geht", "gehst", "gehe"], "correctIndex": 0, "completedSentence": "Wir **gehen** heute ins Kino.", "explanation": "Bei wir endet das Verb auf -en: wir gehen.", "example": ""},
{"id": "a1-g-04", "level": "A1", "category": "G", "topic": "Plural", "instruction": "", "question": "Wie lautet der Plural von „das Kind“?", "answers": ["die Kinder", "die Kinds", "die Kinde", "die Kindern"], "correctIndex": 0, "completedSentence": "", "explanation": "das Kind → die Kinder (Plural auf -er).", "example": "Die Kinder spielen im Garten."},
{"id": "a1-g-05", "level": "A1", "category": "G", "topic": "Akkusativ", "instruction": "", "question": "Ich habe ___ Bruder und zwei Schwestern.", "answers": ["einen", "ein", "einem", "einer"], "correctIndex": 0, "completedSentence": "Ich habe **einen** Bruder und zwei Schwestern.", "explanation": "haben + Akkusativ: der Bruder → einen Bruder.", "example": ""},
{"id": "a1-g-06", "level": "A1", "category": "G", "topic": "Artikel", "instruction": "", "question": "Das ist ___ Lehrerin.", "answers": ["eine", "ein", "einen", "einer"], "correctIndex": 0, "completedSentence": "Das ist **eine** Lehrerin.", "explanation": "Lehrerin ist feminin: eine Lehrerin.", "example": ""},
{"id": "a1-g-07", "level": "A1", "category": "G", "topic": "Konjugation", "instruction": "", "question": "Wie ___ du?", "answers": ["heißt", "heiße", "heißen", "heißte"], "correctIndex": 0, "completedSentence": "Wie **heißt** du?", "explanation": "Bei du endet das Verb auf -t: du heißt.", "example": ""},
{"id": "a1-g-08", "level": "A1", "category": "G", "topic": "Artikel", "instruction": "", "question": "Ich ___ 25 Jahre alt.", "answers": ["bin", "habe", "ist", "bist"], "correctIndex": 0, "completedSentence": "Ich **bin** 25 Jahre alt.", "explanation": "Das Alter sagt man mit sein: Ich bin 25 Jahre alt.", "example": ""},
{"id": "a1-g-09", "level": "A1", "category": "G", "topic": "Artikel", "instruction": "", "question": "___ wohnst du? – In Hamburg.", "answers": ["Wo", "Wer", "Was", "Wann"], "correctIndex": 0, "completedSentence": "**Wo** wohnst du? – In Hamburg.", "explanation": "Nach dem Ort fragt man mit wo.", "example": ""},
{"id": "a1-r-01", "level": "A1", "category": "R", "topic": "Alltagsformeln", "instruction": "", "question": "Wie ___ es Ihnen?", "answers": ["geht", "ist", "macht", "hat"], "correctIndex": 0, "completedSentence": "Wie **geht** es Ihnen?", "explanation": "Feste Formel: Wie geht es Ihnen?", "example": ""},
{"id": "a1-r-02", "level": "A1", "category": "R", "topic": "Alltagsformeln", "instruction": "", "question": "Was sagt man am Morgen zur Begrüßung?", "answers": ["Guten Morgen!", "Gute Nacht!", "Auf Wiedersehen!", "Mahlzeit!"], "correctIndex": 0, "completedSentence": "", "explanation": "„Guten Morgen!“ sagt man am Vormittag.", "example": "„Guten Morgen, Frau Müller!“ – „Guten Morgen!“"},
{"id": "a1-r-03", "level": "A1", "category": "R", "topic": "Alltagsformeln", "instruction": "", "question": "Herzlichen ___ zum Geburtstag!", "answers": ["Glückwunsch", "Dank", "Abend", "Appetit"], "correctIndex": 0, "completedSentence": "Herzlichen **Glückwunsch** zum Geburtstag!", "explanation": "Feste Formel zum Gratulieren: Herzlichen Glückwunsch!", "example": ""},
{"id": "a1-r-04", "level": "A1", "category": "R", "topic": "Alltagsformeln", "instruction": "", "question": "Was sagt man vor dem Essen?", "answers": ["Guten Appetit!", "Gute Besserung!", "Viel Glück!", "Gute Reise!"], "correctIndex": 0, "completedSentence": "", "explanation": "Vor dem Essen wünscht man „Guten Appetit!“.", "example": "Das Essen steht auf dem Tisch: „Guten Appetit!“"},
{"id": "a1-r-05", "level": "A1", "category": "R", "topic": "Alltagsformeln", "instruction": "", "question": "Was wünscht man einem kranken Menschen?", "answers": ["Gute Besserung!", "Prost!", "Herzlich willkommen!", "Guten Rutsch!"], "correctIndex": 0, "completedSentence": "", "explanation": "Kranken Menschen wünscht man „Gute Besserung!“.", "example": "„Du hast Fieber? Gute Besserung!“"},
{"id": "a1-r-06", "level": "A1", "category": "R", "topic": "Alltagsformeln", "instruction": "", "question": "Was sagt man, wenn man geht?", "answers": ["Tschüss!", "Hallo!", "Guten Appetit!", "Bitte schön!"], "correctIndex": 0, "completedSentence": "", "explanation": "Zum Abschied sagt man „Tschüss!“ oder „Auf Wiedersehen!“.", "example": "„Ich muss los. Tschüss, bis morgen!“"},
{"id": "a1-r-07", "level": "A1", "category": "R", "topic": "Alltagsformeln", "instruction": "", "question": "Jemand sagt „Danke!“. Was antwortet man?", "answers": ["Bitte!", "Tschüss!", "Guten Tag!", "Entschuldigung!"], "correctIndex": 0, "completedSentence": "", "explanation": "Auf „Danke!“ antwortet man „Bitte!“ oder „Gern geschehen!“.", "example": "„Danke für deine Hilfe!“ – „Bitte, gern geschehen!“"},
{"id": "a1-p-01", "level": "A1", "category": "P", "topic": "Verben mit Präpositionen", "instruction": "", "question": "Ich warte ___ den Bus.", "answers": ["auf", "an", "für", "über"], "correctIndex": 0, "completedSentence": "Ich warte **auf** den Bus.", "explanation": "warten auf + Akkusativ.", "example": ""},
{"id": "a1-p-02", "level": "A1", "category": "P", "topic": "Ort und Zeit", "instruction": "", "question": "Ich wohne ___ Berlin.", "answers": ["in", "an", "auf", "nach"], "correctIndex": 0, "completedSentence": "Ich wohne **in** Berlin.", "explanation": "wohnen in + Ortsname.", "example": ""},
{"id": "a1-p-03", "level": "A1", "category": "P", "topic": "Ort und Zeit", "instruction": "", "question": "Wir fahren morgen ___ Hamburg.", "answers": ["nach", "zu", "bei", "an"], "correctIndex": 0, "completedSentence": "Wir fahren morgen **nach** Hamburg.", "explanation": "Städte und Länder ohne Artikel: nach Hamburg.", "example": ""},
{"id": "a1-p-04", "level": "A1", "category": "P", "topic": "Ort und Zeit", "instruction": "", "question": "Ich gehe heute ___ Arzt.", "answers": ["zum", "nach", "in", "auf"], "correctIndex": 0, "completedSentence": "Ich gehe heute **zum** Arzt.", "explanation": "Zu Personen geht man mit zu: zum Arzt.", "example": ""},
{"id": "a1-p-05", "level": "A1", "category": "P", "topic": "Ort und Zeit", "instruction": "", "question": "Ich komme ___ der Türkei.", "answers": ["aus", "von", "in", "nach"], "correctIndex": 0, "completedSentence": "Ich komme **aus** der Türkei.", "explanation": "Herkunftsland: kommen aus.", "example": ""},
{"id": "a1-p-06", "level": "A1", "category": "P", "topic": "Ort und Zeit", "instruction": "", "question": "Ich fahre ___ dem Bus zur Arbeit.", "answers": ["mit", "an", "auf", "bei"], "correctIndex": 0, "completedSentence": "Ich fahre **mit** dem Bus zur Arbeit.", "explanation": "Verkehrsmittel: mit dem Bus, mit dem Auto.", "example": ""},
{"id": "a1-w-01", "level": "A1", "category": "W", "topic": "Gegenteile", "instruction": "", "question": "Was ist das Gegenteil von „groß“?", "answers": ["klein", "lang", "alt", "dick"], "correctIndex": 0, "completedSentence": "", "explanation": "groß ↔ klein.", "example": "Der Elefant ist groß, die Maus ist klein."},
{"id": "a1-w-02", "level": "A1", "category": "W", "topic": "Alltag", "instruction": "", "question": "Welches Wort ist eine Farbe?", "answers": ["blau", "Brot", "laufen", "Tisch"], "correctIndex": 0, "completedSentence": "", "explanation": "Blau ist eine Farbe.", "example": "Der Himmel ist heute blau."},
{"id": "a1-w-03", "level": "A1", "category": "W", "topic": "Nomen-Verb-Verbindungen", "instruction": "", "question": "Montag, Dienstag, ___ …", "answers": ["Mittwoch", "Donnerstag", "Freitag", "Sonntag"], "correctIndex": 0, "completedSentence": "Montag, Dienstag, **Mittwoch** …", "explanation": "Nach Dienstag kommt Mittwoch.", "example": ""},
{"id": "a1-w-04", "level": "A1", "category": "W", "topic": "Alltag", "instruction": "", "question": "Wo kauft man Brot?", "answers": ["in der Bäckerei", "in der Apotheke", "in der Bank", "auf der Post"], "correctIndex": 0, "completedSentence": "", "explanation": "Brot und Brötchen kauft man in der Bäckerei.", "example": "Ich kaufe jeden Morgen Brötchen in der Bäckerei."},
{"id": "a1-w-05", "level": "A1", "category": "W", "topic": "Gegenteile", "instruction": "", "question": "Was ist das Gegenteil von „teuer“?", "answers": ["billig", "schön", "reich", "schwer"], "correctIndex": 0, "completedSentence": "", "explanation": "teuer ↔ billig (oder günstig).", "example": "Das Hotel ist teuer, aber die Jugendherberge ist billig."},
{"id": "a1-w-06", "level": "A1", "category": "W", "topic": "Alltag", "instruction": "", "question": "Wo steht normalerweise der Kühlschrank?", "answers": ["in der Küche", "im Bad", "im Schlafzimmer", "im Garten"], "correctIndex": 0, "completedSentence": "", "explanation": "Der Kühlschrank steht in der Küche.", "example": "Die Milch ist im Kühlschrank in der Küche."},
{"id": "a1-w-07", "level": "A1", "category": "W", "topic": "Alltag", "instruction": "", "question": "Was ist KEIN Möbelstück?", "answers": ["die Gabel", "der Schrank", "das Sofa", "das Regal"], "correctIndex": 0, "completedSentence": "", "explanation": "Die Gabel gehört zum Besteck, sie ist kein Möbelstück.", "example": "Ich esse mit Messer und Gabel."},
{"id": "a1-w-08", "level": "A1", "category": "W", "topic": "Alltag", "instruction": "", "question": "Welches Wort passt nicht in die Reihe?", "answers": ["Kartoffel", "Apfel", "Birne", "Kirsche"], "correctIndex": 0, "completedSentence": "", "explanation": "Die Kartoffel ist Gemüse, die anderen sind Obst.", "example": "Ich kaufe Äpfel, Birnen und Kirschen auf dem Markt."},
{"id": "a1-w-09", "level": "A1", "category": "W", "topic": "Alltag", "instruction": "", "question": "Was trinkt man oft zum Frühstück?", "answers": ["Kaffee", "Brot", "Käse", "Butter"], "correctIndex": 0, "completedSentence": "", "explanation": "Kaffee ist ein Getränk, die anderen Wörter sind Essen.", "example": "Zum Frühstück trinke ich eine Tasse Kaffee."},
{"id": "a1-w-10", "level": "A1", "category": "W", "topic": "Alltag", "instruction": "", "question": "Wie viele Tage hat eine Woche?", "answers": ["sieben", "fünf", "zehn", "zwölf"], "correctIndex": 0, "completedSentence": "", "explanation": "Eine Woche hat sieben Tage.", "example": "Eine Woche hat sieben Tage, von Montag bis Sonntag."},
{"id": "a1-w-11", "level": "A1", "category": "W", "topic": "Alltag", "instruction": "", "question": "Welches Tier macht „Miau“?", "answers": ["die Katze", "der Hund", "die Kuh", "das Pferd"], "correctIndex": 0, "completedSentence": "", "explanation": "Die Katze macht „Miau“, der Hund macht „Wau“.", "example": "Die Katze schläft auf dem Sofa und macht „Miau“."},
{"id": "a1-w-12", "level": "A1", "category": "W", "topic": "Gegenteile", "instruction": "", "question": "Was ist das Gegenteil von „kalt“?", "answers": ["warm", "nass", "hell", "alt"], "correctIndex": 0, "completedSentence": "", "explanation": "kalt ↔ warm (oder heiß).", "example": "Im Winter ist es kalt, im Sommer ist es warm."},
{"id": "a1-w-13", "level": "A1", "category": "W", "topic": "Alltag", "instruction": "", "question": "Welcher Monat kommt nach Mai?", "answers": ["Juni", "Juli", "April", "März"], "correctIndex": 0, "completedSentence": "", "explanation": "Nach Mai kommt Juni.", "example": "Im Juni beginnt in Deutschland der Sommer."},
{"id": "a2-g-01", "level": "A2", "category": "G", "topic": "Dativ", "instruction": "Ergänze das Possessivpronomen (mein-).", "question": "Ich helfe ___ Mutter.", "answers": ["meiner", "meine", "meinen", "mein"], "correctIndex": 0, "completedSentence": "Ich helfe **meiner** Mutter.", "explanation": "helfen verlangt den Dativ: meiner Mutter.", "example": ""},
{"id": "a2-g-02", "level": "A2", "category": "G", "topic": "Perfekt", "instruction": "", "question": "Was ist das Perfekt von „schreiben“?", "answers": ["hat geschrieben", "hat geschreibt", "ist geschrieben", "hat schrieben"], "correctIndex": 0, "completedSentence": "", "explanation": "Starkes Verb: schreiben – schrieb – hat geschrieben.", "example": "Ich habe gestern eine E-Mail geschrieben."},
{"id": "a2-g-03", "level": "A2", "category": "G", "topic": "Komparation", "instruction": "", "question": "Das Auto ist ___ als das Fahrrad.", "answers": ["schneller", "schnell", "am schnellsten", "mehr schnell"], "correctIndex": 0, "completedSentence": "Das Auto ist **schneller** als das Fahrrad.", "explanation": "Vergleich: Komparativ + als.", "example": ""},
{"id": "a2-g-04", "level": "A2", "category": "G", "topic": "Satzbau", "instruction": "", "question": "Welcher Satz ist richtig?", "answers": ["Ich weiß nicht, ob er heute kommt.", "Ich weiß nicht, ob kommt er heute.", "Ich weiß nicht, ob er kommt heute.", "Ich weiß nicht, ob heute er kommt."], "correctIndex": 0, "completedSentence": "", "explanation": "Im Nebensatz mit ob steht das konjugierte Verb am Ende.", "example": "Ich frage mich, ob der Zug pünktlich kommt."},
{"id": "a2-g-05", "level": "A2", "category": "G", "topic": "Perfekt", "instruction": "Ergänze den Satz im Perfekt.", "question": "Er ___ gestern nach Berlin gefahren.", "answers": ["ist", "hat", "war", "wird"], "correctIndex": 0, "completedSentence": "Er **ist** gestern nach Berlin gefahren.", "explanation": "Verben der Bewegung bilden das Perfekt mit sein: ist gefahren.", "example": ""},
{"id": "a2-g-06", "level": "A2", "category": "G", "topic": "Präteritum", "instruction": "Ergänze den Satz im Präteritum.", "question": "Gestern ___ ich keine Zeit.", "answers": ["hatte", "habe", "hast", "hat"], "correctIndex": 0, "completedSentence": "Gestern **hatte** ich keine Zeit.", "explanation": "Präteritum von haben: ich hatte.", "example": ""},
{"id": "a2-g-07", "level": "A2", "category": "G", "topic": "Satzbau", "instruction": "", "question": "Ich kann heute nicht kommen, ___ ich krank bin.", "answers": ["weil", "denn", "deshalb", "aber"], "correctIndex": 0, "completedSentence": "Ich kann heute nicht kommen, **weil** ich krank bin.", "explanation": "Nach weil steht das Verb am Ende. (Mit denn hieße es: denn ich bin krank.)", "example": ""},
{"id": "a2-g-08", "level": "A2", "category": "G", "topic": "Infinitiv", "instruction": "", "question": "Kannst du mir bitte das Buch ___?", "answers": ["geben", "gibst", "gegeben", "gibt"], "correctIndex": 0, "completedSentence": "Kannst du mir bitte das Buch **geben**?", "explanation": "Modalverb + Infinitiv am Satzende: Kannst du … geben?", "example": ""},
{"id": "a2-g-09", "level": "A2", "category": "G", "topic": "Trennbare Verben", "instruction": "", "question": "Ich stehe jeden Tag um 7 Uhr ___.", "answers": ["auf", "an", "ab", "aus"], "correctIndex": 0, "completedSentence": "Ich stehe jeden Tag um 7 Uhr **auf**.", "explanation": "Trennbares Verb aufstehen: Ich stehe … auf.", "example": ""},
{"id": "a2-g-10", "level": "A2", "category": "G", "topic": "Komparation", "instruction": "", "question": "Die Zugspitze ist der ___ Berg Deutschlands.", "answers": ["höchste", "hohe", "höhere", "hochste"], "correctIndex": 0, "completedSentence": "Die Zugspitze ist der **höchste** Berg Deutschlands.", "explanation": "Superlativ von hoch: der höchste.", "example": ""},
{"id": "a2-r-01", "level": "A2", "category": "R", "topic": "Alltagsformeln", "instruction": "", "question": "Was wünscht man sich vor Silvester? „Einen guten ___!“", "answers": ["Rutsch", "Sprung", "Lauf", "Flug"], "correctIndex": 0, "completedSentence": "Was wünscht man sich vor Silvester? „Einen guten **Rutsch**!“", "explanation": "Zum Jahreswechsel: „Guten Rutsch ins neue Jahr!“", "example": ""},
{"id": "a2-r-02", "level": "A2", "category": "R", "topic": "Redewendungen", "instruction": "", "question": "„Das ist mir ___.“ (= Das interessiert mich nicht.)", "answers": ["egal", "leer", "weit", "spät"], "correctIndex": 0, "completedSentence": "„Das ist mir **egal**.“ (= Das interessiert mich nicht.)", "explanation": "egal = gleichgültig, unwichtig.", "example": ""},
{"id": "a2-r-03", "level": "A2", "category": "R", "topic": "Alltagsformeln", "instruction": "", "question": "Was sagt man, wenn jemand niest?", "answers": ["Gesundheit!", "Prost!", "Gute Reise!", "Mahlzeit!"], "correctIndex": 0, "completedSentence": "", "explanation": "Wenn jemand niest, sagt man „Gesundheit!“.", "example": "Hatschi! – „Gesundheit!“ – „Danke!“"},
{"id": "a2-r-04", "level": "A2", "category": "R", "topic": "Alltagsformeln", "instruction": "", "question": "Wie fragt man höflich nach, wenn man etwas nicht verstanden hat?", "answers": ["Wie bitte?", "Na und?", "Was ist los?", "Keine Ahnung!"], "correctIndex": 0, "completedSentence": "", "explanation": "„Wie bitte?“ ist die höfliche Rückfrage.", "example": "„Wie bitte? Können Sie das noch einmal sagen?“"},
{"id": "a2-r-05", "level": "A2", "category": "R", "topic": "Alltagsformeln", "instruction": "", "question": "„Mach’s gut!“ sagt man …", "answers": ["beim Abschied", "bei der Begrüßung", "vor dem Essen", "beim Arzt"], "correctIndex": 0, "completedSentence": "", "explanation": "„Mach’s gut!“ ist ein freundlicher Abschiedsgruß.", "example": "„Ich fahre jetzt nach Hause. Mach’s gut!“"},
{"id": "a2-p-01", "level": "A2", "category": "P", "topic": "Verben mit Präpositionen", "instruction": "", "question": "Kannst du mir ___ den Hausaufgaben helfen?", "answers": ["bei", "zu", "für", "an"], "correctIndex": 0, "completedSentence": "Kannst du mir **bei** den Hausaufgaben helfen?", "explanation": "jemandem helfen bei + Dativ.", "example": ""},
{"id": "a2-p-02", "level": "A2", "category": "P", "topic": "Verben mit Präpositionen", "instruction": "", "question": "Ich danke dir ___ das Geschenk.", "answers": ["für", "auf", "über", "an"], "correctIndex": 0, "completedSentence": "Ich danke dir **für** das Geschenk.", "explanation": "danken für + Akkusativ.", "example": ""},
{"id": "a2-p-03", "level": "A2", "category": "P", "topic": "Verben mit Präpositionen", "instruction": "", "question": "Ich interessiere mich ___ Musik.", "answers": ["für", "an", "auf", "über"], "correctIndex": 0, "completedSentence": "Ich interessiere mich **für** Musik.", "explanation": "sich interessieren für + Akkusativ.", "example": ""},
{"id": "a2-p-04", "level": "A2", "category": "P", "topic": "Verben mit Präpositionen", "instruction": "", "question": "Sie denkt oft ___ ihre Familie.", "answers": ["an", "über", "auf", "von"], "correctIndex": 0, "completedSentence": "Sie denkt oft **an** ihre Familie.", "explanation": "denken an + Akkusativ.", "example": ""},
{"id": "a2-p-05", "level": "A2", "category": "P", "topic": "Verben mit Präpositionen", "instruction": "", "question": "Das Kind hat Angst ___ Hunden.", "answers": ["vor", "von", "für", "über"], "correctIndex": 0, "completedSentence": "Das Kind hat Angst **vor** Hunden.", "explanation": "Angst haben vor + Dativ.", "example": ""},
{"id": "a2-p-06", "level": "A2", "category": "P", "topic": "Ort und Zeit", "instruction": "", "question": "Ich wohne seit zwei Jahren ___ Deutschland.", "answers": ["in", "nach", "auf", "an"], "correctIndex": 0, "completedSentence": "Ich wohne seit zwei Jahren **in** Deutschland.", "explanation": "wohnen in + Land: in Deutschland.", "example": ""},
{"id": "a2-p-07", "level": "A2", "category": "P", "topic": "Ort und Zeit", "instruction": "", "question": "Der Zug fährt ___ 8 Uhr ab.", "answers": ["um", "am", "im", "an"], "correctIndex": 0, "completedSentence": "Der Zug fährt **um** 8 Uhr ab.", "explanation": "Uhrzeit: um 8 Uhr.", "example": ""},
{"id": "a2-p-08", "level": "A2", "category": "P", "topic": "Ort und Zeit", "instruction": "", "question": "Wir treffen uns ___ Wochenende.", "answers": ["am", "im", "um", "zu"], "correctIndex": 0, "completedSentence": "Wir treffen uns **am** Wochenende.", "explanation": "am Wochenende, am Montag, am Abend.", "example": ""},
{"id": "a2-p-09", "level": "A2", "category": "P", "topic": "Ort und Zeit", "instruction": "", "question": "Ich war letzten Sommer ___ Urlaub in Spanien.", "answers": ["im", "am", "um", "zu"], "correctIndex": 0, "completedSentence": "Ich war letzten Sommer **im** Urlaub in Spanien.", "explanation": "Feste Verbindung: im Urlaub sein.", "example": ""},
{"id": "a2-w-01", "level": "A2", "category": "W", "topic": "Synonyme", "instruction": "", "question": "Welches Wort bedeutet dasselbe wie „beginnen“?", "answers": ["anfangen", "aufhören", "enden", "bleiben"], "correctIndex": 0, "completedSentence": "", "explanation": "beginnen = anfangen.", "example": "Der Kurs fängt um neun Uhr an."},
{"id": "a2-w-02", "level": "A2", "category": "W", "topic": "Nomen-Verb-Verbindungen", "instruction": "", "question": "Ich muss beim Arzt einen Termin ___.", "answers": ["vereinbaren", "stellen", "legen", "geben"], "correctIndex": 0, "completedSentence": "Ich muss beim Arzt einen Termin **vereinbaren**.", "explanation": "Feste Verbindung: einen Termin vereinbaren.", "example": ""},
{"id": "a2-w-03", "level": "A2", "category": "W", "topic": "Synonyme", "instruction": "", "question": "Was ist ein Synonym für „die Arbeitsstelle“?", "answers": ["der Arbeitsplatz", "die Arbeitslosigkeit", "der Feierabend", "der Urlaub"], "correctIndex": 0, "completedSentence": "", "explanation": "Arbeitsstelle = Arbeitsplatz.", "example": "Sie hat einen neuen Arbeitsplatz in Berlin gefunden."},
{"id": "a2-w-04", "level": "A2", "category": "W", "topic": "Alltag", "instruction": "", "question": "Wo kauft man Medikamente?", "answers": ["in der Apotheke", "in der Bäckerei", "in der Metzgerei", "im Schreibwarenladen"], "correctIndex": 0, "completedSentence": "", "explanation": "Medikamente gibt es in der Apotheke.", "example": "Mit dem Rezept gehe ich in die Apotheke."},
{"id": "a2-w-05", "level": "A2", "category": "W", "topic": "Nomen-Verb-Verbindungen", "instruction": "", "question": "Wenn man eine Wohnung mietet, unterschreibt man einen ___.", "answers": ["Mietvertrag", "Fahrschein", "Kassenzettel", "Reisepass"], "correctIndex": 0, "completedSentence": "Wenn man eine Wohnung mietet, unterschreibt man einen **Mietvertrag**.", "explanation": "Der Mietvertrag regelt die Miete einer Wohnung.", "example": ""},
{"id": "a2-w-06", "level": "A2", "category": "W", "topic": "Gegenteile", "instruction": "", "question": "Was ist das Gegenteil von „leicht“ (z. B. eine Aufgabe)?", "answers": ["schwer", "hell", "dick", "leise"], "correctIndex": 0, "completedSentence": "", "explanation": "leicht ↔ schwer (oder schwierig).", "example": "Die erste Aufgabe war leicht, die zweite war schwer."},
{"id": "b1-g-01", "level": "B1", "category": "G", "topic": "Relativsätze", "instruction": "", "question": "Das ist der Mann, ___ ich gestern geholfen habe.", "answers": ["dem", "den", "der", "dessen"], "correctIndex": 0, "completedSentence": "Das ist der Mann, **dem** ich gestern geholfen habe.", "explanation": "helfen + Dativ → Relativpronomen im Dativ: dem.", "example": ""},
{"id": "b1-g-02", "level": "B1", "category": "G", "topic": "Konjunktiv", "instruction": "", "question": "Wenn ich Zeit ___, würde ich dich besuchen.", "answers": ["hätte", "habe", "hatte", "gehabt"], "correctIndex": 0, "completedSentence": "Wenn ich Zeit **hätte**, würde ich dich besuchen.", "explanation": "Irrealer Bedingungssatz: Konjunktiv II – wenn ich Zeit hätte.", "example": ""},
{"id": "b1-g-03", "level": "B1", "category": "G", "topic": "Genitiv", "instruction": "Ergänze den Artikel.", "question": "Trotz ___ Regens gingen wir spazieren.", "answers": ["des", "dem", "den", "der"], "correctIndex": 0, "completedSentence": "Trotz **des** Regens gingen wir spazieren.", "explanation": "trotz steht in der Standardsprache mit dem Genitiv: trotz des Regens.", "example": ""},
{"id": "b1-g-04", "level": "B1", "category": "G", "topic": "Präteritum", "instruction": "Ergänze den Satz im Passiv (Präteritum).", "question": "Das Haus ___ 1950 gebaut.", "answers": ["wurde", "wird", "hat", "worden"], "correctIndex": 0, "completedSentence": "Das Haus **wurde** 1950 gebaut.", "explanation": "Vorgangspassiv im Präteritum: wurde + Partizip II.", "example": ""},
{"id": "b1-g-05", "level": "B1", "category": "G", "topic": "Konjunktiv", "instruction": "", "question": "Er tut so, ___ er alles wüsste.", "answers": ["als ob", "wie ob", "ob", "wenn ob"], "correctIndex": 0, "completedSentence": "Er tut so, **als ob** er alles wüsste.", "explanation": "Irrealer Vergleich: als ob + Konjunktiv II.", "example": ""},
{"id": "b1-g-06", "level": "B1", "category": "G", "topic": "Infinitiv", "instruction": "", "question": "Ich freue mich ___, dich bald zu sehen.", "answers": ["darauf", "worauf", "dafür", "damit"], "correctIndex": 0, "completedSentence": "Ich freue mich **darauf**, dich bald zu sehen.", "explanation": "sich freuen auf → Korrelat darauf + Infinitiv mit zu.", "example": ""},
{"id": "b1-g-07", "level": "B1", "category": "G", "topic": "Passiv", "instruction": "", "question": "Der Brief muss heute noch ___ werden.", "answers": ["abgeschickt", "abschicken", "abgeschickt worden", "abschickt"], "correctIndex": 0, "completedSentence": "Der Brief muss heute noch **abgeschickt** werden.", "explanation": "Passiv mit Modalverb: muss + Partizip II + werden.", "example": ""},
{"id": "b1-g-08", "level": "B1", "category": "G", "topic": "Satzbau", "instruction": "", "question": "Je mehr du übst, ___ besser sprichst du.", "answers": ["desto", "als", "so", "wie"], "correctIndex": 0, "completedSentence": "Je mehr du übst, **desto** besser sprichst du.", "explanation": "Doppelkonjunktion: je … desto (oder je … umso).", "example": ""},
{"id": "b1-g-09", "level": "B1", "category": "G", "topic": "Satzbau", "instruction": "", "question": "Sie sprach so leise, ___ niemand sie verstand.", "answers": ["dass", "damit", "als", "wodurch"], "correctIndex": 0, "completedSentence": "Sie sprach so leise, **dass** niemand sie verstand.", "explanation": "Folgesatz: so + Adjektiv …, dass …", "example": ""},
{"id": "b1-r-01", "level": "B1", "category": "R", "topic": "Redewendungen", "instruction": "", "question": "„Ich drücke dir die ___!“ (= Viel Glück!)", "answers": ["Daumen", "Finger", "Hände", "Fäuste"], "correctIndex": 0, "completedSentence": "„Ich drücke dir die **Daumen**!“ (= Viel Glück!)", "explanation": "jemandem die Daumen drücken = jemandem Glück wünschen.", "example": ""},
{"id": "b1-r-02", "level": "B1", "category": "R", "topic": "Redewendungen", "instruction": "", "question": "„Ich verstehe nur ___.“ (= Ich verstehe gar nichts.)", "answers": ["Bahnhof", "Flughafen", "Hauptstadt", "Haltestelle"], "correctIndex": 0, "completedSentence": "„Ich verstehe nur **Bahnhof**.“ (= Ich verstehe gar nichts.)", "explanation": "„Ich verstehe nur Bahnhof“ = Ich verstehe überhaupt nichts.", "example": ""},
{"id": "b1-r-03", "level": "B1", "category": "R", "topic": "Redewendungen", "instruction": "", "question": "„Tomaten auf den Augen haben“ bedeutet …", "answers": ["etwas Offensichtliches nicht sehen", "nach einer langen Nacht müde sein", "vor Freude oder Trauer weinen", "sehr gern frisches Gemüse essen"], "correctIndex": 0, "completedSentence": "", "explanation": "Wer Tomaten auf den Augen hat, übersieht etwas Offensichtliches.", "example": "Du suchst deine Brille? Sie liegt direkt vor dir – hast du Tomaten auf den Augen?"},
{"id": "b1-r-04", "level": "B1", "category": "R", "topic": "Redewendungen", "instruction": "", "question": "„Schwein haben“ bedeutet …", "answers": ["Glück haben", "unordentlich sein", "sehr viel essen", "einen Bauernhof besitzen"], "correctIndex": 0, "completedSentence": "", "explanation": "Schwein haben = (unverdientes) Glück haben.", "example": "Der Bus war schon weg, aber er hatte Verspätung – Schwein gehabt!"},
{"id": "b1-r-05", "level": "B1", "category": "R", "topic": "Redewendungen", "instruction": "", "question": "„Da steppt der ___.“ (= Da ist viel los.)", "answers": ["Bär", "Hund", "Fuchs", "Elefant"], "correctIndex": 0, "completedSentence": "„Da steppt der **Bär**.“ (= Da ist viel los.)", "explanation": "„Da steppt der Bär“ = Dort ist viel los, die Stimmung ist super.", "example": ""},
{"id": "b1-r-06", "level": "B1", "category": "R", "topic": "Redewendungen", "instruction": "", "question": "„Die Katze im Sack kaufen“ bedeutet …", "answers": ["etwas ungeprüft kaufen", "ein Haustier kaufen", "zu viel bezahlen", "ein Geheimnis verraten"], "correctIndex": 0, "completedSentence": "", "explanation": "Man kauft etwas, ohne es vorher zu prüfen. (Ein Geheimnis verraten = die Katze aus dem Sack lassen.)", "example": "Ich kaufe kein Auto ohne Probefahrt, ich will nicht die Katze im Sack kaufen."},
{"id": "b1-r-07", "level": "B1", "category": "R", "topic": "Redewendungen", "instruction": "", "question": "„Den Nagel auf den Kopf treffen“ bedeutet …", "answers": ["genau das Richtige sagen", "sich verletzen", "einen Fehler machen", "handwerklich begabt sein"], "correctIndex": 0, "completedSentence": "", "explanation": "Den Nagel auf den Kopf treffen = den Kern einer Sache genau erfassen.", "example": "Mit deiner Analyse hast du den Nagel auf den Kopf getroffen."},
{"id": "b1-r-08", "level": "B1", "category": "R", "topic": "Redewendungen", "instruction": "", "question": "„Wie ein Elefant im Porzellanladen“ bedeutet …", "answers": ["sehr ungeschickt und taktlos", "sehr stark und mächtig", "sehr langsam und gemütlich", "sehr vorsichtig und leise"], "correctIndex": 0, "completedSentence": "", "explanation": "So verhält sich jemand, der plump und ohne Feingefühl vorgeht.", "example": "Er hat beim Abendessen über ihr Gewicht gesprochen – wie ein Elefant im Porzellanladen."},
{"id": "b1-p-01", "level": "B1", "category": "P", "topic": "Verben mit Präpositionen", "instruction": "", "question": "Er spricht oft ___ seine Arbeit.", "answers": ["über", "von", "mit", "an"], "correctIndex": 0, "completedSentence": "Er spricht oft **über** seine Arbeit.", "explanation": "sprechen über + Akkusativ. Mit von hieße es: von seiner Arbeit.", "example": ""},
{"id": "b1-p-02", "level": "B1", "category": "P", "topic": "Ort und Zeit", "instruction": "", "question": "Die Ferien beginnen erst nächste Woche. Ich freue mich schon ___ die Ferien.", "answers": ["auf", "über", "an", "für"], "correctIndex": 0, "completedSentence": "Die Ferien beginnen erst nächste Woche. Ich freue mich schon **auf** die Ferien.", "explanation": "sich freuen auf = Vorfreude auf etwas Kommendes; sich freuen über = über etwas, das schon da ist.", "example": ""},
{"id": "b1-p-03", "level": "B1", "category": "P", "topic": "Verben mit Präpositionen", "instruction": "", "question": "Ich ärgere mich ___ den Lärm.", "answers": ["über", "auf", "an", "mit"], "correctIndex": 0, "completedSentence": "Ich ärgere mich **über** den Lärm.", "explanation": "sich ärgern über + Akkusativ.", "example": ""},
{"id": "b1-p-04", "level": "B1", "category": "P", "topic": "Verben mit Präpositionen", "instruction": "", "question": "Ich bin stolz ___ meinen Bruder.", "answers": ["auf", "über", "an", "für"], "correctIndex": 0, "completedSentence": "Ich bin stolz **auf** meinen Bruder.", "explanation": "stolz sein auf + Akkusativ.", "example": ""},
{"id": "b1-p-05", "level": "B1", "category": "P", "topic": "Verben mit Präpositionen", "instruction": "", "question": "Das hängt ___ Wetter ab.", "answers": ["vom", "am", "auf dem", "mit dem"], "correctIndex": 0, "completedSentence": "Das hängt **vom** Wetter ab.", "explanation": "abhängen von + Dativ.", "example": ""},
{"id": "b1-p-06", "level": "B1", "category": "P", "topic": "Verben mit Präpositionen", "instruction": "", "question": "Ich beschäftige mich seit Jahren ___ diesem Thema.", "answers": ["mit", "an", "über", "für"], "correctIndex": 0, "completedSentence": "Ich beschäftige mich seit Jahren **mit** diesem Thema.", "explanation": "sich beschäftigen mit + Dativ.", "example": ""},
{"id": "b1-p-07", "level": "B1", "category": "P", "topic": "Verben mit Präpositionen", "instruction": "", "question": "Er nimmt ___ einem Deutschkurs teil.", "answers": ["an", "bei", "in", "mit"], "correctIndex": 0, "completedSentence": "Er nimmt **an** einem Deutschkurs teil.", "explanation": "teilnehmen an + Dativ.", "example": ""},
{"id": "b1-p-08", "level": "B1", "category": "P", "topic": "Verben mit Präpositionen", "instruction": "", "question": "Ich habe mich ___ die laute Musik beschwert.", "answers": ["über", "gegen", "an", "auf"], "correctIndex": 0, "completedSentence": "Ich habe mich **über** die laute Musik beschwert.", "explanation": "sich beschweren über + Akkusativ.", "example": ""},
{"id": "b1-p-09", "level": "B1", "category": "P", "topic": "Verben mit Präpositionen", "instruction": "", "question": "Die Firma besteht ___ fünf Abteilungen.", "answers": ["aus", "von", "in", "mit"], "correctIndex": 0, "completedSentence": "Die Firma besteht **aus** fünf Abteilungen.", "explanation": "bestehen aus + Dativ.", "example": ""},
{"id": "b1-p-10", "level": "B1", "category": "P", "topic": "Verben mit Präpositionen", "instruction": "", "question": "Er hat sich ___ seinen Fehler entschuldigt.", "answers": ["für", "über", "um", "an"], "correctIndex": 0, "completedSentence": "Er hat sich **für** seinen Fehler entschuldigt.", "explanation": "sich entschuldigen für + Akkusativ.", "example": ""},
{"id": "b1-p-11", "level": "B1", "category": "P", "topic": "Verben mit Präpositionen", "instruction": "", "question": "Ich habe mich schnell ___ die neue Umgebung gewöhnt.", "answers": ["an", "auf", "mit", "zu"], "correctIndex": 0, "completedSentence": "Ich habe mich schnell **an** die neue Umgebung gewöhnt.", "explanation": "sich gewöhnen an + Akkusativ.", "example": ""},
{"id": "b1-w-01", "level": "B1", "category": "W", "topic": "Nomen-Verb-Verbindungen", "instruction": "", "question": "Eine Entscheidung ___", "answers": ["treffen", "machen", "stellen", "geben"], "correctIndex": 0, "completedSentence": "Eine Entscheidung **treffen**", "explanation": "Nomen-Verb-Verbindung: eine Entscheidung treffen (nicht „machen“!).", "example": ""},
{"id": "b1-w-02", "level": "B1", "category": "W", "topic": "Nomen-Verb-Verbindungen", "instruction": "", "question": "Eine Frage ___", "answers": ["stellen", "machen", "fragen", "setzen"], "correctIndex": 0, "completedSentence": "Eine Frage **stellen**", "explanation": "Nomen-Verb-Verbindung: eine Frage stellen.", "example": ""},
{"id": "b1-w-03", "level": "B1", "category": "W", "topic": "Gegenteile", "instruction": "", "question": "Was ist das Gegenteil von „erlauben“?", "answers": ["verbieten", "gestatten", "zulassen", "genehmigen"], "correctIndex": 0, "completedSentence": "", "explanation": "erlauben ↔ verbieten. Die anderen Wörter sind Synonyme von erlauben.", "example": "Hier ist Rauchen verboten, auf der Terrasse ist es erlaubt."},
{"id": "b1-w-04", "level": "B1", "category": "W", "topic": "Wortbedeutung", "instruction": "", "question": "Was bedeutet „der Feierabend“?", "answers": ["das Ende des Arbeitstages", "eine Party am Abend", "ein gesetzlicher Feiertag", "der Abend vor einem Fest"], "correctIndex": 0, "completedSentence": "", "explanation": "Feierabend = die Zeit nach dem Ende der Arbeit.", "example": "Um 17 Uhr habe ich Feierabend und gehe nach Hause."},
{"id": "b1-w-05", "level": "B1", "category": "W", "topic": "Nomen-Verb-Verbindungen", "instruction": "", "question": "Beim Amt einen Antrag ___", "answers": ["stellen", "machen", "geben", "legen"], "correctIndex": 0, "completedSentence": "Beim Amt einen Antrag **stellen**", "explanation": "Nomen-Verb-Verbindung: einen Antrag stellen.", "example": ""},
{"id": "b1-w-06", "level": "B1", "category": "W", "topic": "Synonyme", "instruction": "", "question": "Was ist ein Synonym für „zuverlässig“?", "answers": ["verlässlich", "zufällig", "zurückhaltend", "zögerlich"], "correctIndex": 0, "completedSentence": "", "explanation": "zuverlässig = verlässlich.", "example": "Auf meine Kollegin kann ich mich verlassen, sie ist sehr zuverlässig."},
{"id": "b2-g-01", "level": "B2", "category": "G", "topic": "Plural", "instruction": "", "question": "Die ___ Preise ärgern viele Kunden.", "answers": ["ständig steigenden", "ständig gestiegen", "ständig steigende", "ständig steigender"], "correctIndex": 0, "completedSentence": "Die **ständig steigenden** Preise ärgern viele Kunden.", "explanation": "Partizip I als Attribut; nach „die“ im Plural endet es auf -en.", "example": ""},
{"id": "b2-g-02", "level": "B2", "category": "G", "topic": "Konjunktiv", "instruction": "Indirekte Rede: Ergänze die Form im Konjunktiv I.", "question": "Der Minister sagte, er ___ keine Zeit.", "answers": ["habe", "haben", "hätten", "habt"], "correctIndex": 0, "completedSentence": "Der Minister sagte, er **habe** keine Zeit.", "explanation": "Indirekte Rede: Konjunktiv I – er habe (3. Person Singular).", "example": ""},
{"id": "b2-g-03", "level": "B2", "category": "G", "topic": "Infinitiv", "instruction": "", "question": "Was bedeutet „Das Problem lässt sich leicht lösen“?", "answers": ["Das Problem ist leicht zu lösen.", "Das Problem muss leicht gelöst werden.", "Das Problem lässt jemanden leicht lösen.", "Das Problem hat leicht zu lösen."], "correctIndex": 0, "completedSentence": "", "explanation": "sich lassen + Infinitiv = sein + zu + Infinitiv (Möglichkeit).", "example": "Das Fenster lässt sich nicht öffnen. = Das Fenster kann man nicht öffnen."},
{"id": "b2-g-04", "level": "B2", "category": "G", "topic": "Perfekt", "instruction": "Ergänze das Hilfsverb (Plusquamperfekt).", "question": "Kaum ___ er zu Hause angekommen, klingelte das Telefon.", "answers": ["war", "ist", "hatte", "wurde"], "correctIndex": 0, "completedSentence": "Kaum **war** er zu Hause angekommen, klingelte das Telefon.", "explanation": "Plusquamperfekt mit sein: war angekommen.", "example": ""},
{"id": "b2-g-05", "level": "B2", "category": "G", "topic": "Dativ", "instruction": "", "question": "„Nachdem er das Studium abgeschlossen hatte …“ – nominal: „___ Abschluss seines Studiums …“", "answers": ["Nach", "Seit", "Während", "Bis"], "correctIndex": 0, "completedSentence": "„Nachdem er das Studium abgeschlossen hatte …“ – nominal: „**Nach** Abschluss seines Studiums …“", "explanation": "Nominalisierung: nachdem → nach + Dativ.", "example": ""},
{"id": "b2-r-01", "level": "B2", "category": "R", "topic": "Redewendungen", "instruction": "", "question": "„Jemandem einen Bären aufbinden“ bedeutet …", "answers": ["jemandem eine Lüge erzählen", "jemandem beim Umzug helfen", "jemanden fesseln", "jemandem ein Geschenk machen"], "correctIndex": 0, "completedSentence": "", "explanation": "Jemandem einen Bären aufbinden = jemandem etwas Unwahres erzählen.", "example": "Er hat mir einen Bären aufgebunden: Er war nie in Australien."},
{"id": "b2-r-02", "level": "B2", "category": "R", "topic": "Redewendungen", "instruction": "", "question": "„Ich glaub, mein ___ pfeift!“ (Ausdruck von Empörung oder Überraschung)", "answers": ["Schwein", "Hund", "Vogel", "Pferd"], "correctIndex": 0, "completedSentence": "„Ich glaub, mein **Schwein** pfeift!“ (Ausdruck von Empörung oder Überraschung)", "explanation": "„Ich glaub, mein Schwein pfeift!“ = Das gibt es doch nicht!", "example": ""},
{"id": "b2-r-03", "level": "B2", "category": "R", "topic": "Redewendungen", "instruction": "", "question": "„Ins Fettnäpfchen treten“ bedeutet …", "answers": ["etwas Peinliches, Taktloses sagen", "beim Kochen Fett verschütten", "durch fettes Essen zunehmen", "ein großes Risiko eingehen"], "correctIndex": 0, "completedSentence": "", "explanation": "Ins Fettnäpfchen treten = sich ungeschickt und taktlos verhalten.", "example": "Ich habe sie nach ihrem Mann gefragt – sie sind seit Jahren geschieden. Da bin ich ins Fettnäpfchen getreten."},
{"id": "b2-r-04", "level": "B2", "category": "R", "topic": "Redewendungen", "instruction": "", "question": "„Etwas auf die lange Bank schieben“ bedeutet …", "answers": ["etwas aufschieben", "etwas verstecken", "etwas gründlich prüfen", "sich ausruhen"], "correctIndex": 0, "completedSentence": "", "explanation": "Etwas auf die lange Bank schieben = etwas immer wieder verschieben.", "example": "Die Steuererklärung solltest du nicht auf die lange Bank schieben."},
{"id": "b2-r-05", "level": "B2", "category": "R", "topic": "Redewendungen", "instruction": "", "question": "„Jemandem reinen Wein einschenken“ bedeutet …", "answers": ["jemandem offen die Wahrheit sagen", "jemanden zum Weintrinken einladen", "jemanden heimlich betrügen", "jemanden übertrieben loben"], "correctIndex": 0, "completedSentence": "", "explanation": "Jemandem reinen Wein einschenken = offen die Wahrheit sagen.", "example": "Ich muss dir reinen Wein einschenken: Das Projekt wird nicht rechtzeitig fertig."},
{"id": "b2-r-06", "level": "B2", "category": "R", "topic": "Redewendungen", "instruction": "", "question": "„Jemandem auf den Keks gehen“ bedeutet …", "answers": ["jemanden nerven", "jemanden besuchen", "jemandem Süßes schenken", "jemanden überholen"], "correctIndex": 0, "completedSentence": "", "explanation": "Jemandem auf den Keks gehen = jemandem lästig sein.", "example": "Die laute Musik der Nachbarn geht mir auf den Keks."},
{"id": "b2-r-07", "level": "B2", "category": "R", "topic": "Redewendungen", "instruction": "", "question": "„Etwas ist nicht das Gelbe vom Ei“ bedeutet …", "answers": ["etwas ist nicht optimal", "etwas ist ausgezeichnet", "etwas ist verdorben", "etwas ist feige"], "correctIndex": 0, "completedSentence": "", "explanation": "Nicht das Gelbe vom Ei = nicht besonders gut.", "example": "Das Hotel war okay, aber das Frühstück war nicht das Gelbe vom Ei."},
{"id": "b2-r-08", "level": "B2", "category": "R", "topic": "Redewendungen", "instruction": "", "question": "„Jemandem den Rücken stärken“ bedeutet …", "answers": ["jemanden unterstützen", "jemanden massieren", "jemanden kritisieren", "jemanden verlassen"], "correctIndex": 0, "completedSentence": "", "explanation": "Jemandem den Rücken stärken = jemandem Rückhalt geben.", "example": "Im Streit mit dem Chef hat mir das Team den Rücken gestärkt."},
{"id": "b2-r-09", "level": "B2", "category": "R", "topic": "Redewendungen", "instruction": "", "question": "„Sich ins eigene Fleisch schneiden“ bedeutet …", "answers": ["sich selbst schaden", "sich beim Kochen verletzen", "Vegetarier werden", "sich verteidigen"], "correctIndex": 0, "completedSentence": "", "explanation": "Mit einer Handlung schadet man sich selbst.", "example": "Wer bei der Ausbildung spart, schneidet sich ins eigene Fleisch."},
{"id": "b2-r-10", "level": "B2", "category": "R", "topic": "Redewendungen", "instruction": "", "question": "„Auf dem Holzweg sein“ bedeutet …", "answers": ["sich irren", "im Wald spazieren gehen", "arbeitslos sein", "auf dem richtigen Weg sein"], "correctIndex": 0, "completedSentence": "", "explanation": "Auf dem Holzweg sein = einen falschen Gedanken verfolgen.", "example": "Wenn du glaubst, dass das Problem am Drucker liegt, bist du auf dem Holzweg."},
{"id": "b2-p-01", "level": "B2", "category": "P", "topic": "Ort und Zeit", "instruction": "", "question": "Es kommt ganz ___ die Situation an.", "answers": ["auf", "an", "um", "zu"], "correctIndex": 0, "completedSentence": "Es kommt ganz **auf** die Situation an.", "explanation": "es kommt auf etwas an = es hängt von etwas ab.", "example": ""},
{"id": "b2-p-02", "level": "B2", "category": "P", "topic": "Verben mit Präpositionen", "instruction": "", "question": "Es handelt sich ___ ein Missverständnis.", "answers": ["um", "über", "von", "an"], "correctIndex": 0, "completedSentence": "Es handelt sich **um** ein Missverständnis.", "explanation": "es handelt sich um + Akkusativ = es geht um.", "example": ""},
{"id": "b2-p-03", "level": "B2", "category": "P", "topic": "Verben mit Präpositionen", "instruction": "", "question": "Sie hat trotz aller Probleme ___ ihrem Plan festgehalten.", "answers": ["an", "auf", "bei", "mit"], "correctIndex": 0, "completedSentence": "Sie hat trotz aller Probleme **an** ihrem Plan festgehalten.", "explanation": "festhalten an + Dativ.", "example": ""},
{"id": "b2-p-04", "level": "B2", "category": "P", "topic": "Verben mit Präpositionen", "instruction": "", "question": "Niemand zweifelt ___ seiner Ehrlichkeit.", "answers": ["an", "über", "auf", "von"], "correctIndex": 0, "completedSentence": "Niemand zweifelt **an** seiner Ehrlichkeit.", "explanation": "zweifeln an + Dativ.", "example": ""},
{"id": "b2-p-05", "level": "B2", "category": "P", "topic": "Verben mit Präpositionen", "instruction": "", "question": "Das Medikament wirkt sich positiv ___ den Schlaf aus.", "answers": ["auf", "an", "über", "für"], "correctIndex": 0, "completedSentence": "Das Medikament wirkt sich positiv **auf** den Schlaf aus.", "explanation": "sich auswirken auf + Akkusativ.", "example": ""},
{"id": "b2-p-06", "level": "B2", "category": "P", "topic": "Verben mit Präpositionen", "instruction": "", "question": "Sie hat ___ ihren Anspruch auf Entschädigung verzichtet.", "answers": ["auf", "an", "über", "von"], "correctIndex": 0, "completedSentence": "Sie hat **auf** ihren Anspruch auf Entschädigung verzichtet.", "explanation": "verzichten auf + Akkusativ.", "example": ""},
{"id": "b2-w-01", "level": "B2", "category": "W", "topic": "Nomen-Verb-Verbindungen", "instruction": "", "question": "Kritik ___", "answers": ["üben", "machen", "tun", "spielen"], "correctIndex": 0, "completedSentence": "Kritik **üben**", "explanation": "Nomen-Verb-Verbindung: Kritik üben (an + Dativ).", "example": ""},
{"id": "b2-w-02", "level": "B2", "category": "W", "topic": "Nomen-Verb-Verbindungen", "instruction": "", "question": "Ein neues Gesetz tritt in ___.", "answers": ["Kraft", "Macht", "Stärke", "Wirkung"], "correctIndex": 0, "completedSentence": "Ein neues Gesetz tritt in **Kraft**.", "explanation": "in Kraft treten = gültig werden.", "example": ""},
{"id": "b2-w-03", "level": "B2", "category": "W", "topic": "Wortbedeutung", "instruction": "", "question": "Was bedeutet „allmählich“?", "answers": ["nach und nach", "sofort, sogleich", "plötzlich", "niemals"], "correctIndex": 0, "completedSentence": "", "explanation": "allmählich = langsam, schrittweise.", "example": "Allmählich wird es dunkel."},
{"id": "b2-w-04", "level": "B2", "category": "W", "topic": "Nomen-Verb-Verbindungen", "instruction": "", "question": "Auf andere Menschen Rücksicht ___", "answers": ["nehmen", "machen", "geben", "halten"], "correctIndex": 0, "completedSentence": "Auf andere Menschen Rücksicht **nehmen**", "explanation": "Nomen-Verb-Verbindung: Rücksicht nehmen auf.", "example": ""},
{"id": "b2-w-05", "level": "B2", "category": "W", "topic": "Wortbedeutung", "instruction": "", "question": "Was bedeutet „umfassend“?", "answers": ["vollständig, weitreichend", "kompliziert, umständlich", "ungefähr, nicht genau", "eingekreist, umzingelt"], "correctIndex": 0, "completedSentence": "", "explanation": "umfassend = alles einschließend, vollständig.", "example": "Der Bericht gibt einen umfassenden Überblick über das Thema."},
{"id": "b2-w-06", "level": "B2", "category": "W", "topic": "Nomen-Verb-Verbindungen", "instruction": "", "question": "Die Firma stellt den Mitarbeitern Laptops zur ___.", "answers": ["Verfügung", "Benutzung", "Bereitschaft", "Ausstattung"], "correctIndex": 0, "completedSentence": "Die Firma stellt den Mitarbeitern Laptops zur **Verfügung**.", "explanation": "etwas zur Verfügung stellen = bereitstellen.", "example": ""},
{"id": "b2-w-07", "level": "B2", "category": "W", "topic": "Wortbedeutung", "instruction": "", "question": "Was bedeutet „nachhaltig“?", "answers": ["dauerhaft und umweltschonend", "erst später, nachträglich", "nicht sorgfältig, nachlässig", "nur für kurze Zeit wirksam"], "correctIndex": 0, "completedSentence": "", "explanation": "nachhaltig = auf lange Sicht wirksam, schonend für Ressourcen.", "example": "Wir wollen nachhaltig produzieren und weniger Energie verbrauchen."},
{"id": "b2-w-08", "level": "B2", "category": "W", "topic": "Nomen-Verb-Verbindungen", "instruction": "", "question": "Wir sollten auch andere Möglichkeiten in Betracht ___.", "answers": ["ziehen", "nehmen", "stellen", "bringen"], "correctIndex": 0, "completedSentence": "Wir sollten auch andere Möglichkeiten in Betracht **ziehen**.", "explanation": "in Betracht ziehen = berücksichtigen.", "example": ""},
{"id": "b2-w-09", "level": "B2", "category": "W", "topic": "Wortbedeutung", "instruction": "", "question": "Was bedeutet „die Voraussetzung“?", "answers": ["die Bedingung", "die Vorhersage", "die Vorstellung", "die Vorsicht"], "correctIndex": 0, "completedSentence": "", "explanation": "Voraussetzung = Bedingung, die erfüllt sein muss.", "example": "Gute Deutschkenntnisse sind eine Voraussetzung für die Stelle."},
{"id": "b2-w-10", "level": "B2", "category": "W", "topic": "Nomen-Verb-Verbindungen", "instruction": "", "question": "Im Meeting möchte ich einige Bedenken ___.", "answers": ["äußern", "sprechen", "reden", "erzählen"], "correctIndex": 0, "completedSentence": "Im Meeting möchte ich einige Bedenken **äußern**.", "explanation": "Feste Verbindung: Bedenken äußern.", "example": ""},
{"id": "b2-w-11", "level": "B2", "category": "W", "topic": "Wortbedeutung", "instruction": "", "question": "Was bedeutet „etwas in Kauf nehmen“?", "answers": ["einen Nachteil bewusst akzeptieren", "etwas im Geschäft einkaufen", "etwas für kurze Zeit mieten", "ein Angebot klar ablehnen"], "correctIndex": 0, "completedSentence": "", "explanation": "Man akzeptiert einen Nachteil, um etwas anderes zu erreichen.", "example": "Für die schöne Wohnung nehme ich einen längeren Arbeitsweg in Kauf."},
{"id": "c1-g-01", "level": "C1", "category": "G", "topic": "Infinitiv", "instruction": "", "question": "Er hätte das Problem lösen ___.", "answers": ["können", "gekonnt", "zu können", "könnte"], "correctIndex": 0, "completedSentence": "Er hätte das Problem lösen **können**.", "explanation": "Ersatzinfinitiv: Bei zwei Infinitiven steht „können“ statt „gekonnt“.", "example": ""},
{"id": "c1-g-02", "level": "C1", "category": "G", "topic": "Konjunktiv", "instruction": "", "question": "Er tat so, als ___ er mich nicht gesehen.", "answers": ["hätte", "hat", "hatte", "wäre"], "correctIndex": 0, "completedSentence": "Er tat so, als **hätte** er mich nicht gesehen.", "explanation": "als (ohne ob) + Konjunktiv, das Verb steht direkt nach als: als hätte er … (auch möglich: als habe er …).", "example": ""},
{"id": "c1-g-03", "level": "C1", "category": "G", "topic": "Futur II", "instruction": "Drücke eine Vermutung über die Vergangenheit aus.", "question": "Er ist nicht gekommen – er ___ den Termin wohl vergessen ___.", "answers": ["wird … haben", "hat … werden", "ist … worden", "wurde … haben"], "correctIndex": 0, "completedSentence": "Er ist nicht gekommen – er **wird** den Termin wohl vergessen **haben**.", "explanation": "Futur II drückt eine Vermutung über die Vergangenheit aus.", "example": ""},
{"id": "c1-g-04", "level": "C1", "category": "G", "topic": "Passiv", "instruction": "", "question": "Der Fehler ___ früher entdeckt werden müssen.", "answers": ["hätte", "wäre", "ist", "würde"], "correctIndex": 0, "completedSentence": "Der Fehler **hätte** früher entdeckt werden müssen.", "explanation": "Konjunktiv II der Vergangenheit + Passiv + Modalverb: hätte … entdeckt werden müssen.", "example": ""},
{"id": "c1-g-05", "level": "C1", "category": "G", "topic": "Partizipien", "instruction": "", "question": "Was bedeutet „die zu erledigenden Aufgaben“?", "answers": ["die Aufgaben, die erledigt werden müssen", "die Aufgaben, die bereits erledigt wurden", "die Aufgaben, die gerade erledigt werden", "die Aufgaben, die niemand erledigen kann"], "correctIndex": 0, "completedSentence": "", "explanation": "Gerundivum (zu + Partizip I) = etwas, das getan werden muss oder kann.", "example": "Die zu lesenden Texte liegen auf dem Tisch. (= die Texte, die gelesen werden müssen)"},
{"id": "c1-g-06", "level": "C1", "category": "G", "topic": "Konjugation", "instruction": "", "question": "___ man das Angebot rechtzeitig angenommen, wäre alles anders gekommen.", "answers": ["Hätte", "Wäre", "Wenn", "Würde"], "correctIndex": 0, "completedSentence": "**Hätte** man das Angebot rechtzeitig angenommen, wäre alles anders gekommen.", "explanation": "Bedingungssatz ohne wenn: Das Verb steht an erster Stelle.", "example": ""},
{"id": "c1-g-07", "level": "C1", "category": "G", "topic": "Genitiv", "instruction": "", "question": "___ der steigenden Kosten muss das Projekt neu bewertet werden.", "answers": ["Angesichts", "Anlässlich", "Mittels", "Zwecks"], "correctIndex": 0, "completedSentence": "**Angesichts** der steigenden Kosten muss das Projekt neu bewertet werden.", "explanation": "angesichts + Genitiv = im Hinblick auf eine Tatsache.", "example": ""},
{"id": "c1-g-08", "level": "C1", "category": "G", "topic": "Infinitiv", "instruction": "", "question": "Der Antrag ist bis Freitag ___.", "answers": ["einzureichen", "eingereicht zu", "einreichen zu", "zu einreichen"], "correctIndex": 0, "completedSentence": "Der Antrag ist bis Freitag **einzureichen**.", "explanation": "sein + zu + Infinitiv drückt eine Notwendigkeit aus; bei trennbaren Verben steht zu in der Mitte.", "example": ""},
{"id": "c1-g-09", "level": "C1", "category": "G", "topic": "Konjunktiv", "instruction": "Indirekte Rede: Ergänze die Form im Konjunktiv I.", "question": "Die Sprecherin betonte, man ___ alles getan, um den Schaden zu begrenzen.", "answers": ["habe", "haben", "hätte gehabt", "wird"], "correctIndex": 0, "completedSentence": "Die Sprecherin betonte, man **habe** alles getan, um den Schaden zu begrenzen.", "explanation": "Indirekte Rede in der Vergangenheit: Konjunktiv I – man habe getan.", "example": ""},
{"id": "c1-g-10", "level": "C1", "category": "G", "topic": "Genitiv", "instruction": "", "question": "Ungeachtet ___ Warnungen fuhr er weiter.", "answers": ["aller", "allen", "alle", "allem"], "correctIndex": 0, "completedSentence": "Ungeachtet **aller** Warnungen fuhr er weiter.", "explanation": "ungeachtet + Genitiv: ungeachtet aller Warnungen.", "example": ""},
{"id": "c1-r-01", "level": "C1", "category": "R", "topic": "Redewendungen", "instruction": "", "question": "„Mit jemandem ein Hühnchen zu rupfen haben“ bedeutet …", "answers": ["mit jemandem noch etwas klären müssen", "mit jemandem zusammen kochen", "mit jemandem eng befreundet sein", "jemandem noch Geld schulden"], "correctIndex": 0, "completedSentence": "", "explanation": "Man hat mit jemandem noch einen (unangenehmen) Streitpunkt zu klären.", "example": "Mit dir habe ich noch ein Hühnchen zu rupfen – du hast mein Geheimnis verraten!"},
{"id": "c1-r-02", "level": "C1", "category": "R", "topic": "Redewendungen", "instruction": "", "question": "„Etwas über den grünen Klee loben“ bedeutet …", "answers": ["etwas übertrieben loben", "etwas ehrlich loben", "etwas heimlich kritisieren", "etwas in der Natur feiern"], "correctIndex": 0, "completedSentence": "", "explanation": "Über den grünen Klee loben = übermäßig loben.", "example": "Der Chef lobt den neuen Mitarbeiter über den grünen Klee."},
{"id": "c1-r-03", "level": "C1", "category": "R", "topic": "Redewendungen", "instruction": "", "question": "„Jemandem nicht das Wasser reichen können“ bedeutet …", "answers": ["jemandem weit unterlegen sein", "unhöflich zu jemandem sein", "jemandem nicht helfen wollen", "geizig sein"], "correctIndex": 0, "completedSentence": "", "explanation": "Man kommt an die Fähigkeiten eines anderen bei Weitem nicht heran.", "example": "Beim Schach kann ihm niemand im Verein das Wasser reichen."},
{"id": "c1-r-04", "level": "C1", "category": "R", "topic": "Redewendungen", "instruction": "", "question": "„Sich mit fremden Federn schmücken“ bedeutet …", "answers": ["fremde Leistungen als eigene ausgeben", "sich besonders elegant kleiden", "mit seinem großen Reichtum angeben", "anderen etwas Schönes schenken"], "correctIndex": 0, "completedSentence": "", "explanation": "Man gibt die Leistung anderer als eigene aus.", "example": "Die Idee kam von seiner Kollegin – er schmückt sich mit fremden Federn."},
{"id": "c1-r-05", "level": "C1", "category": "R", "topic": "Redewendungen", "instruction": "", "question": "„Das ist Jacke wie Hose“ bedeutet …", "answers": ["Das macht keinen Unterschied.", "Die Kleidung passt perfekt zusammen.", "Das ist altmodisch und unpraktisch.", "Das ist völlig widersprüchlich."], "correctIndex": 0, "completedSentence": "", "explanation": "Jacke wie Hose = beides ist gleich, es spielt keine Rolle.", "example": "Ob wir um sieben oder um acht essen, ist mir Jacke wie Hose."},
{"id": "c1-r-06", "level": "C1", "category": "R", "topic": "Redewendungen", "instruction": "", "question": "„Jemandem den Wind aus den Segeln nehmen“ bedeutet …", "answers": ["jemandem die Argumente vorwegnehmen", "jemanden in einem Streit beruhigen", "jemandem beim Segeln helfen", "jemanden zur Eile antreiben"], "correctIndex": 0, "completedSentence": "", "explanation": "Man entzieht jemandem die Grundlage für sein Vorgehen.", "example": "Sie gab den Fehler sofort zu und nahm ihren Kritikern den Wind aus den Segeln."},
{"id": "c1-r-07", "level": "C1", "category": "R", "topic": "Redewendungen", "instruction": "", "question": "„Etwas an die große Glocke hängen“ bedeutet …", "answers": ["etwas überall herumerzählen", "in der Kirche Lärm machen", "ein Geheimnis gut bewahren", "in einer Kirche heiraten"], "correctIndex": 0, "completedSentence": "", "explanation": "Etwas an die große Glocke hängen = etwas öffentlich bekannt machen.", "example": "Bitte häng meine Kündigung nicht an die große Glocke."},
{"id": "c1-r-08", "level": "C1", "category": "R", "topic": "Redewendungen", "instruction": "", "question": "„Jemandem einen Strich durch die Rechnung machen“ bedeutet …", "answers": ["jemandes Pläne durchkreuzen", "jemandem beim Rechnen helfen", "jemandem die Schulden erlassen", "jemanden betrügen"], "correctIndex": 0, "completedSentence": "", "explanation": "Man verhindert, dass jemandes Plan aufgeht.", "example": "Wir wollten grillen, aber der Regen hat uns einen Strich durch die Rechnung gemacht."},
{"id": "c1-r-09", "level": "C1", "category": "R", "topic": "Redewendungen", "instruction": "", "question": "„Den Teufel an die Wand malen“ bedeutet …", "answers": ["das Schlimmste befürchten", "laut und heftig fluchen", "jemanden dreist anlügen", "eine Wohnung renovieren"], "correctIndex": 0, "completedSentence": "", "explanation": "Man malt sich Unheil aus und spricht es aus.", "example": "Mal nicht den Teufel an die Wand – die Prüfung wird schon gut gehen."},
{"id": "c1-r-10", "level": "C1", "category": "R", "topic": "Redewendungen", "instruction": "", "question": "„Mit jemandem unter einer Decke stecken“ bedeutet …", "answers": ["heimlich gemeinsame Sache machen", "mit jemandem verheiratet sein", "nachts im kalten Bett frieren", "sich vor jemandem verstecken"], "correctIndex": 0, "completedSentence": "", "explanation": "Unter einer Decke stecken = gemeinsame Sache machen (meist negativ).", "example": "Die Polizei glaubt, dass der Kassierer mit den Dieben unter einer Decke steckt."},
{"id": "c1-p-01", "level": "C1", "category": "P", "topic": "Verben mit Präpositionen", "instruction": "", "question": "Die Kosten belaufen sich ___ 500 Euro.", "answers": ["auf", "an", "um", "über"], "correctIndex": 0, "completedSentence": "Die Kosten belaufen sich **auf** 500 Euro.", "explanation": "sich belaufen auf + Akkusativ = betragen.", "example": ""},
{"id": "c1-p-02", "level": "C1", "category": "P", "topic": "Verben mit Präpositionen", "instruction": "", "question": "Die Ergebnisse lassen ___ eine Verbesserung schließen.", "answers": ["auf", "an", "zu", "über"], "correctIndex": 0, "completedSentence": "Die Ergebnisse lassen **auf** eine Verbesserung schließen.", "explanation": "schließen lassen auf + Akkusativ = darauf hindeuten.", "example": ""},
{"id": "c1-p-03", "level": "C1", "category": "P", "topic": "Verben mit Präpositionen", "instruction": "", "question": "Die Bewerberin verfügt ___ umfangreiche Erfahrungen.", "answers": ["über", "an", "mit", "von"], "correctIndex": 0, "completedSentence": "Die Bewerberin verfügt **über** umfangreiche Erfahrungen.", "explanation": "verfügen über + Akkusativ = besitzen.", "example": ""},
{"id": "c1-p-04", "level": "C1", "category": "P", "topic": "Verben mit Präpositionen", "instruction": "", "question": "Die Firma hat ___ dem Vorhaben Abstand genommen.", "answers": ["von", "vor", "an", "aus"], "correctIndex": 0, "completedSentence": "Die Firma hat **von** dem Vorhaben Abstand genommen.", "explanation": "Abstand nehmen von + Dativ = auf etwas verzichten.", "example": ""},
{"id": "c1-p-05", "level": "C1", "category": "P", "topic": "Verben mit Präpositionen", "instruction": "", "question": "Nach langem Zögern hat er sich ___ einen Kompromiss eingelassen.", "answers": ["auf", "an", "in", "mit"], "correctIndex": 0, "completedSentence": "Nach langem Zögern hat er sich **auf** einen Kompromiss eingelassen.", "explanation": "sich einlassen auf + Akkusativ.", "example": ""},
{"id": "c1-p-06", "level": "C1", "category": "P", "topic": "Verben mit Präpositionen", "instruction": "", "question": "Die Studie zielt ___ ab, die Ursachen zu klären.", "answers": ["darauf", "daran", "dazu", "damit"], "correctIndex": 0, "completedSentence": "Die Studie zielt **darauf** ab, die Ursachen zu klären.", "explanation": "abzielen auf → Korrelat darauf + Infinitiv mit zu.", "example": ""},
{"id": "c1-p-07", "level": "C1", "category": "P", "topic": "Verben mit Präpositionen", "instruction": "", "question": "Die Entscheidung beruht ___ falschen Annahmen.", "answers": ["auf", "an", "in", "aus"], "correctIndex": 0, "completedSentence": "Die Entscheidung beruht **auf** falschen Annahmen.", "explanation": "beruhen auf + Dativ.", "example": ""},
{"id": "c1-p-08", "level": "C1", "category": "P", "topic": "Verben mit Präpositionen", "instruction": "", "question": "Das Projekt scheiterte ___ mangelnder Finanzierung.", "answers": ["an", "auf", "mit", "durch"], "correctIndex": 0, "completedSentence": "Das Projekt scheiterte **an** mangelnder Finanzierung.", "explanation": "scheitern an + Dativ.", "example": ""},
{"id": "c1-w-01", "level": "C1", "category": "W", "topic": "Synonyme", "instruction": "", "question": "Was ist ein Synonym für „unentbehrlich“?", "answers": ["unverzichtbar", "unerträglich", "unauffällig", "unbestimmt"], "correctIndex": 0, "completedSentence": "", "explanation": "unentbehrlich = unverzichtbar.", "example": "Ein gutes Wörterbuch ist für Übersetzer unentbehrlich."},
{"id": "c1-w-02", "level": "C1", "category": "W", "topic": "Nomen-Verb-Verbindungen", "instruction": "", "question": "Jeder kann einen Beitrag zum Umweltschutz ___.", "answers": ["leisten", "machen", "tun", "stellen"], "correctIndex": 0, "completedSentence": "Jeder kann einen Beitrag zum Umweltschutz **leisten**.", "explanation": "Nomen-Verb-Verbindung: einen Beitrag leisten.", "example": ""},
{"id": "c1-w-03", "level": "C1", "category": "W", "topic": "Wortbedeutung", "instruction": "", "question": "Was bedeutet „etwas beanstanden“?", "answers": ["etwas bemängeln, reklamieren", "etwas offiziell beantragen", "etwas fest beabsichtigen", "etwas schriftlich bestätigen"], "correctIndex": 0, "completedSentence": "", "explanation": "beanstanden = einen Mangel kritisieren.", "example": "Der Kunde hat die kaputte Lieferung beanstandet."},
{"id": "c1-w-04", "level": "C1", "category": "W", "topic": "Wortbedeutung", "instruction": "", "question": "Was bedeutet „lapidar“?", "answers": ["kurz und knapp, nüchtern", "hart wie Stein", "nachlässig, ungenau", "feierlich und festlich"], "correctIndex": 0, "completedSentence": "", "explanation": "lapidar = knapp und sachlich formuliert.", "example": "Auf meine lange E-Mail antwortete er lapidar: „Geht nicht.“"},
{"id": "c1-w-05", "level": "C1", "category": "W", "topic": "Wortbedeutung", "instruction": "", "question": "Was bedeutet „obsolet“?", "answers": ["überholt, veraltet", "dringend notwendig", "geheim, heimlich", "sehr gefährlich"], "correctIndex": 0, "completedSentence": "", "explanation": "obsolet = veraltet, überflüssig geworden.", "example": "Durch das Smartphone ist das Faxgerät fast obsolet geworden."},
{"id": "c1-w-06", "level": "C1", "category": "W", "topic": "Wortbedeutung", "instruction": "", "question": "Was bedeutet „ambivalent“?", "answers": ["zwiespältig, widersprüchlich", "klar und völlig eindeutig", "in zwei Sprachen, zweisprachig", "ganz gleichgültig, egal"], "correctIndex": 0, "completedSentence": "", "explanation": "ambivalent = zwiespältig, mit gegensätzlichen Gefühlen.", "example": "Ich habe ambivalente Gefühle: Ich freue mich auf die neue Stadt, aber ich vermisse meine Freunde."},
{"id": "c1-w-07", "level": "C1", "category": "W", "topic": "Nomen-Verb-Verbindungen", "instruction": "", "question": "Ein Vorhaben in die Tat ___", "answers": ["umsetzen", "setzen", "bringen", "stellen"], "correctIndex": 0, "completedSentence": "Ein Vorhaben in die Tat **umsetzen**", "explanation": "etwas in die Tat umsetzen = etwas verwirklichen.", "example": ""}
];
const QUIZZES = {
a2: {"name": "Bis A2", "range": "A1 → A2", "desc": "Für Anfänger", "seq": ["A1", "A1", "A1", "A1", "A1", "A1", "A1", "A1", "A2", "A2", "A2", "A2", "A2", "A2", "A2"]},
b1: {"name": "Bis B1", "range": "A1 → B1", "desc": "Grundstufe", "seq": ["A1", "A1", "A2", "A2", "A2", "A2", "A2", "B1", "B1", "B1", "B1", "B1", "B1", "B1", "B1"]},
b2: {"name": "Bis B2", "range": "A1 → B2", "desc": "Mittelstufe", "seq": ["A1", "A1", "A2", "A2", "A2", "B1", "B1", "B1", "B1", "B1", "B2", "B2", "B2", "B2", "B2"]},
c1: {"name": "Bis C1", "range": "A2 → C1", "desc": "Fortgeschrittene", "seq": ["A2", "A2", "B1", "B1", "B1", "B1", "B2", "B2", "B2", "B2", "B2", "C1", "C1", "C1", "C1"]}
};
const LEVELS = ["A1", "A2", "B1", "B2", "C1"];
const TOPIC_KEYS = ["G", "W", "R", "P"];
const SUBSETS = { 5: [0, 4, 7, 11, 14], 10: [0, 2, 4, 5, 7, 8, 10, 11, 13, 14], 15: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14] };
function levelSequence(quizzes, route, count) {
const n = SUBSETS[count] ? count : 15;
if (typeof route === "string" && route.startsWith("only-")) {
const lv = route.slice(5);
return LEVELS.includes(lv) ? Array(n).fill(lv) : null;
}
const quiz = Object.prototype.hasOwnProperty.call(quizzes, route) ? quizzes[route] : null;
if (!quiz || !Array.isArray(quiz.seq)) return null;
return SUBSETS[n].map(i => quiz.seq[i]);
}
function matchesTopics(q, topics) {
return !topics || topics.length === 0 || topics.includes(q.category);
}
function availability(pool, seq, topics) {
const need = {}, have = {};
for (const lv of seq) need[lv] = (need[lv] || 0) + 1;
for (const lv of Object.keys(need)) have[lv] = pool.filter(q => q.level === lv && matchesTopics(q, topics)).length;
let fit = 0;
for (const lv of Object.keys(need)) fit += Math.min(need[lv], have[lv]);
return { need, have, fit, total: seq.length, ok: fit === seq.length };
}
function normText(s) {
return String(s).toLowerCase().replace(/[^a-zäöüß0-9]+/g, " ").trim();
}
function shuffled(arr, rng) {
const x = arr.slice();
for (let i = x.length - 1; i > 0; i--) {
const j = Math.floor(rng() * (i + 1));
[x[i], x[j]] = [x[j], x[i]];
}
return x;
}
function pickQuestions(pool, seq, topics, shown, rng) {
rng = rng || Math.random;
shown = shown || new Set();
const usedIds = new Set(), usedText = new Set(), out = [];
for (const lv of seq) {
let cand = pool.filter(q => q.level === lv && matchesTopics(q, topics) && !usedIds.has(q.id) && !usedText.has(normText(q.question)));
if (!cand.length) return null;
const fresh = cand.filter(q => !shown.has(q.id));
if (fresh.length) cand = fresh;
const last = out.length ? out[out.length - 1].category : null;
const varied = cand.filter(q => q.category !== last);
if (varied.length) cand = varied;
const q = cand[Math.floor(rng() * cand.length)];
usedIds.add(q.id);
usedText.add(normText(q.question));
out.push(prepare(q, rng));
}
return out;
}
function prepare(q, rng) {
const order = shuffled([0, 1, 2, 3], rng || Math.random);
return {
id: q.id, level: q.level, category: q.category, topic: q.topic || "",
instruction: q.instruction || "", question: q.question,
answers: order.map(i => q.answers[i]), correct: order.indexOf(q.correctIndex),
completedSentence: q.completedSentence || "", explanation: q.explanation, example: q.example || ""
};
}
function points(correct, scoring, elapsedMs, limitMs) {
if (!correct) return 0;
if (scoring === "accuracy") return 1000;
if (elapsedMs === null || elapsedMs === undefined || limitMs === null || limitMs === undefined || !(limitMs > 0)) {
throw new Error("Speed scoring requires a valid timer");
}
const fraction = Math.max(0, Math.min(1, elapsedMs / limitMs));
return Math.round(1000 * (1 - 0.5 * fraction));
}
function rankPlayers(players) {
const sorted = players.slice().sort((a, b) => b.score - a.score || String(a.name).localeCompare(String(b.name), "de"));
let place = 0;
return sorted.map((p, i) => {
if (i === 0 || p.score !== sorted[i - 1].score) place = i + 1;
return Object.assign({}, p, { place });
});
}
function tallyVotes(votes, allowed) {
const counts = [0, 0, 0, 0];
let total = 0;
for (const v of votes) {
if (allowed.includes(v)) { counts[v]++; total++; }
}
return { counts, total };
}
function decideVote(counts, allowed) {
const total = allowed.reduce((s, i) => s + counts[i], 0);
if (total === 0) return { kind: "empty", leaders: [] };
const max = Math.max(...allowed.map(i => counts[i]));
const leaders = allowed.filter(i => counts[i] === max);
return leaders.length === 1 ? { kind: "winner", choice: leaders[0], leaders } : { kind: "tie", leaders };
}
if (typeof module !== "undefined" && module.exports) {
module.exports = { LEVELS, TOPIC_KEYS, SUBSETS, levelSequence, availability, pickQuestions, prepare, points, rankPlayers, tallyVotes, decideVote, normText, shuffled };
}
const BUILD = "2026-12-04-a817bbb";
</script>
<script>
"use strict";
// ===== Helpers =====
const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const LETTERS = "ABCD";
const num = n => Number(n).toLocaleString("de-DE");
const fmtEur = n => n === 1000000 ? "1 MILLION €" : num(n) + " €";
const rnd = (a, b) => a + Math.random() * (b - a);
const pick = a => a[Math.floor(Math.random() * a.length)];
function esc(s) { return String(s).replace(/[&<>"']/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"}[c])); }
const BOLD = new RegExp("[*][*](.+?)[*][*]", "g");
function rich(s) { return esc(s).replace(BOLD, "<strong>$1</strong>"); }
function icon(id) { return `<svg class="i" aria-hidden="true"><use href="#i-${id}"/></svg>`; }
const store = {get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }, del(k) { try { localStorage.removeItem(k); } catch (e) {} }};
const ss = {get(k) { try { return JSON.parse(sessionStorage.getItem(k)); } catch (e) { return null; } }, set(k, v) { try { sessionStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }, del(k) { try { sessionStorage.removeItem(k); } catch (e) {} }};
const SECTIONS = ["home", "game", "setup", "host", "player"];
function show(id) { SECTIONS.forEach(s => $("#" + s).classList.toggle("hidden", s !== id)); }
function visible(id) { return !$("#" + id).classList.contains("hidden"); }
function sub(sec, id) { $$("#" + sec + " [data-view]").forEach(el => el.classList.toggle("hidden", el.id !== id)); }
let liveTimer = null;
function announce(t) { const el = $("#live"); el.textContent = ""; clearTimeout(liveTimer); liveTimer = setTimeout(() => { el.textContent = t; }, 60); }
let toastTimer = null;
function toast(t) { const el = $("#toast"); el.textContent = t; el.classList.remove("hidden"); clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.add("hidden"), 2200); }
const reducedMotion = () => window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
let dlgReturn = null, dlgOnClose = null;
function openModal(html, opts = {}) {
dlgReturn = document.activeElement;
dlgOnClose = opts.onClose || null;
$("#dialog").innerHTML = html;
$("#modal").classList.remove("hidden");
const f = $("#dialog [data-autofocus]") || $("#dialog .btn.primary") || $("#dialog button");
if (f) f.focus();
}
function closeModal() {
if ($("#modal").classList.contains("hidden")) return;
$("#modal").classList.add("hidden"); $("#dialog").innerHTML = "";
const cb = dlgOnClose; dlgOnClose = null;
if (cb) cb();
if (dlgReturn && document.contains(dlgReturn)) try { dlgReturn.focus(); } catch (e) {}
}
function modalOpen() { return !$("#modal").classList.contains("hidden"); }
function confirmDialog(title, text, okLabel, danger) {
return new Promise(res => {
let done = false;
openModal(`<h2 id="dlgTitle">${esc(title)}</h2><p>${esc(text)}</p><div class="actions"><button class="btn ghost" id="cNo">Abbrechen</button><button class="btn ${danger ? "danger" : "primary"}" id="cYes" data-autofocus>${esc(okLabel)}</button></div>`, {onClose: () => { if (!done) res(false); }});
$("#cYes").onclick = () => { done = true; closeModal(); res(true); };
$("#cNo").onclick = () => { done = true; closeModal(); res(false); };
});
}
$("#modal").addEventListener("click", e => { if (e.target.id === "modal" && !$("#dialog [data-sticky]")) closeModal(); });
document.addEventListener("keydown", e => {
if (!modalOpen()) return;
if (e.key === "Escape" && !$("#dialog [data-sticky]")) { e.preventDefault(); closeModal(); return; }
if (e.key === "Tab") {
const f = $$("#dialog button, #dialog input, #dialog a[href]").filter(x => !x.disabled);
if (!f.length) return;
if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); }
else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
}
});
let scale = store.get("wwm_scale") || 1;
function setScale(v) { scale = Math.min(1.6, Math.max(.7, Math.round(v * 100) / 100)); document.documentElement.style.setProperty("--scale", scale); store.set("wwm_scale", scale); }
setScale(scale);
function setContrast(on) { document.body.classList.toggle("hc", on); store.set("wwm_hc", on); $$("[data-contrast]").forEach(b => b.setAttribute("aria-pressed", on ? "true" : "false")); }
setContrast(!!store.get("wwm_hc"));
function toggleFullscreen() { try { if (!document.fullscreenElement) document.documentElement.requestFullscreen(); else document.exitFullscreen(); } catch (e) {} }
document.addEventListener("click", e => {
const z = e.target.closest("[data-zoom]"); if (z) { setScale(scale + 0.1 * (+z.dataset.zoom)); return; }
if (e.target.closest("[data-join]")) { openJoinOverlay(); return; }
if (e.target.closest("[data-fs]")) { toggleFullscreen(); return; }
if (e.target.closest("[data-contrast]")) { setContrast(!document.body.classList.contains("hc")); return; }
});
$$("[data-tools]").forEach(el => { el.innerHTML = `<button class="join-chip" data-join aria-label="Neue Spieler: QR-Code und PIN groß zeigen"><img alt=""><span><small>Mitspielen · PIN</small><span class="num" data-joinpin></span></span></button><button class="icon-btn" data-zoom="-1" aria-label="Schrift kleiner">A−</button><button class="icon-btn" data-zoom="1" aria-label="Schrift größer">A+</button><button class="icon-btn" data-contrast aria-label="Hoher Kontrast">${icon("contrast")}</button><button class="icon-btn" data-fs aria-label="Vollbild">${icon("max")}</button>`; });
let muted = !!store.get("wwm_muted"), actx = null;
function tone(freq, dur, type = "sine", when = 0, vol = .15) {
if (muted) return;
try {
actx = actx || new (window.AudioContext || window.webkitAudioContext)();
const t = actx.currentTime + when, o = actx.createOscillator(), g = actx.createGain();
o.type = type; o.frequency.setValueAtTime(freq, t);
g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + .02); g.gain.exponentialRampToValueAtTime(.001, t + dur);
o.connect(g).connect(actx.destination); o.start(t); o.stop(t + dur + .05);
} catch (e) {}
}
const sfx = {
select() { tone(660, .12, "triangle"); },
lock() { tone(220, .6, "sawtooth", 0, .06); tone(330, .6, "sine", 0, .08); },
correct() { [523, 659, 784, 1047].forEach((f, i) => tone(f, .35, "triangle", i * .11, .14)); },
wrong() { tone(196, .5, "sawtooth", 0, .1); tone(155, .8, "sawtooth", .25, .1); },
joker() { tone(880, .15, "sine"); tone(1175, .25, "sine", .12); },
win() { [523, 659, 784, 1047, 784, 1047, 1319].forEach((f, i) => tone(f, .4, "triangle", i * .14, .14)); }
};
function setMute(m) { muted = m; store.set("wwm_muted", m); $("#muteBtn").innerHTML = `${icon(m ? "mute" : "vol")}<span>${m ? "Ton an" : "Ton aus"}</span>`; }
setMute(muted);
function confetti() {
if (reducedMotion()) return;
const cols = ["#FFB800", "#16A66A", "#648BFF", "#E5484D", "#fff"];
for (let i = 0; i < 120; i++) { const c = document.createElement("div"); c.className = "confetti"; c.style.left = Math.random() * 100 + "vw"; c.style.background = pick(cols); c.style.animationDuration = rnd(2.5, 5) + "s"; c.style.animationDelay = rnd(0, 1.2) + "s"; document.body.appendChild(c); setTimeout(() => c.remove(), 7000); }
}
// ===== Single player =====
const PRIZES = [50, 100, 200, 300, 500, 1000, 2000, 4000, 8000, 16000, 32000, 64000, 125000, 500000, 1000000];
const SAFE = [4, 9];
const FRIENDS = [{name: "Oma Helga", role: "pensionierte Deutschlehrerin"}, {name: "Jonas", role: "dein Kollege aus Köln"}, {name: "Frau Schmidt", role: "deine Kursleiterin"}, {name: "Lukas", role: "Germanistik-Student"}, {name: "Tante Birgit", role: "Kreuzworträtsel-Profi"}];
let S = null;
function saveSolo() { if (S) ss.set("wwm_solo", S); }
function clearSolo() { ss.del("wwm_solo"); }
function soloSetup() {
const best = store.get("wwm_best2") || {};
const quick = !!store.get("wwm_quick");
openModal(`<h2 id="dlgTitle">Allein spielen</h2><p class="muted">Wähle dein Niveau. 15 Fragen von leicht bis schwer.</p>
<div class="seg" id="soloRoutes" style="margin:.8rem 0">${Object.entries(QUIZZES).map(([k, q], i) => `<label><input type="radio" name="sroute" value="${k}" ${i === 1 ? "checked" : ""}><span>${esc(q.name)} <small class="muted">${esc(q.range)}${best[k] ? " · Rekord " + fmtEur(best[k]) : ""}</small></span></label>`).join("")}</div>
<div class="seg"><label><input type="checkbox" id="soloQuick" ${quick ? "checked" : ""}><span>Schnellmodus (ohne Spannungspause)</span></label>
<label><input type="checkbox" id="soloPractice"><span>Übungsmodus (kein Ausscheiden)</span></label></div>
<div class="actions"><button class="btn ghost" id="soloNo">Abbrechen</button><button class="btn primary" id="soloGo">Spiel starten</button></div>`);
$("#soloNo").onclick = closeModal;
$("#soloGo").onclick = () => {
const k = $("#soloRoutes input:checked").value;
store.set("wwm_quick", $("#soloQuick").checked);
const practice = $("#soloPractice").checked;
closeModal(); startGame(k, practice);
};
}
function startGame(key, practice) {
const qs = pickQuestions(QUESTIONS, levelSequence(QUIZZES, key, 15), [], new Set());
S = {quiz: key, qs, level: 0, selected: null, busy: false, removed: [], used: {fifty: false, phone: false, audience: false}, practice: !!practice, right: 0, mistakes: [], revealed: null, over: false};
closeModal(); show("game"); showQuestion(); window.scrollTo(0, 0); saveSolo();
}
function quick() { return !!store.get("wwm_quick"); }
function updateQuickBtn() { $("#quickBtn").innerHTML = `${icon("clock")}<span>Schnellmodus: ${quick() ? "an" : "aus"}</span>`; }
updateQuickBtn();
function goHome() { closeModal(); clearSolo(); S = null; show("home"); window.scrollTo(0, 0); refreshHostResume(); }
function safeAmount(level) { if (level > 9) return PRIZES[9]; if (level > 4) return PRIZES[4]; return 0; }
function renderLadder() {
const ol = $("#ladderList"); ol.innerHTML = "";
PRIZES.forEach((p, i) => {
const li = document.createElement("li");
if (SAFE.includes(i)) li.classList.add("safe");
if (i < S.level) li.classList.add("done");
if (i === S.level) { li.classList.add("cur"); li.setAttribute("aria-current", "step"); }
li.innerHTML = `<span class="n num">${i + 1}</span><span class="lv">${S.qs[i].level}</span><span class="num">${S.practice ? "Frage " + (i + 1) : fmtEur(p)}</span>`;
ol.appendChild(li);
});
}
function renderPrize() {
const Q = S.qs[S.level];
$("#sLabel").textContent = `Frage ${S.level + 1} von 15${S.practice ? " · Übung" : ""}`;
$("#sAmount").textContent = S.practice ? `${S.right} richtig` : fmtEur(PRIZES[S.level]);
$("#sMeta").textContent = `${Q.level} · ${CATS[Q.category]}` + (!S.practice && S.level > 0 ? ` · gesichert: ${fmtEur(safeAmount(S.level))}` : "");
}
function soloAnswers() { return $$("#sAnswers .ans"); }
function showQuestion() {
const Q = S.qs[S.level];
$("#qText").textContent = Q.question;
$("#sInstr").textContent = Q.instruction; $("#sInstr").classList.toggle("hidden", !Q.instruction);
soloAnswers().forEach((el, i) => { el.className = "hex ans" + (S.removed.includes(i) ? " gone" : ""); el.disabled = false; el.querySelector(".tx").textContent = Q.answers[i]; el.querySelector(".mk")?.remove(); el.setAttribute("aria-label", `${LETTERS[i]}: ${Q.answers[i]}`); });
$("#hint").textContent = ""; $("#feedback").classList.add("hidden"); setActions([]);
$("#quitBtn").disabled = S.practice; $("#quitBtn").classList.toggle("hidden", S.practice);
renderLadder(); renderPrize(); updateLifelines();
if (S.selected !== null) selectAnswer(S.selected, true);
announce(`Frage ${S.level + 1}: ${Q.question}`);
}
function setActions(list) {
const a = $("#actions"); a.innerHTML = "";
list.forEach(([label, fn, cls]) => { const b = document.createElement("button"); b.className = "btn " + (cls || ""); b.textContent = label; b.onclick = fn; if ((cls || "").includes("primary")) b.dataset.primary = ""; a.appendChild(b); });
}
function updateLifelines() {
const map = {fifty: "ll5050", phone: "llPhone", audience: "llAudience"};
Object.entries(map).forEach(([k, id]) => { const b = $("#" + id); b.classList.toggle("used", S.used[k]); b.disabled = S.used[k] || S.busy || S.over; });
}
function selectAnswer(i, silent) {
if (!S || S.busy || S.over || S.removed.includes(i) || modalOpen()) return;
S.selected = i; if (!silent) sfx.select();
soloAnswers().forEach((el, j) => { el.classList.toggle("sel", j === i); el.setAttribute("aria-pressed", j === i ? "true" : "false"); });
$("#hint").textContent = "Ist das deine endgültige Antwort?";
setActions([["Ja, einloggen (" + LETTERS[i] + ")", lockIn, "primary"], ["Nein, nochmal überlegen", unselect, "ghost"]]);
saveSolo();
}
function unselect() {
if (!S || S.busy) return;
S.selected = null; soloAnswers().forEach(el => { el.classList.remove("sel"); el.removeAttribute("aria-pressed"); });
$("#hint").textContent = ""; setActions([]); saveSolo();
}
function lockIn() {
if (!S || S.busy || S.over || S.selected === null) return;
S.busy = true; updateLifelines(); $("#quitBtn").disabled = true;
const i = S.selected, els = soloAnswers();
els.forEach(el => el.disabled = true);
els[i].classList.remove("sel"); els[i].classList.add("locked");
$("#hint").textContent = "Eingeloggt …"; setActions([]); sfx.lock();
setTimeout(() => { S.revealed = i; saveSolo(); renderReveal(true); }, quick() ? 250 : 1000 + S.level * 150);
}
function mark(el, kind, text) { el.querySelector(".mk")?.remove(); const m = document.createElement("span"); m.className = "mk"; m.innerHTML = icon(kind === "ok" ? "check" : "x") + text; el.querySelector(".in").appendChild(m); }
function renderReveal(fresh) {
const Q = S.qs[S.level], i = S.revealed, els = soloAnswers(), ok = i === Q.correct;
S.busy = true; updateLifelines(); $("#quitBtn").disabled = true;
els.forEach((el, j) => { el.disabled = true; el.className = "hex ans" + (S.removed.includes(j) ? " gone" : ""); });
els[Q.correct].classList.add("right"); mark(els[Q.correct], "ok", "richtig");
if (fresh) els[Q.correct].classList.add("flash");
if (!ok) { els[i].classList.add("wrong"); mark(els[i], "bad", "deine Antwort"); }
const fb = $("#feedback");
fb.innerHTML = `<div class="ft ${ok ? "ok" : "bad"}">${ok ? "✔ Richtig!" : "✘ Leider falsch. Richtig ist " + LETTERS[Q.correct] + ": " + esc(Q.answers[Q.correct])}</div>${Q.completedSentence ? `<div>${rich(Q.completedSentence)}</div>` : ""}<div>${esc(Q.explanation)}</div>${Q.example ? `<div class="ex">Beispiel: ${esc(Q.example)}</div>` : ""}`;
fb.classList.remove("hidden");
if (fresh) { ok ? sfx.correct() : sfx.wrong(); }
announce(ok ? "Richtig!" : "Leider falsch. Richtig ist " + LETTERS[Q.correct]);
if (fresh) { if (ok) S.right++; else if (S.practice) S.mistakes.push(S.level); saveSolo(); }
const last = S.level === 14;
if (S.practice) {
$("#hint").textContent = ok ? "Richtig!" : "Leider falsch – weiter geht’s!";
return setActions([[last ? "Ergebnis anzeigen" : "Nächste Frage →", last ? practiceEnd : nextQuestion, "primary"]]);
}
if (ok && last) {
$("#hint").textContent = "🎉 MILLIONÄR! 🎉";
if (fresh) { saveBest(PRIZES[14]); sfx.win(); confetti(); }
return setActions([["Ergebnis anzeigen", () => endModal(PRIZES[14], "Herzlichen Glückwunsch!", "Alle 15 Fragen richtig – Deutsch-Millionär!"), "primary"]]);
}
if (ok) {
$("#hint").textContent = `Richtig! ${fmtEur(PRIZES[S.level])}${SAFE.includes(S.level) ? " – Sicherheitsstufe erreicht!" : ""}`;
return setActions([[`Weiter zur Frage um ${fmtEur(PRIZES[S.level + 1])} →`, nextQuestion, "primary"]]);
}
const won = safeAmount(S.level);
if (fresh) saveBest(won);
$("#hint").textContent = "Leider falsch!";
setActions([["Ergebnis anzeigen", () => endModal(won, "Leider verloren", won ? `Dank der Sicherheitsstufe bekommst du ${fmtEur(won)}.` : "Diesmal leider kein Gewinn. Versuch es nochmal!"), "primary"]]);
}
function nextQuestion() { S.level++; S.selected = null; S.busy = false; S.removed = []; S.revealed = null; saveSolo(); showQuestion(); }
function practiceEnd() {
S.over = true; saveSolo();
const list = S.mistakes.map(l => { const q = S.qs[l]; return `<li><div class="rq">${esc(q.question)}</div><div>Richtig: <b>${esc(q.answers[q.correct])}</b></div><div class="muted">${esc(q.explanation)}</div></li>`; }).join("");
openModal(`<h2 id="dlgTitle">Übung beendet</h2><div class="big-score num">${S.right} von 15</div><p>${S.mistakes.length ? "Diese Fragen lohnen sich zum Wiederholen:" : "Alles richtig – super!"}</p><ul class="review">${list}</ul>
<div class="actions"><button class="btn" id="mHome">Zum Menü</button><button class="btn primary" id="mAgain">Nochmal üben</button></div>`, {onClose: () => {}});
$("#mAgain").onclick = () => { clearSolo(); startGame(S.quiz, true); };
$("#mHome").onclick = goHome;
}
function quit() {
if (!S || S.busy || S.practice) return;
const won = S.level > 0 ? PRIZES[S.level - 1] : 0;
openModal(`<h2 id="dlgTitle">Aussteigen?</h2><p>Wenn du jetzt aufhörst, nimmst du mit:</p><div class="big-score num">${fmtEur(won)}</div><div class="actions"><button class="btn" id="mNo">Weiterspielen</button><button class="btn primary" id="mYes">Ja, aussteigen</button></div>`);
$("#mNo").onclick = closeModal;
$("#mYes").onclick = () => {
const Q = S.qs[S.level]; S.busy = true; S.over = true; saveBest(won); updateLifelines();
soloAnswers().forEach(el => el.disabled = true); soloAnswers()[Q.correct].classList.add("right"); mark(soloAnswers()[Q.correct], "ok", "richtig");
closeModal(); endModal(won, "Clever ausgestiegen!", `Gewinn: ${fmtEur(won)}.`);
};
}
function saveBest(won) { const b = store.get("wwm_best2") || {}; if (!b[S.quiz] || won > b[S.quiz]) { b[S.quiz] = won; store.set("wwm_best2", b); } }
function endModal(won, title, text) {
S.over = true; saveSolo();
openModal(`<h2 id="dlgTitle">${esc(title)}</h2><div class="big-score num">${fmtEur(won)}</div><p>${esc(text)}</p><p class="muted">${esc(QUIZZES[S.quiz].name)} · Frage ${S.level + 1} von 15</p>
<div class="actions"><button class="btn ghost" id="mStay">Frage ansehen</button><button class="btn" id="mHome">Anderes Niveau</button><button class="btn primary" id="mAgain">Nochmal spielen</button></div>`);
$("#mAgain").onclick = () => startGame(S.quiz, false);
$("#mHome").onclick = goHome;
$("#mStay").onclick = () => { closeModal(); $("#hint").textContent = "Spiel beendet"; setActions([["Nochmal spielen", () => startGame(S.quiz, false), "primary"], ["Zum Menü", goHome, ""]]); };
}
function remaining() { return [0, 1, 2, 3].filter(i => !S.removed.includes(i)); }
function fifty() {
if (!S || S.busy || S.used.fifty) return;
S.used.fifty = true; sfx.joker();
const Q = S.qs[S.level];
S.removed = shuffled([0, 1, 2, 3].filter(i => i !== Q.correct), Math.random).slice(0, 2);
if (S.removed.includes(S.selected)) unselect();
S.removed.forEach(i => soloAnswers()[i].classList.add("gone"));
updateLifelines(); saveSolo(); announce("Zwei falsche Antworten wurden entfernt.");
}
function phone() {
if (!S || S.busy || S.used.phone) return;
S.used.phone = true; updateLifelines(); sfx.joker(); saveSolo();
const Q = S.qs[S.level], f = pick(FRIENDS), L = S.level, rem = remaining();
const isRight = Math.random() < (L < 5 ? .95 : L < 10 ? .78 : .58);
const guess = isRight ? Q.correct : pick(rem.filter(i => i !== Q.correct));
const conf = isRight ? (L < 5 ? pick(["Das ist ganz sicher", "Hundertprozentig"]) : L < 10 ? pick(["Ich bin mir ziemlich sicher", "Ich würde sagen"]) : pick(["Ich glaube", "Ich tippe auf", "Schwierig … vielleicht"])) : (L < 10 ? pick(["Ich glaube", "Ich würde sagen"]) : pick(["Puh, keine Ahnung … ich rate mal", "Vielleicht"]));
openModal(`<h2 id="dlgTitle">${icon("phone")} Telefonjoker</h2><p>Anruf bei <b>${esc(f.name)}</b> – ${esc(f.role)}.</p><p style="font-size:1.3rem;font-style:italic;min-height:4rem" id="phMsg" aria-live="polite">${esc(f.name)} überlegt …</p><div class="actions"><button class="btn primary" id="pClose">Auflegen</button></div>`);
const t = setTimeout(() => { const m = $("#phMsg"); if (m) m.innerHTML = `„${esc(conf)}, es ist <b>${LETTERS[guess]}: ${esc(Q.answers[guess])}</b>.“`; }, quick() ? 600 : rnd(2000, 3500));
$("#pClose").onclick = () => { clearTimeout(t); closeModal(); };
}
function audience() {
if (!S || S.busy || S.used.audience) return;
S.used.audience = true; updateLifelines(); sfx.joker(); saveSolo();
const Q = S.qs[S.level], L = S.level, rem = remaining();
let pc = L < 5 ? rnd(62, 88) : L < 10 ? rnd(42, 66) : rnd(30, 50);
if (rem.length === 2) pc = Math.min(95, pc + rnd(10, 20));
const vals = [0, 0, 0, 0]; vals[Q.correct] = pc;
const others = rem.filter(i => i !== Q.correct), left = 100 - pc, w = others.map(() => Math.random() + .2), sw = w.reduce((a, b) => a + b, 0);
others.forEach((i, k) => vals[i] = left * w[k] / sw);
const r = vals.map(Math.round); r[Q.correct] += 100 - r.reduce((a, b) => a + b, 0);
openModal(`<h2 id="dlgTitle">${icon("chart")} Publikumsjoker</h2><p>So hat das Publikum abgestimmt:</p><div class="bars">${[0, 1, 2, 3].map(i => `<div class="bar"><span>${LETTERS[i]}</span><div class="track"><div class="fill" style="width:${rem.includes(i) ? r[i] : 0}%"></div></div><span class="v num">${rem.includes(i) ? r[i] + " %" : "–"}</span></div>`).join("")}</div><div class="actions"><button class="btn primary" id="aClose">Danke!</button></div>`);
$("#aClose").onclick = closeModal;
}
function restoreSolo() {
const saved = ss.get("wwm_solo");
if (!saved || saved.over || !saved.qs) return false;
S = saved; S.busy = false; show("game"); showQuestion();
if (S.revealed !== null && S.revealed !== undefined) renderReveal(false);
return true;
}
// ===== Multiplayer =====
const ONLINE = location.protocol === "http:" || location.protocol === "https:";
const MP = {ws: null, role: null, st: null, queue: [], deadline: 0, limit: 1, tick: null, lastKey: "", lastMsg: 0, wl: null, sel: null, selKey: "", pending: null, acked: null, ackTimer: null, busyKey: "", setupMode: "create", settings: null};
async function wake() {
try { if ("wakeLock" in navigator && !MP.wl && document.visibilityState === "visible") { MP.wl = await navigator.wakeLock.request("screen"); MP.wl.addEventListener("release", () => { MP.wl = null; }); } } catch (e) { MP.wl = null; }
}
function qrSrc(url) { return "/qr.svg?d=" + encodeURIComponent(url); }
function connBanner(t) { const el = $("#conn"); el.textContent = t || ""; el.classList.toggle("hidden", !t); }
function mpConnect() {
if (MP.ws && (MP.ws.readyState === 0 || MP.ws.readyState === 1)) return;
const ws = new WebSocket((location.protocol === "https:" ? "wss://" : "ws://") + location.host + "/ws");
MP.ws = ws;
ws.onopen = () => {
connBanner(""); MP.lastMsg = Date.now();
const h = ss.get("wwm_host"), p = ss.get("wwm_player");
if (MP.role === "host" && h) ws.send(JSON.stringify({t: "hostResume", pin: h.pin, hostKey: h.hostKey}));
else if (MP.role === "player" && p) ws.send(JSON.stringify({t: "resume", pin: p.pin, pid: p.pid, key: p.key}));
while (MP.queue.length) ws.send(MP.queue.shift());
};
ws.onmessage = e => { MP.lastMsg = Date.now(); let m; try { m = JSON.parse(e.data); } catch (x) { return; } onMsg(m); };
ws.onclose = () => {
if (MP.ws !== ws) return;
MP.ws = null;
if (MP.role) { connBanner("Verbindung wird wiederhergestellt …"); setTimeout(mpConnect, 1500); }
};
}
function mpSend(o) { const s = JSON.stringify(o); if (MP.ws && MP.ws.readyState === 1) MP.ws.send(s); else { MP.queue.push(s); mpConnect(); } }
function mpReconnect() { const w = MP.ws; MP.ws = null; try { if (w) w.close(); } catch (e) {} if (MP.role) { connBanner("Verbindung wird wiederhergestellt …"); mpConnect(); } }
setInterval(() => { if (!MP.ws || MP.ws.readyState !== 1) return; if (Date.now() - MP.lastMsg > 60000) { mpReconnect(); return; } MP.ws.send('{"t":"ping"}'); }, 20000);
window.addEventListener("online", () => { if (MP.role) mpReconnect(); });
window.addEventListener("offline", () => { if (MP.role) connBanner("Verbindung wird wiederhergestellt …"); });
document.addEventListener("visibilitychange", () => {
if (document.hidden || !MP.role) return;
wake();
if (!MP.ws || MP.ws.readyState > 1) mpConnect();
else if (MP.ws.readyState === 1) { MP.ws.send('{"t":"sync"}'); if (Date.now() - MP.lastMsg > 30000) setTimeout(() => { if (Date.now() - MP.lastMsg > 30000) mpReconnect(); }, 4000); }
});
function mpLeave() {
MP.role = null; MP.st = null; MP.lastKey = ""; MP.sel = null; MP.pending = null; MP.acked = null; clearInterval(MP.tick); clearTimeout(MP.ackTimer);
ss.del("wwm_host"); ss.del("wwm_player"); store.del("wwm_host_saved");
try { if (MP.wl) MP.wl.release(); } catch (e) {} MP.wl = null;
if (MP.ws) { const w = MP.ws; MP.ws = null; try { w.close(); } catch (e) {} }
connBanner("");
}
function roundKey(st) { return st.gid + ":" + st.idx + ":" + st.round; }
function onMsg(m) {
if (m.t === "hosted") { ss.set("wwm_host", {pin: m.pin, hostKey: m.hostKey}); store.set("wwm_host_saved", {pin: m.pin, hostKey: m.hostKey}); return; }
if (m.t === "joined") { MP.role = "player"; ss.set("wwm_player", {pin: m.pin, pid: m.pid, key: m.key}); store.set("wwm_name", m.name); return; }
if (m.t === "ack") return onAck(m);
if (m.t === "error") {
if (m.code === "gone" || m.code === "kicked") {
const wasPlayer = MP.role === "player", final = MP.st && MP.st.phase === "final";
mpLeave();
if (wasPlayer) { if (final) { toast(m.msg); return; } show("player"); sub("player", "pJoin"); fieldError("pin", m.msg); }
else { goHome(); toast(m.msg); }
return;
}
if (m.code === "rename") { toast(m.msg); return; }
if (m.code === "name") return fieldError("name", m.msg);
return fieldError("pin", m.msg);
}
if (m.t === "state") {
MP.st = m;
if (m.role === "host") renderHost(m); else renderPlayer(m);
}
}
function setDeadline(ms, limit) {
clearInterval(MP.tick);
if (ms === null || ms === undefined) return;
MP.deadline = performance.now() + ms; MP.limit = limit || 1;
MP.tick = setInterval(tickTimers, 250); tickTimers();
}
function tickTimers() {
const st = MP.st;
if (!st || st.phase !== "question" || st.remainingMs === null) { clearInterval(MP.tick); return; }
const left = Math.max(0, MP.deadline - performance.now());
if (st.role === "host") { const el = $("#hTimer"); el.textContent = Math.ceil(left / 1000); el.classList.toggle("low", left < 5000); }
else { $("#pTimer").style.width = (100 * left / MP.limit) + "%"; $("#pQInfo").dataset.time = Math.ceil(left / 1000); renderPHead(st); }
}
const DEFAULT_SETTINGS = {mode: "individual", scoring: "accuracy", timing: "none", seconds: 30, route: "b1", count: 10, topics: [], board: "each"};
function routeName(r) { return r.startsWith("only-") ? "Nur " + r.slice(5) : QUIZZES[r].name; }
function timeText(s) { return s.timing === "none" ? "Ohne Zeitlimit" : s.timing === "auto" ? "Zeit automatisch" : s.seconds + " s pro Frage"; }
function scoringText(s) { return s.mode === "collective" ? "1 Punkt pro richtiger Gruppenantwort" : s.scoring === "speed" ? "500–1.000 Punkte je nach Tempo" : "1.000 Punkte pro richtiger Antwort"; }
function summaryText(s, n) {
const parts = [(n || s.count) + " Fragen", routeName(s.route), timeText(s), scoringText(s)];
if (s.mode === "collective") parts.unshift("Gemeinsam abstimmen");
if (s.topics && s.topics.length) parts.splice(2, 0, s.topics.map(t => CATS[t]).join(", "));
return parts.join(" · ");
}
function rulesHtml(s) {
if (s.mode === "collective") return `<b>Gemeinsam abstimmen:</b> Ihr spielt als ein Team. Jede Person hat eine Stimme. Die Antwort mit den meisten Stimmen ist die Antwort der Gruppe.${s.timing === "none" ? " Es gibt kein Zeitlimit." : " Ihr habt " + (s.timing === "auto" ? "20–30" : s.seconds) + " Sekunden pro Frage."}`;
if (s.scoring === "speed") return `<b>Richtigkeit und Tempo:</b> Je schneller du richtig antwortest, desto mehr Punkte (500–1.000). <b>Ein Tipp sendet deine Antwort sofort.</b> Du hast ${s.timing === "auto" ? "20–30" : s.seconds} Sekunden pro Frage.`;
return `Für jede richtige Antwort bekommst du 1.000 Punkte. Es spielt keine Rolle, wie schnell du antwortest.${s.timing === "none" ? " Es gibt kein Zeitlimit." : " Du hast " + (s.timing === "auto" ? "20–30" : s.seconds) + " Sekunden pro Frage."} Wähle eine Antwort und tippe auf „Antwort abgeben“.`;
}
function openSetup(mode) {
MP.setupMode = mode;
const s = Object.assign({}, DEFAULT_SETTINGS, mode === "edit" && MP.st ? MP.st.settings : store.get("wwm_settings") || {});
$("#fRoute").innerHTML = [...Object.keys(QUIZZES).map(k => [k, QUIZZES[k].name]), ...LEVELS.map(l => ["only-" + l, "Nur " + l])].map(([v, t]) => `<label><input type="radio" name="route" value="${v}"><span>${esc(t)}</span></label>`).join("");
setRadio("mode", s.mode); setRadio("scoring", s.scoring); setRadio("time", s.timing === "fixed" ? String(s.seconds) : s.timing);
setRadio("route", s.route); setRadio("count", String(s.count)); setRadio("board", s.board);
$$('#fTopics input').forEach(i => i.checked = s.topics.includes(i.value));
$("#setupTitle").textContent = mode === "edit" ? "Einstellungen ändern" : "Spiel erstellen";
$("#setupGo").textContent = mode === "edit" ? "Übernehmen" : "Lobby öffnen";
$("#scoringNote").textContent = "";
show("setup"); syncSetup(); window.scrollTo(0, 0);
setTimeout(() => $("#setupGo").focus(), 30);
}
function setRadio(name, v) { const el = $(`#setup input[name="${name}"][value="${v}"]`); if (el) el.checked = true; }
function getRadio(name) { const el = $(`#setup input[name="${name}"]:checked`); return el ? el.value : null; }
function readSetup() {
const t = getRadio("time");
return {mode: getRadio("mode"), scoring: getRadio("scoring"), timing: t === "none" || t === "auto" ? t : "fixed", seconds: t === "none" || t === "auto" ? 30 : +t,
route: getRadio("route"), count: +getRadio("count"), topics: $$('#fTopics input:checked').map(i => i.value), board: getRadio("board")};
}
function syncSetup(changed) {
const s = readSetup();
if (changed === "time" && s.timing === "none" && s.scoring === "speed") { setRadio("scoring", "accuracy"); $("#scoringNote").textContent = "Ohne Zeitlimit zählt nur die Richtigkeit – das Tempo kann nicht gemessen werden."; }
if (changed === "scoring" && s.scoring === "speed" && s.timing === "none") { setRadio("time", "auto"); $("#scoringNote").textContent = "Für die Tempo-Wertung braucht es ein Zeitlimit – „Automatisch“ ist ausgewählt."; }
const s2 = readSetup(), coll = s2.mode === "collective";
$$('#fScoring input').forEach(i => i.disabled = coll);
$("#fsBoard").classList.toggle("hidden", coll);
$("#modeNote").textContent = coll ? "Alle stimmen ab, die Mehrheit entscheidet. Keine persönlichen Punkte, keine Rangliste, keine Joker." : "Jede Person spielt für sich. Optional mit Rangliste.";
if (coll) $("#scoringNote").textContent = "Beim gemeinsamen Abstimmen zählt nur, ob die Gruppenantwort richtig ist.";
else if (changed === "mode") $("#scoringNote").textContent = "";
const a = availability(QUESTIONS, levelSequence(QUIZZES, s2.route, s2.count), s2.topics);
const w = $("#availWarn");
if (!a.ok) {
w.innerHTML = `<b>Nur ${a.fit} passende Fragen verfügbar.</b> Kürze die Runde oder wähle mehr Themen bzw. ein anderes Niveau.`;
if (a.fit >= 5 && s2.count > 5) w.innerHTML += ` <button class="btn" type="button" id="fixCount">Auf ${a.fit >= 10 && s2.count > 10 ? 10 : 5} Fragen kürzen</button>`;
if (s2.topics.length) w.innerHTML += ` <button class="btn" type="button" id="fixTopics">Alle Themen</button>`;
w.classList.remove("hidden");
const fc = $("#fixCount"); if (fc) fc.onclick = () => { setRadio("count", a.fit >= 10 && s2.count > 10 ? "10" : "5"); syncSetup(); };
const ft = $("#fixTopics"); if (ft) ft.onclick = () => { $$('#fTopics input').forEach(i => i.checked = false); syncSetup(); };
} else w.classList.add("hidden");
$("#setupGo").disabled = !a.ok;
$("#setupSummary").textContent = summaryText(s2);
}
$("#setup").addEventListener("change", e => { const n = e.target.name; syncSetup(n === "time" ? "time" : n === "scoring" ? "scoring" : n === "mode" ? "mode" : n); });
$("#setupBack").onclick = () => { if (MP.setupMode === "edit") { show("host"); renderHost(MP.st); } else show("home"); };
$("#setupGo").onclick = () => {
const s = readSetup();
store.set("wwm_settings", s);
if (MP.setupMode === "edit") { mpSend({t: "settings", settings: s}); show("host"); if (MP.st) renderHost(MP.st); return; }
mpLeave(); MP.role = "host"; MP.setupMode = "create"; $("#setupGo").disabled = true; mpSend({t: "host", settings: s});
};
function hostPrimaryBusy(btn) { if (!btn) return; btn.disabled = true; MP.busyKey = MP.lastKey; }
function renderHost(st) {
if (visible("setup") && MP.setupMode === "edit") return; // keep the settings screen open while editing
show("host"); wake();
const key = st.gid + ":" + st.phase + ":" + st.idx + ":" + (st.round || 1);
const first = MP.lastKey !== key;
MP.lastKey = key;
updateJoinChips(st);
noteJoiners(st);
if (st.phase === "lobby") renderLobby(st, first);
else if (["question", "reveal", "decide", "empty"].includes(st.phase)) renderHostQuestion(st, first);
else if (st.phase === "board") {
sub("host", "hBoard");
$("#hBoardTitle").textContent = `Rangliste nach Frage ${st.idx + 1} von ${st.total}`;
renderBoard($("#hBoardList"), st.board.slice(0, 8), true);
$("#hNext").disabled = false;
if (first) announce("Rangliste");
} else if (st.phase === "final") renderHostFinal(st, first);
}
function renderLobby(st, first) {
sub("host", "hLobby");
$("#hPin").textContent = st.pin.slice(0, 3) + " " + st.pin.slice(3);
$("#hUrl").textContent = location.host;
const src = qrSrc(location.origin + "/?pin=" + st.pin);
if ($("#hQr").getAttribute("src") !== src) $("#hQr").setAttribute("src", src);
$("#hSummary").textContent = (st.repeat ? "Wiederholung schwieriger Fragen · " : "") + summaryText(st.settings, st.total);
const av = $("#hAvail");
av.textContent = st.avail && !st.avail.ok ? `Nur ${st.avail.fit} passende Fragen verfügbar – bitte Einstellungen ändern.` : "";
av.classList.toggle("hidden", !(st.avail && !st.avail.ok));
const on = st.players.filter(p => p.online).length, off = st.players.length - on;
$("#hCount").textContent = st.players.length ? `${on} verbunden${off ? " · " + off + " abwesend" : ""}` : "Noch niemand da – scannt den QR-Code!";
$("#hPlayers").innerHTML = st.players.map((p, i) => `<button class="chip${p.online ? "" : " off"}" data-k="${i}" aria-label="${esc(p.name)} entfernen">${esc(p.name)}</button>`).join("");
$("#hKickHint").classList.toggle("hidden", !st.players.length);
$$("#hPlayers .chip").forEach(c => c.onclick = async () => {
const name = MP.st.players[+c.dataset.k].name;
if (await confirmDialog("Person entfernen?", `„${name}“ wird aus der Lobby entfernt.`, "Entfernen", true)) mpSend({t: "kick", name});
});
const can = on > 0 && st.total > 0;
$("#hStart").disabled = !can;
$("#hStart").textContent = can ? `Spiel starten (${on})` : "Spiel starten";
if (first) announce("Lobby geöffnet. PIN " + st.pin.split("").join(" "));
}
function answerTile(q, i) { return `<div class="hex ans" data-i="${i}"><span class="in"><span class="l">${LETTERS[i]}:</span><span class="tx">${esc(q.answers[i])}</span></span></div>`; }
const joinUrl = pin => location.origin + "/?pin=" + pin;
const pinText = pin => pin.slice(0, 3) + " " + pin.slice(3);
function updateJoinChips(st) {
if (MP.chipPin === st.pin) return;
MP.chipPin = st.pin;
$$("[data-join]").forEach(b => { b.querySelector("img").src = qrSrc(joinUrl(st.pin)); b.querySelector("[data-joinpin]").textContent = pinText(st.pin); b.setAttribute("data-ready", ""); });
}
function joinRuleText(st) {
if (st.phase === "final") return "Wer jetzt beitritt, spielt ab der nächsten Runde mit.";
if (st.settings.mode === "collective") return "Neue Spieler stimmen ab der nächsten Frage mit ab.";
return st.phase === "question" ? "Neue Spieler können die aktuelle Frage noch beantworten. Sie starten mit 0 Punkten." : "Neue Spieler steigen mit der nächsten Frage ein. Sie starten mit 0 Punkten.";
}
function openJoinOverlay() {
const st = MP.st; if (!st || !st.pin) return;
openModal(`<div class="join-big"><h2 id="dlgTitle">Jetzt mitspielen</h2><div>Öffnet <b>${esc(location.host)}</b> und gebt die PIN ein:</div><div class="pin num">${pinText(st.pin)}</div><div class="qr"><img src="${qrSrc(joinUrl(st.pin))}" alt="QR-Code zum Beitreten"></div><div class="muted" id="joinRule">${esc(joinRuleText(st))}</div><div class="actions"><button class="btn primary" id="joinOk" data-autofocus>Zurück zum Spiel</button></div></div>`);
$("#joinOk").onclick = closeModal;
}
function noteJoiners(st) {
const names = st.players.map(p => p.name);
if (MP.knownPin !== st.pin || !MP.known) { MP.knownPin = st.pin; MP.known = new Set(names); return; }
const fresh = names.filter(n => !MP.known.has(n));
names.forEach(n => MP.known.add(n));
if (!fresh.length || st.phase === "lobby") return;
const t = fresh.length === 1 ? `${fresh[0]} ist eingestiegen` : `${fresh.length} Personen sind eingestiegen`;
toast(t); announce(t);
const rule = $("#joinRule"); if (rule) rule.textContent = joinRuleText(st);
}
function renderHostQuestion(st, first) {
sub("host", "hQuestion");
const q = st.question, coll = st.settings.mode === "collective";
$("#hQInfo").textContent = `Frage ${st.idx + 1} von ${st.total} · ${q.level} · ${q.category}` + (coll && st.phase !== "reveal" && st.played ? ` · Gemeinsam richtig: ${st.groupScore} von ${st.played}` : "");
$("#hInstr").textContent = q.instruction; $("#hInstr").classList.toggle("hidden", !q.instruction);
$("#hQText").textContent = q.q;
const tiles = $("#hAnswers");
if (first || !tiles.children.length) tiles.innerHTML = [0, 1, 2, 3].map(i => answerTile(q, i)).join("");
const els = [...tiles.children];
const allowed = st.allowed || [0, 1, 2, 3];
els.forEach((el, i) => { el.className = "hex ans" + (allowed.includes(i) ? "" : " dim"); el.querySelector(".mk")?.remove(); });
const banner = $("#hBanner"); banner.classList.add("hidden");
$("#hBars").classList.add("hidden"); $("#hResult").classList.add("hidden"); $("#hFeedback").classList.add("hidden");
const acts = $("#hActs"); acts.innerHTML = "";
const timerWrap = $("#hTimerWrap");
const awayTxt = st.away ? ` · ${st.away} getrennt` : "";
if (st.phase === "question") {
$("#hQCount").textContent = `${st.answered} von ${st.participants} ${coll ? "Stimmen" : "Antworten"}${awayTxt}`;
if (st.runoff) { banner.textContent = `Gleichstand – Stichwahl zwischen ${st.runoff.leaders.map(i => LETTERS[i]).join(" und ")}`; banner.classList.remove("hidden"); }
timerWrap.classList.toggle("hidden", st.remainingMs === null);
setDeadline(st.remainingMs, st.limitMs);
const b = document.createElement("button"); b.className = "btn big primary"; b.dataset.primary = ""; b.textContent = coll ? "Abstimmung schließen" : "Jetzt auflösen";
b.onclick = async () => {
const cur = MP.st, missing = cur.participants - cur.answered;
if (missing > 0 && !(await confirmDialog(coll ? "Abstimmung schließen?" : "Jetzt auflösen?", `Es fehlen noch ${missing} ${coll ? (missing === 1 ? "Stimme" : "Stimmen") : (missing === 1 ? "Antwort" : "Antworten")}. ${coll ? "Wer nicht abgestimmt hat, zählt nicht mit." : "Fehlende Antworten bekommen 0 Punkte."}`, coll ? "Schließen" : "Auflösen"))) return;
if (MP.st.phase !== "question" || roundKey(MP.st) !== roundKey(cur)) return;
hostPrimaryBusy(b); mpSend({t: "reveal", gid: cur.gid, idx: cur.idx, round: cur.round});
};
acts.appendChild(b);
if (st.canExtend) { const e = document.createElement("button"); e.className = "btn"; e.innerHTML = icon("plus") + "15 Sekunden"; e.onclick = () => mpSend({t: "extend", gid: st.gid, idx: st.idx, round: st.round}); acts.appendChild(e); }
if (first) announce(`Frage ${st.idx + 1}: ${q.q}`);
return;
}
clearInterval(MP.tick);
timerWrap.classList.add("hidden");
if (st.phase === "decide" || st.phase === "empty") {
$("#hQCount").textContent = st.tally ? `${st.tally.total} von ${st.participants} Stimmen` : "";
const empty = st.phase === "empty";
banner.innerHTML = empty ? "Keine Stimmen abgegeben." : (st.leaders.length ? `Wieder Gleichstand zwischen ${st.leaders.map(i => LETTERS[i]).join(" und ")}. Besprecht euch – dann legt die Gruppenantwort fest.` : "Auch in der Stichwahl keine Stimmen. Wählt aus den Favoriten der ersten Runde oder überspringt die Frage.");
banner.classList.remove("hidden");
if (!empty) st.leaders.forEach(i => { const b = document.createElement("button"); b.className = "btn big primary"; b.textContent = `Gruppenantwort festlegen: ${LETTERS[i]}`; b.onclick = () => { hostPrimaryBusy(b); mpSend({t: "decide", gid: st.gid, idx: st.idx, choice: i}); }; acts.appendChild(b); });
if (empty) { const r = document.createElement("button"); r.className = "btn big primary"; r.dataset.primary = ""; r.textContent = "Erneut abstimmen"; r.onclick = () => { hostPrimaryBusy(r); mpSend({t: "revote", gid: st.gid, idx: st.idx}); }; acts.appendChild(r); }
const s = document.createElement("button"); s.className = "btn"; s.textContent = "Frage überspringen"; s.onclick = () => mpSend({t: "skip", gid: st.gid, idx: st.idx}); acts.appendChild(s);
if (first) announce(banner.textContent);
return;
}
const total = st.counts.reduce((x, y) => x + y, 0);
els.forEach((el, i) => { el.className = "hex ans" + (i === st.correct ? " right" + (first ? " flash" : "") : " dim"); });
mark(els[st.correct], "ok", "richtig");
if (coll && st.group.choice !== null && st.group.choice !== st.correct) { els[st.group.choice].className = "hex ans wrong"; mark(els[st.group.choice], "bad", "eure Antwort"); }
else if (coll && st.group.choice === st.correct) mark(els[st.correct], "ok", "eure Antwort · richtig");
$("#hBars").innerHTML = [0, 1, 2, 3].map(i => { const c = st.counts[i], pct = total ? Math.round(100 * c / total) : 0, cls = i === st.correct ? "right" : coll && i === st.group.choice ? "group" : ""; return `<div class="bar ${cls}"><span>${LETTERS[i]}</span><div class="track"><div class="fill" style="width:${total ? pct : 0}%"></div></div><span class="v num">${c}${total ? " · " + pct + " %" : ""}</span></div>`; }).join("") + `<p class="note num" style="text-align:center">${st.skipped ? st.skipped + " ohne " + (coll ? "Stimme" : "Antwort") : "Alle haben " + (coll ? "abgestimmt" : "geantwortet")}${coll && st.group.round === 2 ? " · Stichwahl" : ""}</p>`;
$("#hBars").classList.remove("hidden");
const q2 = st.question;
if (coll) {
const g = st.group;
$("#hResult").innerHTML = g.choice === null ? `<span>Frage übersprungen · 0 Punkte</span>` : `<span>Eure Antwort: ${LETTERS[g.choice]} · ${esc(q2.answers[g.choice])} · ${st.counts[g.choice]} Stimmen${g.by === "host" ? " (vom Host festgelegt)" : ""}</span>` + (g.correct ? "" : `<span>Richtig ist: ${LETTERS[st.correct]} · ${esc(q2.answers[st.correct])} · ${st.counts[st.correct]} Stimmen</span>`);
$("#hQCount").textContent = `Gemeinsam richtig: ${st.groupScore} von ${st.played}`;
} else {
$("#hQCount").textContent = `${st.correctN} von ${st.participants} richtig`;
}
$("#hResult").classList.toggle("hidden", !coll);
$("#hFeedback").innerHTML = `<div class="ft ok">Richtig ist ${LETTERS[st.correct]}: ${esc(q2.answers[st.correct])}</div>${st.completed ? `<div>${rich(st.completed)}</div>` : ""}<div>${esc(st.expl)}</div>${st.example ? `<div class="ex">Beispiel: ${esc(st.example)}</div>` : ""}`;
$("#hFeedback").classList.remove("hidden");
if (first) sfx.correct();
const go = document.createElement("button"); go.className = "btn big primary"; go.dataset.primary = "";
go.textContent = st.last ? "Endergebnis →" : st.nextIsBoard ? "Rangliste →" : "Nächste Frage →";
go.onclick = () => { hostPrimaryBusy(go); mpSend({t: "next", from: "reveal", idx: st.idx}); };
acts.appendChild(go);
if (first) announce(`Auflösung: ${LETTERS[st.correct]}, ${q2.answers[st.correct]}`);
}
function renderBoard(el, list, gain) {
el.innerHTML = list.map(p => `<div class="brow"><span class="pl num">${p.place}.</span><span class="nm">${esc(p.name)}</span><span class="gn num">${gain && p.gained ? "+" + num(p.gained) : ""}</span><span class="num">${num(p.score)}</span></div>`).join("");
}
function renderHostFinal(st, first) {
sub("host", "hFinal");
const top = $("#hFinalTop"), coll = st.settings.mode === "collective";
if (coll) top.innerHTML = `<div class="big-score num">${st.groupScore} von ${st.played} richtig</div><p class="p-info">${st.skippedQuestions ? st.skippedQuestions + " Frage(n) übersprungen" : "Gemeinsam gespielt – stark!"}</p>`;
else if (st.settings.board === "off") {
const sum = st.board.reduce((a, p) => a + p.correct, 0), n = st.board.length || 1;
top.innerHTML = `<div class="big-score num">Ø ${(sum / n).toLocaleString("de-DE", {maximumFractionDigits: 1})} von ${st.played} richtig</div><p class="p-info">Die Rangliste ist ausgeschaltet.</p>`;
} else {
const byPlace = {};
st.board.forEach(p => { if (p.place <= 3) (byPlace[p.place] = byPlace[p.place] || []).push(p); });
const order = [2, 1, 3].filter(pl => byPlace[pl]);
const many = Object.values(byPlace).some(a => a.length > 3);
top.innerHTML = many ? `<div class="board">${st.board.filter(p => p.place <= 3).map(p => `<div class="brow"><span class="pl num">${p.place}.</span><span class="nm">${esc(p.name)}</span><span></span><span class="num">${num(p.score)}</span></div>`).join("")}</div>`
: `<div class="podium">${order.map(pl => `<div class="pod p${pl}"><div class="names">${byPlace[pl].map(p => esc(p.name)).join(", ")}</div><div class="sc num">${num(byPlace[pl][0].score)} Punkte</div><div class="blk num">${pl}</div></div>`).join("")}</div>`;
const rest = st.board.filter(p => p.place > 3).slice(0, 5);
if (rest.length) { const d = document.createElement("div"); d.className = "board"; d.style.marginTop = ".8rem"; renderBoard(d, rest, false); top.appendChild(d); }
}
$("#hCats").innerHTML = st.categories.map(c => { const pct = c.total ? Math.round(100 * c.right / c.total) : 0; return `<div class="bar right"><span style="width:auto">${esc(c.category)}</span><div class="track"><div class="fill" style="width:${pct}%"></div></div><span class="v num">${pct} %</span></div>`; }).join("").replace(/grid-template-columns/g, "") || "<p class='muted'>–</p>";
$$("#hCats .bar").forEach(b => b.style.gridTemplateColumns = "9rem 1fr 4rem");
$("#hHard").innerHTML = st.hardest.map(h => `<li><b>${esc(h.q)}</b><br><span class="muted">Richtig: ${esc(h.answer)} · ${Math.round(100 * (h.share || 0))} % ${coll ? "Stimmen in Runde 1" : "richtig"}${coll && h.choice && !h.correct ? " · eure Antwort: " + esc(h.choice) : ""}</span></li>`).join("") || "<li class='muted'>–</li>";
$("#hRepeat").classList.toggle("hidden", !st.hardCount);
$("#hRepeat").textContent = `Schwierige Fragen wiederholen (${st.hardCount})`;
["hAgain", "hChange", "hRepeat"].forEach(id => $("#" + id).disabled = false);
if (first) { sfx.win(); confetti(); announce("Endergebnis"); }
}
$("#hStart").onclick = () => { hostPrimaryBusy($("#hStart")); mpSend({t: "start"}); };
$("#hNext").onclick = () => { const st = MP.st; if (st) { hostPrimaryBusy($("#hNext")); mpSend({t: "next", from: "board", idx: st.idx}); } };
async function endGame() { if (await confirmDialog("Spiel beenden?", "Die Runde wird beendet und das Endergebnis angezeigt. Der Raum bleibt offen.", "Spiel beenden")) mpSend({t: "end"}); }
$("#hEnd1").onclick = endGame; $("#hEnd2").onclick = endGame;
async function closeRoom() { if (await confirmDialog("Raum schließen?", "Alle Handys werden informiert und die Ergebnisse gelöscht.", "Raum schließen", true)) { mpSend({t: "close"}); setTimeout(() => { mpLeave(); goHome(); }, 150); } }
$("#hClose1").onclick = closeRoom; $("#hClose2").onclick = closeRoom;
$("#hAgain").onclick = () => { hostPrimaryBusy($("#hAgain")); mpSend({t: "again"}); };
$("#hChange").onclick = () => { mpSend({t: "again"}); MP.openSetupAfter = true; };
$("#hRepeat").onclick = () => { hostPrimaryBusy($("#hRepeat")); mpSend({t: "repeat"}); };
$("#hSettings").onclick = () => openSetup("edit");
$("#hPreview").onclick = () => showPreview();
function showPreview() {
const st = MP.st; if (!st || st.phase !== "lobby") return;
openModal(`<h2 id="dlgTitle">Fragen dieser Runde</h2><p class="muted">Genau diese Fragen werden gestartet. Die Antworten erscheinen in neuer Reihenfolge.</p><ol class="hard">${(st.preview || []).map(p => `<li><b>${esc(p.q)}</b><br><span class="muted">${p.level} · ${esc(p.category)} · Lösung: ${esc(p.answer)}</span></li>`).join("")}</ol><div class="actions"><button class="btn" id="pvShuffle">${icon("refresh")}Neu mischen</button><button class="btn primary" id="pvOk">Schließen</button></div>`);
$("#pvOk").onclick = closeModal;
$("#pvShuffle").onclick = () => { MP.reopenPreview = true; mpSend({t: "reshuffle"}); };
}
async function copyText(t, msg) {
try { await navigator.clipboard.writeText(t); toast(msg); }
catch (e) { const ta = document.createElement("textarea"); ta.value = t; document.body.appendChild(ta); ta.select(); try { document.execCommand("copy"); toast(msg); } catch (x) { toast(t); } ta.remove(); }
}
$("#copyLink").onclick = () => { if (MP.st) copyText(location.origin + "/?pin=" + MP.st.pin, "Link kopiert"); };
$("#hPin").onclick = () => { if (MP.st) copyText(MP.st.pin, "PIN kopiert"); };
const _renderHost = renderHost;
renderHost = function (st) {
if (st.phase === "lobby" && MP.openSetupAfter) { MP.openSetupAfter = false; MP.st = st; _renderHost(st); openSetup("edit"); return; }
_renderHost(st);
if (st.phase === "lobby" && MP.reopenPreview) { MP.reopenPreview = false; closeModal(); showPreview(); }
};
function fieldError(which, msg) {
const map = {pin: ["#pPin", "#pPinErr"], name: ["#pName", "#pNameErr"]};
["pin", "name"].forEach(k => { const [i, e] = map[k]; if (k === which) { $(e).textContent = msg; $(i).setAttribute("aria-invalid", "true"); } else if (which) { $(e).textContent = ""; $(i).removeAttribute("aria-invalid"); } });
if (which && visible("player")) { sub("player", "pJoin"); $(map[which][0]).focus(); }
}
function normPin(v) { return String(v || "").replace(/\D/g, ""); }
function renderPHead(st) {
const t = $("#pQInfo").dataset.time;
$("#pQInfo").textContent = `Frage ${st.idx + 1} / ${st.total}` + (st.remainingMs !== null && st.phase === "question" && t ? ` · ${t} s` : "");
}
const pBtns = [0, 1, 2, 3].map(i => {
const b = document.createElement("button"); b.className = "p-btn"; b.type = "button";
b.innerHTML = `<span class="l">${LETTERS[i]}</span><span class="tx"></span><span class="mk"></span>`;
b.onclick = () => choose(i);
$("#pAns").appendChild(b); return b;
});
function myAnswer(st) { return st.settings.mode === "collective" ? st.vote : st.answer; }
function choose(i) {
const st = MP.st; if (!st || st.phase !== "question" || myAnswer(st) !== null || MP.pending || !st.participant && st.settings.mode === "collective") return;
if (MP.acked === roundKey(st)) return;
MP.sel = i; MP.selKey = roundKey(st); sfx.select();
if (st.settings.mode === "individual" && st.settings.scoring === "speed") return submit();
paintPlayerQuestion(st);
}
function submit() {
const st = MP.st; if (!st || MP.sel === null || MP.selKey !== roundKey(st)) return;
MP.pending = {gid: st.gid, idx: st.idx, round: st.round, i: MP.sel, key: roundKey(st)};
mpSend({t: "answer", gid: st.gid, idx: st.idx, round: st.round, i: MP.sel});
clearTimeout(MP.ackTimer);
MP.ackTimer = setTimeout(() => { if (MP.pending) { $("#pResend").classList.remove("hidden"); $("#pStatus").textContent = "Keine Bestätigung erhalten."; } }, 6000);
paintPlayerQuestion(st);
}
function onAck(m) {
const p = MP.pending, st = MP.st;
const key = m.gid + ":" + m.idx + ":" + m.round;
if (!p || p.key !== key) return;
clearTimeout(MP.ackTimer); MP.pending = null; $("#pResend").classList.add("hidden");
if (m.ok) { MP.acked = key; MP.sel = m.i; if (st && roundKey(st) === key) { if (st.settings.mode === "collective") st.vote = m.i; else st.answer = m.i; } announce(st && st.settings.mode === "collective" ? "Stimme gezählt" : "Antwort gespeichert"); }
else if (m.reason === "late") { MP.sel = null; toast("Zu spät – die Zeit war schon um."); }
else if (m.reason === "next") { MP.sel = null; toast("Du steigst mit der nächsten Frage ein."); }
else MP.sel = null;
if (st && st.phase === "question") paintPlayerQuestion(st);
}
$("#pSubmit").onclick = submit;
$("#pResend").onclick = () => { const p = MP.pending, st = MP.st; if (!p || !st || roundKey(st) !== p.key) return; MP.pending = null; MP.sel = p.i; submit(); };
$("#pFifty").onclick = () => { const st = MP.st; if (st && st.phase === "question" && !st.fiftyUsed && st.answer === null) { sfx.joker(); mpSend({t: "fifty", gid: st.gid, idx: st.idx}); } };
function paintPlayerQuestion(st) {
const coll = st.settings.mode === "collective", speed = !coll && st.settings.scoring === "speed";
const key = roundKey(st), mine = myAnswer(st);
if (MP.selKey !== key) { MP.sel = null; MP.selKey = key; }
if (MP.pending && MP.pending.key !== key) { MP.pending = null; clearTimeout(MP.ackTimer); }
if (mine !== null) { MP.acked = key; MP.sel = mine; MP.pending = null; }
const done = mine !== null || MP.acked === key, sending = !!MP.pending, allowed = st.allowed || [0, 1, 2, 3];
const canPick = !done && !sending && (!coll || st.participant);
pBtns.forEach((b, i) => {
b.querySelector(".tx").textContent = st.question.answers[i];
const isSel = MP.sel === i;
b.className = "p-btn" + (isSel ? " sel" : "") + ((st.removed || []).includes(i) || !allowed.includes(i) ? " gone" : "");
b.querySelector(".mk").textContent = isSel ? (done ? "✓ gesendet" : sending ? "…" : "✓ gewählt") : "";
b.disabled = !canPick;
b.setAttribute("aria-pressed", isSel ? "true" : "false");
b.setAttribute("aria-label", `${LETTERS[i]}: ${st.question.answers[i]}${isSel ? ", ausgewählt" : ""}`);
});
const status = $("#pStatus"), btn = $("#pSubmit");
btn.textContent = coll ? "Abstimmen" : "Antwort abgeben";
btn.classList.toggle("hidden", speed || done || !canPick && !sending || sending);
btn.disabled = MP.sel === null;
if (coll && !st.participant) status.textContent = "Du steigst mit der nächsten Frage ein.";
else if (sending) status.textContent = "Wird gesendet …";
else if (done) status.textContent = (coll ? "Stimme gezählt ✓" : "Antwort gespeichert ✓") + (coll ? ` · ${st.answered} von ${st.participants} haben abgestimmt` : " · Warte auf die anderen …");
else if (coll) status.textContent = `${st.answered} von ${st.participants} haben abgestimmt`;
else status.textContent = speed ? "Tippe auf eine Antwort – sie wird sofort gesendet." : MP.sel === null ? "Wähle eine Antwort." : "Du kannst die Wahl noch ändern.";
const f = $("#pFifty");
f.classList.toggle("hidden", coll);
f.disabled = st.fiftyUsed || done || sending;
f.textContent = st.fiftyUsed ? "50:50-Joker verbraucht" : "50:50-Joker (1× pro Spiel)";
}
function renderPlayer(st) {
show("player"); wake();
const key = st.gid + ":" + st.phase + ":" + st.idx + ":" + (st.round || 1);
const first = MP.lastKey !== key; MP.lastKey = key;
const coll = st.settings.mode === "collective";
$("#pScore").textContent = coll ? `Team: ${st.groupScore}/${st.played}` : num(st.score) + " P";
if (st.phase === "lobby") {
sub("player", "pWait");
MP.acked = null; MP.sel = null; MP.pending = null;
$("#pWaitName").textContent = st.name;
$("#pRules").innerHTML = `<div style="font-weight:800;margin-bottom:.3rem">${esc(summaryText(st.settings, st.total))}</div>${rulesHtml(st.settings)}`;
$("#pWaitInfo").innerHTML = `<b>${st.count}</b> ${st.count === 1 ? "Person" : "Personen"} in der Lobby. Schau auf den Beamer – gleich geht es los …`;
if (first) announce("Du bist dabei. Warte auf den Start.");
} else if (st.phase === "question" || st.phase === "decide" || st.phase === "empty") {
sub("player", "pQuestion");
renderPHead(st);
$("#pProg").style.width = (100 * st.idx / Math.max(1, st.total)) + "%";
$("#pInstr").textContent = st.question.instruction; $("#pInstr").classList.toggle("hidden", !st.question.instruction);
$("#pQText").textContent = st.question.q;
const banner = $("#pBanner");
banner.classList.toggle("hidden", !(st.runoff || st.phase !== "question"));
if (st.phase === "decide") banner.textContent = "Gleichstand. Besprecht euch – der Host legt die Gruppenantwort fest.";
else if (st.phase === "empty") banner.textContent = "Keine Stimmen. Der Host entscheidet, wie es weitergeht.";
else if (st.runoff) banner.textContent = `Stichwahl zwischen ${st.runoff.leaders.map(i => LETTERS[i]).join(" und ")}`;
$("#pTimerWrap").classList.toggle("hidden", st.phase !== "question" || st.remainingMs === null);
if (st.phase === "question") {
setDeadline(st.remainingMs, st.limitMs);
if (MP.pending && MP.pending.key === roundKey(st) && myAnswer(st) === null && MP.ws && MP.ws.readyState === 1 && first) { const p = MP.pending; mpSend({t: "answer", gid: p.gid, idx: p.idx, round: p.round, i: p.i}); }
paintPlayerQuestion(st);
} else { clearInterval(MP.tick); pBtns.forEach(b => b.disabled = true); $("#pSubmit").classList.add("hidden"); $("#pFifty").classList.add("hidden"); $("#pStatus").textContent = ""; }
if (first && st.phase === "question") announce(`Frage ${st.idx + 1}${st.runoff ? ", Stichwahl" : ""}: ${st.question.q}`);
} else if (st.phase === "reveal") {
sub("player", "pReveal"); clearInterval(MP.tick);
MP.pending = null;
const q = st.question, r = $("#pResult");
$("#pRInfo").textContent = `Frage ${st.idx + 1} / ${st.total}`;
$("#pRScore").textContent = coll ? `Team: ${st.groupScore}/${st.played}` : num(st.score) + " P";
let info = "";
const fresh = st.from > st.idx; // joined after this question had closed
if (fresh) {
r.className = "p-big neutral"; r.innerHTML = "Willkommen im Spiel!<small>Du steigst mit der nächsten Frage ein.</small>";
info = coll ? `Gemeinsam bisher: <b>${st.groupScore} von ${st.played}</b> richtig` : "Du startest mit 0 Punkten.";
} else if (coll) {
const g = st.group, mine = st.vote;
if (g.choice === null) { r.className = "p-big neutral"; r.innerHTML = "Frage übersprungen<small>0 Punkte für die Gruppe</small>"; }
else if (g.correct) { r.className = "p-big ok"; r.innerHTML = `✔ Eure Antwort ist richtig<small>${LETTERS[g.choice]}: ${esc(q.answers[g.choice])}</small>`; }
else { r.className = "p-big bad"; r.innerHTML = `✘ Eure Antwort ist falsch<small>${LETTERS[g.choice]}: ${esc(q.answers[g.choice])}</small>`; }
info = mine === null || mine === undefined ? "Du hast nicht abgestimmt." : `Deine Stimme: <b>${LETTERS[mine]}: ${esc(q.answers[mine])}</b> ${mine === st.correct ? "✓ richtig" : "✗ falsch"}`;
if (mine === st.correct && g.choice !== null && !g.correct) info += "<br>Du lagst richtig – die Gruppe hat anders entschieden.";
} else {
const ok = st.answer === st.correct;
if (st.answer === null) { r.className = "p-big bad"; r.innerHTML = `${st.remainingMs === null && st.settings.timing === "none" ? "Keine Antwort" : "⏱ Keine Antwort"}<small>0 Punkte</small>`; }
else if (ok) { r.className = "p-big ok"; r.innerHTML = `✔ Richtig!<small>+${num(st.gained)} Punkte</small>`; }
else { r.className = "p-big bad"; r.innerHTML = "✘ Leider falsch<small>0 Punkte</small>"; }
info = (st.rank ? `Platz <b>${st.rank}</b> von ${st.count} · ` : "") + `${num(st.score)} Punkte`;
}
$("#pRevealInfo").innerHTML = info;
$("#pRQ").textContent = q.q;
const mine = coll ? st.vote : st.answer;
$("#pRAns").innerHTML = [0, 1, 2, 3].filter(i => i === st.correct || i === mine || (coll && i === st.group.choice)).map(i => `<div class="p-btn ${i === st.correct ? "right" : "wrong"}"><span class="l">${LETTERS[i]}</span><span class="tx">${esc(q.answers[i])}</span><span class="mk">${[i === st.correct ? "✓ richtig" : "✗", i === mine ? (coll ? "deine Stimme" : "deine Antwort") : "", coll && i === st.group.choice ? "Gruppe" : ""].filter(Boolean).join(" · ")}</span></div>`).join("");
$("#pExpl").innerHTML = `${st.completed ? `<div>${rich(st.completed)}</div>` : ""}<div>${esc(st.expl)}</div>${st.example ? `<div class="ex">Beispiel: ${esc(st.example)}</div>` : ""}`;
if (first && !fresh) { const good = coll ? st.group.correct : st.answer === st.correct; good ? sfx.correct() : sfx.wrong(); }
if (first) announce(r.textContent);
} else if (st.phase === "board") {
sub("player", "pBoard");
$("#pRank").innerHTML = st.from > st.idx ? `Willkommen, ${esc(st.name)}!<small>Du steigst mit der nächsten Frage ein.</small>`
: st.rank ? `Platz ${st.rank}<small>von ${st.count} · ${num(st.score)} Punkte</small>` : `${num(st.score)} Punkte`;
} else if (st.phase === "final") {
sub("player", "pFinal");
const since = st.from > 0 && st.from < st.total ? ` · eingestiegen bei Frage ${st.from + 1}` : "";
if (st.from >= st.total && st.total > 0) {
$("#pFinalRank").innerHTML = `Du bist dabei!<small>Diese Runde ist schon vorbei.</small>`;
$("#pFinalInfo").innerHTML = "Warte auf die nächste Runde – schau auf den Beamer.";
$("#pReviewBtn").classList.add("hidden");
if (first) announce("Du bist dabei. Warte auf die nächste Runde.");
return;
}
if (coll) {
$("#pFinalRank").innerHTML = `Gemeinsam: ${st.groupScore} von ${st.played}<small>richtig beantwortet</small>`;
$("#pFinalInfo").innerHTML = `Deine Stimmen: <b>${st.myRight} von ${st.myVotes}</b> richtig${since}.`;
} else {
const medal = st.rank ? (["🥇", "🥈", "🥉"][st.rank - 1] || "🏁") + " Platz " + st.rank : "Geschafft!";
$("#pFinalRank").innerHTML = `${medal}<small>${st.rank ? "von " + st.count : ""}</small>`;
$("#pFinalInfo").innerHTML = `<b>${st.correctCount} von ${Math.max(0, st.played - st.from)}</b> richtig · ${st.skips} ohne Antwort · <b>${num(st.score)}</b> Punkte${since}`;
}
$("#pReviewBtn").classList.toggle("hidden", !st.review.length);
$("#pReviewBtn").textContent = `Fehler ansehen (${st.review.length})`;
if (first) { if (st.rank === 1) { sfx.win(); confetti(); } announce("Spiel beendet"); }
}
}
$("#pReviewBtn").onclick = () => {
const st = MP.st; if (!st) return;
openModal(`<h2 id="dlgTitle">Deine Fehler in dieser Runde</h2><ul class="review">${st.review.map(r => `<li><div class="rq">${esc(r.q)}</div><div>${r.yours === null || r.yours === undefined ? "Keine Antwort" : "Deine Antwort: " + esc(r.answers[r.yours])}${r.group !== undefined && r.group !== null ? " · Gruppe: " + esc(r.answers[r.group]) : ""}</div><div>Richtig: <b>${esc(r.answers[r.correct])}</b></div>${r.completed ? `<div>${rich(r.completed)}</div>` : ""}<div class="muted">${esc(r.expl)}</div></li>`).join("")}</ul><div class="actions"><button class="btn primary" id="rvOk">Schließen</button></div>`);
$("#rvOk").onclick = closeModal;
};
$("#pRename").onclick = () => {
const st = MP.st; if (!st) return;
openModal(`<h2 id="dlgTitle">Name ändern</h2><label class="field">Neuer Name<input id="newName" maxlength="16" value="${esc(st.name)}" data-autofocus></label><div class="actions"><button class="btn ghost" id="rnNo">Abbrechen</button><button class="btn primary" id="rnOk">Speichern</button></div>`);
const go = () => { const n = $("#newName").value.trim(); if (!n) return; mpSend({t: "rename", name: n}); closeModal(); };
$("#rnOk").onclick = go; $("#rnNo").onclick = closeModal;
$("#newName").addEventListener("keydown", e => { if (e.key === "Enter") go(); });
};
$("#joinForm").onsubmit = e => {
e.preventDefault();
const pin = normPin($("#pPin").value), name = $("#pName").value.trim();
fieldError(null);
if (pin.length !== 6) return fieldError("pin", "Die PIN hat 6 Ziffern.");
if (!name) return fieldError("name", "Bitte gib einen Namen ein.");
["#pPinErr", "#pNameErr"].forEach(s => $(s).textContent = ""); ["#pPin", "#pName"].forEach(s => $(s).removeAttribute("aria-invalid"));
store.set("wwm_name", name);
mpSend({t: "join", pin, name});
};
$("#pPin").addEventListener("input", () => { $("#pPinErr").textContent = ""; $("#pPin").removeAttribute("aria-invalid"); });
$("#pName").addEventListener("input", () => { $("#pNameErr").textContent = ""; $("#pName").removeAttribute("aria-invalid"); });
$("#pBack").onclick = () => { mpLeave(); goHome(); };
$("#pDone").onclick = () => { mpLeave(); goHome(); };
// ===== Home =====
function openJoin(pin) {
show("player"); sub("player", "pJoin");
["#pPinErr", "#pNameErr"].forEach(s => $(s).textContent = "");
$("#pName").value = store.get("wwm_name") || "";
if (pin) $("#pPin").value = pin;
setTimeout(() => (pin ? $("#pName") : $("#pPin")).focus(), 30);
}
function refreshHostResume() {
const saved = store.get("wwm_host_saved"), b = $("#hostResume");
if (saved && ONLINE && !ss.get("wwm_host")) { b.textContent = `Laufendes Spiel fortsetzen (PIN ${saved.pin})`; b.classList.remove("hidden"); }
else b.classList.add("hidden");
}
$("#hostResume").onclick = () => { const saved = store.get("wwm_host_saved"); if (!saved) return; $("#hostResume").classList.add("hidden"); ss.set("wwm_host", saved); MP.role = "host"; mpConnect(); };
$("#goJoin").onclick = () => openJoin("");
$("#goCreate").onclick = () => openSetup("create");
$("#goSolo").onclick = soloSetup;
$("#buildId").textContent = BUILD;
soloAnswers().forEach(el => el.addEventListener("click", () => { const i = +el.dataset.i; if (S && S.selected === i && !S.busy) lockIn(); else selectAnswer(i); }));
$("#ll5050").onclick = fifty; $("#llPhone").onclick = phone; $("#llAudience").onclick = audience; $("#quitBtn").onclick = quit;
function toggleMenu(open) { const m = $("#soloMenu"); const o = open === undefined ? m.classList.contains("hidden") : open; m.classList.toggle("hidden", !o); $("#soloMenuBtn").setAttribute("aria-expanded", o ? "true" : "false"); if (o) m.querySelector("button").focus(); }
$("#soloMenuBtn").onclick = e => { e.stopPropagation(); toggleMenu(); };
document.addEventListener("click", e => { if (!e.target.closest(".menu-wrap")) toggleMenu(false); });
$("#soloMenu").addEventListener("keydown", e => { if (e.key === "Escape") { toggleMenu(false); $("#soloMenuBtn").focus(); } });
$("#muteBtn").onclick = () => setMute(!muted);
$("#quickBtn").onclick = () => { store.set("wwm_quick", !quick()); updateQuickBtn(); };
$("#homeBtn").onclick = async () => { toggleMenu(false); if (!S || S.over || await confirmDialog("Zum Menü?", "Das laufende Spiel wird beendet.", "Ja, beenden")) goHome(); };
$("#prizeBtn").onclick = () => { if (window.innerWidth <= 900) $("#ladder").classList.toggle("open"); };
$("#ladder").onclick = () => { if (window.innerWidth <= 900) $("#ladder").classList.remove("open"); };
// ===== Keyboard =====
document.addEventListener("keydown", e => {
if (e.defaultPrevented || e.repeat || e.altKey || e.ctrlKey || e.metaKey) return;
const tag = (e.target.tagName || "").toUpperCase();
if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
if (modalOpen()) return;
const onControl = tag === "BUTTON" || tag === "A" || tag === "SUMMARY" || tag === "LABEL";
if (e.key === "f" || e.key === "F") { toggleFullscreen(); return; }
if (e.key === "+" || e.key === "=") { setScale(scale + 0.1); return; }
if (e.key === "-" || e.key === "_") { setScale(scale - 0.1); return; }
if (visible("host")) {
if ((e.key === "j" || e.key === "J") && MP.st && MP.st.phase !== "lobby") { e.preventDefault(); openJoinOverlay(); return; }
if (e.key === "Enter" && !onControl) { const b = $$("#host [data-view]:not(.hidden) [data-primary]").find(x => !x.disabled && x.offsetParent); if (b) { e.preventDefault(); b.click(); } }
return;
}
if (visible("game") && S) {
const k = e.key.toLowerCase();
if (k.length === 1 && "abcd".includes(k)) { selectAnswer("abcd".indexOf(k)); return; }
if (e.key === "Enter" && !onControl) { e.preventDefault(); if (S.selected !== null && !S.busy) lockIn(); else { const b = $("#actions [data-primary]"); if (b) b.click(); } return; }
if (e.key === "Escape") unselect();
}
});
// ===== Start-up =====
(function init() {
if (!ONLINE) { $$(".mpOnly").forEach(el => el.classList.add("hidden")); $("#goSolo").classList.add("primary"); }
else {
$("#siteQr").setAttribute("src", qrSrc(location.origin + "/"));
$("#siteUrl").textContent = location.host;
}
if (restoreSolo()) return;
if (!ONLINE) return;
refreshHostResume();
const pin = normPin(new URLSearchParams(location.search).get("pin")).slice(0, 6);
if (ss.get("wwm_host")) { MP.role = "host"; mpConnect(); }
else if (ss.get("wwm_player")) { MP.role = "player"; mpConnect(); }
else if (pin) openJoin(pin);
})();
</script>
</body>
</html>*/
