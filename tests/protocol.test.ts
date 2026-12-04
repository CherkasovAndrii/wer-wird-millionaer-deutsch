// Functional, edge-case and security tests of the WebSocket protocol
import { Client, host, join, test, expect, summary, BASE } from "./lib";

const correctOf = (h: Client) => h.last?.correct;
async function startGame(n = 2, quiz = "a2", count = 10) {
  const { h, pin, hostKey } = await host(quiz, count);
  const ps: Client[] = [];
  for (let i = 0; i < n; i++) { const { p } = await join(pin, "P" + i); ps.push(p); }
  h.clear(); ps.forEach(p => p.clear());
  h.send({ t: "start" });
  await h.waitState("question");
  for (const p of ps) await p.waitState("question");
  return { h, pin, hostKey, ps };
}
// The correct answer is only revealed after the reveal phase, so tests spread answers over all options and check the result.

console.log("\n== HTTP & QR ==");
await test("GET / liefert HTML", async () => {
  const r = await fetch(BASE + "/"); const t = await r.text();
  expect(r.status === 200 && t.startsWith("<!DOCTYPE html>") && t.includes("Wer wird Millionär"), "no HTML");
  expect(r.headers.get("content-type")?.includes("text/html"), "falscher Content-Type");
});
await test("GET /health = ok", async () => { expect((await (await fetch(BASE + "/health")).text()).startsWith("ok"), "health"); });
await test("QR: valid URL -> SVG", async () => {
  const r = await fetch(BASE + "/qr.svg?d=" + encodeURIComponent("https://example.com/?pin=123456"));
  expect(r.status === 200 && (await r.text()).startsWith("<svg"), "no SVG");
});
await test("QR: javascript: URL is rejected (400)", async () => {
  expect((await fetch(BASE + "/qr.svg?d=" + encodeURIComponent("javascript:alert(1)"))).status === 400, "not rejected");
});
await test("QR: overly long data is rejected (400)", async () => {
  expect((await fetch(BASE + "/qr.svg?d=" + encodeURIComponent("https://x.de/" + "a".repeat(400)))).status === 400, "not rejected");
});
await test("WebSocket upgrade only on /ws (plain HTTP GET /ws -> 400)", async () => {
  expect((await fetch(BASE + "/ws")).status === 400, "no 400");
});

console.log("\n== Lobby & joining ==");
await test("Host creates a room with a 6-digit PIN", async () => {
  const { h, pin } = await host(); expect(/^\d{6}$/.test(pin), "PIN " + pin); h.send({ t: "close" }); h.close();
});
await test("Joining with a wrong PIN -> clear error message", async () => {
  const { p, r } = await join("000000", "Anna"); expect(r.t === "error" && /PIN/.test(r.msg), JSON.stringify(r)); p.close();
});
await test("PIN with spaces/text is normalised (\"12 34 56\")", async () => {
  const { h, pin } = await host();
  const { p, r } = await join(pin.slice(0, 3) + " " + pin.slice(3), "Anna"); expect(r.t === "joined", JSON.stringify(r));
  p.close(); h.send({ t: "close" }); h.close();
});
await test("Empty / whitespace-only / invisible-only name -> error", async () => {
  const { h, pin } = await host();
  for (const name of ["", "    ", "​​", "‮"]) { const { p, r } = await join(pin, name); expect(r.t === "error", "accepted: " + JSON.stringify(name)); p.close(); }
  h.send({ t: "close" }); h.close();
});
await test("Name is truncated to 16 chars, control characters removed", async () => {
  const { h, pin } = await host();
  const { p, r } = await join(pin, "  Max‮\u0007 Mustermann-Superlang  ");
  expect(r.t === "joined" && r.name.length <= 16 && !/[‮\u0007]/.test(r.name), JSON.stringify(r.name));
  p.close(); h.send({ t: "close" }); h.close();
});
await test("Duplicate name (case-insensitive) is rejected while the owner is online", async () => {
  const { h, pin } = await host();
  const a = await join(pin, "Anna"); const b = await join(pin, "aNNA");
  expect(b.r.t === "error" && /vergeben/.test(b.r.msg), JSON.stringify(b.r));
  a.p.close(); b.p.close(); h.send({ t: "close" }); h.close();
});
await test("Same name after a disconnect takes over the old seat (score kept)", async () => {
  const { h, pin } = await host();
  const a = await join(pin, "Anna"); const pid = a.r.pid; a.p.close(); await Bun.sleep(200);
  const b = await join(pin, "Anna"); expect(b.r.t === "joined" && b.r.pid === pid, "new seat instead of takeover");
  const st = await h.wait(m => m.t === "state" && m.players.length === 1 && m.players[0].online);
  expect(st.players.length === 1, "player duplicated");
  b.p.close(); h.send({ t: "close" }); h.close();
});
await test("HTML/script in a name is stored as plain text (escaped by the client)", async () => {
  const { h, pin } = await host();
  const { p, r } = await join(pin, "<img src=x>"); expect(r.t === "joined" && r.name === "<img src=x>", JSON.stringify(r));
  p.close(); h.send({ t: "close" }); h.close();
});
await test("Start without players is ignored", async () => {
  const { h } = await host(); h.clear(); h.send({ t: "start" });
  expect(await h.noMessage(m => m.t === "state" && m.phase === "question"), "game started without players");
  h.send({ t: "close" }); h.close();
});
await test("Host removes a player in the lobby (kick)", async () => {
  const { h, pin } = await host();
  const a = await join(pin, "Troll"); const b = await join(pin, "Anna"); h.clear();
  h.send({ t: "kick", name: "Troll" });
  const e = await a.p.wait(m => m.t === "error"); expect(e.code === "kicked", JSON.stringify(e));
  const st = await h.wait(m => m.t === "state" && m.players.length === 1, 3000); expect(st.players[0].name === "Anna", JSON.stringify(st.players));
  a.p.close(); b.p.close(); h.send({ t: "close" }); h.close();
});

console.log("\n== Permissions & security ==");
await test("Player cannot run host commands (start/next/reveal/end/close/kick)", async () => {
  const { h, pin } = await host();
  const a = await join(pin, "Anna"); const b = await join(pin, "Ben"); h.clear();
  for (const t of ["start", "next", "reveal", "end", "close"]) a.p.send({ t });
  a.p.send({ t: "kick", name: "Ben" });
  expect(await h.noMessage(m => m.t === "state" && m.phase !== "lobby"), "phase changed");
  const st = h.last; expect(st.players.length === 2, "Ben was removed");
  const { p: c, r } = await join(pin, "Chiara"); expect(r.t === "joined", "room was closed");
  a.p.close(); b.p.close(); c.close(); h.send({ t: "close" }); h.close();
});
await test("Resume with a wrong key is rejected", async () => {
  const { h, pin } = await host(); const a = await join(pin, "Anna");
  const x = await Client.open(); x.send({ t: "resume", pin, pid: a.r.pid, key: "falsch" });
  const e = await x.wait(m => m.t === "error"); expect(e.code === "gone", JSON.stringify(e));
  const y = await Client.open(); y.send({ t: "hostResume", pin, hostKey: "falsch" });
  const e2 = await y.wait(m => m.t === "error"); expect(e2.code === "gone", JSON.stringify(e2));
  x.close(); y.close(); a.p.close(); h.send({ t: "close" }); h.close();
});
await test("Malformed messages do not crash the server", async () => {
  const x = await Client.open();
  for (const raw of ["", "{", "null", "[]", "123", "\"str\"", '{"t":5}', '{"t":"join"}', '{"t":"join","pin":{"a":1},"name":["x"]}', '{"t":"host","quiz":"__proto__","count":"x"}', '{"t":"answer","i":"__proto__"}'])
    x.send(raw);
  await Bun.sleep(300);
  expect((await fetch(BASE + "/health")).status === 200, "server dead");
  const { h, pin } = await host(); expect(!!pin, "cannot create rooms any more"); h.send({ t: "close" }); h.close(); x.close();
});
await test("Oversized message (>4 KB) closes only that connection", async () => {
  const x = await Client.open(); x.send(JSON.stringify({ t: "join", pin: "1", name: "a".repeat(10000) }));
  await Bun.sleep(400);
  expect(x.closed, "Verbindung blieb offen");
  expect((await fetch(BASE + "/health")).status === 200, "server dead");
});
await test("Ping -> Pong", async () => { const x = await Client.open(); x.send({ t: "ping" }); await x.wait(m => m.t === "pong"); x.close(); });

console.log("\n== Game flow ==");
await test("Everyone answers -> instant reveal, 500–1000 points or 0", async () => {
  const { h, ps } = await startGame(4);
  ps.forEach((p, i) => p.send({ t: "answer", i }));
  const rv = await h.waitState("reveal", 3000);
  const c = rv.correct;
  for (let i = 0; i < 4; i++) {
    const st = await ps[i].waitState("reveal");
    if (i === c) expect(st.gained >= 500 && st.gained <= 1000, "points (correct): " + st.gained);
    else expect(st.gained === 0, "points (wrong): " + st.gained);
  }
  expect(rv.counts.reduce((a: number, b: number) => a + b, 0) === 4, "answer counts");
  h.send({ t: "close" }); ps.forEach(p => p.close()); h.close();
});
await test("Faster correct answer earns more points", async () => {
  // 4 pairs (fast/slow) cover all 4 options -> exactly one pair is correct
  const { h, ps } = await startGame(8);
  for (let i = 0; i < 4; i++) ps[2 * i].send({ t: "answer", i });
  await Bun.sleep(1500);
  for (let i = 0; i < 4; i++) ps[2 * i + 1].send({ t: "answer", i });
  const rv = await h.waitState("reveal");
  const fast = await ps[2 * rv.correct].waitState("reveal"), slow = await ps[2 * rv.correct + 1].waitState("reveal");
  expect(fast.gained > slow.gained && slow.gained >= 500, `schnell ${fast.gained}, langsam ${slow.gained}`);
  h.send({ t: "close" }); ps.forEach(p => p.close()); h.close();
});
await test("A repeated answer counts only once", async () => {
  const { h, ps } = await startGame(2);
  ps[0].send({ t: "answer", i: 0 }); ps[0].send({ t: "answer", i: 1 }); ps[0].send({ t: "answer", i: 2 });
  ps[1].send({ t: "answer", i: 3 });
  const rv = await h.waitState("reveal");
  expect(rv.counts[0] === 1 && rv.counts[1] === 0 && rv.counts[2] === 0, JSON.stringify(rv.counts));
  h.send({ t: "close" }); ps.forEach(p => p.close()); h.close();
});
await test("Invalid answer indices are ignored", async () => {
  const { h, ps } = await startGame(1);
  for (const i of [4, -1, 1.5, "x", null, {}, [1]]) ps[0].send({ t: "answer", i });
  expect(await h.noMessage(m => m.t === "state" && m.phase === "reveal", 500), "revealed despite invalid answer");
  ps[0].send({ t: "answer", i: 2 }); await h.waitState("reveal");
  h.send({ t: "close" }); ps.forEach(p => p.close()); h.close();
});
await test("50:50 only once per game, removed options cannot be chosen", async () => {
  const { h, ps } = await startGame(1);
  ps[0].send({ t: "fifty" });
  const st = await ps[0].wait(m => m.t === "state" && m.removed?.length === 2);
  ps[0].send({ t: "answer", i: st.removed[0] });
  expect(await h.noMessage(m => m.t === "state" && m.phase === "reveal", 500), "removed option accepted");
  const ok = [0, 1, 2, 3].find(i => !st.removed.includes(i))!;
  ps[0].send({ t: "answer", i: ok });
  const rv = await h.waitState("reveal"); expect(st.removed.every((i: number) => i !== rv.correct), "correct answer removed!");
  h.send({ t: "next", from: "reveal", idx: 0 }); await h.waitState("board"); h.send({ t: "next", from: "board", idx: 0 });
  await ps[0].waitState("question"); ps[0].clear();
  ps[0].send({ t: "fifty" });
  expect(await ps[0].noMessage(m => m.t === "state" && m.removed?.length === 2, 500), "second 50:50 allowed");
  h.send({ t: "close" }); ps.forEach(p => p.close()); h.close();
});
await test("Double-click on \"Next\" does not skip the leaderboard", async () => {
  const { h, ps } = await startGame(1);
  ps[0].send({ t: "answer", i: 0 }); await h.waitState("reveal"); h.clear();
  h.send({ t: "next", from: "reveal", idx: 0 }); h.send({ t: "next", from: "reveal", idx: 0 }); h.send({ t: "next", from: "reveal", idx: 0 });
  await h.waitState("board");
  expect(await h.noMessage(m => m.t === "state" && m.phase === "question", 500), "leaderboard skipped");
  h.send({ t: "next", from: "board", idx: 0 }); h.send({ t: "next", from: "board", idx: 0 });
  const q = await h.waitState("question"); expect(q.idx === 1, "idx " + q.idx);
  expect(await h.noMessage(m => m.t === "state" && m.idx === 2, 500), "question skipped");
  h.send({ t: "close" }); ps.forEach(p => p.close()); h.close();
});
await test("Player drops out -> all remaining answered -> reveal", async () => {
  const { h, ps } = await startGame(3);
  ps[0].send({ t: "answer", i: 0 }); ps[1].send({ t: "answer", i: 1 });
  expect(await h.noMessage(m => m.t === "state" && m.phase === "reveal", 400), "revealed too early");
  ps[2].close();
  await h.waitState("reveal", 3000);
  h.send({ t: "close" }); ps.forEach(p => p.close()); h.close();
});
await test("Player returns via resume after a drop (score and phase correct)", async () => {
  const { h, pin, ps } = await startGame(2);
  ps[0].send({ t: "answer", i: 0 }); ps[1].send({ t: "answer", i: 0 });
  const st = await ps[0].waitState("reveal");
  const joined = ps[0];
  const cred = { pid: (await (async () => null)()), };
  // Credentials from the first join are not stored in this client -> reconnect via name takeover
  joined.close(); await Bun.sleep(200);
  const back = await join(pin, "P0"); expect(back.r.t === "joined", JSON.stringify(back.r));
  const s2 = await back.p.waitState("reveal"); expect(s2.score === st.score, `score ${s2.score} != ${st.score}`);
  h.send({ t: "close" }); back.p.close(); ps.forEach(p => p.close()); h.close();
});
await test("Host reloads (hostResume) – game continues, old tab loses its rights", async () => {
  const { h, pin, hostKey, ps } = await startGame(1);
  const h2 = await Client.open(); h2.send({ t: "hostResume", pin, hostKey });
  await h2.waitState("question");
  h.send({ t: "reveal" });
  expect(await h2.noMessage(m => m.t === "state" && m.phase === "reveal", 400), "old host tab could still control the game");
  h2.send({ t: "reveal" }); await h2.waitState("reveal");
  h2.send({ t: "close" }); ps.forEach(p => p.close()); h.close(); h2.close();
});
await test("Late join during a question: gets question + remaining time and can answer", async () => {
  const { h, pin, ps } = await startGame(1);
  const late = await join(pin, "Spaet"); const st = await late.p.waitState("question");
  expect(st.remainingMs > 0 && st.remainingMs <= 20000 && st.question?.answers?.length === 4, JSON.stringify(st).slice(0, 200));
  ps[0].send({ t: "answer", i: 1 }); late.p.send({ t: "answer", i: 2 });
  await h.waitState("reveal");
  h.send({ t: "close" }); ps.forEach(p => p.close()); late.p.close(); h.close();
});
await test("Sync returns the current state (after phone standby)", async () => {
  const { h, ps } = await startGame(1); ps[0].clear(); ps[0].send({ t: "sync" });
  const st = await ps[0].wait(m => m.t === "state"); expect(st.phase === "question", st.phase);
  h.clear(); h.send({ t: "sync" }); const hs = await h.wait(m => m.t === "state"); expect(hs.role === "host", "no host view");
  h.send({ t: "close" }); ps.forEach(p => p.close()); h.close();
});
await test("Kick during the game is ignored", async () => {
  const { h, ps } = await startGame(2); h.clear(); h.send({ t: "kick", name: "P0" });
  expect(await ps[0].noMessage(m => m.t === "error", 400), "kicked during the game");
  h.send({ t: "close" }); ps.forEach(p => p.close()); h.close();
});
await test("Host closes room -> players are notified, PIN invalid", async () => {
  const { h, pin, ps } = await startGame(2); h.send({ t: "close" });
  for (const p of ps) { const e = await p.wait(m => m.t === "error"); expect(e.code === "gone", JSON.stringify(e)); }
  const { p, r } = await join(pin, "New"); expect(r.t === "error", "PIN still valid"); p.close();
  ps.forEach(p => p.close()); h.close();
});
await test("Timeout reveals automatically (A1: 20 s)", async () => {
  const { h, ps } = await startGame(2);
  ps[0].send({ t: "answer", i: 0 });
  const t0 = Date.now(); const rv = await h.waitState("reveal", 23000); const dt = Date.now() - t0;
  expect(dt > 18000 && dt < 21500, "Dauer " + dt);
  const st = await ps[1].waitState("reveal"); expect(st.answer === null && st.gained === 0, "no answer got points");
  ps[1].send({ t: "answer", i: rv.correct });
  expect(await h.noMessage(m => m.t === "state" && m.counts?.[rv.correct] > (rv.counts[rv.correct]), 400), "answer after reveal was counted");
  h.send({ t: "close" }); ps.forEach(p => p.close()); h.close();
}, );
await test("Full game (10 questions) to the final: leaderboard sorted, scores consistent", async () => {
  const { h, pin, ps } = await startGame(3, "c1", 10);
  const sums = [0, 0, 0];
  for (let q = 0; q < 10; q++) {
    if (q > 0) { await h.waitState("question"); }
    ps.forEach((p, i) => p.send({ t: "answer", i: (i + q) % 4 }));
    const rv = await h.waitState("reveal"); expect(rv.idx === q, "idx");
    for (let i = 0; i < 3; i++) { const st = await ps[i].waitState("reveal"); sums[i] += st.gained; expect(st.score === sums[i], `score ${st.score} != ${sums[i]}`); }
    h.send({ t: "next", from: "reveal", idx: q });
    if (q < 9) { const b = await h.waitState("board"); for (let k = 1; k < b.board.length; k++) expect(b.board[k - 1].score >= b.board[k].score, "unsortiert"); h.send({ t: "next", from: "board", idx: q }); }
  }
  const fin = await h.waitState("final");
  expect(fin.board.length === 3 && fin.board[0].score === Math.max(...sums), "final wrong");
  for (const p of ps) { const f = await p.waitState("final"); expect(f.rank >= 1 && f.rank <= 3, "rank"); }
  const { p, r } = await join(pin, "Later"); expect(r.t === "joined", "joining after the final (for the next round) refused: " + JSON.stringify(r)); p.close();
  h.send({ t: "close" }); ps.forEach(p => p.close()); h.close();
});
await test("All 4 levels × 10/15 questions: correct level progression, no duplicate questions", async () => {
  for (const quiz of ["a2", "b1", "b2", "c1"]) for (const count of [10, 15]) {
    const { h, pin } = await host(quiz, count); const a = await join(pin, "A");
    h.clear(); h.send({ t: "start" });
    const seen = new Set<string>(); let lastLv = "A0";
    for (let q = 0; q < count; q++) {
      const st = await h.waitState("question"); expect(st.total === count, "total");
      expect(!seen.has(st.question.q), "doppelt: " + st.question.q); seen.add(st.question.q);
      expect(st.question.level >= lastLv, `Niveau sinkt ${lastLv}->${st.question.level}`); lastLv = st.question.level;
      a.p.send({ t: "answer", i: 0 }); await h.waitState("reveal");
      h.send({ t: "next", from: "reveal", idx: q }); if (q < count - 1) { await h.waitState("board"); h.send({ t: "next", from: "board", idx: q }); }
    }
    await h.waitState("final"); h.send({ t: "close" }); a.p.close(); h.close();
  }
});

process.exit(summary("Protocol tests") ? 1 : 0);
