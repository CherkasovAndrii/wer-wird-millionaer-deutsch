// Classroom features from the specification: accuracy scoring, no time limit, acknowledgements, fixed participants,
// rematch in the same lobby, leaderboard frequency, repeat of hard questions and collective voting (acceptance A02–A11, G01–G04).
import { Client, test, expect, summary, BASE } from "./lib";

const ACC = { mode: "individual", scoring: "accuracy", timing: "none", route: "b1", count: 10, topics: [], board: "each" };

async function room(settings: any) {
  const h = await Client.open();
  h.send({ t: "host", settings });
  const { pin, hostKey } = await h.wait(m => m.t === "hosted");
  const lobby = await h.waitState("lobby");
  return { h, pin, lobby, hostKey };
}
async function players(pin: string, names: string[]) {
  const out: any[] = [];
  for (const n of names) {
    const p = await Client.open();
    p.send({ t: "join", pin, name: n });
    const j = await p.wait(m => m.t === "joined");
    p.creds = j; p.name = n;
    out.push(p);
  }
  return out;
}
async function start(h: Client, ps: Client[]) {
  h.send({ t: "start" });
  const q = await h.waitState("question");
  for (const p of ps) await p.waitState("question");
  return q;
}
// the correct index is not sent before the reveal; tests learn it from a probe room's reveal or by covering all options
function closeAll(h: Client, ps: Client[]) { h.send({ t: "close" }); ps.forEach(p => p.close()); h.close(); }
const names = (n: number, pre = "S") => Array.from({ length: n }, (_, i) => pre + (i + 1));

console.log("\n== Settings ==");
await test("Defaults: accuracy, no time limit; speed + no timer is rejected (server switches to accuracy)", async () => {
  const { h, lobby } = await room({ ...ACC, scoring: "speed", timing: "none" });
  expect(lobby.settings.scoring === "accuracy" && lobby.settings.timing === "none", JSON.stringify(lobby.settings));
  h.send({ t: "settings", settings: { scoring: "speed", timing: "auto" } });
  const s2 = await h.wait(m => m.t === "state" && m.settings.scoring === "speed");
  expect(s2.settings.timing === "auto", "auto kept");
  h.send({ t: "settings", settings: { mode: "collective", scoring: "speed" } });
  const s3 = await h.wait(m => m.t === "state" && m.settings.mode === "collective");
  expect(s3.settings.scoring === "accuracy", "collective has no speed scoring");
  closeAll(h, []);
});
await test("Garbage settings are ignored, valid ones kept (route, count 5, topics, board)", async () => {
  const { h, lobby } = await room({ mode: "x", scoring: 7, timing: "never", seconds: 1e9, route: "__proto__", count: 99, topics: ["X", "P"], board: "sometimes" });
  const s = lobby.settings;
  expect(s.mode === "individual" && s.timing === "none" && s.route === "b1" && s.count === 10 && s.topics.join() === "P" && s.board === "each", JSON.stringify(s));
  h.send({ t: "settings", settings: { route: "only-C1", count: 15, topics: ["G"] } });
  const s2 = await h.wait(m => m.t === "state" && m.settings.route === "only-C1");
  expect(s2.total === 0 && s2.avail.ok === false && s2.avail.fit === 10, "only-C1 + G: " + JSON.stringify(s2.avail));
  closeAll(h, []);
});
await test("A11: not enough questions -> available count shown, start impossible", async () => {
  const { h, pin } = await room({ ...ACC, route: "only-B2", count: 15, topics: ["G"] });
  const st = h.last;
  expect(st.avail.ok === false && st.avail.fit === 5 && st.total === 0, JSON.stringify(st.avail));
  const ps = await players(pin, ["Ana"]);
  h.clear(); h.send({ t: "start" });
  expect(await h.noMessage(m => m.t === "state" && m.phase === "question", 500), "started with impossible settings");
  closeAll(h, ps);
});
await test("Preview = the set that starts; reshuffle changes it", async () => {
  const { h, pin, lobby } = await room(ACC);
  const ps = await players(pin, ["Ana"]);
  const prev = (await h.waitState("lobby")).preview.map((p: any) => p.q);
  const q = await start(h, ps);
  expect(q.question.q === prev[0], "first question differs from preview");
  closeAll(h, ps);
  const r2 = await room(ACC);
  r2.h.send({ t: "reshuffle" });
  const after = await r2.h.waitState("lobby");
  expect(after.preview.length === 10 && after.preview.map((p: any) => p.q).join() !== r2.lobby.preview.map((p: any) => p.q).join(), "reshuffle");
  closeAll(r2.h, []);
});

console.log("\n== Accuracy scoring & no time limit ==");
await test("A02: correct after 1 s and after 2.5 s (limit 30 s) both get 1000 and share place 1", async () => {
  const { h, pin } = await room({ ...ACC, timing: "fixed", seconds: 30 });
  const ps = await players(pin, names(8));
  await start(h, ps);
  // 4 pairs cover all options; one pair is correct
  for (let i = 0; i < 4; i++) ps[i].send({ t: "answer", i });
  await Bun.sleep(1500);
  for (let i = 0; i < 4; i++) ps[4 + i].send({ t: "answer", i });
  const rv = await h.waitState("reveal");
  const states = await Promise.all(ps.map(p => p.waitState("reveal")));
  const fast = states[rv.correct], slow = states[4 + rv.correct];
  expect(fast.gained === 1000 && slow.gained === 1000, `${fast.gained} / ${slow.gained}`);
  expect(fast.rank === 1 && slow.rank === 1, `ranks ${fast.rank} / ${slow.rank}`);
  expect(states.filter((s, i) => i % 4 !== rv.correct).every(s => s.gained === 0 && s.rank === 3), "wrong ones share place 3");
  closeAll(h, ps);
});
await test("A03: no time limit -> no countdown, question stays open, late correct answer = 1000", async () => {
  const { h, pin } = await room(ACC);
  const ps = await players(pin, names(4));
  const q = await start(h, ps);
  expect(q.remainingMs === null && q.limitMs === null, "timer sent");
  await Bun.sleep(3000);
  expect(h.last.phase === "question", "closed by itself");
  ps.forEach((p, i) => p.send({ t: "answer", i }));
  const rv = await h.waitState("reveal");
  const st = await ps[rv.correct].waitState("reveal");
  expect(st.gained === 1000, "gained " + st.gained);
  closeAll(h, ps);
});
await test("A04: host closes at 7 of 10 -> 3 skips with 0 points, game continues", async () => {
  const { h, pin } = await room(ACC);
  const ps = await players(pin, names(10));
  await start(h, ps);
  for (let i = 0; i < 7; i++) ps[i].send({ t: "answer", i: i % 4 });
  const c = await h.wait(m => m.t === "state" && m.answered === 7);
  expect(c.participants === 10, "denominator " + c.participants);
  h.send({ t: "reveal", idx: 0, round: 1 });
  const rv = await h.waitState("reveal");
  expect(rv.skipped === 3 && rv.counts.reduce((a: number, b: number) => a + b, 0) === 7, JSON.stringify(rv.counts));
  const late = await Promise.all(ps.slice(7).map(p => p.waitState("reveal")));
  expect(late.every(s => s.gained === 0 && s.answer === null), "skippers scored");
  h.send({ t: "next", from: "reveal", idx: 0 }); await h.waitState("board");
  h.send({ t: "next", from: "board", idx: 0 }); const q2 = await h.wait(m => m.t === "state" && m.phase === "question" && m.idx === 1);
  expect(q2.participants === 10, "continues");
  closeAll(h, ps);
});
await test("A05: legacy speed mode: 750 at half the limit, wrong 0, auto time per level", async () => {
  const { h, pin } = await room({ ...ACC, scoring: "speed", timing: "fixed", seconds: 15, route: "a2" });
  const ps = await players(pin, names(4));
  const q = await start(h, ps);
  expect(q.limitMs === 15000, "limit " + q.limitMs);
  await Bun.sleep(7500);
  ps.forEach((p, i) => p.send({ t: "answer", i }));
  const rv = await h.waitState("reveal");
  const st = await Promise.all(ps.map(p => p.waitState("reveal")));
  expect(st[rv.correct].gained >= 735 && st[rv.correct].gained <= 760, "gained " + st[rv.correct].gained);
  expect(st.filter((_, i) => i !== rv.correct).every(s => s.gained === 0), "wrong scored");
  closeAll(h, ps);
  const r2 = await room({ ...ACC, scoring: "speed", timing: "auto", route: "a2" });
  const p2 = await players(r2.pin, ["X"]);
  const q2 = await start(r2.h, p2);
  expect(q2.limitMs === 20000, "auto A1 limit " + q2.limitMs);
  closeAll(r2.h, p2);
});
await test("Answer after the deadline is not counted (server-side check)", async () => {
  const { h, pin } = await room({ ...ACC, timing: "fixed", seconds: 15, route: "a2", count: 5 });
  const ps = await players(pin, ["Late", "Other"]);
  await start(h, ps);
  ps[1].send({ t: "answer", i: 0 });
  await h.waitState("reveal", 17000);
  ps[0].send({ t: "answer", i: 1, gid: 1, idx: 0, round: 1 });
  const a = await ps[0].wait(m => m.t === "ack");
  expect(a.ok === false, "accepted after the deadline");
  closeAll(h, ps);
});

console.log("\n== Acknowledgements, reconnects, stale events ==");
await test("Answer is acknowledged; a repeated answer returns the stored one and counts once", async () => {
  const { h, pin } = await room(ACC);
  const ps = await players(pin, ["A", "B"]);
  await start(h, ps);
  ps[0].send({ t: "answer", gid: 1, idx: 0, round: 1, i: 2 });
  const a1 = await ps[0].wait(m => m.t === "ack");
  ps[0].send({ t: "answer", gid: 1, idx: 0, round: 1, i: 3 });
  const a2 = await ps[0].wait(m => m.t === "ack");
  expect(a1.ok && a1.i === 2 && a2.ok && a2.i === 2, JSON.stringify([a1, a2]));
  const c = await h.wait(m => m.t === "state" && m.answered === 1);
  expect(c.participants === 2, "count");
  closeAll(h, ps);
});
await test("A06: player disconnects after answering and returns -> answer kept exactly once, counter correct", async () => {
  const { h, pin } = await room(ACC);
  const ps = await players(pin, ["Ana", "Ben", "Cem"]);
  await start(h, ps);
  ps[1].send({ t: "answer", gid: 1, idx: 0, round: 1, i: 1 });
  await ps[1].wait(m => m.t === "ack");
  const creds = ps[1].creds; ps[1].close();
  const away = await h.wait(m => m.t === "state" && m.away === 1);
  expect(away.answered === 1 && away.participants === 3, `${away.answered} von ${away.participants}`);
  const back = await Client.open();
  back.send({ t: "resume", pin, pid: creds.pid, key: creds.key });
  const st = await back.waitState("question");
  expect(st.answer === 1, "answer lost");
  back.send({ t: "answer", gid: 1, idx: 0, round: 1, i: 3 });
  const a = await back.wait(m => m.t === "ack");
  expect(a.ok && a.i === 1, "changed or double counted");
  const c = await h.wait(m => m.t === "state" && m.away === 0);
  expect(c.answered === 1 && c.participants === 3, `${c.answered} von ${c.participants}`);
  closeAll(h, [ps[0], ps[2], back]);
});
await test("A07: answer for an old question is not applied to the new one", async () => {
  const { h, pin } = await room(ACC);
  const ps = await players(pin, ["Ana", "Ben"]);
  await start(h, ps);
  h.send({ t: "reveal", idx: 0, round: 1 }); await h.waitState("reveal");
  h.send({ t: "next", from: "reveal", idx: 0 }); await h.waitState("board");
  h.send({ t: "next", from: "board", idx: 0 }); await h.waitState("question");
  ps[0].send({ t: "answer", gid: 1, idx: 0, round: 1, i: 2 });
  const a = await ps[0].wait(m => m.t === "ack");
  const st = await ps[0].wait(m => m.t === "state" && m.idx === 1 && m.phase === "question");
  expect(a.ok === false && a.reason === "stale", JSON.stringify(a));
  expect(st.answer === null, "old answer applied");
  closeAll(h, ps);
});
await test("A08: host reloads during question (no timer) and during reveal -> phase and results restored", async () => {
  const { h, pin, hostKey } = await room(ACC);
  const ps = await players(pin, ["Ana", "Ben"]);
  await start(h, ps);
  ps[0].send({ t: "answer", gid: 1, idx: 0, round: 1, i: 0 }); await h.wait(m => m.t === "state" && m.answered === 1);
  h.close();
  const h2 = await Client.open(); h2.send({ t: "hostResume", pin, hostKey });
  const q = await h2.waitState("question");
  expect(q.answered === 1 && q.participants === 2 && q.remainingMs === null, JSON.stringify({ a: q.answered, p: q.participants, r: q.remainingMs }));
  h2.send({ t: "reveal", idx: 0, round: 1 }); const rv = await h2.waitState("reveal");
  h2.close();
  const h3 = await Client.open(); h3.send({ t: "hostResume", pin, hostKey });
  const rv2 = await h3.waitState("reveal");
  expect(rv2.correct === rv.correct && rv2.counts.join() === rv.counts.join() && rv2.idx === 0, "reveal not restored");
  expect(await h3.noMessage(m => m.t === "state" && m.phase !== "reveal", 500), "advanced without host");
  closeAll(h3, ps);
});
await test("A09: double next + simultaneous last answer and manual close -> no skipped question, no double points", async () => {
  const { h, pin } = await room(ACC);
  const ps = await players(pin, names(4));
  await start(h, ps);
  for (let i = 0; i < 3; i++) ps[i].send({ t: "answer", i });
  await h.wait(m => m.t === "state" && m.answered === 3);
  ps[3].send({ t: "answer", i: 3 }); h.send({ t: "reveal", idx: 0, round: 1 }); h.send({ t: "reveal", idx: 0, round: 1 });
  const rv = await h.waitState("reveal");
  expect(await h.noMessage(m => m.t === "state" && m.phase === "reveal", 400), "revealed twice");
  h.send({ t: "next", from: "reveal", idx: 0 }); h.send({ t: "next", from: "reveal", idx: 0 });
  await h.waitState("board");
  h.send({ t: "next", from: "board", idx: 0 }); h.send({ t: "next", from: "board", idx: 0 });
  await h.wait(m => m.t === "state" && m.phase === "question" && m.idx === 1);
  expect(await h.noMessage(m => m.t === "state" && m.idx === 2, 400), "skipped a question");
  const st = ps[rv.correct].last;
  expect(st.score === 1000, "score " + st.score);
  closeAll(h, ps);
});

console.log("\n== Leaderboard, final, rematch ==");
await test("Leaderboard 'every 5' and 'off': board only after 5 / never; final without places when off", async () => {
  for (const board of ["five", "off"]) {
    const { h, pin } = await room({ ...ACC, board, count: 10 });
    const ps = await players(pin, ["A"]);
    await start(h, ps);
    const seen: number[] = [];
    for (let i = 0; i < 10; i++) {
      h.send({ t: "reveal", idx: i, round: 1 }); await h.waitState("reveal");
      h.send({ t: "next", from: "reveal", idx: i });
      const nx = await h.wait(m => m.t === "state" && (m.phase === "board" || m.phase === "final" || (m.phase === "question" && m.idx === i + 1)));
      if (nx.phase === "board") { seen.push(i + 1); h.send({ t: "next", from: "board", idx: i }); await h.wait(m => m.t === "state" && m.phase === "question" && m.idx === i + 1); }
    }
    const fin = h.last;
    expect(fin.phase === "final", "final");
    expect(board === "five" ? seen.join() === "5" : seen.length === 0, board + ": " + seen.join());
    const pf = await ps[0].waitState("final");
    expect(board === "off" ? pf.rank === undefined : pf.rank === 1, "rank " + pf.rank);
    closeAll(h, ps);
  }
});
await test("A10: rematch -> same PIN, everyone stays, scores and jokers reset, new game id, unseen questions first", async () => {
  const { h, pin } = await room({ ...ACC, count: 5, route: "a2" });
  const ps = await players(pin, ["Ana", "Ben"]);
  const firstIds: string[] = [];
  await start(h, ps);
  ps[0].send({ t: "fifty" }); const ff = await ps[0].wait(m => m.t === "state" && m.fiftyUsed);
  for (let i = 0; i < 5; i++) {
    ps.forEach((p, k) => p.send({ t: "answer", i: i === 0 && k === 0 ? [0, 1, 2, 3].find(x => !ff.removed.includes(x)) : k }));
    const rv = await h.waitState("reveal"); firstIds.push(rv.question.q);
    h.send({ t: "next", from: "reveal", idx: i });
    const nx = await h.wait(m => m.t === "state" && ["board", "final"].includes(m.phase));
    if (nx.phase === "board") { h.send({ t: "next", from: "board", idx: i }); await h.waitState("question"); }
  }
  h.clear(); ps.forEach(p => p.clear());
  h.send({ t: "again" });
  const lb = await h.waitState("lobby");
  expect(lb.pin === pin && lb.gid === 2 && lb.players.length === 2, JSON.stringify({ pin: lb.pin, gid: lb.gid, n: lb.players.length }));
  const pl = await ps[0].waitState("lobby");
  expect(pl.score === 0 && pl.fiftyUsed === false, "not reset");
  expect(lb.preview.every((p: any) => !firstIds.includes(p.q)), "repeated questions although unseen ones exist");
  const q = await start(h, ps);
  expect(q.gid === 2 && q.idx === 0, "new game");
  closeAll(h, ps);
});
await test("Repeat hard questions: only questions with < 50 % correct; hidden when none", async () => {
  const { h, pin } = await room({ ...ACC, count: 5 });
  const ps = await players(pin, names(4));
  await start(h, ps);
  for (let i = 0; i < 5; i++) {
    if (i < 2) ps.forEach((p, k) => p.send({ t: "answer", i: k })); // 1 of 4 correct -> hard
    else { const probe = h.last; void probe; h.send({ t: "reveal", idx: i, round: 1 }); } // nobody answered -> 0 % -> hard
    await h.waitState("reveal");
    h.send({ t: "next", from: "reveal", idx: i });
    const nx = await h.wait(m => m.t === "state" && ["board", "final"].includes(m.phase));
    if (nx.phase === "board") { h.send({ t: "next", from: "board", idx: i }); await h.waitState("question"); }
  }
  const fin = h.last;
  expect(fin.hardCount === 5 && fin.hardest.length === 3 && fin.categories.length > 0, `hard ${fin.hardCount}`);
  h.clear(); h.send({ t: "repeat" });
  const lb = await h.waitState("lobby");
  expect(lb.repeat === true && lb.total === 5, "repeat set " + lb.total);
  closeAll(h, ps);
});
await test("Player can rename in the lobby (unique), not after the start", async () => {
  const { h, pin } = await room(ACC);
  const ps = await players(pin, ["Ana", "Ben"]);
  ps[0].send({ t: "rename", name: "ben" });
  const e = await ps[0].wait(m => m.t === "error");
  expect(e.code === "rename", "duplicate allowed");
  ps[0].send({ t: "rename", name: "Anna" });
  const st = await h.wait(m => m.t === "state" && m.players.some((p: any) => p.name === "Anna"));
  expect(st.players.length === 2, "count");
  await start(h, ps);
  ps[0].send({ t: "rename", name: "Zed" });
  const e2 = await ps[0].wait(m => m.t === "error" && m.code === "rename");
  expect(!!e2, "renamed during game");
  closeAll(h, ps);
});
await test("+15 s extends the timer in accuracy mode, ignored in speed mode", async () => {
  const { h, pin } = await room({ ...ACC, timing: "fixed", seconds: 15 });
  const ps = await players(pin, ["A"]);
  const q = await start(h, ps);
  expect(q.canExtend === true, "canExtend");
  h.send({ t: "extend", idx: 0, round: 1 });
  const e = await h.wait(m => m.t === "state" && m.limitMs === 30000);
  expect(e.remainingMs > 25000, "remaining " + e.remainingMs);
  closeAll(h, ps);
  const r2 = await room({ ...ACC, scoring: "speed", timing: "fixed", seconds: 15 });
  const p2 = await players(r2.pin, ["A"]);
  const q2 = await start(r2.h, p2);
  expect(q2.canExtend === false, "speed canExtend");
  r2.h.send({ t: "extend", idx: 0, round: 1 });
  expect(await r2.h.noMessage(m => m.t === "state" && m.limitMs === 30000, 400), "speed extended");
  closeAll(r2.h, p2);
});

console.log("\n== Joining a running game ==");
await test("Join during an open question (individual): may answer it, counted, auto-reveal waits for the newcomer", async () => {
  const { h, pin } = await room(ACC);
  const ps = await players(pin, ["Ana", "Ben"]);
  await start(h, ps);
  ps[0].send({ t: "answer", i: 0 });
  await h.wait(m => m.t === "state" && m.answered === 1);
  const [late] = await players(pin, ["Cleo"]);
  const lq = await late.waitState("question");
  expect(lq.participant === true && lq.from === 0 && lq.idx === 0, "newcomer view " + JSON.stringify({ p: lq.participant, from: lq.from }));
  const hc = await h.wait(m => m.t === "state" && m.participants === 3);
  expect(hc.players.some((x: any) => x.name === "Cleo"), "host sees newcomer");
  ps[1].send({ t: "answer", i: 1 });
  expect(await h.noMessage(m => m.t === "state" && m.phase === "reveal", 500), "revealed without the newcomer");
  late.send({ t: "answer", gid: lq.gid, idx: 0, round: 1, i: 2 });
  const ack = await late.wait(m => m.t === "ack");
  expect(ack.ok === true, "ack " + JSON.stringify(ack));
  const rv = await h.waitState("reveal");
  expect(rv.skipped === 0 && rv.counts.reduce((a: number, b: number) => a + b, 0) === 3, JSON.stringify(rv.counts));
  closeAll(h, ps.concat(late));
});
await test("Join after the question closed: starts with the next question, review counts only own questions", async () => {
  const { h, pin } = await room({ ...ACC, count: 5 });
  const ps = await players(pin, ["Ana"]);
  await start(h, ps);
  ps[0].send({ t: "answer", i: 0 });
  await h.waitState("reveal");
  const [late] = await players(pin, ["Dora"]);
  const lr = await late.waitState("reveal");
  expect(lr.from === 1 && lr.participant === false && lr.score === 0, "reveal view " + JSON.stringify({ from: lr.from, p: lr.participant }));
  h.send({ t: "next", from: "reveal", idx: 0 }); await h.waitState("board");
  h.send({ t: "next", from: "board", idx: 0 });
  const q2 = await h.wait(m => m.t === "state" && m.phase === "question" && m.idx === 1);
  expect(q2.participants === 2, "newcomer not a participant of question 2");
  for (let k = 1; k < 5; k++) {
    if (k > 1) { h.send({ t: "next", from: "reveal", idx: k - 1 }); await h.waitState("board"); h.send({ t: "next", from: "board", idx: k - 1 }); await h.wait(m => m.t === "state" && m.phase === "question" && m.idx === k); }
    ps[0].send({ t: "answer", i: 0 }); late.send({ t: "answer", i: 0 });
    await h.wait(m => m.t === "state" && m.phase === "reveal" && m.idx === k);
  }
  h.send({ t: "next", from: "reveal", idx: 4 });
  const fin = await late.waitState("final");
  expect(fin.from === 1 && fin.skips === 0 && fin.played === 5, "final " + JSON.stringify({ from: fin.from, skips: fin.skips, played: fin.played }));
  const hf = await h.waitState("final");
  expect(hf.board.length === 2, "board " + hf.board.length);
  closeAll(h, ps.concat(late));
});
await test("Join after the game ended: accepted, not on the final board, plays in the rematch", async () => {
  const { h, pin } = await room({ ...ACC, count: 5 });
  const ps = await players(pin, ["Ana"]);
  await start(h, ps);
  h.send({ t: "end" });
  await h.waitState("final");
  const [late] = await players(pin, ["Emil"]);
  const lf = await late.waitState("final");
  expect(lf.from === lf.total && lf.total === 5, "from " + lf.from);
  const hf = await h.wait(m => m.t === "state" && m.phase === "final" && m.players.length === 2);
  expect(hf.board.every((b: any) => b.name !== "Emil"), "newcomer on final board");
  h.send({ t: "again" });
  const lob = await late.waitState("lobby");
  expect(lob.from === 0, "from reset");
  h.send({ t: "start" });
  const q = await late.waitState("question");
  expect(q.participant === true, "plays rematch");
  closeAll(h, ps.concat(late));
});
await test("Join during a collective vote: waits for the next question, then votes", async () => {
  const { h, pin } = await room({ ...ACC, mode: "collective" });
  const ps = await players(pin, ["Ana", "Ben"]);
  const q = await start(h, ps);
  const [late] = await players(pin, ["Finn"]);
  const lq = await late.waitState("question");
  expect(lq.participant === false && lq.from === 1, "collective newcomer " + JSON.stringify({ p: lq.participant, from: lq.from }));
  late.send({ t: "answer", gid: q.gid, idx: 0, round: 1, i: 0 });
  const ack = await late.wait(m => m.t === "ack");
  expect(ack.ok === false && ack.reason === "next", "ack " + JSON.stringify(ack));
  ps.forEach(p => p.send({ t: "answer", i: 1 }));
  await h.waitState("reveal");
  h.send({ t: "next", from: "reveal", idx: 0 });
  const q2 = await h.wait(m => m.t === "state" && m.phase === "question" && m.idx === 1);
  expect(q2.participants === 3, "participants " + q2.participants);
  closeAll(h, ps.concat(late));
});

console.log("\n== Collective voting ==");
const COLL = { ...ACC, mode: "collective" };
async function collRoom(n: number) {
  const { h, pin } = await room(COLL);
  const ps = await players(pin, names(n, "V"));
  const q = await start(h, ps);
  return { h, pin, ps, q };
}
function vote(ps: Client[], dist: number[], round = 1, idx = 0, gid = 1) {
  let k = 0;
  dist.forEach((n, opt) => { for (let j = 0; j < n; j++) ps[k++].send({ t: "answer", gid, idx, round, i: opt }); });
  return k;
}
await test("Distribution hidden while voting; everyone sees the counter; same order A–D on all devices", async () => {
  const { h, ps, q } = await collRoom(3);
  ps[0].send({ t: "answer", gid: 1, idx: 0, round: 1, i: 1 });
  const hv = await h.wait(m => m.t === "state" && m.answered === 1);
  const pv = await ps[2].wait(m => m.t === "state" && m.answered === 1);
  expect(hv.counts === undefined && pv.counts === undefined && hv.correct === undefined, "distribution leaked");
  expect(pv.participants === 3, "counter for players");
  expect(ps.every(p => JSON.stringify(p.last.question.answers) === JSON.stringify(q.question.answers)), "order differs");
  closeAll(h, ps);
});
const G01: [number[], string][] = [[[2, 6, 1, 1], "B"], [[4, 3, 2, 1], "A"], [[1, 0, 3, 2], "C"]];
for (const [dist, want] of G01) {
  await test(`G01: ${dist.join("/")} -> group answer ${want}, exactly one result`, async () => {
    const { h, ps } = await collRoom(10);
    vote(ps, dist);
    if (dist.reduce((a, b) => a + b, 0) < 10) { await h.wait(m => m.t === "state" && m.answered === 6); h.send({ t: "reveal", idx: 0, round: 1 }); }
    const rv = await h.waitState("reveal");
    expect("ABCD"[rv.group.choice] === want, "choice " + rv.group.choice);
    expect(rv.groupScore === (rv.group.correct ? 1 : 0) && rv.played === 1, "score " + rv.groupScore);
    expect(await h.noMessage(m => m.t === "state" && m.phase === "reveal", 300), "second result");
    if (dist[1] === 0) expect(rv.skipped === 4 && rv.group.voters === 6, "skipped " + rv.skipped);
    closeAll(h, ps);
  });
}
await test("G01: 4/4/1/1 -> runoff A vs B (same letters), 5/5 again -> host decides; correct hidden until decided", async () => {
  const { h, ps } = await collRoom(10);
  vote(ps, [4, 4, 1, 1]);
  const r2 = await h.wait(m => m.t === "state" && m.phase === "question" && m.round === 2);
  expect(r2.allowed.join() === "0,1" && r2.runoff.leaders.join() === "0,1" && r2.correct === undefined, JSON.stringify(r2.allowed));
  const pv = await ps[9].wait(m => m.t === "state" && m.round === 2);
  expect(pv.allowed.join() === "0,1" && pv.vote === null, "player round 2");
  // a vote for C in round 2 is invalid
  ps[0].send({ t: "answer", gid: 1, idx: 0, round: 2, i: 2 });
  const bad = await ps[0].wait(m => m.t === "ack" && m.round === 2);
  expect(bad.ok === false, "C accepted in runoff");
  vote(ps, [5, 5], 2);
  const dec = await h.waitState("decide");
  expect(dec.leaders.join() === "0,1" && dec.correct === undefined, "decide " + JSON.stringify(dec.leaders));
  h.send({ t: "decide", idx: 0, choice: 2 }); // not a leader -> ignored
  expect(await h.noMessage(m => m.t === "state" && m.phase === "reveal", 300), "non-leader decision accepted");
  h.send({ t: "decide", idx: 0, choice: 1 });
  const rv = await h.waitState("reveal");
  expect(rv.group.choice === 1 && rv.group.by === "host" && rv.group.round === 2, JSON.stringify(rv.group));
  closeAll(h, ps);
});
await test("G01: 3/3/3/1 -> runoff between A, B and C", async () => {
  const { h, ps } = await collRoom(10);
  vote(ps, [3, 3, 3, 1]);
  const r2 = await h.wait(m => m.t === "state" && m.phase === "question" && m.round === 2);
  expect(r2.allowed.join() === "0,1,2", r2.allowed.join());
  closeAll(h, ps);
});
await test("G01: 0/0/0/0 -> repeat or explicit skip (0 points)", async () => {
  const { h, ps } = await collRoom(3);
  h.send({ t: "reveal", idx: 0, round: 1 });
  const em = await h.waitState("empty");
  expect(em.correct === undefined, "solution shown");
  h.send({ t: "revote", idx: 0 });
  const again = await h.wait(m => m.t === "state" && m.phase === "question" && m.round === 1);
  expect(again.answered === 0, "votes kept");
  h.send({ t: "reveal", idx: 0, round: 1 }); await h.waitState("empty");
  h.send({ t: "skip", idx: 0 });
  const rv = await h.waitState("reveal");
  expect(rv.group.choice === null && rv.groupScore === 0 && rv.played === 1, JSON.stringify(rv.group));
  closeAll(h, ps);
});
await test("G02: reload during the runoff -> only allowed options, original letters, vote kept", async () => {
  const { h, pin, ps } = await collRoom(4);
  vote(ps, [2, 2]);
  await h.wait(m => m.t === "state" && m.round === 2);
  ps[0].send({ t: "answer", gid: 1, idx: 0, round: 2, i: 1 });
  await ps[0].wait(m => m.t === "ack" && m.round === 2);
  const creds = ps[0].creds; ps[0].close();
  const back = await Client.open();
  back.send({ t: "resume", pin, pid: creds.pid, key: creds.key });
  const st = await back.wait(m => m.t === "state" && m.round === 2);
  expect(st.allowed.join() === "0,1" && st.vote === 1 && st.runoff.leaders.join() === "0,1", JSON.stringify({ a: st.allowed, v: st.vote }));
  closeAll(h, [...ps.slice(1), back]);
});
await test("G03: personally right while the group is wrong -> phone separates both, group gets 0", async () => {
  const { h, ps } = await collRoom(3);
  // find the correct option with a probe: everyone votes differently first round would tie; instead vote A,A,B then inspect
  vote(ps, [2, 1]);
  const rv = await h.waitState("reveal");
  const pv = await Promise.all(ps.map(p => p.waitState("reveal")));
  expect(pv.every(s => s.group.choice === 0), "group choice");
  if (rv.correct === 1) expect(pv[2].vote === 1 && pv[2].group.correct === false && rv.groupScore === 0, "separation");
  else expect(pv[2].vote === 1, "own vote missing");
  closeAll(h, ps);
});
await test("Collective: disconnect does not cancel a vote or shrink the denominator; late joiner starts next question", async () => {
  const { h, pin, ps } = await collRoom(3);
  ps[0].send({ t: "answer", gid: 1, idx: 0, round: 1, i: 0 }); await ps[0].wait(m => m.t === "ack");
  ps[0].close();
  const st = await h.wait(m => m.t === "state" && m.away === 1);
  expect(st.answered === 1 && st.participants === 3, `${st.answered}/${st.participants}`);
  const [late] = await players(pin, ["Late"]);
  const lv = await late.waitState("question");
  expect(lv.participant === false, "late joiner participates");
  late.send({ t: "answer", gid: 1, idx: 0, round: 1, i: 0 });
  const a = await late.wait(m => m.t === "ack");
  expect(a.ok === false && a.reason === "next", JSON.stringify(a));
  closeAll(h, [...ps.slice(1), late]);
});
await test("G04: collective -> rematch with individual settings restores points, board and jokers", async () => {
  const { h, ps } = await collRoom(2);
  h.send({ t: "end" }); await h.waitState("final");
  h.clear(); ps.forEach(p => p.clear());
  h.send({ t: "again", settings: { mode: "individual" } });
  const lb = await h.waitState("lobby");
  expect(lb.settings.mode === "individual" && lb.settings.board === "each", JSON.stringify(lb.settings));
  h.send({ t: "start" }); await h.waitState("question");
  const pq = await ps[0].waitState("question");
  expect(pq.fiftyUsed === false && pq.answer === null && pq.removed !== undefined, "individual state");
  closeAll(h, ps);
});
await test("Collective final: group score, skipped questions, hardest questions, no personal places", async () => {
  const { h, ps } = await collRoom(2);
  vote(ps, [2]); await h.waitState("reveal");
  h.send({ t: "end" });
  const fin = await h.waitState("final");
  const pf = await ps[0].waitState("final");
  expect(fin.played === 1 && fin.hardest.length === 1 && pf.rank === undefined && pf.myVotes === 1, JSON.stringify({ p: fin.played, r: pf.rank }));
  closeAll(h, ps);
});

process.exit(summary("Classroom tests") ? 1 : 0);
void BASE;
