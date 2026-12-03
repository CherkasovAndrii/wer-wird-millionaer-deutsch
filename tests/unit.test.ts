// Unit tests for the shared game logic (scoring, ranking, question selection, vote decisions)
import { test, expect, summary } from "./lib";
const S = require("../src/shared.js");
const src = await Bun.file(new URL("../src/questions.js", import.meta.url)).text();
const { QUESTIONS, QUIZZES } = new Function(src + "\nreturn { QUESTIONS, QUIZZES };")();

console.log("\n== Scoring ==");
await test("Accuracy: 1000 for correct regardless of time, 0 for wrong", () => {
  expect(S.points(true, "accuracy", 1000, 30000) === 1000, "fast");
  expect(S.points(true, "accuracy", 29000, 30000) === 1000, "slow");
  expect(S.points(true, "accuracy", null, null) === 1000, "no timer");
  expect(S.points(false, "accuracy", 10, 30000) === 0, "wrong");
});
await test("Speed: current formula 500–1000, 750 at half the limit, clamped", () => {
  expect(S.points(true, "speed", 0, 20000) === 1000, "instant");
  expect(S.points(true, "speed", 10000, 20000) === 750, "half");
  expect(S.points(true, "speed", 20000, 20000) === 500, "end");
  expect(S.points(true, "speed", 99999, 20000) === 500, "late clamps");
  expect(S.points(false, "speed", 0, 20000) === 0, "wrong");
});
await test("Speed without a valid timer throws", () => {
  for (const lim of [null, 0, -5, undefined]) {
    let threw = false;
    try { S.points(true, "speed", 100, lim); } catch { threw = true; }
    expect(threw, "limit " + lim);
  }
});

console.log("\n== Ranking ==");
await test("Ties share a place: 3000, 3000, 2000 -> 1, 1, 3 (name order for display)", () => {
  const r = S.rankPlayers([{ name: "Zoe", score: 3000 }, { name: "Ben", score: 2000 }, { name: "Anna", score: 3000 }]);
  expect(r.map((p: any) => p.place).join() === "1,1,3", r.map((p: any) => p.place).join());
  expect(r[0].name === "Anna" && r[1].name === "Zoe", "name order");
});
await test("All equal -> everyone place 1", () => {
  const r = S.rankPlayers([1, 2, 3, 4].map(i => ({ name: "P" + i, score: 1000 })));
  expect(r.every((p: any) => p.place === 1), "places");
});

console.log("\n== Vote decisions (spec section 4, group of ten) ==");
const cases: [number[], string, number[]][] = [
  [[2, 6, 1, 1], "winner", [1]],
  [[4, 3, 2, 1], "winner", [0]],
  [[4, 4, 1, 1], "tie", [0, 1]],
  [[3, 3, 3, 1], "tie", [0, 1, 2]],
  [[1, 0, 3, 2], "winner", [2]],
  [[0, 0, 0, 0], "empty", []],
];
for (const [c, kind, leaders] of cases) {
  await test(`${c.join(" / ")} -> ${kind} ${leaders.map(i => "ABCD"[i]).join("")}`, () => {
    const d = S.decideVote(c, [0, 1, 2, 3]);
    expect(d.kind === kind, d.kind);
    expect(d.leaders.join() === leaders.join(), d.leaders.join());
  });
}
await test("Runoff 5 / 5 between A and B -> tie again (host decides)", () => {
  const d = S.decideVote([5, 5, 0, 0], [0, 1]);
  expect(d.kind === "tie" && d.leaders.join() === "0,1", JSON.stringify(d));
});
await test("Runoff ignores votes for options that are not allowed", () => {
  const t = S.tallyVotes([0, 0, 2, 1, 3], [0, 1]);
  expect(t.counts.join() === "2,1,0,0" && t.total === 3, JSON.stringify(t));
});

console.log("\n== Question selection ==");
await test("Question bank: unique IDs, 4 distinct answers, valid fields", () => {
  const ids = new Set();
  for (const q of QUESTIONS) {
    expect(!ids.has(q.id), "duplicate id " + q.id); ids.add(q.id);
    expect(q.answers.length === 4 && new Set(q.answers).size === 4 && q.answers.every((a: string) => a.trim()), "answers " + q.id);
    expect(q.correctIndex >= 0 && q.correctIndex <= 3 && S.LEVELS.includes(q.level) && S.TOPIC_KEYS.includes(q.category) && q.explanation, "fields " + q.id);
  }
});
await test("Routes keep rising difficulty for 5 / 10 / 15 questions; only-B2 is B2 only", () => {
  const order = (s: string[]) => s.map(l => S.LEVELS.indexOf(l));
  for (const r of ["a2", "b1", "b2", "c1"]) for (const n of [5, 10, 15]) {
    const seq = S.levelSequence(QUIZZES, r, n);
    expect(seq.length === n && order(seq).every((v: number, i: number, a: number[]) => !i || a[i - 1] <= v), r + n);
  }
  expect(S.levelSequence(QUIZZES, "only-B2", 10).every((l: string) => l === "B2"), "only-B2");
  expect(S.levelSequence(QUIZZES, "only-X9", 10) === null && S.levelSequence(QUIZZES, "nope", 10) === null, "invalid route");
});
await test("No duplicate IDs or wordings in a game; answers shuffled with correct index kept", () => {
  for (let k = 0; k < 200; k++) {
    const qs = S.pickQuestions(QUESTIONS, S.levelSequence(QUIZZES, "c1", 15), [], new Set());
    expect(new Set(qs.map((q: any) => q.id)).size === 15, "dup id");
    expect(new Set(qs.map((q: any) => S.normText(q.question))).size === 15, "dup text");
    for (const q of qs) {
      const orig = QUESTIONS.find((o: any) => o.id === q.id);
      expect(q.answers[q.correct] === orig.answers[orig.correctIndex], "correct index " + q.id);
    }
  }
});
await test("Two 15-question games per single level without repeats (enough material)", () => {
  for (const lv of S.LEVELS) {
    const seq = S.levelSequence(QUIZZES, "only-" + lv, 15);
    const g1 = S.pickQuestions(QUESTIONS, seq, [], new Set());
    const g2 = S.pickQuestions(QUESTIONS, seq, [], new Set(g1.map((q: any) => q.id)));
    const overlap = g2.filter((q: any) => g1.some((p: any) => p.id === q.id)).length;
    expect(overlap === 0, lv + " overlap " + overlap);
  }
});
await test("Topic filter is respected; shortage is reported, never filled from other levels", () => {
  const seq = S.levelSequence(QUIZZES, "only-B2", 15);
  const a = S.availability(QUESTIONS, seq, ["G"]);
  expect(!a.ok && a.fit < 15 && a.fit === a.have.B2, JSON.stringify(a));
  expect(S.pickQuestions(QUESTIONS, seq, ["G"], new Set()) === null, "must not fill");
  const qs = S.pickQuestions(QUESTIONS, S.levelSequence(QUIZZES, "b1", 10), ["P"], new Set());
  expect(qs.every((q: any) => q.category === "P"), "topic");
});

process.exit(summary("Unit tests") ? 1 : 0);
