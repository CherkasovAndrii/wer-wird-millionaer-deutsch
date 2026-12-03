// Load tests: full lobby, simultaneous answers, parallel rooms, connection churn
import { Client, host, join, test, expect, summary, BASE } from "./lib";

const pct = (a: number[], p: number) => { const s = [...a].sort((x, y) => x - y); return Math.round(s[Math.min(s.length - 1, Math.floor(p / 100 * s.length))]); };
const SERVER_PID = Number(process.env.SERVER_PID || 0);
async function rss() {
  if (!SERVER_PID) return "?";
  const t = await Bun.file(`/proc/${SERVER_PID}/status`).text();
  return Math.round(Number(/VmRSS:\s+(\d+)/.exec(t)![1]) / 1024) + " MB";
}
const report: string[] = [];

console.log("\n== Load tests ==  (server RAM before: " + await rss() + ")");

await test("120 players join at once; the 121st gets \"game is full\"", async () => {
  const { h, pin } = await host("b1", 10);
  const t0 = performance.now();
  const res = await Promise.all(Array.from({ length: 120 }, (_, i) => join(pin, "Player" + i)));
  const dt = performance.now() - t0;
  expect(res.every(r => r.r.t === "joined"), "not everyone joined: " + res.filter(r => r.r.t !== "joined").length);
  const extra = await join(pin, "Nr81"); expect(extra.r.t === "error" && /voll/.test(extra.r.msg), JSON.stringify(extra.r));
  const st = await h.wait(m => m.t === "state" && m.players.length === 120, 5000);
  report.push(`120 parallel joins: ${Math.round(dt)} ms total`);
  h.send({ t: "close" }); res.forEach(r => r.p.close()); extra.p.close(); h.close();
});

await test("120 players answer at the same moment – reveal reaches everyone (latency)", async () => {
  const { h, pin } = await host("b1", 10);
  const ps = (await Promise.all(Array.from({ length: 120 }, (_, i) => join(pin, "S" + i)))).map(r => r.p);
  h.send({ t: "start" });
  await Promise.all(ps.map(p => p.waitState("question")));
  ps.forEach(p => p.clear()); h.clear();
  const t0 = performance.now();
  ps.forEach((p, i) => p.send({ t: "answer", i: i % 4 }));
  const times = await Promise.all(ps.map(p => p.waitState("reveal", 5000).then(() => performance.now() - t0)));
  const rv = await h.waitState("reveal");
  expect(rv.counts.reduce((a: number, b: number) => a + b, 0) === 120, "not all answers counted: " + rv.counts);
  report.push(`120 simultaneous answers → reveal at all clients: p50 ${pct(times, 50)} ms, p95 ${pct(times, 95)} ms, max ${pct(times, 100)} ms`);
  expect(pct(times, 100) < 1000, "too slow: " + pct(times, 100));
  h.send({ t: "close" }); ps.forEach(p => p.close()); h.close();
});

await test("Full game: 80 players × 10 questions with random answer times (0–3 s)", async () => {
  const { h, pin } = await host("c1", 10);
  const ps = (await Promise.all(Array.from({ length: 80 }, (_, i) => join(pin, "G" + i)))).map(r => r.p);
  h.send({ t: "start" });
  const lat: number[] = [];
  for (let q = 0; q < 10; q++) {
    await Promise.all(ps.map(p => p.waitState("question", 5000)));
    h.clear();
    await Promise.all(ps.map(p => Bun.sleep(Math.random() * 3000).then(() => p.send({ t: "answer", i: Math.floor(Math.random() * 4) }))));
    const t0 = performance.now();
    await Promise.all(ps.map(p => p.waitState("reveal", 5000).then(() => lat.push(performance.now() - t0))));
    const rv = await h.waitState("reveal"); expect(rv.idx === q, "idx");
    h.send({ t: "next", from: "reveal", idx: q });
    if (q < 9) { await h.waitState("board"); h.send({ t: "next", from: "board", idx: q }); }
  }
  const fin = await h.waitState("final");
  expect(fin.board.length === 80, "final incomplete");
  for (let k = 1; k < 80; k++) expect(fin.board[k - 1].score >= fin.board[k].score, "leaderboard not sorted");
  // competition ranking: a player's place = 1 + number of players with a higher score (ties share a place)
  const finals = await Promise.all(ps.map(p => p.waitState("final")));
  const scores = finals.map(s => s.score);
  expect(finals.every(s => s.rank === 1 + scores.filter(x => x > s.score).length), "ranks do not match the scores");
  report.push(`Full game 80×10: reveal p95 ${pct(lat, 95)} ms, max ${pct(lat, 100)} ms; RAM ${await rss()}`);
  h.send({ t: "close" }); ps.forEach(p => p.close()); h.close();
});

await test("5 parallel rooms × 40 players (200 connections) play simultaneously", async () => {
  const rooms = await Promise.all(Array.from({ length: 5 }, async (_, r) => {
    const { h, pin } = await host(["a2", "b1", "b2", "c1", "b1"][r], 10);
    const ps = (await Promise.all(Array.from({ length: 40 }, (_, i) => join(pin, `R${r}P${i}`)))).map(x => x.p);
    return { h, pin, ps };
  }));
  const pins = new Set(rooms.map(r => r.pin)); expect(pins.size === 5, "PIN collision");
  await Promise.all(rooms.map(async ({ h, ps }) => {
    h.send({ t: "start" });
    for (let q = 0; q < 3; q++) {
      await Promise.all(ps.map(p => p.waitState("question", 5000)));
      ps.forEach(p => p.send({ t: "answer", i: Math.floor(Math.random() * 4) }));
      await h.waitState("reveal", 5000);
      h.send({ t: "next", from: "reveal", idx: q }); await h.waitState("board"); h.send({ t: "next", from: "board", idx: q });
    }
  }));
  // rooms must not leak into each other
  for (const { h, ps } of rooms) { const st = await h.waitState("question"); expect(st.players.length === 40, "players mixed between rooms"); }
  report.push(`5 rooms × 40 players in parallel: OK, RAM ${await rss()}`);
  rooms.forEach(({ h, ps }) => { h.send({ t: "close" }); ps.forEach(p => p.close()); h.close(); });
});

await test("Churn: 30 of 60 players lose connection during a question and come back", async () => {
  const { h, pin } = await host("b1", 10);
  let ps = (await Promise.all(Array.from({ length: 60 }, (_, i) => join(pin, "C" + i)))).map(r => r.p);
  h.send({ t: "start" });
  await Promise.all(ps.map(p => p.waitState("question")));
  // 30 drop out
  for (let i = 0; i < 30; i++) ps[i].close();
  await Bun.sleep(300);
  // the other 30 answer -> instant reveal, offline players do not block
  for (let i = 30; i < 60; i++) ps[i].send({ t: "answer", i: 1 });
  await h.waitState("reveal", 3000);
  // the 30 come back by name
  const back = await Promise.all(Array.from({ length: 30 }, (_, i) => join(pin, "C" + i)));
  expect(back.every(b => b.r.t === "joined"), "return failed");
  const st = await back[0].p.waitState("reveal"); expect(st.answer === null, "phantom answer");
  const hs = await h.wait(m => m.t === "state" && m.players.filter((p: any) => p.online).length === 60, 4000);
  expect(hs.players.length === 60, "duplicate players: " + hs.players.length);
  report.push("Churn 30/60: reveal without waiting for offline players, all 30 return without duplicates");
  h.send({ t: "close" }); back.forEach(b => b.p.close()); ps.forEach(p => p.close()); h.close();
});

await Bun.sleep(500);
await test("Server healthy after load tests", async () => {
  expect((await fetch(BASE + "/health")).status === 200, "health");
  report.push("RAM after all load tests: " + await rss());
});
console.log("\nMeasurements:\n  - " + report.join("\n  - "));
process.exit(summary("Load tests") ? 1 : 0);
