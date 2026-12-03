// Wer wird Millionär? – Deutsch-Edition · Railway Function (Bun)
// Single player + multiplayer (Kahoot-style lobby with PIN). The web page is embedded in the comment at the end of this file.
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

// Heartbeat: clients ping every 20 s. Anyone silent for 45 s (dead zone, standby) is marked offline.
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
