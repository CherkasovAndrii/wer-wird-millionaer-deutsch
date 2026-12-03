// Per-question time limit chosen by the host when creating a room
import { Client, join, test, expect, summary } from "./lib";

const AUTO: Record<string, number> = { A1: 20000, A2: 20000, B1: 25000, B2: 30000, C1: 30000 };

async function room(time: any) {
  const h = await Client.open();
  h.send({ t: "host", quiz: "c1", count: 10, time });
  const { pin } = await h.wait(m => m.t === "hosted");
  const lobby = await h.waitState("lobby");
  const { p } = await join(pin, "X");
  h.send({ t: "start" });
  const q = await p.waitState("question");
  return { h, p, q, lobby };
}

console.log("\n== Time per question ==");
for (const t of [15, 30, 45, 60, 90]) {
  await test(`time=${t} s -> every question gets ${t} s, lobby shows it`, async () => {
    const { h, q, lobby } = await room(t);
    expect(q.limitMs === t * 1000, "limitMs " + q.limitMs);
    expect(lobby.settings.timing === "fixed" && lobby.settings.seconds === t, "lobby settings " + JSON.stringify(lobby.settings));
    h.send({ t: "close" });
  });
}

await test("Invalid values (0, undefined, 5, \"30\", -1, 1e9, null, {}, 31) fall back to auto", async () => {
  for (const t of [0, undefined, 5, "30", -1, 1e9, null, {}, 31]) {
    const { h, q, lobby } = await room(t);
    expect(q.limitMs === AUTO[q.question.level] && lobby.settings.timing === "auto", `time=${JSON.stringify(t)} -> ${q.limitMs}`);
    h.send({ t: "close" });
  }
});

await test("15 s: early answer reveals instantly, silence reveals after 15 s, limit kept for later questions", async () => {
  const { h, p } = await room(15);
  await Bun.sleep(7500);
  const t0 = Date.now();
  p.send({ t: "answer", i: 0 });
  const rv = await p.waitState("reveal");
  expect(Date.now() - t0 < 2000, "reveal not instant");
  if (rv.answer === rv.correct) expect(rv.gained >= 740 && rv.gained <= 760, "score at 7.5/15 s should be ~750: " + rv.gained);
  else expect(rv.gained === 0, "wrong answer got points");
  h.send({ t: "next", from: "reveal", idx: 0 });
  await h.waitState("board");
  const t1 = Date.now();
  h.send({ t: "next", from: "board", idx: 0 });
  const q2 = await p.waitState("question");
  expect(q2.limitMs === 15000, "question 2 limit " + q2.limitMs);
  await p.waitState("reveal", 20000);
  const d = Date.now() - t1;
  expect(d > 15000 && d < 16500, "timeout reveal at " + d + " ms");
  h.send({ t: "close" });
});

process.exit(summary("Time tests") ? 1 : 0);
