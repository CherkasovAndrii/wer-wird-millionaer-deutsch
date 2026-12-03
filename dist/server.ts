import QRCode from "qrcode";
const src = await Bun.file(import.meta.path).text();
const a = src.indexOf("<!DOCTYPE", src.lastIndexOf("/*")), b = src.lastIndexOf("</html>");
const HTML = a >= 0 && b > a ? src.slice(a, b + 7) : "<h1>Fehler: Seite nicht gefunden</h1>";
const q0 = HTML.indexOf("const CATS"), q1 = HTML.indexOf("</script>", q0);
const { POOL, QUIZZES, CATS } = new Function(HTML.slice(q0, q1) + "\nreturn { POOL, QUIZZES, CATS };")();
type Q = { level: string; cat: string; q: string; answers: string[]; correct: number; expl: string };
type Player = { id: string; key: string; name: string; score: number; ws: any; online: boolean; answer: number | null; answerMs: number; gained: number; fiftyUsed: boolean; removed: number[]; joined: number };
type Room = { pin: string; hostKey: string; host: any; quiz: string; qs: Q[]; phase: string; idx: number; players: Map<string, Player>; qStart: number; limitMs: number; timer: any; last: number; time: number };
const BADCH = new RegExp("[" + [[0, 31], [127, 159], [8203, 8207], [8232, 8238], [8288, 8303], [65279, 65279]].map(([x, y]) => String.fromCharCode(x) + "-" + String.fromCharCode(y)).join("") + "]", "g");
const rooms = new Map<string, Room>();
const LIMIT: Record<string, number> = { A1: 20000, A2: 20000, B1: 25000, B2: 30000, C1: 30000 };
function rid(): string { return [...crypto.getRandomValues(new Uint8Array(12))].map(x => x.toString(16).padStart(2, "0")).join(""); }
function shuffle<T>(arr: T[]): T[] { const x = arr.slice(); for (let i = x.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [x[i], x[j]] = [x[j], x[i]]; } return x; }
function send(ws: any, obj: any) { try { if (ws) ws.send(JSON.stringify(obj)); } catch {} }
function buildQuestions(quiz: string, count: number): Q[] {
let seq: string[] = QUIZZES[quiz].seq;
if (count === 10) seq = [0, 2, 4, 5, 7, 8, 10, 11, 13, 14].map(i => seq[i]);
const used = new Set<any>(), out: Q[] = [];
for (const lv of seq) {
let pool = POOL.filter((p: any) => p[0] === lv && !used.has(p));
const last = out.length ? out[out.length - 1].cat : null;
const varied = pool.filter((p: any) => p[1] !== last);
if (varied.length) pool = varied;
const item = pool[Math.floor(Math.random() * pool.length)];
used.add(item);
const order = shuffle([0, 1, 2, 3]);
out.push({ level: item[0], cat: item[1], q: item[2], answers: order.map(i => item[3][i]), correct: order.indexOf(0), expl: item[4] });
}
return out;
}
function ranking(r: Room): Player[] { return [...r.players.values()].sort((x, y) => y.score - x.score || x.joined - y.joined); }
function hostView(r: Room) {
const ps = [...r.players.values()];
const v: any = { t: "state", role: "host", phase: r.phase, pin: r.pin, quizName: QUIZZES[r.quiz].name + " (" + QUIZZES[r.quiz].range + ")", time: r.time, idx: r.idx, total: r.qs.length,
players: ps.map(p => ({ name: p.name, online: p.online })) };
if (r.phase === "question" || r.phase === "reveal") {
const q = r.qs[r.idx];
v.question = { q: q.q, answers: q.answers, level: q.level, cat: CATS[q.cat] };
v.answered = ps.filter(p => p.answer !== null).length;
v.online = ps.filter(p => p.online).length;
if (r.phase === "question") { v.remainingMs = Math.max(0, r.qStart + r.limitMs - Date.now()); v.limitMs = r.limitMs; }
else { v.correct = q.correct; v.expl = q.expl; v.counts = [0, 1, 2, 3].map(i => ps.filter(p => p.answer === i).length); }
}
if (r.phase === "board" || r.phase === "final") v.board = ranking(r).map(p => ({ name: p.name, score: p.score, gained: p.gained }));
return v;
}
function playerView(r: Room, p: Player) {
const v: any = { t: "state", role: "player", phase: r.phase, pin: r.pin, name: p.name, score: p.score, rank: ranking(r).indexOf(p) + 1, count: r.players.size,
idx: r.idx, total: r.qs.length, fiftyUsed: p.fiftyUsed };
if (r.phase === "question" || r.phase === "reveal") {
const q = r.qs[r.idx];
v.question = { q: q.q, answers: q.answers, level: q.level, cat: CATS[q.cat] };
v.answer = p.answer;
v.removed = p.removed;
if (r.phase === "question") { v.remainingMs = Math.max(0, r.qStart + r.limitMs - Date.now()); v.limitMs = r.limitMs; }
else { v.correct = q.correct; v.gained = p.gained; v.expl = q.expl; }
}
return v;
}
function broadcast(r: Room) {
send(r.host, hostView(r));
for (const p of r.players.values()) if (p.online) send(p.ws, playerView(r, p));
}
function startQuestion(r: Room) {
r.phase = "question";
r.qStart = Date.now();
r.limitMs = r.time * 1000 || LIMIT[r.qs[r.idx].level] || 25000;
for (const p of r.players.values()) { p.answer = null; p.answerMs = 0; p.gained = 0; p.removed = []; }
clearTimeout(r.timer);
r.timer = setTimeout(() => reveal(r), r.limitMs + 300);
broadcast(r);
}
function reveal(r: Room) {
if (r.phase !== "question") return;
clearTimeout(r.timer);
r.phase = "reveal";
const q = r.qs[r.idx];
for (const p of r.players.values()) {
p.gained = p.answer === q.correct ? Math.round(1000 * (1 - 0.5 * Math.min(1, p.answerMs / r.limitMs))) : 0;
p.score += p.gained;
}
broadcast(r);
}
function checkAllAnswered(r: Room, p?: Player) {
const online = [...r.players.values()].filter(x => x.online);
if (r.phase === "question" && online.length > 0 && online.every(x => x.answer !== null)) return reveal(r);
send(r.host, hostView(r));
if (p && p.online) send(p.ws, playerView(r, p));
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
try { handle(ws, raw); } catch (e) { console.error("Fehler bei Nachricht:", e); }
}
process.on("uncaughtException", e => console.error("uncaughtException:", e));
process.on("unhandledRejection", e => console.error("unhandledRejection:", e));
setInterval(() => {
const now = Date.now();
for (const r of rooms.values()) {
for (const p of r.players.values()) {
if (p.online && p.ws && now - (p.ws.data?.lastSeen || 0) > 45000) {
p.online = false;
try { p.ws.close(); } catch {}
try { checkAllAnswered(r); } catch {}
}
}
}
}, 5000);
function handle(ws: any, raw: any) {
ws.data.lastSeen = Date.now();
let m: any;
try { m = JSON.parse(String(raw)); } catch { return; }
if (!m || typeof m.t !== "string") return;
const d = ws.data;
if (m.t === "ping") return send(ws, { t: "pong" });
if (m.t === "host") {
cleanup();
const quiz = typeof m.quiz === "string" && Object.hasOwn(QUIZZES, m.quiz) ? m.quiz : "b1";
const r: Room = { pin: newPin(), hostKey: rid(), host: ws, quiz, qs: buildQuestions(quiz, m.count === 10 ? 10 : 15), phase: "lobby", idx: 0,
players: new Map(), qStart: 0, limitMs: 0, timer: null, last: Date.now(), time: [15, 30, 45, 60, 90].includes(m.time) ? m.time : 0 };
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
if (!r) return send(ws, { t: "error", msg: "Kein Spiel mit dieser PIN gefunden." });
if (r.phase === "final") return send(ws, { t: "error", msg: "Dieses Spiel ist schon beendet." });
const name = String(m.name || "").replace(BADCH, "").replace(/\s+/g, " ").trim().slice(0, 16);
if (!name) return send(ws, { t: "error", msg: "Bitte gib einen Namen ein." });
const same = [...r.players.values()].find(p => p.name.toLowerCase() === name.toLowerCase());
if (same && same.online) return send(ws, { t: "error", msg: "Dieser Name ist schon vergeben." });
if (same) {
same.ws = ws; same.online = true;
d.role = "player"; d.pin = r.pin; d.pid = same.id;
send(ws, { t: "joined", pin: r.pin, pid: same.id, key: same.key, name: same.name });
return broadcast(r);
}
if (r.players.size >= 120) return send(ws, { t: "error", msg: "Das Spiel ist voll." });
const p: Player = { id: rid(), key: rid(), name, score: 0, ws, online: true, answer: null, answerMs: 0, gained: 0, fiftyUsed: false, removed: [], joined: Date.now() };
r.players.set(p.id, p);
d.role = "player"; d.pin = r.pin; d.pid = p.id;
r.last = Date.now();
send(ws, { t: "joined", pin: r.pin, pid: p.id, key: p.key, name });
return broadcast(r);
}
if (m.t === "resume") {
const r = rooms.get(String(m.pin));
const p = r && r.players.get(String(m.pid));
if (!r || !p || p.key !== m.key) return send(ws, { t: "error", code: "gone", msg: "Das Spiel existiert nicht mehr." });
p.ws = ws; p.online = true;
d.role = "player"; d.pin = r.pin; d.pid = p.id;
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
if (d.role === "host" && r.host === ws) {
if (m.t === "start" && r.phase === "lobby" && r.players.size > 0) { r.idx = 0; startQuestion(r); }
else if (m.t === "reveal") reveal(r);
else if (m.t === "next") {
if (m.from !== undefined && (m.from !== r.phase || m.idx !== r.idx)) return;
if (r.phase === "reveal") { r.phase = r.idx >= r.qs.length - 1 ? "final" : "board"; broadcast(r); }
else if (r.phase === "board") { r.idx++; startQuestion(r); }
}
else if (m.t === "end") { clearTimeout(r.timer); r.phase = "final"; broadcast(r); }
else if (m.t === "close") closeRoom(r, "Der Host hat das Spiel beendet.");
else if (m.t === "kick" && r.phase === "lobby") {
const k = [...r.players.values()].find(x => x.name === m.name);
if (k) { send(k.ws, { t: "error", code: "kicked", msg: "Du wurdest vom Host aus dem Spiel entfernt." }); r.players.delete(k.id); broadcast(r); }
}
return;
}
if (d.role === "player") {
const p = r.players.get(d.pid);
if (!p || p.ws !== ws) return;
if (m.t === "answer" && r.phase === "question" && p.answer === null) {
const i = m.i;
if (!Number.isInteger(i) || i < 0 || i > 3 || p.removed.includes(i)) return;
p.answer = i;
p.answerMs = Date.now() - r.qStart;
checkAllAnswered(r, p);
} else if (m.t === "fifty" && r.phase === "question" && !p.fiftyUsed && p.answer === null) {
const q = r.qs[r.idx];
p.fiftyUsed = true;
p.removed = shuffle([0, 1, 2, 3].filter(i => i !== q.correct)).slice(0, 2);
send(ws, playerView(r, p));
}
}
}
function onClose(ws: any) {
try { closeHandler(ws); } catch (e) { console.error("Fehler bei close:", e); }
}
function closeHandler(ws: any) {
const d = ws.data, r = d.pin ? rooms.get(d.pin) : undefined;
if (!r) return;
if (d.role === "host" && r.host === ws) { r.host = null; return; }
const p = d.pid ? r.players.get(d.pid) : undefined;
if (p && p.ws === ws) {
p.online = false;
checkAllAnswered(r);
}
}
Bun.serve({
port: Number(Bun.env.PORT) || 3000,
async fetch(req, server) {
const url = new URL(req.url);
if (url.pathname === "/ws") {
if (server.upgrade(req, { data: { role: "", pin: "", pid: "" } })) return;
return new Response("WebSocket erwartet", { status: 400 });
}
if (url.pathname === "/health") return new Response("ok");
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
console.log("WWM läuft, Seite:", HTML.length, "Zeichen, Fragen:", POOL.length);
/*
<!DOCTYPE html>
<html lang="de">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Wer wird Millionär? – Deutsch-Edition</title>
<link rel="icon" href="data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'><text y='.9em' font-size='90'>💶</text></svg>">
<style>:root{--bg1:#0d2a8a;--bg2:#020a2e;--bg3:#000312;--line:#9db7ff;--silver:#c9d6ff;--box1:#0a1f6e;--box2:#01061c;--gold:#ffb000;--orange1:#ffb52e;--orange2:#c86a00;--green1:#4be05a;--green2:#13801f;--red1:#ff5a5a;--red2:#8a1010;--text:#fff;--muted:#b4c2ee;--scale:1}*{box-sizing:border-box;margin:0;padding:0}html{background:#000312;font-size:calc(var(--scale) * clamp(14px,0.6vw + 1vh,30px))}html,body{min-height:100%}body{font-family:Arial,Helvetica,sans-serif;color:var(--text);background:radial-gradient(ellipse at 50% 35%,var(--bg1) 0%,var(--bg2) 55%,var(--bg3) 100%) fixed;overflow-x:hidden;-webkit-tap-highlight-color:transparent}body::before{content:"";position:fixed;inset:0;pointer-events:none;background:conic-gradient(from 200deg at 50% -10%,transparent 0deg,rgba(120,160,255,.10) 12deg,transparent 24deg,rgba(120,160,255,.08) 40deg,transparent 55deg,rgba(120,160,255,.10) 75deg,transparent 90deg,transparent 360deg)}button{font-family:inherit;cursor:pointer;color:inherit}.hidden{display:none!important}#start{min-height:100vh;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:1.6rem 1rem;gap:1.2rem;position:relative}.logo{position:relative;width:min(13rem,60vw);aspect-ratio:1;border-radius:50%;background:radial-gradient(circle at 50% 45%,#2a55ff 0%,#0b2591 45%,#020a3a 72%);box-shadow:0 0 0 .3rem #b9c8ff,0 0 0 .5rem #213a9c,0 0 3rem rgba(90,140,255,.7),inset 0 0 2.5rem rgba(0,0,0,.7);display:flex;align-items:center;justify-content:center;text-align:center;flex-direction:column;padding:0 8%;animation:pulse 4s ease-in-out infinite}@keyframes pulse{50%{box-shadow:0 0 0 .3rem #b9c8ff,0 0 0 .5rem #213a9c,0 0 4.5rem rgba(90,140,255,.95),inset 0 0 2.5rem rgba(0,0,0,.7)}}.logo .q{font-size:1.7rem;font-weight:900;line-height:.98;letter-spacing:.03em;background:linear-gradient(#fff8d8,#ffcc4d 55%,#c88a00);-webkit-background-clip:text;background-clip:text;color:transparent;font-style:italic}.logo .sub{margin-top:.5rem;font-size:.7rem;letter-spacing:.15em;white-space:nowrap;color:var(--silver);text-transform:uppercase}.intro{max-width:44rem;text-align:center;color:var(--muted);font-size:1.05rem;line-height:1.45}.secLbl{font-size:.9rem;font-weight:700;letter-spacing:.12em;text-transform:uppercase;color:var(--silver);margin-bottom:-.5rem}.quizzes{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:1.2rem;width:min(70rem,100%)}.quiz,.mpBtn{position:relative;padding:1.2rem 1.1rem;border-radius:1rem;text-align:center;background:linear-gradient(160deg,rgba(30,70,200,.6),rgba(3,10,50,.9));border:3px solid rgba(157,183,255,.6);transition:transform .15s,border-color .15s,box-shadow .15s}.quiz:hover,.quiz:focus-visible,.mpBtn:hover,.mpBtn:focus-visible{transform:translateY(-4px);border-color:var(--gold);box-shadow:0 0 1.5rem rgba(255,176,0,.4);outline:none}.quiz .qn{font-size:2.1rem;font-weight:900;color:var(--gold);letter-spacing:.02em}.quiz .qr{font-size:1.1rem;color:#fff;margin-top:.3rem;font-weight:700}.quiz .qd{font-size:.85rem;color:var(--muted);margin-top:.4rem;line-height:1.35}.quiz .best{font-size:.85rem;color:var(--gold);margin-top:.5rem;min-height:1.1rem}.mpRow{display:grid;grid-template-columns:1fr 1fr auto;gap:1.2rem;width:min(70rem,100%);align-items:stretch}.mpBtn{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:.3rem}.mpBtn .mi{font-size:2rem}.mpBtn .mt{font-size:1.45rem;font-weight:900;color:var(--gold)}.mpBtn .md{font-size:.85rem;color:var(--muted);line-height:1.35;max-width:22rem}.qrCard{background:#fff;color:#000;border-radius:1rem;padding:.5rem .5rem .4rem;text-align:center;width:9.5rem;border:3px solid var(--gold)}.qrCard img{width:100%;display:block;aspect-ratio:1}.qrCard .cap{font-size:.8rem;font-weight:900;margin-top:.15rem}.qrCard .url{font-size:.62rem;word-break:break-all;color:#333}.rules{max-width:56rem;color:var(--muted);font-size:.85rem;line-height:1.55;text-align:center}.rules b{color:var(--silver)}.startTools{display:flex;gap:.6rem;align-items:center;color:var(--muted);font-size:.85rem}#game{min-height:100vh;display:grid;grid-template-columns:1fr minmax(15rem,19rem);position:relative}.stage{display:flex;flex-direction:column;min-height:100vh;padding:1rem 1.4rem 1.2rem;gap:.8rem}.topbar{display:grid;grid-template-columns:1fr auto 1fr;align-items:center;gap:1rem}.lifelines{display:flex;gap:.7rem}.ll{position:relative;width:5.2rem;height:3.2rem;border-radius:50%;background:radial-gradient(ellipse at 50% 30%,#2b5cff,#0a1e78 65%,#020a35);border:3px solid var(--silver);font-weight:900;font-size:1.15rem;display:flex;align-items:center;justify-content:center;box-shadow:0 0 .8rem rgba(120,160,255,.45);transition:transform .12s,box-shadow .12s}.ll:hover:not(:disabled){transform:scale(1.06);box-shadow:0 0 1.2rem rgba(255,190,60,.7)}.ll:disabled{cursor:default;opacity:.4}.ll.used::after{content:"";position:absolute;inset:.35rem .9rem;background:linear-gradient(35deg,transparent 45%,#ff3b3b 45%,#ff3b3b 55%,transparent 55%),linear-gradient(-35deg,transparent 45%,#ff3b3b 45%,#ff3b3b 55%,transparent 55%)}.prizeBox{text-align:center;padding:.35rem 2rem .45rem;border-radius:1rem;border:3px solid var(--gold);background:linear-gradient(180deg,rgba(40,20,0,.55),rgba(0,0,0,.65));box-shadow:0 0 1.6rem rgba(255,176,0,.35);min-width:16rem}.prizeBox .pLabel{font-size:1rem;font-weight:700;color:#fff;letter-spacing:.08em;text-transform:uppercase}.prizeBox .pAmount{font-size:3rem;font-weight:900;color:var(--gold);line-height:1.05;text-shadow:0 0 1rem rgba(255,176,0,.5);white-space:nowrap}.prizeBox .pMeta{font-size:.95rem;color:var(--silver);margin-top:.1rem}.tools{display:flex;gap:.4rem;align-items:center;justify-content:flex-end;flex-wrap:nowrap}.btn{padding:.55rem 1.1rem;border-radius:2rem;border:2px solid var(--silver);background:linear-gradient(#173fb8,#061650);font-size:1.05rem;font-weight:700;letter-spacing:.02em}.btn:hover:not(:disabled){border-color:var(--gold)}.btn.gold,.btn.on{background:linear-gradient(var(--orange1),var(--orange2));border-color:#ffe3a3;color:#1a0d00}.btn.gold{font-size:1.25rem;padding:.65rem 1.6rem}.btn.ghost{background:transparent}.btn:disabled{opacity:.35;cursor:default}.iconbtn{min-width:2.3rem;height:2.3rem;padding:0 .45rem;border-radius:1.2rem;border:2px solid rgba(201,214,255,.6);background:rgba(10,30,110,.6);font-size:1rem;font-weight:700}.iconbtn:hover{border-color:var(--gold)}.center{flex:1;display:flex;flex-direction:column;justify-content:center;gap:1rem}.hint{min-height:1.9rem;text-align:center;color:var(--gold);font-size:1.45rem;font-weight:700}.feedback{margin:0 auto;max-width:52rem;width:100%;background:rgba(2,10,50,.9);border:2px solid rgba(157,183,255,.55);border-radius:.8rem;padding:.8rem 1.1rem;font-size:1.2rem;line-height:1.4;color:#eef2ff}.feedback .fb-title{font-weight:900;margin-bottom:.25rem;font-size:1.3rem}.feedback .ok{color:var(--green1)}.feedback .bad{color:var(--red1)}.actions{display:flex;gap:1rem;justify-content:center;flex-wrap:wrap;min-height:3.2rem;align-items:center}.row{position:relative;display:flex;gap:1.6rem;align-items:stretch}.row::before{content:"";position:absolute;left:-1.4rem;right:-1.4rem;top:50%;height:3px;background:linear-gradient(90deg,transparent,var(--line) 5%,var(--line) 95%,transparent);opacity:.8}.hex{--cut:1.7rem;position:relative;flex:1;padding:3px;background:var(--line);clip-path:polygon(var(--cut) 0,calc(100% - var(--cut)) 0,100% 50%,calc(100% - var(--cut)) 100%,var(--cut) 100%,0 50%);z-index:1}.hex>.inner{clip-path:polygon(var(--cut) 0,calc(100% - var(--cut)) 0,100% 50%,calc(100% - var(--cut)) 100%,var(--cut) 100%,0 50%);background:linear-gradient(180deg,var(--box1) 0%,var(--box2) 50%,var(--box1) 100%);height:100%;display:flex;align-items:center}.question{--cut:2.6rem}.question .inner{min-height:7rem;padding:1rem calc(var(--cut) + 1rem);justify-content:center;text-align:center;font-size:2.05rem;font-weight:700;line-height:1.25}.answers{display:flex;flex-direction:column;gap:1rem}.answer{cursor:pointer;transition:filter .12s,opacity .3s;border:none;text-align:left;font-size:inherit}.answer .inner{min-height:4rem;padding:.55rem calc(var(--cut) + .4rem);font-size:1.6rem;font-weight:700;gap:.7rem;line-height:1.2}.answer .letter{color:var(--gold);font-weight:900;flex:none}.answer .cnt{margin-left:auto;flex:none;background:rgba(0,0,0,.5);color:#fff;border-radius:1rem;padding:.1rem .8rem;font-size:1.3rem}.answer:hover:not(.disabled) .inner{background:linear-gradient(180deg,#1a3cb0 0%,#04103e 50%,#1a3cb0 100%)}.answer.hidden50{visibility:hidden}.answer.selected{background:var(--gold)}.answer.selected .inner{background:linear-gradient(180deg,#3a5be0,#0b1d70 50%,#3a5be0)}.answer.locked{background:#ffe2a0}.answer.locked .inner{background:linear-gradient(180deg,var(--orange1),var(--orange2) 50%,var(--orange1));color:#130800}.answer.locked .letter{color:#fff}.answer.correct{background:#c6ffcb}.answer.correct .inner{background:linear-gradient(180deg,var(--green1),var(--green2) 50%,var(--green1));color:#021a05}.answer.correct .letter{color:#fff}.answer.flash{animation:flash .35s steps(1) 4}@keyframes flash{50%{filter:brightness(.55)}}.answer.wrong{background:#ffc2c2}.answer.wrong .inner{background:linear-gradient(180deg,var(--red1),var(--red2) 50%,var(--red1))}.answer.wrong .letter{color:#fff}.answer.dim{filter:brightness(.45)}.answer.disabled{cursor:default}.ladder{background:linear-gradient(180deg,rgba(4,14,70,.94),rgba(1,4,25,.96));border-left:3px solid rgba(157,183,255,.5);padding:1rem .8rem;display:flex;flex-direction:column;justify-content:center}.ladder ol{list-style:none;display:flex;flex-direction:column-reverse;gap:.15rem}.ladder li{display:flex;align-items:center;padding:.22rem .8rem;border-radius:1rem;font-size:1.3rem;font-weight:700;color:var(--gold)}.ladder li .n{width:1.8rem;opacity:.9}.ladder li .amt{white-space:nowrap}.ladder li .lv{font-size:.7rem;font-weight:700;color:var(--muted);margin-left:auto;margin-right:.6rem;border:1px solid rgba(180,194,238,.5);border-radius:.4rem;padding:0 .3rem}.ladder li.safe{color:#fff}.ladder li.done{opacity:.45}.ladder li.current{background:linear-gradient(90deg,var(--orange1),var(--orange2));color:#120800;transform:scale(1.04)}.ladder li.current .lv{color:#120800;border-color:#120800}.ladder .lhead{text-align:center;color:var(--muted);font-size:.85rem;letter-spacing:.15em;text-transform:uppercase;margin-bottom:.6rem}.mobilePrize{display:none}.screen{min-height:100vh;display:flex;flex-direction:column;padding:1.2rem 1.6rem;gap:1rem}.screen>[data-view]{display:flex;flex-direction:column;gap:1.1rem;flex:1}.title{font-size:2.4rem;font-weight:900;color:var(--gold);text-align:center}.sub2{font-size:1.2rem;color:var(--muted);text-align:center}.lobby{display:grid;grid-template-columns:auto 1fr;gap:2rem;align-items:start;flex:1}.pinBox{text-align:center;background:rgba(0,0,0,.5);border:3px solid var(--gold);border-radius:1.2rem;padding:1rem 1.6rem;box-shadow:0 0 2rem rgba(255,176,0,.3)}.pinBox .pinLbl{font-size:1.1rem;color:var(--silver)}.pinBox .pinLbl b{color:#fff}.pinBox .pin{font-size:4.6rem;font-weight:900;color:var(--gold);letter-spacing:.06em;line-height:1.1}.pinBox .qr{background:#fff;padding:.5rem;border-radius:.8rem;width:15rem;margin:.6rem auto .4rem}.pinBox .qr img{width:100%;display:block;aspect-ratio:1}.hInfo{font-size:1.35rem;font-weight:700;color:var(--silver)}.chips{display:flex;flex-wrap:wrap;gap:.6rem;align-content:flex-start;margin-top:.8rem}.chip{padding:.45rem 1.1rem;border-radius:2rem;background:rgba(30,70,200,.7);border:2px solid var(--line);font-size:1.35rem;font-weight:700;animation:pop .3s}.chip.off{opacity:.4}button.chip{color:#fff;cursor:pointer}button.chip:hover{border-color:var(--red1)}.chips{max-height:58vh;overflow:auto}.kickHint{font-size:.85rem;color:var(--muted);margin-top:.6rem}@keyframes pop{from{transform:scale(.6);opacity:0}}.hTop{display:grid;grid-template-columns:1fr auto 1fr;align-items:center;gap:1rem}.timerBig{width:6rem;height:6rem;border-radius:50%;border:5px solid var(--gold);display:flex;align-items:center;justify-content:center;font-size:2.8rem;font-weight:900;color:var(--gold);background:rgba(0,0,0,.45)}.timerBig.low{border-color:var(--red1);color:var(--red1)}.hCount{text-align:right;font-size:1.6rem;font-weight:900}.board{width:min(48rem,100%);margin:0 auto;display:flex;flex-direction:column;gap:.5rem}.brow{display:flex;align-items:center;gap:1rem;padding:.55rem 1.2rem;border-radius:.8rem;background:linear-gradient(90deg,rgba(30,70,200,.7),rgba(3,10,50,.85));border:2px solid rgba(157,183,255,.5);font-size:1.5rem;font-weight:700}.brow .rk{width:2.4rem;color:var(--gold);font-weight:900}.brow .nm{flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.brow .gn{color:var(--green1);font-size:1.1rem}.brow .sc{min-width:6.5rem;text-align:right;color:var(--gold)}.podium{display:flex;align-items:flex-end;justify-content:center;gap:1rem;margin-top:.5rem}.pod{width:13rem;text-align:center}.pod .pn{font-size:1.6rem;font-weight:900;margin-bottom:.2rem;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.pod .ps{color:var(--silver);font-size:1.1rem;margin-bottom:.4rem}.pod .blk{border-radius:.8rem .8rem 0 0;display:flex;align-items:flex-start;justify-content:center;padding-top:.4rem;font-size:2.6rem;font-weight:900;color:#1a0d00}.pod.p1 .blk{height:9rem;background:linear-gradient(#ffd75e,#c88a00)}.pod.p2 .blk{height:6.5rem;background:linear-gradient(#eef2ff,#9aa6c8)}.pod.p3 .blk{height:4.5rem;background:linear-gradient(#f0b27a,#a0522d)}#hRest .brow{font-size:1.25rem;padding:.35rem 1.2rem}.pScreen{min-height:100vh;display:flex;flex-direction:column;padding:1rem;max-width:34rem;margin:0 auto}.pScreen>[data-view]{display:flex;flex-direction:column;gap:.9rem}.pHead{display:flex;justify-content:space-between;align-items:center;font-weight:700;color:var(--silver);font-size:1.1rem}.pHead b{color:var(--gold)}.pTimer{height:.7rem;border-radius:.35rem;background:rgba(255,255,255,.15);overflow:hidden}.pTimer>div{height:100%;background:linear-gradient(90deg,var(--orange1),var(--orange2));width:100%;transition:width .2s linear}.pQ{font-size:1.4rem;font-weight:700;text-align:center;line-height:1.3;padding:.8rem;border:2px solid var(--line);border-radius:1rem;background:rgba(2,10,50,.85)}.pAns{display:grid;gap:.7rem}.pBtn{display:flex;gap:.6rem;align-items:center;text-align:left;padding:.9rem 1rem;border-radius:1rem;border:3px solid var(--line);background:linear-gradient(180deg,#173fb8,#061650);font-size:1.35rem;font-weight:700;min-height:3.8rem}.pBtn .lt{color:var(--gold);font-weight:900;flex:none}.pBtn.sel{background:linear-gradient(180deg,var(--orange1),var(--orange2));color:#130800;border-color:#ffe2a0}.pBtn.sel .lt{color:#fff}.pBtn.gone{visibility:hidden}.pBtn:disabled{cursor:default}.pBtn:disabled:not(.sel){opacity:.55}.pMsg{text-align:center;font-size:1.2rem;color:var(--gold);font-weight:700;min-height:1.6rem}.pBig{text-align:center;padding:1.5rem 1rem;border-radius:1.2rem;font-size:2.2rem;font-weight:900}.pBig.ok{background:linear-gradient(180deg,var(--green1),var(--green2));color:#021a05}.pBig.bad{background:linear-gradient(180deg,var(--red1),var(--red2))}.pBig.neutral{background:rgba(30,70,200,.6);border:2px solid var(--line)}.pBig small{display:block;font-size:1.15rem;font-weight:700;margin-top:.4rem}.pInfo{text-align:center;font-size:1.2rem;line-height:1.5;color:#eef2ff}.pInfo b{color:var(--gold)}.field{display:flex;flex-direction:column;gap:.35rem;font-size:1.1rem;color:var(--silver);font-weight:700}.field input{font-size:1.6rem;padding:.6rem 1rem;border-radius:.8rem;border:3px solid var(--line);background:#fff;color:#000;font-weight:700;text-align:center;width:100%}.err{color:var(--red1);font-weight:700;text-align:center;min-height:1.4rem;font-size:1.1rem}#connMsg{position:fixed;left:50%;bottom:1rem;transform:translateX(-50%);background:rgba(138,16,16,.95);color:#fff;padding:.5rem 1.2rem;border-radius:2rem;font-weight:700;z-index:70;font-size:1rem}.modal{position:fixed;inset:0;background:rgba(0,3,20,.75);display:flex;align-items:center;justify-content:center;z-index:50;padding:1rem;backdrop-filter:blur(3px)}.card{width:min(40rem,100%);background:linear-gradient(170deg,#1033a8,#030c3e 70%);border:3px solid var(--silver);border-radius:1.2rem;padding:1.6rem;box-shadow:0 0 3rem rgba(80,130,255,.5);text-align:center}.card h2{font-size:1.9rem;margin-bottom:.7rem;color:var(--gold)}.card p{font-size:1.3rem;line-height:1.45;color:#eef2ff}.card .big{font-size:3.6rem;font-weight:900;color:var(--gold);margin:.5rem 0;text-shadow:0 0 1.2rem rgba(255,176,0,.5)}.card .btns{display:flex;gap:.8rem;justify-content:center;margin-top:1.2rem;flex-wrap:wrap}.card .btns.tight{margin-top:.5rem}.bars{display:flex;justify-content:space-around;align-items:flex-end;height:min(16rem,38vh);margin:1rem 0 .3rem;gap:1rem;padding:0 .4rem;border-bottom:3px solid var(--line)}.bar{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:flex-end;height:100%}.bar .fill{width:100%;max-width:5rem;height:0;background:linear-gradient(180deg,var(--orange1),var(--orange2));border-radius:.3rem .3rem 0 0;transition:height 1.4s cubic-bezier(.2,.8,.2,1)}.bar .pct{font-weight:900;font-size:1.5rem;margin-bottom:.2rem;min-height:1.8rem}.barlabels{display:flex;justify-content:space-around;gap:1rem;font-weight:900;color:var(--gold);font-size:1.6rem;padding:0 .4rem}.barlabels span{flex:1;text-align:center}.timer{width:4.2rem;height:4.2rem;border-radius:50%;margin:.5rem auto .8rem;display:flex;align-items:center;justify-content:center;font-size:1.7rem;font-weight:900;border:3px solid var(--gold);color:var(--gold)}.phonemsg{min-height:4.5rem;font-style:italic;font-size:1.45rem!important}.dots::after{content:"";animation:dots 1.2s steps(4) infinite}@keyframes dots{0%{content:""}25%{content:"."}50%{content:".."}75%{content:"..."}}.confetti{position:fixed;top:-12px;width:10px;height:14px;z-index:60;pointer-events:none;animation:fall linear forwards}@keyframes fall{to{transform:translateY(110vh) rotate(720deg)}}@media (max-width:1150px) and (min-width:901px){#game{grid-template-columns:1fr 14rem}.ladder li{font-size:1.1rem;padding:.2rem .5rem}.ladder li .lv{margin-right:.4rem}.ll{width:4.3rem;height:2.8rem}.lifelines{gap:.45rem}.prizeBox{min-width:0;padding:.3rem 1.1rem}.prizeBox .pAmount{font-size:2.6rem}.quizzes{grid-template-columns:repeat(2,minmax(0,1fr))}}@media (max-width:900px){html{font-size:calc(var(--scale) * 13px)}#game{grid-template-columns:1fr}.ladder{position:fixed;right:0;top:0;bottom:0;width:min(19rem,85vw);z-index:40;transform:translateX(100%);transition:transform .25s}.ladder.open{transform:none;box-shadow:-10px 0 40px rgba(0,0,0,.6)}.mobilePrize{display:inline-flex}.stage{padding:.8rem .8rem 1rem}.topbar{grid-template-columns:1fr;justify-items:center}.tools{justify-content:center;flex-wrap:wrap}.prizeBox{min-width:0;width:100%;padding:.3rem 1rem}.prizeBox .pAmount{font-size:2.4rem}.row{flex-direction:column;gap:.7rem}.row::before{display:none}.hex{width:100%;--cut:1.2rem}.question{--cut:1.5rem}.question .inner{min-height:5.5rem;font-size:1.55rem}.answer .inner{min-height:3.4rem;font-size:1.3rem}.quizzes{grid-template-columns:1fr 1fr}.mpRow{grid-template-columns:1fr}.qrCard{display:none}.ll{width:4.6rem;height:3rem}.lobby{grid-template-columns:1fr}.screen{padding:.8rem}}</style>
</head>
<body>
<section id="start">
<div class="logo"><div class="q">WER WIRD<br>MILLIONÄR?</div><div class="sub">Deutsch-Edition</div></div>
<p class="intro">Fragen zu Grammatik, Wortschatz, Redewendungen und Präpositionen – von leicht bis schwer. Allein spielen oder gemeinsam mit dem Handy!</p>
<div class="secLbl">Einzelspiel</div>
<div class="quizzes" id="quizList"></div>
<div class="secLbl mpOnly">Gemeinsam spielen – jeder mit seinem Handy</div>
<div class="mpRow mpOnly">
<button class="mpBtn" id="mpHost"><div class="mi">👥</div><div class="mt">Mehrspieler-Spiel erstellen</div><div class="md">Lobby mit PIN wie bei Kahoot: Fragen auf dem Beamer, Antworten per Handy, Punkte für Tempo.</div></button>
<button class="mpBtn" id="mpJoin"><div class="mi">📱</div><div class="mt">Spiel beitreten</div><div class="md">PIN eingeben, Namen wählen und mitspielen.</div></button>
<div class="qrCard"><img id="siteQr" alt="QR-Code zur Seite"><div class="cap">Seite öffnen</div><div class="url" id="siteUrl"></div></div>
</div>
<button class="btn gold hidden" id="mpResume"></button>
<p class="rules">
<b>Einzelspiel:</b> 15 Fragen, Sicherheitsstufen bei <b>500 €</b> und <b>16.000 €</b>, Joker <b>50:50</b>, <b>Telefon</b> und <b>Publikum</b>, jederzeit <b>aussteigen</b>.
<b>Mehrspieler:</b> Wer richtig und schnell antwortet, bekommt bis zu 1.000 Punkte; jeder hat einen 50:50-Joker.<br>
<b>Tastatur:</b> A–D wählen · Enter einloggen / weiter · F Vollbild · + / − Schriftgröße
</p>
<div class="startTools">Schriftgröße:
<button class="iconbtn" data-zoom="-1">A−</button><button class="iconbtn" data-zoom="1">A+</button>
<button class="iconbtn" data-fs="1">⛶ Vollbild</button>
</div>
</section>
<section id="game" class="hidden">
<div class="stage">
<div class="topbar">
<div class="lifelines">
<button class="ll" id="ll5050" title="50:50">50:50</button>
<button class="ll" id="llPhone" title="Telefonjoker">📞</button>
<button class="ll" id="llAudience" title="Publikumsjoker">👥</button>
</div>
<div class="prizeBox">
<div class="pLabel" id="pLabel">Frage 1 von 15</div>
<div class="pAmount" id="pAmount">50 €</div>
<div class="pMeta" id="pMeta"></div>
</div>
<div class="tools">
<button class="btn ghost mobilePrize" id="ladderToggle">🏆 Leiter</button>
<button class="iconbtn" data-zoom="-1" title="Schrift kleiner">A−</button>
<button class="iconbtn" data-zoom="1" title="Schrift größer">A+</button>
<button class="iconbtn" data-fs="1" title="Vollbild">⛶</button>
<button class="iconbtn" id="muteBtn" title="Ton an/aus">🔊</button>
<button class="btn" id="quitBtn">Aussteigen</button>
<button class="iconbtn" id="homeBtn" title="Zum Menü">✕</button>
</div>
</div>
<div class="center">
<div class="hint" id="hint"></div>
<div class="row"><div class="hex question"><div class="inner" id="qText"></div></div></div>
<div class="answers">
<div class="row">
<button class="hex answer" data-i="0"><div class="inner"><span class="letter">A:</span><span class="txt"></span></div></button>
<button class="hex answer" data-i="1"><div class="inner"><span class="letter">B:</span><span class="txt"></span></div></button>
</div>
<div class="row">
<button class="hex answer" data-i="2"><div class="inner"><span class="letter">C:</span><span class="txt"></span></div></button>
<button class="hex answer" data-i="3"><div class="inner"><span class="letter">D:</span><span class="txt"></span></div></button>
</div>
</div>
<div class="feedback hidden" id="feedback"></div>
<div class="actions" id="actions"></div>
</div>
</div>
<aside class="ladder" id="ladder">
<div class="lhead">Gewinnleiter</div>
<ol id="ladderList"></ol>
</aside>
</section>
<section id="host" class="hidden">
<div class="screen">
<div data-view id="hLobby" class="hidden">
<div class="title">Mehrspieler-Lobby</div>
<div class="sub2" id="hLobbyInfo"></div>
<div class="lobby">
<div class="pinBox">
<div class="pinLbl">Öffnet <b id="hUrl"></b> und gebt die PIN ein:</div>
<div class="pin" id="hPin"></div>
<div class="qr"><img id="hQr" alt="QR-Code zum Beitreten"></div>
<div class="pinLbl">… oder einfach den QR-Code scannen</div>
</div>
<div>
<div class="hInfo" id="hPlayersCount"></div>
<div class="chips" id="hChips"></div>
<div class="kickHint" id="hKickHint">Tipp: Auf einen Namen tippen, um den Spieler zu entfernen.</div>
</div>
</div>
<div class="actions"><button class="btn gold" id="hStart">Spiel starten</button><button class="btn ghost" id="hCancel">Abbrechen</button><button class="iconbtn" data-fs="1" title="Vollbild">⛶</button></div>
</div>
<div data-view id="hQuestion" class="hidden">
<div class="hTop"><div class="hInfo" id="hQInfo"></div><div class="timerBig" id="hTimer"></div><div class="hCount" id="hCount"></div></div>
<div class="center">
<div class="row"><div class="hex question"><div class="inner" id="hQText"></div></div></div>
<div class="answers">
<div class="row">
<div class="hex answer disabled"><div class="inner"><span class="letter">A:</span><span class="txt"></span><span class="cnt hidden"></span></div></div>
<div class="hex answer disabled"><div class="inner"><span class="letter">B:</span><span class="txt"></span><span class="cnt hidden"></span></div></div>
</div>
<div class="row">
<div class="hex answer disabled"><div class="inner"><span class="letter">C:</span><span class="txt"></span><span class="cnt hidden"></span></div></div>
<div class="hex answer disabled"><div class="inner"><span class="letter">D:</span><span class="txt"></span><span class="cnt hidden"></span></div></div>
</div>
</div>
<div class="feedback hidden" id="hFeedback"></div>
<div class="actions" id="hActions"></div>
</div>
</div>
<div data-view id="hBoard" class="hidden">
<div class="title" id="hBoardTitle"></div>
<div class="board" id="hBoardList"></div>
<div class="actions"><button class="btn gold" id="hNext">Nächste Frage →</button><button class="btn ghost" id="hEnd">Spiel beenden</button></div>
</div>
<div data-view id="hFinal" class="hidden">
<div class="title">🏆 Endergebnis</div>
<div class="podium" id="hPodium"></div>
<div class="board" id="hRest"></div>
<div class="actions"><button class="btn gold" id="hAgain">Neues Spiel</button><button class="btn" id="hMenu">Zum Menü</button></div>
</div>
</div>
</section>
<section id="player" class="hidden">
<div class="pScreen">
<div data-view id="pJoin" class="hidden">
<div class="title">Spiel beitreten</div>
<label class="field">Spiel-PIN<input id="pPin" inputmode="numeric" maxlength="7" autocomplete="off" placeholder="123456"></label>
<label class="field">Dein Name<input id="pName" maxlength="16" autocomplete="off" placeholder="z. B. Anna"></label>
<div class="err" id="pErr"></div>
<button class="btn gold" id="pJoinBtn">Beitreten</button>
<button class="btn ghost" id="pBack">Zurück</button>
</div>
<div data-view id="pWait" class="hidden">
<div class="pBig neutral" id="pWaitName"></div>
<p class="pInfo" id="pWaitInfo"></p>
</div>
<div data-view id="pQuestion" class="hidden">
<div class="pHead"><span id="pQInfo"></span><span><b id="pScore">0</b> Punkte</span></div>
<div class="pTimer"><div id="pTimerBar"></div></div>
<div class="pQ" id="pQText"></div>
<div class="pAns" id="pAns"></div>
<div class="pMsg" id="pMsg"></div>
<button class="btn" id="pFifty">50:50-Joker</button>
</div>
<div data-view id="pReveal" class="hidden">
<div class="pBig" id="pResult"></div>
<p class="pInfo" id="pRevealInfo"></p>
<div class="feedback" id="pExpl"></div>
</div>
<div data-view id="pBoard" class="hidden">
<div class="pBig neutral" id="pRank"></div>
<p class="pInfo">Gleich geht es weiter …</p>
</div>
<div data-view id="pFinal" class="hidden">
<div class="pBig neutral" id="pFinalRank"></div>
<p class="pInfo" id="pFinalInfo"></p>
<button class="btn gold" id="pDone">Zum Menü</button>
</div>
</div>
</section>
<div class="modal hidden" id="modal"><div class="card" id="modalCard"></div></div>
<div id="connMsg" class="hidden"></div>
<script>
const CATS = {G: "Grammatik", W: "Wortschatz", R: "Redewendung", P: "Präposition"};
const POOL = [
["A1","G","Ich ___ aus Italien.",["komme","kommst","kommt","kommen"],"1. Person Singular: ich komme."],
["A1","G","___ Buch liegt auf dem Tisch.",["Das","Der","Die","Den"],"Buch ist neutral: das Buch."],
["A1","G","Wir ___ heute ins Kino.",["gehen","geht","gehst","gehe"],"Bei wir endet das Verb auf -en: wir gehen."],
["A1","G","Wie lautet der Plural von „das Kind“?",["die Kinder","die Kinds","die Kinde","die Kindern"],"das Kind → die Kinder (Plural auf -er)."],
["A1","G","Ich habe ___ Bruder und zwei Schwestern.",["einen","ein","einem","einer"],"haben + Akkusativ: der Bruder → einen Bruder."],
["A1","G","Das ist ___ Lehrerin.",["eine","ein","einen","einer"],"Lehrerin ist feminin: eine Lehrerin."],
["A1","G","Wie ___ du?",["heißt","heiße","heißen","heißte"],"Bei du endet das Verb auf -t: du heißt."],
["A1","G","Ich ___ 25 Jahre alt.",["bin","habe","ist","bist"],"Das Alter sagt man mit sein: Ich bin 25 Jahre alt."],
["A1","G","___ wohnst du? – In Hamburg.",["Wo","Wer","Was","Wann"],"Nach dem Ort fragt man mit wo."],
["A1","R","Wie ___ es Ihnen?",["geht","ist","macht","hat"],"Feste Formel: Wie geht es Ihnen?"],
["A1","R","Was sagt man am Morgen zur Begrüßung?",["Guten Morgen!","Gute Nacht!","Auf Wiedersehen!","Mahlzeit!"],"„Guten Morgen!“ sagt man am Vormittag."],
["A1","R","Herzlichen ___ zum Geburtstag!",["Glückwunsch","Dank","Abend","Appetit"],"Feste Formel zum Gratulieren: Herzlichen Glückwunsch!"],
["A1","R","Was sagt man vor dem Essen?",["Guten Appetit!","Gute Besserung!","Viel Glück!","Gute Reise!"],"Vor dem Essen wünscht man „Guten Appetit!“."],
["A1","R","Was wünscht man einem kranken Menschen?",["Gute Besserung!","Prost!","Herzlich willkommen!","Guten Rutsch!"],"Kranken Menschen wünscht man „Gute Besserung!“."],
["A1","R","Was sagt man, wenn man geht?",["Tschüss!","Hallo!","Guten Appetit!","Bitte schön!"],"Zum Abschied sagt man „Tschüss!“ oder „Auf Wiedersehen!“."],
["A1","R","Jemand sagt „Danke!“. Was antwortet man?",["Bitte!","Tschüss!","Guten Tag!","Entschuldigung!"],"Auf „Danke!“ antwortet man „Bitte!“ oder „Gern geschehen!“."],
["A1","P","Ich warte ___ den Bus.",["auf","an","für","über"],"warten auf + Akkusativ."],
["A1","P","Ich wohne ___ Berlin.",["in","an","auf","nach"],"wohnen in + Ortsname."],
["A1","P","Wir fahren morgen ___ Hamburg.",["nach","zu","bei","an"],"Städte und Länder ohne Artikel: nach Hamburg."],
["A1","P","Ich gehe heute ___ Arzt.",["zum","nach","in","auf"],"Zu Personen geht man mit zu: zum Arzt."],
["A1","P","Ich komme ___ der Türkei.",["aus","von","in","nach"],"Herkunftsland: kommen aus."],
["A1","P","Ich fahre ___ dem Bus zur Arbeit.",["mit","an","auf","bei"],"Verkehrsmittel: mit dem Bus, mit dem Auto."],
["A1","W","Was ist das Gegenteil von „groß“?",["klein","lang","alt","dick"],"groß ↔ klein."],
["A1","W","Welches Wort ist eine Farbe?",["blau","Brot","laufen","Tisch"],"Blau ist eine Farbe."],
["A1","W","Montag, Dienstag, ___ …",["Mittwoch","Donnerstag","Freitag","Sonntag"],"Nach Dienstag kommt Mittwoch."],
["A1","W","Wo kauft man Brot?",["in der Bäckerei","in der Apotheke","in der Bank","auf der Post"],"Brot und Brötchen kauft man in der Bäckerei."],
["A1","W","Was ist das Gegenteil von „teuer“?",["billig","schön","reich","schwer"],"teuer ↔ billig (oder günstig)."],
["A1","W","Wo steht normalerweise der Kühlschrank?",["in der Küche","im Bad","im Schlafzimmer","im Garten"],"Der Kühlschrank steht in der Küche."],
["A1","W","Was ist KEIN Möbelstück?",["die Gabel","der Schrank","das Sofa","das Regal"],"Die Gabel gehört zum Besteck, sie ist kein Möbelstück."],
["A1","W","Welches Wort passt nicht in die Reihe?",["Kartoffel","Apfel","Birne","Kirsche"],"Die Kartoffel ist Gemüse, die anderen sind Obst."],
["A1","W","Was trinkt man oft zum Frühstück?",["Kaffee","Brot","Käse","Butter"],"Kaffee ist ein Getränk, die anderen Wörter sind Essen."],
["A1","W","Wie viele Tage hat eine Woche?",["sieben","fünf","zehn","zwölf"],"Eine Woche hat sieben Tage."],
["A1","W","Welches Tier macht „Miau“?",["die Katze","der Hund","die Kuh","das Pferd"],"Die Katze macht „Miau“, der Hund macht „Wau“."],
["A1","W","Was ist das Gegenteil von „kalt“?",["warm","nass","hell","alt"],"kalt ↔ warm (oder heiß)."],
["A1","W","Welcher Monat kommt nach Mai?",["Juni","Juli","April","März"],"Nach Mai kommt Juni."],
["A2","G","Ich helfe ___ Mutter.",["meiner","meine","meinen","mein"],"helfen verlangt den Dativ: meiner Mutter."],
["A2","G","Was ist das Perfekt von „schreiben“?",["hat geschrieben","hat geschreibt","ist geschrieben","hat schrieben"],"Starkes Verb: schreiben – schrieb – hat geschrieben."],
["A2","G","Das Auto ist ___ als das Fahrrad.",["schneller","schnell","am schnellsten","mehr schnell"],"Vergleich: Komparativ + als."],
["A2","G","Welcher Satz ist richtig?",["Ich weiß nicht, ob er heute kommt.","Ich weiß nicht, ob kommt er heute.","Ich weiß nicht, ob er kommt heute.","Ich weiß nicht, ob heute er kommt."],"Im Nebensatz mit ob steht das konjugierte Verb am Ende."],
["A2","G","Er ___ gestern nach Berlin gefahren.",["ist","hat","war","wird"],"Verben der Bewegung bilden das Perfekt mit sein: ist gefahren."],
["A2","G","Gestern ___ ich keine Zeit.",["hatte","habe","hast","hat"],"Präteritum von haben: ich hatte."],
["A2","G","Ich kann heute nicht kommen, ___ ich krank bin.",["weil","denn","deshalb","aber"],"Nach weil steht das Verb am Ende. (Mit denn hieße es: denn ich bin krank.)"],
["A2","G","Kannst du mir bitte das Buch ___?",["geben","gibst","gegeben","gibt"],"Modalverb + Infinitiv am Satzende: Kannst du … geben?"],
["A2","G","Ich stehe jeden Tag um 7 Uhr ___.",["auf","an","ab","aus"],"Trennbares Verb aufstehen: Ich stehe … auf."],
["A2","G","Die Zugspitze ist der ___ Berg Deutschlands.",["höchste","hohe","höhere","hochste"],"Superlativ von hoch: der höchste."],
["A2","R","Was wünscht man sich vor Silvester? „Einen guten ___!“",["Rutsch","Sprung","Lauf","Flug"],"Zum Jahreswechsel: „Guten Rutsch ins neue Jahr!“"],
["A2","R","„Das ist mir ___.“ (= Das interessiert mich nicht.)",["egal","leer","weit","spät"],"egal = gleichgültig, unwichtig."],
["A2","R","Was sagt man, wenn jemand niest?",["Gesundheit!","Prost!","Gute Reise!","Mahlzeit!"],"Wenn jemand niest, sagt man „Gesundheit!“."],
["A2","R","Wie fragt man höflich nach, wenn man etwas nicht verstanden hat?",["Wie bitte?","Na und?","Was ist los?","Keine Ahnung!"],"„Wie bitte?“ ist die höfliche Rückfrage."],
["A2","R","„Mach’s gut!“ sagt man …",["beim Abschied","bei der Begrüßung","vor dem Essen","beim Arzt"],"„Mach’s gut!“ ist ein freundlicher Abschiedsgruß."],
["A2","P","Kannst du mir ___ den Hausaufgaben helfen?",["bei","zu","für","an"],"jemandem helfen bei + Dativ."],
["A2","P","Ich danke dir ___ das Geschenk.",["für","auf","über","an"],"danken für + Akkusativ."],
["A2","P","Ich interessiere mich ___ Musik.",["für","an","auf","über"],"sich interessieren für + Akkusativ."],
["A2","P","Sie denkt oft ___ ihre Familie.",["an","über","auf","von"],"denken an + Akkusativ."],
["A2","P","Das Kind hat Angst ___ Hunden.",["vor","von","für","über"],"Angst haben vor + Dativ."],
["A2","P","Ich wohne seit zwei Jahren ___ Deutschland.",["in","nach","auf","an"],"wohnen in + Land: in Deutschland."],
["A2","P","Der Zug fährt ___ 8 Uhr ab.",["um","am","im","an"],"Uhrzeit: um 8 Uhr."],
["A2","P","Wir treffen uns ___ Wochenende.",["am","im","um","zu"],"am Wochenende, am Montag, am Abend."],
["A2","P","Ich war letzten Sommer ___ Urlaub in Spanien.",["im","am","um","zu"],"Feste Verbindung: im Urlaub sein."],
["A2","W","Welches Wort bedeutet dasselbe wie „beginnen“?",["anfangen","aufhören","enden","bleiben"],"beginnen = anfangen."],
["A2","W","Ich muss beim Arzt einen Termin ___.",["vereinbaren","stellen","legen","geben"],"Feste Verbindung: einen Termin vereinbaren."],
["A2","W","Was ist ein Synonym für „die Arbeitsstelle“?",["der Arbeitsplatz","die Arbeitslosigkeit","der Feierabend","der Urlaub"],"Arbeitsstelle = Arbeitsplatz."],
["A2","W","Wo kauft man Medikamente?",["in der Apotheke","in der Bäckerei","in der Metzgerei","im Schreibwarenladen"],"Medikamente gibt es in der Apotheke."],
["A2","W","Wenn man eine Wohnung mietet, unterschreibt man einen ___.",["Mietvertrag","Fahrschein","Kassenzettel","Reisepass"],"Der Mietvertrag regelt die Miete einer Wohnung."],
["A2","W","Was ist das Gegenteil von „leicht“ (z. B. eine Aufgabe)?",["schwer","hell","dick","leise"],"leicht ↔ schwer (oder schwierig)."],
["B1","G","Das ist der Mann, ___ ich gestern geholfen habe.",["dem","den","der","dessen"],"helfen + Dativ → Relativpronomen im Dativ: dem."],
["B1","G","Wenn ich Zeit ___, würde ich dich besuchen.",["hätte","habe","hatte","gehabt"],"Irrealer Bedingungssatz: Konjunktiv II – wenn ich Zeit hätte."],
["B1","G","Trotz ___ Regens gingen wir spazieren.",["des","dem","den","der"],"trotz steht in der Standardsprache mit dem Genitiv: trotz des Regens."],
["B1","G","Das Haus ___ 1950 gebaut.",["wurde","wird","hat","worden"],"Vorgangspassiv im Präteritum: wurde + Partizip II."],
["B1","G","Er tut so, ___ er alles wüsste.",["als ob","wie ob","ob","wenn ob"],"Irrealer Vergleich: als ob + Konjunktiv II."],
["B1","G","Ich freue mich ___, dich bald zu sehen.",["darauf","worauf","dafür","damit"],"sich freuen auf → Korrelat darauf + Infinitiv mit zu."],
["B1","G","Der Brief muss heute noch ___ werden.",["abgeschickt","abschicken","abgeschickt worden","abschickt"],"Passiv mit Modalverb: muss + Partizip II + werden."],
["B1","G","Je mehr du übst, ___ besser sprichst du.",["desto","als","so","wie"],"Doppelkonjunktion: je … desto (oder je … umso)."],
["B1","G","Sie sprach so leise, ___ niemand sie verstand.",["dass","damit","als","wodurch"],"Folgesatz: so + Adjektiv …, dass …"],
["B1","R","„Ich drücke dir die ___!“ (= Viel Glück!)",["Daumen","Finger","Hände","Fäuste"],"jemandem die Daumen drücken = jemandem Glück wünschen."],
["B1","R","„Ich verstehe nur ___.“ (= Ich verstehe gar nichts.)",["Bahnhof","Flughafen","Hauptstadt","Haltestelle"],"„Ich verstehe nur Bahnhof“ = Ich verstehe überhaupt nichts."],
["B1","R","„Tomaten auf den Augen haben“ bedeutet …",["etwas Offensichtliches nicht sehen","nach einer langen Nacht müde sein","vor Freude oder Trauer weinen","sehr gern frisches Gemüse essen"],"Wer Tomaten auf den Augen hat, übersieht etwas Offensichtliches."],
["B1","R","„Schwein haben“ bedeutet …",["Glück haben","unordentlich sein","sehr viel essen","einen Bauernhof besitzen"],"Schwein haben = (unverdientes) Glück haben."],
["B1","R","„Da steppt der ___.“ (= Da ist viel los.)",["Bär","Hund","Fuchs","Elefant"],"„Da steppt der Bär“ = Dort ist viel los, die Stimmung ist super."],
["B1","R","„Die Katze im Sack kaufen“ bedeutet …",["etwas ungeprüft kaufen","ein Haustier kaufen","zu viel bezahlen","ein Geheimnis verraten"],"Man kauft etwas, ohne es vorher zu prüfen. (Ein Geheimnis verraten = die Katze aus dem Sack lassen.)"],
["B1","R","„Den Nagel auf den Kopf treffen“ bedeutet …",["genau das Richtige sagen","sich verletzen","einen Fehler machen","handwerklich begabt sein"],"Den Nagel auf den Kopf treffen = den Kern einer Sache genau erfassen."],
["B1","R","„Wie ein Elefant im Porzellanladen“ bedeutet …",["sehr ungeschickt und taktlos","sehr stark und mächtig","sehr langsam und gemütlich","sehr vorsichtig und leise"],"So verhält sich jemand, der plump und ohne Feingefühl vorgeht."],
["B1","P","Er spricht oft ___ seine Arbeit.",["über","von","mit","an"],"sprechen über + Akkusativ. Mit von hieße es: von seiner Arbeit."],
["B1","P","Ich freue mich schon ___ die Ferien.",["auf","über","an","für"],"sich freuen auf = Vorfreude auf etwas Kommendes; sich freuen über = über etwas, das schon da ist."],
["B1","P","Ich ärgere mich ___ den Lärm.",["über","auf","an","mit"],"sich ärgern über + Akkusativ."],
["B1","P","Ich bin stolz ___ meinen Bruder.",["auf","über","an","für"],"stolz sein auf + Akkusativ."],
["B1","P","Das hängt ___ Wetter ab.",["vom","am","auf dem","mit dem"],"abhängen von + Dativ."],
["B1","P","Ich beschäftige mich seit Jahren ___ diesem Thema.",["mit","an","über","für"],"sich beschäftigen mit + Dativ."],
["B1","P","Er nimmt ___ einem Deutschkurs teil.",["an","bei","in","mit"],"teilnehmen an + Dativ."],
["B1","P","Ich habe mich ___ die laute Musik beschwert.",["über","gegen","an","auf"],"sich beschweren über + Akkusativ."],
["B1","P","Die Firma besteht ___ fünf Abteilungen.",["aus","von","in","mit"],"bestehen aus + Dativ."],
["B1","P","Er hat sich ___ seinen Fehler entschuldigt.",["für","über","um","an"],"sich entschuldigen für + Akkusativ."],
["B1","P","Ich habe mich schnell ___ die neue Umgebung gewöhnt.",["an","auf","mit","zu"],"sich gewöhnen an + Akkusativ."],
["B1","W","Eine Entscheidung ___",["treffen","machen","stellen","geben"],"Nomen-Verb-Verbindung: eine Entscheidung treffen (nicht „machen“!)."],
["B1","W","Eine Frage ___",["stellen","machen","fragen","setzen"],"Nomen-Verb-Verbindung: eine Frage stellen."],
["B1","W","Was ist das Gegenteil von „erlauben“?",["verbieten","gestatten","zulassen","genehmigen"],"erlauben ↔ verbieten. Die anderen Wörter sind Synonyme von erlauben."],
["B1","W","Was bedeutet „der Feierabend“?",["das Ende des Arbeitstages","eine Party am Abend","ein gesetzlicher Feiertag","der Abend vor einem Fest"],"Feierabend = die Zeit nach dem Ende der Arbeit."],
["B1","W","Beim Amt einen Antrag ___",["stellen","machen","geben","legen"],"Nomen-Verb-Verbindung: einen Antrag stellen."],
["B1","W","Was ist ein Synonym für „zuverlässig“?",["verlässlich","zufällig","zurückhaltend","zögerlich"],"zuverlässig = verlässlich."],
["B2","G","Die ___ Preise ärgern viele Kunden.",["ständig steigenden","ständig gestiegen","ständig steigende","ständig steigender"],"Partizip I als Attribut; nach „die“ im Plural endet es auf -en."],
["B2","G","Der Minister sagte, er ___ keine Zeit.",["habe","haben","hätten","habt"],"Indirekte Rede: Konjunktiv I – er habe (3. Person Singular)."],
["B2","G","Was bedeutet „Das Problem lässt sich leicht lösen“?",["Das Problem ist leicht zu lösen.","Das Problem muss leicht gelöst werden.","Das Problem lässt jemanden leicht lösen.","Das Problem hat leicht zu lösen."],"sich lassen + Infinitiv = sein + zu + Infinitiv (Möglichkeit)."],
["B2","G","Kaum ___ er zu Hause angekommen, klingelte das Telefon.",["war","ist","hatte","wurde"],"Plusquamperfekt mit sein: war angekommen."],
["B2","G","„Nachdem er das Studium abgeschlossen hatte …“ – nominal: „___ Abschluss seines Studiums …“",["Nach","Seit","Während","Bis"],"Nominalisierung: nachdem → nach + Dativ."],
["B2","R","„Jemandem einen Bären aufbinden“ bedeutet …",["jemandem eine Lüge erzählen","jemandem beim Umzug helfen","jemanden fesseln","jemandem ein Geschenk machen"],"Jemandem einen Bären aufbinden = jemandem etwas Unwahres erzählen."],
["B2","R","„Ich glaub, mein ___ pfeift!“ (Ausdruck von Empörung oder Überraschung)",["Schwein","Hund","Vogel","Pferd"],"„Ich glaub, mein Schwein pfeift!“ = Das gibt es doch nicht!"],
["B2","R","„Ins Fettnäpfchen treten“ bedeutet …",["etwas Peinliches, Taktloses sagen","beim Kochen Fett verschütten","durch fettes Essen zunehmen","ein großes Risiko eingehen"],"Ins Fettnäpfchen treten = sich ungeschickt und taktlos verhalten."],
["B2","R","„Etwas auf die lange Bank schieben“ bedeutet …",["etwas aufschieben","etwas verstecken","etwas gründlich prüfen","sich ausruhen"],"Etwas auf die lange Bank schieben = etwas immer wieder verschieben."],
["B2","R","„Jemandem reinen Wein einschenken“ bedeutet …",["jemandem offen die Wahrheit sagen","jemanden zum Weintrinken einladen","jemanden heimlich betrügen","jemanden übertrieben loben"],"Jemandem reinen Wein einschenken = offen die Wahrheit sagen."],
["B2","R","„Jemandem auf den Keks gehen“ bedeutet …",["jemanden nerven","jemanden besuchen","jemandem Süßes schenken","jemanden überholen"],"Jemandem auf den Keks gehen = jemandem lästig sein."],
["B2","R","„Etwas ist nicht das Gelbe vom Ei“ bedeutet …",["etwas ist nicht optimal","etwas ist ausgezeichnet","etwas ist verdorben","etwas ist feige"],"Nicht das Gelbe vom Ei = nicht besonders gut."],
["B2","R","„Jemandem den Rücken stärken“ bedeutet …",["jemanden unterstützen","jemanden massieren","jemanden kritisieren","jemanden verlassen"],"Jemandem den Rücken stärken = jemandem Rückhalt geben."],
["B2","R","„Sich ins eigene Fleisch schneiden“ bedeutet …",["sich selbst schaden","sich beim Kochen verletzen","Vegetarier werden","sich verteidigen"],"Mit einer Handlung schadet man sich selbst."],
["B2","R","„Auf dem Holzweg sein“ bedeutet …",["sich irren","im Wald spazieren gehen","arbeitslos sein","auf dem richtigen Weg sein"],"Auf dem Holzweg sein = einen falschen Gedanken verfolgen."],
["B2","P","Es kommt ganz ___ die Situation an.",["auf","an","um","zu"],"es kommt auf etwas an = es hängt von etwas ab."],
["B2","P","Es handelt sich ___ ein Missverständnis.",["um","über","von","an"],"es handelt sich um + Akkusativ = es geht um."],
["B2","P","Sie hat trotz aller Probleme ___ ihrem Plan festgehalten.",["an","auf","bei","mit"],"festhalten an + Dativ."],
["B2","P","Niemand zweifelt ___ seiner Ehrlichkeit.",["an","über","auf","von"],"zweifeln an + Dativ."],
["B2","P","Das Medikament wirkt sich positiv ___ den Schlaf aus.",["auf","an","über","für"],"sich auswirken auf + Akkusativ."],
["B2","P","Sie hat ___ ihren Anspruch auf Entschädigung verzichtet.",["auf","an","über","von"],"verzichten auf + Akkusativ."],
["B2","W","Kritik ___",["üben","machen","tun","spielen"],"Nomen-Verb-Verbindung: Kritik üben (an + Dativ)."],
["B2","W","Ein neues Gesetz tritt in ___.",["Kraft","Macht","Stärke","Wirkung"],"in Kraft treten = gültig werden."],
["B2","W","Was bedeutet „allmählich“?",["nach und nach","sofort, sogleich","plötzlich","niemals"],"allmählich = langsam, schrittweise."],
["B2","W","Auf andere Menschen Rücksicht ___",["nehmen","machen","geben","halten"],"Nomen-Verb-Verbindung: Rücksicht nehmen auf."],
["B2","W","Was bedeutet „umfassend“?",["vollständig, weitreichend","kompliziert, umständlich","ungefähr, nicht genau","eingekreist, umzingelt"],"umfassend = alles einschließend, vollständig."],
["B2","W","Die Firma stellt den Mitarbeitern Laptops zur ___.",["Verfügung","Benutzung","Bereitschaft","Ausstattung"],"etwas zur Verfügung stellen = bereitstellen."],
["B2","W","Was bedeutet „nachhaltig“?",["dauerhaft und umweltschonend","erst später, nachträglich","nicht sorgfältig, nachlässig","nur für kurze Zeit wirksam"],"nachhaltig = auf lange Sicht wirksam, schonend für Ressourcen."],
["B2","W","Wir sollten auch andere Möglichkeiten in Betracht ___.",["ziehen","nehmen","stellen","bringen"],"in Betracht ziehen = berücksichtigen."],
["B2","W","Was bedeutet „die Voraussetzung“?",["die Bedingung","die Vorhersage","die Vorstellung","die Vorsicht"],"Voraussetzung = Bedingung, die erfüllt sein muss."],
["B2","W","Im Meeting möchte ich einige Bedenken ___.",["äußern","sprechen","reden","erzählen"],"Feste Verbindung: Bedenken äußern."],
["B2","W","Was bedeutet „etwas in Kauf nehmen“?",["einen Nachteil bewusst akzeptieren","etwas im Geschäft einkaufen","etwas für kurze Zeit mieten","ein Angebot klar ablehnen"],"Man akzeptiert einen Nachteil, um etwas anderes zu erreichen."],
["C1","G","Er hätte das Problem lösen ___.",["können","gekonnt","zu können","könnte"],"Ersatzinfinitiv: Bei zwei Infinitiven steht „können“ statt „gekonnt“."],
["C1","G","Er tat so, als ___ er mich nicht gesehen.",["hätte","hat","hatte","wäre"],"als (ohne ob) + Konjunktiv, das Verb steht direkt nach als: als hätte er … (auch möglich: als habe er …)."],
["C1","G","Er ist nicht gekommen – er ___ den Termin wohl vergessen ___.",["wird … haben","hat … werden","ist … worden","wurde … haben"],"Futur II drückt eine Vermutung über die Vergangenheit aus."],
["C1","G","Der Fehler ___ früher entdeckt werden müssen.",["hätte","wäre","ist","würde"],"Konjunktiv II der Vergangenheit + Passiv + Modalverb: hätte … entdeckt werden müssen."],
["C1","G","Was bedeutet „die zu erledigenden Aufgaben“?",["die Aufgaben, die erledigt werden müssen","die Aufgaben, die bereits erledigt wurden","die Aufgaben, die gerade erledigt werden","die Aufgaben, die niemand erledigen kann"],"Gerundivum (zu + Partizip I) = etwas, das getan werden muss oder kann."],
["C1","G","___ man das Angebot rechtzeitig angenommen, wäre alles anders gekommen.",["Hätte","Wäre","Wenn","Würde"],"Bedingungssatz ohne wenn: Das Verb steht an erster Stelle."],
["C1","G","___ der steigenden Kosten muss das Projekt neu bewertet werden.",["Angesichts","Anlässlich","Mittels","Zwecks"],"angesichts + Genitiv = im Hinblick auf eine Tatsache."],
["C1","G","Der Antrag ist bis Freitag ___.",["einzureichen","eingereicht zu","einreichen zu","zu einreichen"],"sein + zu + Infinitiv drückt eine Notwendigkeit aus; bei trennbaren Verben steht zu in der Mitte."],
["C1","G","Die Sprecherin betonte, man ___ alles getan, um den Schaden zu begrenzen.",["habe","haben","hätte gehabt","wird"],"Indirekte Rede in der Vergangenheit: Konjunktiv I – man habe getan."],
["C1","G","Ungeachtet ___ Warnungen fuhr er weiter.",["aller","allen","alle","allem"],"ungeachtet + Genitiv: ungeachtet aller Warnungen."],
["C1","R","„Mit jemandem ein Hühnchen zu rupfen haben“ bedeutet …",["mit jemandem noch etwas klären müssen","mit jemandem zusammen kochen","mit jemandem eng befreundet sein","jemandem noch Geld schulden"],"Man hat mit jemandem noch einen (unangenehmen) Streitpunkt zu klären."],
["C1","R","„Etwas über den grünen Klee loben“ bedeutet …",["etwas übertrieben loben","etwas ehrlich loben","etwas heimlich kritisieren","etwas in der Natur feiern"],"Über den grünen Klee loben = übermäßig loben."],
["C1","R","„Jemandem nicht das Wasser reichen können“ bedeutet …",["jemandem weit unterlegen sein","unhöflich zu jemandem sein","jemandem nicht helfen wollen","geizig sein"],"Man kommt an die Fähigkeiten eines anderen bei Weitem nicht heran."],
["C1","R","„Sich mit fremden Federn schmücken“ bedeutet …",["fremde Leistungen als eigene ausgeben","sich besonders elegant kleiden","mit seinem großen Reichtum angeben","anderen etwas Schönes schenken"],"Man gibt die Leistung anderer als eigene aus."],
["C1","R","„Das ist Jacke wie Hose“ bedeutet …",["Das macht keinen Unterschied.","Die Kleidung passt perfekt zusammen.","Das ist altmodisch und unpraktisch.","Das ist völlig widersprüchlich."],"Jacke wie Hose = beides ist gleich, es spielt keine Rolle."],
["C1","R","„Jemandem den Wind aus den Segeln nehmen“ bedeutet …",["jemandem die Argumente vorwegnehmen","jemanden in einem Streit beruhigen","jemandem beim Segeln helfen","jemanden zur Eile antreiben"],"Man entzieht jemandem die Grundlage für sein Vorgehen."],
["C1","R","„Etwas an die große Glocke hängen“ bedeutet …",["etwas überall herumerzählen","in der Kirche Lärm machen","ein Geheimnis gut bewahren","in einer Kirche heiraten"],"Etwas an die große Glocke hängen = etwas öffentlich bekannt machen."],
["C1","R","„Jemandem einen Strich durch die Rechnung machen“ bedeutet …",["jemandes Pläne durchkreuzen","jemandem beim Rechnen helfen","jemandem die Schulden erlassen","jemanden betrügen"],"Man verhindert, dass jemandes Plan aufgeht."],
["C1","R","„Den Teufel an die Wand malen“ bedeutet …",["das Schlimmste befürchten","laut und heftig fluchen","jemanden dreist anlügen","eine Wohnung renovieren"],"Man malt sich Unheil aus und spricht es aus."],
["C1","R","„Mit jemandem unter einer Decke stecken“ bedeutet …",["heimlich gemeinsame Sache machen","mit jemandem verheiratet sein","nachts im kalten Bett frieren","sich vor jemandem verstecken"],"Unter einer Decke stecken = gemeinsame Sache machen (meist negativ)."],
["C1","P","Die Kosten belaufen sich ___ 500 Euro.",["auf","an","um","über"],"sich belaufen auf + Akkusativ = betragen."],
["C1","P","Die Ergebnisse lassen ___ eine Verbesserung schließen.",["auf","an","zu","über"],"schließen lassen auf + Akkusativ = darauf hindeuten."],
["C1","P","Die Bewerberin verfügt ___ umfangreiche Erfahrungen.",["über","an","mit","von"],"verfügen über + Akkusativ = besitzen."],
["C1","P","Die Firma hat ___ dem Vorhaben Abstand genommen.",["von","vor","an","aus"],"Abstand nehmen von + Dativ = auf etwas verzichten."],
["C1","P","Nach langem Zögern hat er sich ___ einen Kompromiss eingelassen.",["auf","an","in","mit"],"sich einlassen auf + Akkusativ."],
["C1","P","Die Studie zielt ___ ab, die Ursachen zu klären.",["darauf","daran","dazu","damit"],"abzielen auf → Korrelat darauf + Infinitiv mit zu."],
["C1","P","Die Entscheidung beruht ___ falschen Annahmen.",["auf","an","in","aus"],"beruhen auf + Dativ."],
["C1","P","Das Projekt scheiterte ___ mangelnder Finanzierung.",["an","auf","mit","durch"],"scheitern an + Dativ."],
["C1","W","Was ist ein Synonym für „unentbehrlich“?",["unverzichtbar","unerträglich","unauffällig","unbestimmt"],"unentbehrlich = unverzichtbar."],
["C1","W","Jeder kann einen Beitrag zum Umweltschutz ___.",["leisten","machen","tun","stellen"],"Nomen-Verb-Verbindung: einen Beitrag leisten."],
["C1","W","Was bedeutet „etwas beanstanden“?",["etwas bemängeln, reklamieren","etwas offiziell beantragen","etwas fest beabsichtigen","etwas schriftlich bestätigen"],"beanstanden = einen Mangel kritisieren."],
["C1","W","Was bedeutet „lapidar“?",["kurz und knapp, nüchtern","hart wie Stein","nachlässig, ungenau","feierlich und festlich"],"lapidar = knapp und sachlich formuliert."],
["C1","W","Was bedeutet „obsolet“?",["überholt, veraltet","dringend notwendig","geheim, heimlich","sehr gefährlich"],"obsolet = veraltet, überflüssig geworden."],
["C1","W","Was bedeutet „ambivalent“?",["zwiespältig, widersprüchlich","klar und völlig eindeutig","in zwei Sprachen, zweisprachig","ganz gleichgültig, egal"],"ambivalent = zwiespältig, mit gegensätzlichen Gefühlen."],
["C1","W","Ein Vorhaben in die Tat ___",["umsetzen","setzen","bringen","stellen"],"etwas in die Tat umsetzen = etwas verwirklichen."]
];
const QUIZZES = {
a2: {name: "Bis A2", range: "A1 → A2", desc: "Für Anfänger", seq: ["A1","A1","A1","A1","A1","A1","A1","A1","A2","A2","A2","A2","A2","A2","A2"]},
b1: {name: "Bis B1", range: "A1 → B1", desc: "Grundstufe", seq: ["A1","A1","A2","A2","A2","A2","A2","B1","B1","B1","B1","B1","B1","B1","B1"]},
b2: {name: "Bis B2", range: "A1 → B2", desc: "Mittelstufe", seq: ["A1","A1","A2","A2","A2","B1","B1","B1","B1","B1","B2","B2","B2","B2","B2"]},
c1: {name: "Bis C1", range: "A2 → C1", desc: "Fortgeschrittene", seq: ["A2","A2","B1","B1","B1","B1","B2","B2","B2","B2","B2","C1","C1","C1","C1"]}
};
</script>
<script>
"use strict";
const PRIZES=[50,100,200,300,500,1000,2000,4000,8000,16000,32000,64000,125000,500000,1000000];
const SAFE=[4,9];
const FRIENDS=[
{name:"Oma Helga",role:"pensionierte Deutschlehrerin"},
{name:"Jonas",role:"dein Kollege aus Köln"},
{name:"Frau Schmidt",role:"deine Kursleiterin"},
{name:"Lukas",role:"Germanistik-Student"},
{name:"Tante Birgit",role:"Kreuzworträtsel-Profi"}
];
const fmt=n=>n===1000000?"1 MILLION €":n.toLocaleString("de-DE")+" €";
const num=n=>n.toLocaleString("de-DE");
const $=s=>document.querySelector(s);
const $$=s=>[...document.querySelectorAll(s)];
const rnd=(a,b)=>a+Math.random()*(b-a);
const pick=a=>a[Math.floor(Math.random()*a.length)];
function shuffle(a){a=a.slice();for(let i=a.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[a[i],a[j]]=[a[j],a[i]]}return a}
const store={get(k){try{return JSON.parse(localStorage.getItem(k))}catch(e){return null}},set(k,v){try{localStorage.setItem(k,JSON.stringify(v))}catch(e){}},del(k){try{localStorage.removeItem(k)}catch(e){}}};
const ss={get(k){try{return JSON.parse(sessionStorage.getItem(k))}catch(e){return null}},set(k,v){try{sessionStorage.setItem(k,JSON.stringify(v))}catch(e){}},del(k){try{sessionStorage.removeItem(k)}catch(e){}}};
function esc(s){return String(s).replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]))}
function show(id){["start","game","host","player"].forEach(s=>$("#"+s).classList.toggle("hidden",s!==id))}
function sub(sec,id){$$("#"+sec+" [data-view]").forEach(el=>el.classList.toggle("hidden",el.id!==id))}
let scale=store.get("wwm_scale")||1;
function setScale(v){scale=Math.min(1.6,Math.max(.7,Math.round(v*100)/100));document.documentElement.style.setProperty("--scale",scale);store.set("wwm_scale",scale)}
setScale(scale);
function toggleFullscreen(){
try{
if(!document.fullscreenElement)document.documentElement.requestFullscreen();
else document.exitFullscreen();
}catch(e){}
}
let muted=!!store.get("wwm_muted"),actx=null;
function tone(freq,dur,type="sine",when=0,vol=.15){
if(muted)return;
try{
actx=actx||new (window.AudioContext||window.webkitAudioContext)();
const t=actx.currentTime+when,o=actx.createOscillator(),g=actx.createGain();
o.type=type;o.frequency.setValueAtTime(freq,t);
g.gain.setValueAtTime(0,t);g.gain.linearRampToValueAtTime(vol,t+.02);g.gain.exponentialRampToValueAtTime(.001,t+dur);
o.connect(g).connect(actx.destination);o.start(t);o.stop(t+dur+.05);
}catch(e){}
}
const sfx={
select(){tone(660,.12,"triangle")},
lock(){tone(220,.6,"sawtooth",0,.06);tone(330,.6,"sine",0,.08)},
correct(){[523,659,784,1047].forEach((f,i)=>tone(f,.35,"triangle",i*.11,.14))},
wrong(){tone(196,.5,"sawtooth",0,.1);tone(155,.8,"sawtooth",.25,.1)},
joker(){tone(880,.15,"sine");tone(1175,.25,"sine",.12)},
win(){[523,659,784,1047,784,1047,1319].forEach((f,i)=>tone(f,.4,"triangle",i*.14,.14))}
};
let S=null;
function buildGame(key){
const seq=QUIZZES[key].seq,used=new Set(),qs=[];
seq.forEach(lv=>{
let pool=POOL.filter(p=>p[0]===lv&&!used.has(p));
const lastCat=qs.length?qs[qs.length-1].cat:null;
const varied=pool.filter(p=>p[1]!==lastCat);
if(varied.length)pool=varied;
const item=pick(pool);used.add(item);
const [level,cat,q,ans,expl]=item;
const order=shuffle([0,1,2,3]);
qs.push({level,cat,q,answers:order.map(i=>ans[i]),correct:order.indexOf(0),expl});
});
return {quiz:key,qs,level:0,selected:null,busy:false,removed:[],used:{fifty:false,phone:false,audience:false}};
}
function renderStart(){
const list=$("#quizList");list.innerHTML="";
const best=store.get("wwm_best2")||{};
Object.entries(QUIZZES).forEach(([k,q])=>{
const b=document.createElement("button");b.className="quiz";
b.innerHTML=`<div class="qn">${q.name}</div><div class="qr">${q.range}</div><div class="qd">${q.desc} · 15 Fragen</div><div class="best">${best[k]?"Rekord: "+fmt(best[k]):""}</div>`;
b.onclick=()=>startGame(k);
list.appendChild(b);
});
}
function quizName(k){return QUIZZES[k].name+" ("+QUIZZES[k].range+")"}
function startGame(k){
S=buildGame(k);closeModal();
show("game");
["ll5050","llPhone","llAudience"].forEach(id=>{$("#"+id).classList.remove("used");$("#"+id).disabled=false});
showQuestion();
window.scrollTo(0,0);
}
function goHome(){closeModal();show("start");renderStart();S=null;window.scrollTo(0,0);if(!store.get("wwm_host_saved"))$("#mpResume").classList.add("hidden")}
function renderLadder(){
const ol=$("#ladderList");ol.innerHTML="";
PRIZES.forEach((p,i)=>{
const li=document.createElement("li");
if(SAFE.includes(i))li.classList.add("safe");
if(i<S.level)li.classList.add("done");
if(i===S.level)li.classList.add("current");
li.innerHTML=`<span class="n">${i+1}</span><span class="lv">${S.qs[i].level}</span><span class="amt">${fmt(p)}</span>`;
ol.appendChild(li);
});
}
function renderPrize(){
const Q=S.qs[S.level];
$("#pLabel").textContent=`Frage ${S.level+1} von 15`;
$("#pAmount").textContent=fmt(PRIZES[S.level]);
$("#pMeta").textContent=`${Q.level} · ${CATS[Q.cat]}`+(S.level>0?` · gesichert: ${fmt(safeAmount(S.level))}`:"");
}
function showQuestion(){
const Q=S.qs[S.level];
S.selected=null;S.busy=false;S.removed=[];
$("#qText").textContent=Q.q;
$$("#game .answer").forEach((el,i)=>{el.className="hex answer";el.querySelector(".txt").textContent=Q.answers[i]});
$("#hint").textContent="";
$("#feedback").classList.add("hidden");
setActions([]);
$("#quitBtn").disabled=false;
renderLadder();renderPrize();updateLifelines();
}
function setActions(list){
const a=$("#actions");a.innerHTML="";
list.forEach(([label,fn,cls])=>{const b=document.createElement("button");b.className="btn "+(cls||"");b.textContent=label;b.onclick=fn;a.appendChild(b)});
}
function updateLifelines(){
const map={fifty:"ll5050",phone:"llPhone",audience:"llAudience"};
Object.entries(map).forEach(([k,id])=>{const b=$("#"+id);b.classList.toggle("used",S.used[k]);b.disabled=S.used[k]||S.busy});
}
function selectAnswer(i){
if(!S||S.busy||S.removed.includes(i))return;
if(!$("#modal").classList.contains("hidden"))return;
S.selected=i;sfx.select();
$$("#game .answer").forEach((el,j)=>el.classList.toggle("selected",j===i));
$("#hint").textContent="Ist das Ihre endgültige Antwort?";
setActions([["Ja, einloggen ("+"ABCD"[i]+")",lockIn,"gold"],["Nein, nochmal überlegen",unselect,"ghost"]]);
}
function unselect(){
if(!S||S.busy)return;
S.selected=null;$$("#game .answer").forEach(el=>el.classList.remove("selected"));
$("#hint").textContent="";setActions([]);
}
function lockIn(){
if(!S||S.busy||S.selected===null)return;
S.busy=true;updateLifelines();$("#quitBtn").disabled=true;
const i=S.selected,Q=S.qs[S.level],els=$$("#game .answer");
els.forEach(el=>el.classList.add("disabled"));
els[i].classList.remove("selected");els[i].classList.add("locked");
$("#hint").textContent="Eingeloggt …";setActions([]);sfx.lock();
const wait=1000+S.level*150;
setTimeout(()=>{
els[Q.correct].classList.remove("locked");
els[Q.correct].classList.add("correct","flash");
if(i===Q.correct){sfx.correct();onCorrect();}
else{els[i].classList.remove("locked");els[i].classList.add("wrong");sfx.wrong();onWrong();}
},wait);
}
function showFeedback(cls,title){
const Q=S.qs[S.level],fb=$("#feedback");
fb.innerHTML=`<div class="fb-title ${cls}">${esc(title)}</div>💡 ${esc(Q.expl)}`;
fb.classList.remove("hidden");
}
function onCorrect(){
showFeedback("ok","✔ Richtig!");
const won=PRIZES[S.level];
if(S.level===14){
$("#hint").textContent="🎉 MILLIONÄR! 🎉";
saveBest(won);sfx.win();confetti();
setTimeout(()=>endModal(won,"🏆 Herzlichen Glückwunsch!","Alle 15 Fragen richtig – Deutsch-Millionär!"),1400);
return;
}
const safeMsg=SAFE.includes(S.level)?" – Sicherheitsstufe erreicht!":"";
$("#hint").textContent=`Richtig! ${fmt(won)}${safeMsg}`;
setActions([[`Weiter zur Frage um ${fmt(PRIZES[S.level+1])} →`,()=>{S.level++;showQuestion();},"gold"]]);
}
function safeAmount(level){if(level>9)return PRIZES[9];if(level>4)return PRIZES[4];return 0}
function onWrong(){
const Q=S.qs[S.level];
showFeedback("bad","✘ Leider falsch. Richtig ist "+"ABCD"[Q.correct]+": "+Q.answers[Q.correct]);
const won=safeAmount(S.level);saveBest(won);
$("#hint").textContent="Leider falsch!";
setActions([["Ergebnis anzeigen",()=>endModal(won,"Leider verloren",won?`Dank der Sicherheitsstufe gibt es ${fmt(won)}.`:"Diesmal leider kein Gewinn. Nochmal versuchen!"),"gold"]]);
}
function quit(){
if(!S||S.busy)return;
const won=S.level>0?PRIZES[S.level-1]:0;
openModal(`<h2>Aussteigen?</h2><p>Wer jetzt aufhört, nimmt mit:</p><div class="big">${fmt(won)}</div>
<div class="btns"><button class="btn gold" id="mQuitYes">Ja, aussteigen</button><button class="btn" id="mQuitNo">Weiterspielen</button></div>`);
$("#mQuitNo").onclick=closeModal;
$("#mQuitYes").onclick=()=>{
const Q=S.qs[S.level];S.busy=true;saveBest(won);updateLifelines();
const els=$$("#game .answer");els.forEach(el=>el.classList.add("disabled"));els[Q.correct].classList.add("correct");
closeModal();showFeedback("","Die richtige Antwort wäre "+"ABCD"[Q.correct]+" gewesen.");
endModal(won,"Clever ausgestiegen!",`Gewinn: ${fmt(won)}.`);
};
}
function saveBest(won){const b=store.get("wwm_best2")||{};if(!b[S.quiz]||won>b[S.quiz]){b[S.quiz]=won;store.set("wwm_best2",b)}}
function endModal(won,title,text){
openModal(`<h2>${title}</h2><div class="big">${fmt(won)}</div><p>${text}</p><p style="margin-top:.5rem;color:var(--muted);font-size:1rem">${quizName(S.quiz)} · Frage ${S.level+1} von 15</p>
<div class="btns"><button class="btn gold" id="mAgain">Nochmal spielen</button><button class="btn" id="mHome">Anderes Niveau</button><button class="btn ghost" id="mStay">Frage ansehen</button></div>`);
$("#mAgain").onclick=()=>startGame(S.quiz);
$("#mHome").onclick=goHome;
$("#mStay").onclick=()=>{closeModal();$("#hint").textContent="Spiel beendet";setActions([["Nochmal spielen",()=>startGame(S.quiz),"gold"],["Anderes Niveau",goHome,""]]);};
}
function fifty(){
if(!S||S.busy||S.used.fifty)return;
S.used.fifty=true;sfx.joker();
const Q=S.qs[S.level];
const wrong=shuffle([0,1,2,3].filter(i=>i!==Q.correct)).slice(0,2);
S.removed=wrong;
wrong.forEach(i=>{$$("#game .answer")[i].classList.add("hidden50");if(S.selected===i)unselect();});
updateLifelines();
}
function remaining(){return [0,1,2,3].filter(i=>!S.removed.includes(i))}
function phone(){
if(!S||S.busy||S.used.phone)return;
S.used.phone=true;updateLifelines();sfx.joker();
const Q=S.qs[S.level],f=pick(FRIENDS),L=S.level;
const pCorrect=L<5?.95:L<10?.78:.58;
const rem=remaining();
const isRight=Math.random()<pCorrect;
const guess=isRight?Q.correct:pick(rem.filter(i=>i!==Q.correct));
const conf=isRight?(L<5?pick(["Das ist ganz sicher","Hundertprozentig"]):L<10?pick(["Ich bin mir ziemlich sicher","Ich würde sagen"]):pick(["Ich glaube","Ich tippe auf","Schwierig … vielleicht"]))
:(L<10?pick(["Ich glaube","Ich würde sagen"]):pick(["Puh, keine Ahnung … ich rate mal","Vielleicht"]));
let t=30,timer=null,done=false;
openModal(`<h2>📞 Telefonjoker</h2><p>Anruf bei <b>${f.name}</b> – ${f.role}.</p><div class="timer" id="pTimer">30</div>
<p class="phonemsg" id="phMsg"><span class="dots">${f.name} überlegt</span></p>
<div class="btns"><button class="btn gold" id="pClose">Auflegen</button></div>`);
timer=setInterval(()=>{t--;const el=$("#pTimer");if(el)el.textContent=t;if(t<=0)clearInterval(timer)},1000);
setTimeout(()=>{
if(done)return;
const msg=$("#phMsg");if(!msg)return;
msg.innerHTML=`„${conf}, es ist <b>${"ABCD"[guess]}: ${esc(Q.answers[guess])}</b>.“`;
clearInterval(timer);
},rnd(2500,4500));
$("#pClose").onclick=()=>{done=true;clearInterval(timer);closeModal()};
}
function audience(){
if(!S||S.busy||S.used.audience)return;
S.used.audience=true;updateLifelines();sfx.joker();
const Q=S.qs[S.level],L=S.level,rem=remaining();
let pc=L<5?rnd(62,88):L<10?rnd(42,66):rnd(30,50);
if(rem.length===2)pc=Math.min(95,pc+rnd(10,20));
const vals=[0,0,0,0];vals[Q.correct]=pc;
const others=rem.filter(i=>i!==Q.correct);
const left=100-pc,w=others.map(()=>Math.random()+.2),sw=w.reduce((a,b)=>a+b,0);
others.forEach((i,k)=>vals[i]=left*w[k]/sw);
const r=vals.map(Math.round);r[Q.correct]+=100-r.reduce((a,b)=>a+b,0);
openModal(`<h2>👥 Publikumsjoker</h2><p>So hat das Publikum abgestimmt:</p>
<div class="bars">${[0,1,2,3].map(i=>`<div class="bar"><div class="pct" id="pp${i}"></div><div class="fill" id="pb${i}"></div></div>`).join("")}</div>
<div class="barlabels"><span>A</span><span>B</span><span>C</span><span>D</span></div>
<div class="btns"><button class="btn gold" id="aClose">Danke!</button></div>`);
setTimeout(()=>{r.forEach((v,i)=>{const b=$("#pb"+i);if(b)b.style.height=Math.max(v,0)+"%"})},60);
setTimeout(()=>{r.forEach((v,i)=>{const p=$("#pp"+i);if(p)p.textContent=rem.includes(i)?v+"%":""})},1400);
$("#aClose").onclick=closeModal;
}
function openModal(html){$("#modalCard").innerHTML=html;$("#modal").classList.remove("hidden");const b=$("#modalCard .btn.gold");if(b)b.focus()}
function closeModal(){$("#modal").classList.add("hidden");$("#modalCard").innerHTML=""}
function confetti(){
const cols=["#ffb000","#4be05a","#5b8cff","#ff5a5a","#fff"];
for(let i=0;i<140;i++){const c=document.createElement("div");c.className="confetti";c.style.left=Math.random()*100+"vw";c.style.background=pick(cols);
c.style.animationDuration=rnd(2.5,5)+"s";c.style.animationDelay=rnd(0,1.5)+"s";document.body.appendChild(c);setTimeout(()=>c.remove(),7000)}
}
// ===== Multiplayer =====
const ONLINE=location.protocol==="http:"||location.protocol==="https:";
const MP={ws:null,role:null,st:null,queue:[],deadline:0,limit:1,tick:null,lastKey:"",lastMsg:0,myAns:null,wl:null};
async function wake(){
try{
if("wakeLock" in navigator&&!MP.wl&&document.visibilityState==="visible"){
MP.wl=await navigator.wakeLock.request("screen");
MP.wl.addEventListener("release",()=>{MP.wl=null});
}
}catch(e){MP.wl=null}
}
function qrSrc(url){return "/qr.svg?d="+encodeURIComponent(url)}
function connMsg(t){const el=$("#connMsg");el.textContent=t||"";el.classList.toggle("hidden",!t)}
function mpConnect(){
if(MP.ws&&(MP.ws.readyState===0||MP.ws.readyState===1))return;
const ws=new WebSocket((location.protocol==="https:"?"wss://":"ws://")+location.host+"/ws");
MP.ws=ws;
ws.onopen=()=>{
connMsg("");MP.lastMsg=Date.now();
const h=ss.get("wwm_host"),p=ss.get("wwm_player");
if(MP.role==="host"&&h)ws.send(JSON.stringify({t:"hostResume",pin:h.pin,hostKey:h.hostKey}));
else if(MP.role==="player"&&p)ws.send(JSON.stringify({t:"resume",pin:p.pin,pid:p.pid,key:p.key}));
while(MP.queue.length)ws.send(MP.queue.shift());
};
ws.onmessage=e=>{MP.lastMsg=Date.now();let m;try{m=JSON.parse(e.data)}catch(x){return}onMsg(m)};
ws.onclose=()=>{
if(MP.ws!==ws)return;
MP.ws=null;
if(MP.role){connMsg("Verbindung unterbrochen – neuer Versuch …");setTimeout(mpConnect,1500)}
};
}
function mpSend(o){const s=JSON.stringify(o);if(MP.ws&&MP.ws.readyState===1)MP.ws.send(s);else{MP.queue.push(s);mpConnect()}}
function mpReconnect(){const w=MP.ws;MP.ws=null;try{if(w)w.close()}catch(e){}if(MP.role)mpConnect()}
setInterval(()=>{
if(!MP.ws||MP.ws.readyState!==1)return;
if(Date.now()-MP.lastMsg>60000){mpReconnect();return}
MP.ws.send('{"t":"ping"}');
},20000);
document.addEventListener("visibilitychange",()=>{
if(document.hidden||!MP.role)return;
wake();
if(!MP.ws||MP.ws.readyState>1)mpConnect();
else if(MP.ws.readyState===1){MP.ws.send('{"t":"sync"}');if(Date.now()-MP.lastMsg>30000)setTimeout(()=>{if(Date.now()-MP.lastMsg>30000)mpReconnect()},4000)}
});
function mpLeave(){
MP.role=null;MP.st=null;MP.lastKey="";MP.myAns=null;clearInterval(MP.tick);
ss.del("wwm_host");ss.del("wwm_player");store.del("wwm_host_saved");
try{if(MP.wl)MP.wl.release()}catch(e){}MP.wl=null;
if(MP.ws){const w=MP.ws;MP.ws=null;try{w.close()}catch(e){}}
connMsg("");
}
function onMsg(m){
if(m.t==="hosted"){ss.set("wwm_host",{pin:m.pin,hostKey:m.hostKey});store.set("wwm_host_saved",{pin:m.pin,hostKey:m.hostKey});return}
if(m.t==="joined"){MP.role="player";ss.set("wwm_player",{pin:m.pin,pid:m.pid,key:m.key});return}
if(m.t==="error"){
if(m.code==="gone"||m.code==="kicked"){
const wasPlayer=MP.role==="player",final=MP.st&&MP.st.phase==="final";
mpLeave();
if(final)return;
if(wasPlayer){show("player");sub("player","pJoin");$("#pErr").textContent=m.msg}
else{goHome()}
return;
}
$("#pErr").textContent=m.msg;
return;
}
if(m.t==="state"){MP.st=m;if(m.role==="host")renderHost(m);else renderPlayer(m)}
}
function setDeadline(ms,limit){
MP.deadline=performance.now()+ms;MP.limit=limit||1;
clearInterval(MP.tick);MP.tick=setInterval(tickTimers,200);tickTimers();
}
function tickTimers(){
const st=MP.st;
if(!st||st.phase!=="question"){clearInterval(MP.tick);return}
const left=Math.max(0,MP.deadline-performance.now());
if(st.role==="host"){const el=$("#hTimer");el.textContent=Math.ceil(left/1000);el.classList.toggle("low",left<5000)}
else $("#pTimerBar").style.width=(100*left/MP.limit)+"%";
}
function hostSetup(){
let quiz="b1",count=15,time=0;
openModal(`<h2>👥 Mehrspieler-Spiel</h2><p>Niveau:</p><div class="btns tight" id="msQuiz">${Object.entries(QUIZZES).map(([k,q])=>`<button class="btn" data-q="${k}">${q.name}</button>`).join("")}</div>
<p style="margin-top:1rem">Anzahl der Fragen:</p><div class="btns tight" id="msCount"><button class="btn" data-c="10">10 Fragen</button><button class="btn" data-c="15">15 Fragen</button></div>
<p style="margin-top:1rem">Zeit pro Frage:</p><div class="btns tight" id="msTime">${[0,15,30,45,60,90].map(t=>`<button class="btn" data-t="${t}">${t?t+" s":"Auto"}</button>`).join("")}</div>
<p style="font-size:.95rem;color:var(--muted)">Auto: je nach Niveau 20–30 s</p>
<div class="btns"><button class="btn gold" id="msGo">Lobby öffnen</button><button class="btn ghost" id="msNo">Abbrechen</button></div>`);
const sync=()=>{$$("#msQuiz .btn").forEach(b=>b.classList.toggle("on",b.dataset.q===quiz));$$("#msCount .btn").forEach(b=>b.classList.toggle("on",+b.dataset.c===count));$$("#msTime .btn").forEach(b=>b.classList.toggle("on",+b.dataset.t===time))};
$$("#msQuiz .btn").forEach(b=>b.onclick=()=>{quiz=b.dataset.q;sync()});
$$("#msCount .btn").forEach(b=>b.onclick=()=>{count=+b.dataset.c;sync()});
$$("#msTime .btn").forEach(b=>b.onclick=()=>{time=+b.dataset.t;sync()});
sync();
$("#msNo").onclick=closeModal;
$("#msGo").onclick=()=>{closeModal();mpLeave();MP.role="host";mpSend({t:"host",quiz,count,time})};
}
function renderBoard(el,list,start,gain){
el.innerHTML=list.map((p,i)=>`<div class="brow"><span class="rk">${start+i}.</span><span class="nm">${esc(p.name)}</span>${gain&&p.gained?`<span class="gn">+${num(p.gained)}</span>`:""}<span class="sc">${num(p.score)}</span></div>`).join("");
}
function renderHost(st){
show("host");wake();
const key=st.phase+":"+st.idx;
if(st.phase==="lobby"){
sub("host","hLobby");
$("#hPin").textContent=st.pin.slice(0,3)+" "+st.pin.slice(3);
$("#hUrl").textContent=location.host;
const src=qrSrc(location.origin+"/?pin="+st.pin);
if($("#hQr").getAttribute("src")!==src)$("#hQr").setAttribute("src",src);
$("#hLobbyInfo").textContent=`${st.quizName} · ${st.total} Fragen · Zeit: ${st.time?st.time+" s":"automatisch"}`;
const n=st.players.length;
$("#hPlayersCount").textContent=n?`${n} ${n===1?"Spieler":"Spieler"} in der Lobby:`:"Noch niemand da – scannt den QR-Code!";
$("#hChips").innerHTML=st.players.map((p,i)=>`<button class="chip${p.online?"":" off"}" data-k="${i}" title="Entfernen">${esc(p.name)}</button>`).join("");
$("#hKickHint").classList.toggle("hidden",!n);
$$("#hChips .chip").forEach(c=>c.onclick=()=>{
const name=MP.st.players[+c.dataset.k].name;
openModal(`<h2>Spieler entfernen?</h2><p>„${esc(name)}“ wird aus der Lobby entfernt.</p><div class="btns"><button class="btn gold" id="kYes">Entfernen</button><button class="btn" id="kNo">Abbrechen</button></div>`);
$("#kYes").onclick=()=>{closeModal();mpSend({t:"kick",name})};$("#kNo").onclick=closeModal;
});
$("#hStart").disabled=!n;
$("#hStart").textContent=n?`Spiel starten (${n})`:"Spiel starten";
}else if(st.phase==="question"||st.phase==="reveal"){
sub("host","hQuestion");
const q=st.question,els=$$("#host .answer");
$("#hQInfo").textContent=`Frage ${st.idx+1} von ${st.total} · ${q.level} · ${q.cat}`;
$("#hQText").textContent=q.q;
els.forEach((el,i)=>el.querySelector(".txt").textContent=q.answers[i]);
if(st.phase==="question"){
els.forEach(el=>{el.className="hex answer disabled";el.querySelector(".cnt").classList.add("hidden")});
$("#hCount").textContent=`${st.answered} / ${st.online} Antworten`;
$("#hFeedback").classList.add("hidden");
$("#hActions").innerHTML='<button class="btn" id="hReveal">Jetzt auflösen</button>';
$("#hReveal").onclick=()=>mpSend({t:"reveal"});
setDeadline(st.remainingMs,st.limitMs);
}else{
clearInterval(MP.tick);
$("#hTimer").textContent="0";$("#hTimer").classList.remove("low");
const first=MP.lastKey!==key;
els.forEach((el,i)=>{
el.className="hex answer disabled "+(i===st.correct?"correct"+(first?" flash":""):"dim");
const c=el.querySelector(".cnt");c.textContent="× "+st.counts[i];c.classList.remove("hidden");
});
if(first)sfx.correct();
const right=st.counts[st.correct],all=st.counts.reduce((x,y)=>x+y,0);
$("#hCount").textContent=`${right} von ${all} richtig`;
$("#hFeedback").innerHTML=`<div class="fb-title ok">Richtig ist ${"ABCD"[st.correct]}: ${esc(q.answers[st.correct])}</div>💡 ${esc(st.expl)}`;
$("#hFeedback").classList.remove("hidden");
const last=st.idx>=st.total-1;
$("#hActions").innerHTML=`<button class="btn gold" id="hGo">${last?"Endergebnis →":"Rangliste →"}</button>`;
$("#hGo").onclick=()=>mpSend({t:"next",from:st.phase,idx:st.idx});
}
}else if(st.phase==="board"){
sub("host","hBoard");
$("#hBoardTitle").textContent=`Rangliste nach Frage ${st.idx+1} von ${st.total}`;
renderBoard($("#hBoardList"),st.board.slice(0,8),1,true);
}else if(st.phase==="final"){
sub("host","hFinal");
const b=st.board,order=[[1,"p2"],[0,"p1"],[2,"p3"]];
$("#hPodium").innerHTML=order.filter(([i])=>b[i]).map(([i,c])=>`<div class="pod ${c}"><div class="pn">${esc(b[i].name)}</div><div class="ps">${num(b[i].score)} Punkte</div><div class="blk">${i+1}</div></div>`).join("");
renderBoard($("#hRest"),b.slice(3,8),4,false);
if(MP.lastKey!==key){sfx.win();confetti()}
}
MP.lastKey=key;
}
const pBtns=[0,1,2,3].map(i=>{
const b=document.createElement("button");b.className="pBtn";
b.innerHTML=`<span class="lt">${"ABCD"[i]}:</span><span class="tx"></span>`;
b.onclick=()=>{
const st=MP.st;if(!st||st.phase!=="question"||st.answer!==null)return;
st.answer=i;MP.myAns={idx:st.idx,i};sfx.select();
pBtns.forEach((x,j)=>{x.disabled=true;x.classList.toggle("sel",j===i)});
$("#pFifty").disabled=true;
$("#pMsg").textContent="Antwort gesendet ✔ Warte auf die anderen …";
mpSend({t:"answer",i});
};
$("#pAns").appendChild(b);return b;
});
function renderPlayer(st){
show("player");wake();
if(st.phase==="question"&&st.answer===null&&MP.myAns&&MP.myAns.idx===st.idx)st.answer=MP.myAns.i;
const key=st.phase+":"+st.idx;
if(st.phase==="lobby"){
sub("player","pWait");
$("#pWaitName").innerHTML=`${esc(st.name)}<small>Du bist dabei!</small>`;
$("#pWaitInfo").innerHTML=`<b>${st.count}</b> ${st.count===1?"Spieler":"Spieler"} in der Lobby.<br>Schau auf den Beamer – gleich geht es los …`;
}else if(st.phase==="question"){
sub("player","pQuestion");
const q=st.question;
$("#pQInfo").textContent=`Frage ${st.idx+1}/${st.total} · ${q.level}`;
$("#pScore").textContent=num(st.score);
$("#pQText").textContent=q.q;
pBtns.forEach((b,i)=>{
b.querySelector(".tx").textContent=q.answers[i];
b.className="pBtn"+(st.answer===i?" sel":"")+(st.removed.includes(i)?" gone":"");
b.disabled=st.answer!==null;
});
$("#pMsg").textContent=st.answer!==null?"Antwort gesendet ✔ Warte auf die anderen …":"";
const f=$("#pFifty");f.disabled=st.fiftyUsed||st.answer!==null;f.textContent=st.fiftyUsed?"50:50-Joker verbraucht":"50:50-Joker (1× pro Spiel)";
setDeadline(st.remainingMs,st.limitMs);
}else if(st.phase==="reveal"){
sub("player","pReveal");
clearInterval(MP.tick);
const q=st.question,r=$("#pResult"),ok=st.answer===st.correct;
if(st.answer===null){r.className="pBig bad";r.innerHTML="⏱ Zeit abgelaufen<small>Keine Antwort – 0 Punkte</small>"}
else if(ok){r.className="pBig ok";r.innerHTML=`✔ Richtig!<small>+${num(st.gained)} Punkte</small>`}
else{r.className="pBig bad";r.innerHTML="✘ Leider falsch<small>0 Punkte</small>"}
$("#pRevealInfo").innerHTML=`Richtig: <b>${"ABCD"[st.correct]}: ${esc(q.answers[st.correct])}</b><br>Platz <b>${st.rank}</b> von ${st.count} · ${num(st.score)} Punkte`;
$("#pExpl").textContent="💡 "+st.expl;
if(MP.lastKey!==key){ok?sfx.correct():sfx.wrong()}
}else if(st.phase==="board"){
sub("player","pBoard");
$("#pRank").innerHTML=`Platz ${st.rank}<small>von ${st.count} · ${num(st.score)} Punkte</small>`;
}else if(st.phase==="final"){
sub("player","pFinal");
const medal=["🥇","🥈","🥉"][st.rank-1]||"🏁";
$("#pFinalRank").innerHTML=`${medal} Platz ${st.rank}<small>von ${st.count}</small>`;
$("#pFinalInfo").innerHTML=`Endstand: <b>${num(st.score)}</b> Punkte.<br>Danke fürs Mitspielen!`;
if(MP.lastKey!==key&&st.rank===1){sfx.win();confetti()}
}
MP.lastKey=key;
}
$("#mpHost").onclick=hostSetup;
$("#mpJoin").onclick=()=>{show("player");sub("player","pJoin");$("#pErr").textContent="";setTimeout(()=>$("#pPin").focus(),50)};
$("#pBack").onclick=()=>{mpLeave();goHome()};
$("#pJoinBtn").onclick=()=>{
const pin=$("#pPin").value.replace(/\D/g,""),name=$("#pName").value.trim();
if(pin.length!==6){$("#pErr").textContent="Die PIN hat 6 Ziffern.";return}
if(!name){$("#pErr").textContent="Bitte gib einen Namen ein.";return}
$("#pErr").textContent="";store.set("wwm_name",name);
mpSend({t:"join",pin,name});
};
$("#pName").addEventListener("keydown",e=>{if(e.key==="Enter")$("#pJoinBtn").click()});
$("#pPin").addEventListener("keydown",e=>{if(e.key==="Enter")$("#pName").focus()});
$("#pFifty").onclick=()=>{const st=MP.st;if(st&&st.phase==="question"&&!st.fiftyUsed&&st.answer===null){sfx.joker();mpSend({t:"fifty"})}};
$("#pDone").onclick=()=>{mpLeave();goHome()};
$("#hStart").onclick=()=>mpSend({t:"start"});
$("#hCancel").onclick=()=>{mpSend({t:"close"});setTimeout(()=>{mpLeave();goHome()},150)};
$("#hNext").onclick=()=>{const st=MP.st;if(st)mpSend({t:"next",from:st.phase,idx:st.idx})};
$("#hEnd").onclick=()=>mpSend({t:"end"});
$("#hAgain").onclick=()=>{mpSend({t:"close"});setTimeout(()=>{mpLeave();goHome();hostSetup()},150)};
$("#hMenu").onclick=()=>{mpSend({t:"close"});setTimeout(()=>{mpLeave();goHome()},150)};
(function initMP(){
if(!ONLINE){$$(".mpOnly").forEach(el=>el.classList.add("hidden"));return}
$("#siteQr").setAttribute("src",qrSrc(location.origin+"/"));
$("#siteUrl").textContent=location.host;
$("#pName").value=store.get("wwm_name")||"";
const pin=new URLSearchParams(location.search).get("pin");
const saved=store.get("wwm_host_saved");
if(saved&&!ss.get("wwm_host")){
const b=$("#mpResume");b.textContent=`↩ Laufendes Mehrspieler-Spiel fortsetzen (PIN ${saved.pin})`;b.classList.remove("hidden");
b.onclick=()=>{b.classList.add("hidden");ss.set("wwm_host",saved);MP.role="host";mpConnect()};
}
if(ss.get("wwm_host")){MP.role="host";mpConnect()}
else if(ss.get("wwm_player")){MP.role="player";mpConnect()}
else if(pin){show("player");sub("player","pJoin");$("#pPin").value=pin.replace(/\D/g,"").slice(0,6);setTimeout(()=>$("#pName").focus(),50)}
})();
$$("#game .answer").forEach(el=>el.addEventListener("click",()=>{
const i=+el.dataset.i;
if(S&&S.selected===i&&!S.busy)lockIn();else selectAnswer(i);
}));
$("#ll5050").onclick=fifty;$("#llPhone").onclick=phone;$("#llAudience").onclick=audience;
$("#quitBtn").onclick=quit;
$("#homeBtn").onclick=()=>{
if(!S||(S.busy&&$("#actions").children.length===0))return;
openModal(`<h2>Zum Menü?</h2><p>Das laufende Spiel wird beendet.</p><div class="btns"><button class="btn gold" id="hYes">Ja</button><button class="btn" id="hNo">Nein</button></div>`);
$("#hYes").onclick=goHome;$("#hNo").onclick=closeModal;
};
$$("[data-zoom]").forEach(b=>b.onclick=()=>setScale(scale+0.1*(+b.dataset.zoom)));
$$("[data-fs]").forEach(b=>b.onclick=toggleFullscreen);
$("#ladderToggle").onclick=()=>$("#ladder").classList.toggle("open");
$("#ladder").onclick=()=>{if(window.innerWidth<=900)$("#ladder").classList.remove("open")};
function setMute(m){muted=m;store.set("wwm_muted",m);$("#muteBtn").textContent=m?"🔇":"🔊"}
$("#muteBtn").onclick=()=>setMute(!muted);setMute(muted);
document.addEventListener("keydown",e=>{
if(e.target.tagName==="INPUT")return;
if(e.target.tagName==="BUTTON"&&(e.key==="Enter"||e.key===" "))e.preventDefault();
if(e.key==="f"||e.key==="F"){toggleFullscreen();return}
if(e.key==="+"||e.key==="="){setScale(scale+0.1);return}
if(e.key==="-"||e.key==="_"){setScale(scale-0.1);return}
if(!$("#host").classList.contains("hidden")&&$("#modal").classList.contains("hidden")){
if(e.key==="Enter"){const b=$$("#host [data-view]:not(.hidden) .btn.gold").find(x=>!x.disabled);if(b)b.click()}
return;
}
if(!S||$("#game").classList.contains("hidden"))return;
if(!$("#modal").classList.contains("hidden")){
if(e.key==="Escape"&&!$("#mAgain"))closeModal();
else if(e.key==="Enter"){const b=$("#modalCard .btn.gold");if(b)b.click()}
return;
}
const k=e.key.toLowerCase();
if(k.length===1&&"abcd".includes(k))selectAnswer("abcd".indexOf(k));
else if(e.key==="Enter"){
if(S.selected!==null&&!S.busy)lockIn();
else{const b=$("#actions .btn.gold");if(b)b.click()}
}
else if(e.key==="Escape")unselect();
});
renderStart();
</script>
</body>
</html>*/
