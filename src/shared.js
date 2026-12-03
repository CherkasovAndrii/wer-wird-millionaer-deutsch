// Shared game logic. Inlined by build.py into the page (single player) and into the server,
// and loaded directly by the unit tests. Plain functions only, no DOM and no I/O.

const LEVELS = ["A1", "A2", "B1", "B2", "C1"];
const TOPIC_KEYS = ["G", "W", "R", "P"];
// Positions of the 15-question route that a shorter game keeps (difficulty still rises).
const SUBSETS = { 5: [0, 4, 7, 11, 14], 10: [0, 2, 4, 5, 7, 8, 10, 11, 13, 14], 15: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14] };

// Level of every question for a route ("a2", "b1", "b2", "c1" or "only-B2") and a game length.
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

// How many questions each level needs and how many fit the filters.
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

// Picks one question per level slot. Prefers questions not in `shown` (earlier games of the room),
// never repeats an ID or a wording inside one game and avoids the same category twice in a row.
// Answers are shuffled once per question and the correct index is recomputed.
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

// Points for one answer. Accuracy scoring ignores time completely.
function points(correct, scoring, elapsedMs, limitMs) {
  if (!correct) return 0;
  if (scoring === "accuracy") return 1000;
  if (elapsedMs === null || elapsedMs === undefined || limitMs === null || limitMs === undefined || !(limitMs > 0)) {
    throw new Error("Speed scoring requires a valid timer");
  }
  const fraction = Math.max(0, Math.min(1, elapsedMs / limitMs));
  return Math.round(1000 * (1 - 0.5 * fraction));
}

// Standard competition ranking: 3000, 3000, 2000 -> places 1, 1, 3.
// Equal scores are ordered by name for a stable display; speed and join order play no role.
function rankPlayers(players) {
  const sorted = players.slice().sort((a, b) => b.score - a.score || String(a.name).localeCompare(String(b.name), "de"));
  let place = 0;
  return sorted.map((p, i) => {
    if (i === 0 || p.score !== sorted[i - 1].score) place = i + 1;
    return Object.assign({}, p, { place });
  });
}

// Counts the votes of one round. `votes` is an iterable of answer indices; only `allowed` options count.
function tallyVotes(votes, allowed) {
  const counts = [0, 0, 0, 0];
  let total = 0;
  for (const v of votes) {
    if (allowed.includes(v)) { counts[v]++; total++; }
  }
  return { counts, total };
}

// Plurality decision. Never random, never by letter order, speed or correctness.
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
