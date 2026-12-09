// Builds the per-student AI input for the Skill Analysis Report: levels, right / to-work-on questions and the
// rule-picked questions and openers. No names, no marks. Ported from the tested reference
// (~/Desktop/Claude-workspace/report-design-2026/ai/build_inputs.py); inputs.test.ts checks it gives the same text.

export const SUBJECT: Record<string, string> = {
  EPO: "English", MPO: "Maths", SPO: "Science", GKSSPO: "GK & Social Studies", LRPO: "Logical Reasoning",
};
const EASY = 70, HARD = 35; // % of all takers who got the question right
const MIN_Q = 3; // skills with fewer questions get no level

// Openers and praise phrases rotate by the student's position in the class list so classmates' reports differ.
const OPENERS = ["Next, practise", "Work on", "Spend a few minutes on", "Build up", "Revisit", "Try more questions on",
  "Go over", "Give some time to", "Practise a few questions on", "Strengthen", "Look again at", "Focus next on"];
const DW_OPENERS = ["{NAME}", "In this skill, {NAME}", "Here {NAME}", "Good work from {NAME}:", "{NAME} correctly", "On this paper {NAME}",
  "A bright spot: {NAME}", "{NAME} managed to", "In these questions {NAME}", "{NAME} successfully"];
const PRAISE_POOL = ["a promising sign", "a good base to grow from", "a step in the right direction", "something to build on",
  "an encouraging start", "a solid first step", "a good sign", "a useful starting point", "worth building on",
  "a positive start", "a hopeful sign", "a good foundation"];
const BEST_OPENERS = ["{NAME} shows", "In this paper, {NAME}", "{NAME} did well", "A clear plus for {NAME} is", "What stands out is"];
const NEXT_OPENERS = ["The next step for {NAME} is", "To grow further, {NAME} can", "The most useful focus now is", "Next, {NAME} should build", "Coming up for {NAME}:"];

export interface Question {
  n: number;
  correct: string | null;
  also: string | null;
  grace: boolean;
  skill: string | null;
  description: string | null;
}

export interface StudentRow {
  enrollmentId: string;
  classCode: string;
  olympiadCode: string;
  answers: string[]; // "" = blank, "M" = two answers
  rank: number; // position in the class list (same base paper, same school), from 0
}

export interface ReportInput {
  id: string;
  skills: string[]; // judged skills, in paper order
  text: string;
}

export const level = (p: number) =>
  p >= 85 ? "Advanced" : p >= 70 ? "Secure" : p >= 55 ? "Developing" : p >= 40 ? "Emerging" : "Beginning";

/** Python's round(): halves go to the even neighbour (keeps "most got it right" identical to the reference). */
export function pyRound(x: number): number {
  const f = Math.floor(x), d = x - f;
  if (Math.abs(d - 0.5) < 1e-9) return f % 2 === 0 ? f : f + 1;
  return Math.round(x);
}

const isRight = (q: Question, a: string) => q.grace || (a.length === 1 && ((q.correct ?? "") + (q.also ?? "")).includes(a));

type Item = { n: number; sd: string; state: string; tag: string };
const hardFirst = (i: Item) => (i.tag.includes("most found it hard") ? 0 : i.tag.includes("most got it right") ? 2 : 1);
const easyFirst = (i: Item) => (i.tag.includes("most got it right") ? 0 : i.tag.includes("most found it hard") ? 2 : 1);

/** pct: question number -> % of all takers of this base paper who got it right. */
export function buildInput(row: StudentRow, paper: Question[], pct: Map<number, number>): ReportInput {
  const skills = new Map<string, Item[]>();
  let blanks = 0, multi = 0, easyTotal = 0, easyMissed = 0;
  for (const q of [...paper].sort((a, b) => a.n - b.n)) {
    if (!q.correct && !q.grace) continue; // no key: not marked, not described
    const a = row.answers[q.n - 1] ?? "";
    const p = pct.get(q.n) ?? 50;
    const right = isRight(q, a);
    if (a === "") blanks++;
    else if (a === "M") multi++;
    if (p >= EASY) {
      easyTotal++;
      if (!right) easyMissed++;
    }
    const tag = p < HARD ? " (most found it hard)" : p >= EASY ? " (most got it right)" : "";
    const state = right ? "right" : a === "" ? "blank" : a === "M" ? "two answers" : "not right";
    const sk = q.skill ?? "Other";
    if (!skills.has(sk)) skills.set(sk, []);
    skills.get(sk)!.push({ n: q.n, sd: (q.description ?? "").replace(/\.+$/, ""), state, tag });
  }
  const nq = row.answers.length;
  const lines = [`Subject: ${SUBJECT[row.olympiadCode] ?? row.olympiadCode}, Class ${parseInt(row.classCode, 10)}`];
  lines.push("Exam habits:");
  lines.push(`- Attempting every question: ${level((100 * (nq - blanks)) / nq)} (${blanks} left blank)`);
  const careful = (100 * (easyTotal - easyMissed)) / Math.max(1, easyTotal);
  lines.push(`- Careful reading: ${level(careful)} (${easyMissed} of ${easyTotal} easy questions not right)`);
  lines.push(`- One answer per question: ${level((100 * (nq - multi)) / nq)} (${multi} with two answers)`);

  const rank = row.rank;
  const judged: string[] = [];
  const levels: string[] = [];
  for (const [sk, items] of skills) {
    const right = items.filter((i) => i.state === "right");
    const todo = items.filter((i) => i.state !== "right");
    const n = items.length;
    const lv = n >= MIN_Q ? level((100 * right.length) / n) : "not judged (too few questions)";
    levels.push(lv);
    if (n >= MIN_Q) judged.push(sk);
    const picks = [...todo].sort((a, b) => easyFirst(a) - easyFirst(b) || a.n - b.n).slice(0, 3);
    const top = [...right].sort((a, b) => hardFirst(a) - hardFirst(b) || a.n - b.n).slice(0, 4);
    const good = top.length
      ? Array.from({ length: Math.min(2, top.length) }, (_, k) => top[(rank + k) % top.length]).sort((a, b) => a.n - b.n)
      : [];
    const opener = OPENERS[(rank * 5 + judged.length) % OPENERS.length];
    const dwOpen = DW_OPENERS[(rank * 3 + judged.length) % DW_OPENERS.length];
    lines.push(`\nSkill: ${sk} | Level: ${lv}`);
    lines.push("  Right: " + (right.map((i) => `Q${i.n} ${i.sd}${i.tag}`).join("; ") || "none"));
    lines.push("  To work on: " + (todo.map((i) => `Q${i.n} ${i.sd}` + (i.state === "blank" ? " (blank)" : i.state === "two answers" ? " (two answers)" : "")).join("; ") || "none"));
    lines.push("  Use for does_well: " + (good.map((i) => `Q${i.n}`).join(", ") || "none (no question right yet: praise effort, no number)") + ` | start does_well with: "${dwOpen}"`);
    lines.push("  Use for next_step: " + (picks.map((i) => `Q${i.n}`).join(", ") || "none (all right: suggest a stretch activity)") + ` | start next_step with: "${opener}"`);
  }
  const strong = levels.some((l) => l === "Secure" || l === "Advanced");
  const pool = [0, 1, 2].map((k) => PRAISE_POOL[(rank * 3 + k * 5) % PRAISE_POOL.length]);
  lines.splice(1, 0, "Praise level: " + (strong
    ? "full (at least one skill is Secure or Advanced)"
    : "modest (no skill is Secure yet: do not call anything excellent, strong or a strength)"));
  lines.splice(2, 0, "Praise phrases for this child (use each at most once, only where it fits): " + pool.map((p) => `"${p}"`).join("; "));
  lines.splice(2, 0, `Open "best" with: "${BEST_OPENERS[rank % BEST_OPENERS.length]}" and "next" with: "${NEXT_OPENERS[(rank * 2) % NEXT_OPENERS.length]}"`);
  return { id: row.enrollmentId, skills: judged, text: lines.join("\n") };
}
