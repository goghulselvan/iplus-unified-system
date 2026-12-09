// Turns one student's answers, the paper and the saved AI sentences into everything the Skill Analysis Report prints.
// Pure (no PDF, no network) so the rules can be tested. Rules: docs/superpowers/specs/2026-12-09-skill-analysis-report-design.md
import { BOOK_SUBJECT, tipsFor } from "./library";

export type Level = "Advanced" | "Secure" | "Developing" | "Emerging" | "Beginning";
export const LEVELS: Level[] = ["Beginning", "Emerging", "Developing", "Secure", "Advanced"];
export const level = (p: number): Level =>
  p >= 85 ? "Advanced" : p >= 70 ? "Secure" : p >= 55 ? "Developing" : p >= 40 ? "Emerging" : "Beginning";
const STRONG = new Set<Level>(["Secure", "Advanced"]);
const EASY = 70, HARD = 35, MIN_Q = 3;

export const SUBJECT: Record<string, string> = {
  EPO: "English", MPO: "Maths", SPO: "Science", GKSSPO: "GK & Social Studies", LRPO: "Logical Reasoning",
};

export interface SarQuestion {
  n: number; text: string | null; figure: boolean; options: (string | null)[]; correct: string | null; also: string | null;
  grace: boolean; skill: string | null; description: string | null; chapter: string | null; reason: string | null; pct: number | null;
}
export interface SarText { one_line: string; best: string; next: string; skills: { skill: string; does_well: string; next_step: string }[] }
export interface SarStudent {
  enrollmentId: string; name: string; roll: string; classCode: string; olympiadCode: string; schoolName: string;
  answers: string[]; total: number; max: number; percentage: number;
  rankSchool: number | null; groupSize: number; tiedTop: boolean;
  text: SarText; questions: SarQuestion[]; skillInfo: { skill: string; description: string }[];
}

export interface SkillRow { skill: string; description: string; share: number; level: Level; doesWell: string; nextStep: string }
export interface Habit { title: string; note: string; level: Level }
export interface ChapterRow { name: string; level: Level; sub: string }
export type OptionState = "right" | "chosen" | "rightChosen" | "plain";
export interface QCard {
  kind: "concept" | "welldone"; n: number; text: string; skill: string; picture: boolean;
  options: { letter: string; text: string; state: OptionState }[]; why: string | null; note: string | null;
  right: string; chose: string;
}
export interface Model {
  name: string; first: string; subject: string; classNum: number; schoolName: string; roll: string;
  oneLine: string; skills: SkillRow[]; habits: Habit[];
  card1Title: string; card1: string; card2: string;
  chapters: ChapterRow[]; chaptersAlso: string[];
  concepts: QCard[]; wellDone: QCard[]; exam: { label: string; value: string }[]; hardLine: string | null;
  plan: {
    intro: string; builds: { title: string; now: string; card: string }[]; keep: { label: string; text: string };
    weeks: { week: string; focus: string; daily: string; sunday: string }[]; working: string; talk: string[];
    track: { text: string; count: number }; practise: string;
  };
}

// ---- text helpers -------------------------------------------------------------

// Characters the report fonts can draw (everything used in the 2026 papers except a few symbols).
const PRINTABLE = /^[\x20-\x7E\u00A0-ÿ–—‘’“”…•→−≈⁴√≠≤≥π]*$/;
/** Tidy text for the PDF: rupee sign spelled out, odd spaces flattened. */
export const clean = (s: string | null | undefined) => (s ?? "")
  .replace(/₹\s*/g, "Rs ").replace(/✓/g, "").replace(/[\u2000-\u200B\u202F\u205F\u3000]/g, " ")
  .replace(/\s+/g, " ").trim();
export const printable = (s: string) => PRINTABLE.test(s);
/** Names keep only letters the fonts can draw. */
const nameSafe = (s: string) => [...s].map((c) => (PRINTABLE.test(c) ? c : "?")).join("");

/** All-capital names are shown in title case; initials stay as they are. */
export function displayName(raw: string): string {
  const s = nameSafe(clean(raw));
  if (/[a-z]/.test(s)) return s;
  return s.split(" ").map((w) => (w.replace(/\./g, "").length <= 1 ? w : w[0] + w.slice(1).toLowerCase())).join(" ");
}
/** The name used in sentences: the first word that is not an initial ("S S Kugan" -> "Kugan"). */
export function firstName(display: string): string {
  const words = display.split(" ").filter(Boolean);
  return words.find((w) => w.replace(/\./g, "").length > 2) ?? words[words.length - 1] ?? "Your child";
}
const possessive = (n: string) => `${n}'s`;
const withName = (s: string, first: string) => clean(s).replace(/\{NAME\}/g, first);
const qList = (ns: number[]) => {
  const q = ns.map((n) => `Q${n}`);
  return q.length <= 1 ? q.join("") : `${q.slice(0, -1).join(", ")} and ${q[q.length - 1]}`;
};
const capital = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);
const ordinal = (n: number) => {
  const t = n % 100;
  if (t >= 11 && t <= 13) return `${n}th`;
  return `${n}${n % 10 === 1 ? "st" : n % 10 === 2 ? "nd" : n % 10 === 3 ? "rd" : "th"}`;
};
const num = (v: number) => (Number.isInteger(v) ? String(v) : v.toFixed(1).replace(/\.0$/, ""));
/** "Why:" text from the answer check, without references to option letters. */
export function cleanReason(r: string | null): string | null {
  let s = clean(r);
  if (!s) return null;
  s = s.replace(/[,;]?\s*(so|which|that)?\s*(matches|is|makes)?\s*(the )?(correct |right )?(answer|option)\s*\(?[a-dA-D]\)?(\s+is (correct|right))?\.?$/i, ".")
    .replace(/\s*\(?option [a-dA-D]\)?/gi, "").replace(/\s+\./g, ".").replace(/\.\.+$/, ".").trim();
  if (s.length < 8) return null;
  s = capital(s);
  return /[.!?]$/.test(s) ? s : `${s}.`;
}

const isRight = (q: SarQuestion, a: string) => q.grace || (a.length === 1 && ((q.correct ?? "") + (q.also ?? "")).includes(a));
const citedQs = (t: string) => [...t.matchAll(/Q(\d+)/g)].map((m) => Number(m[1]));

// ---- model --------------------------------------------------------------------

export function buildModel(s: SarStudent): Model {
  const name = displayName(s.name);
  const first = firstName(name);
  const subject = SUBJECT[s.olympiadCode] ?? s.olympiadCode;
  const classNum = parseInt(s.classCode, 10);
  const marked = [...s.questions].filter((q) => q.correct || q.grace).sort((a, b) => a.n - b.n);
  const ans = (n: number) => s.answers[n - 1] ?? "";
  const right = (q: SarQuestion) => isRight(q, ans(q.n));
  const pct = (q: SarQuestion) => q.pct ?? 50;

  // Skills: share right, level; strongest first (paper order on ties).
  const order = new Map(s.skillInfo.map((k, i) => [k.skill, i]));
  const desc = new Map(s.skillInfo.map((k) => [k.skill, k.description]));
  const bySkill = new Map<string, SarQuestion[]>();
  for (const q of marked) {
    const k = q.skill ?? "Other";
    if (!bySkill.has(k)) bySkill.set(k, []);
    bySkill.get(k)!.push(q);
  }
  const aiSkill = new Map(s.text.skills.map((x) => [x.skill, x]));
  const skills: SkillRow[] = [...bySkill].filter(([, qs]) => qs.length >= MIN_Q).map(([k, qs]) => {
    const share = (100 * qs.filter(right).length) / qs.length;
    const ai = aiSkill.get(k);
    return { skill: k, description: desc.get(k) ?? "", share, level: level(share), doesWell: withName(ai?.does_well ?? "", first), nextStep: withName(ai?.next_step ?? "", first) };
  }).sort((a, b) => b.share - a.share || (order.get(a.skill) ?? 99) - (order.get(b.skill) ?? 99));
  const praiseFull = skills.some((k) => STRONG.has(k.level));

  // Exam habits (same counts the AI was given).
  const nq = s.answers.length || marked.length;
  const blanks = s.answers.filter((a) => a === "").length;
  const multi = s.answers.filter((a) => a === "M").length;
  const easy = marked.filter((q) => pct(q) >= EASY);
  const easyMissed = easy.filter((q) => !right(q)).length;
  const habits: Habit[] = [
    {
      title: "Attempting every question", level: level((100 * (nq - blanks)) / Math.max(1, nq)),
      note: blanks === 0 ? `All ${nq} questions were answered.` : blanks === 1 ? "One question was left blank."
        : `${blanks} questions were left blank.${blanks >= 5 ? ` Encourage ${first} to try every question.` : ""}`,
    },
    {
      title: "Careful reading", level: level((100 * (easy.length - easyMissed)) / Math.max(1, easy.length)),
      note: easyMissed === 0 ? `Every easy question was right. ${first} reads questions closely.`
        : easyMissed === 1 ? `Only one easy question was missed. ${first} reads questions closely.`
          : easyMissed <= 3 ? `${easyMissed} easy questions were missed. Reading each question twice will help.`
            : `${easyMissed} of the easier questions were missed. Reading each question slowly will bring quick gains.`,
    },
    {
      title: "One answer per question", level: level((100 * (nq - multi)) / Math.max(1, nq)),
      note: multi === 0 ? "Every question had a single clear answer shaded."
        : multi === 1 ? "One question had two answers shaded, so it could not be counted."
          : `${multi} questions had two answers shaded, so they could not be counted.`,
    },
  ];

  // Chapters (questions.skill_category), 3+ questions get a level.
  const byChapter = new Map<string, SarQuestion[]>();
  for (const q of marked) {
    const c = clean(q.chapter);
    if (!c) continue;
    if (!byChapter.has(c)) byChapter.set(c, []);
    byChapter.get(c)!.push(q);
  }
  const chapterStats = [...byChapter].map(([c, qs]) => ({ c, qs, share: (100 * qs.filter(right).length) / qs.length }));
  const judgedCh = chapterStats.filter((x) => x.qs.length >= MIN_Q).sort((a, b) => b.share - a.share);
  const chapters: ChapterRow[] = judgedCh.map((x) => {
    const miss = x.qs.filter((q) => !right(q)).map((q) => q.n).slice(0, 3);
    return { name: x.c, level: level(x.share), sub: miss.length ? `Revisit ${miss.map((n) => `Q${n}`).join(", ")}` : "Every question right" };
  });
  const chaptersAlso = chapterStats.filter((x) => x.qs.length < MIN_Q).map((x) => x.c);

  // Wrong questions per skill, in the order the next step names them, then easiest first ("most marks to gain").
  const weakFirst = [...skills].sort((a, b) => a.share - b.share);
  const wrongFor = (skill: string) => {
    const qs = (bySkill.get(skill) ?? []).filter((q) => !right(q));
    const cited = citedQs(aiSkill.get(skill)?.next_step ?? "");
    const rank = (q: SarQuestion) => { const i = cited.indexOf(q.n); return i < 0 ? 100 : i; };
    return qs.sort((a, b) => rank(a) - rank(b) || pct(b) - pct(a) || a.n - b.n);
  };

  const card = (q: SarQuestion, kind: QCard["kind"]): QCard => {
    const a = ans(q.n);
    const keys = (q.correct ?? "") + (q.also ?? "");
    const opts = ["A", "B", "C", "D"].map((L, i) => ({ letter: L, text: clean(q.options[i]) }));
    const text = clean(q.text);
    const picture = q.figure || !text || opts.some((o) => !o.text) || ![text, ...opts.map((o) => o.text)].every(printable);
    const chose = a === "" ? `${first} left this blank.` : a === "M" ? `${first} shaded two answers.` : "";
    return {
      kind, n: q.n, text: printable(text) ? text : "", skill: q.skill ?? "", picture,
      options: opts.map((o) => ({
        letter: o.letter, text: o.text,
        state: keys.includes(o.letter) ? (a === o.letter ? "rightChosen" : "right") : a === o.letter ? "chosen" : "plain",
      })),
      why: cleanReason(q.reason), note: kind === "concept" && chose ? chose : null,
      right: keys.split("").join(" or "), chose: a.length === 1 ? a : "",
    };
  };

  // Page 3: one question per weak concept, weakest skill first, round robin, up to 6 (the renderer keeps what fits).
  const concepts: QCard[] = [];
  const usedDesc = new Set<string>();
  const queues = weakFirst.filter((k) => k.level !== "Advanced" || wrongFor(k.skill).length).map((k) => wrongFor(k.skill));
  for (let round = 0; concepts.length < 6 && queues.some((q) => q.length > round); round++) {
    for (const q of queues) {
      if (concepts.length >= 6) break;
      const x = q[round];
      if (!x) continue;
      const d = clean(x.description).toLowerCase();
      if (d && usedDesc.has(d)) continue;
      if (d) usedDesc.add(d);
      concepts.push(card(x, "concept"));
    }
  }
  const hardRight = marked.filter((q) => right(q) && !q.grace && pct(q) < HARD).sort((a, b) => pct(a) - pct(b) || a.n - b.n);
  const wellDone = hardRight.filter((q) => q.correct).map((q) => card(q, "welldone")).filter((c) => !c.picture).slice(0, 3);

  // Exam details.
  const attempted = nq - blanks;
  const exam = [{ label: "Marks", value: `${num(s.total)} of ${num(s.max)}` }, { label: "Questions attempted", value: `${attempted} of ${nq}` }];
  const group = `Class ${classNum} ${subject}`;
  const r = s.rankSchool;
  if (r && s.percentage >= 50) {
    if (s.groupSize >= 5 && r <= 10 && r <= s.groupSize / 2) exam.push({ label: "School rank", value: `${ordinal(r)} in ${group}` });
    else if (s.groupSize >= 3 && s.groupSize <= 4 && r === 1) exam.push({ label: "In the school", value: `${s.tiedTop ? "Joint highest" : "Highest"} marks for ${group}` });
  }
  const hardNs = hardRight.map((q) => q.n);
  const hardLine = hardNs.length === 0 ? null : hardNs.length === 1
    ? `Solved a question that most students found hard: Q${hardNs[0]}.`
    : `Solved ${hardNs.length} questions that most students found hard: ${qList(hardNs.slice(0, 8))}${hardNs.length > 8 ? " and more" : ""}.`;

  // Page 4 plan.
  const notTop = weakFirst.filter((k) => k.level !== "Advanced");
  const builds = (notTop.length ? notTop : weakFirst).slice(0, 2);
  const keepers = skills.filter((k) => STRONG.has(k.level) && !builds.includes(k));
  const tips = (k: SkillRow) => tipsFor(s.olympiadCode, k.skill);
  const strongest = skills[0];
  const keep = keepers.length
    ? { label: "Keep strong:", text: `${[capital(keepers[0].skill), ...keepers.slice(1).map((k) => k.skill.toLowerCase())].join(", ").replace(/, ([^,]*)$/, " and $1")}. ${withName(tips(keepers[0]).keep, first)}` }
    : strongest ? { label: "Keep going:", text: `${first} did best in ${strongest.skill.toLowerCase()}. ${withName(tips(strongest).keep, first)}` }
      : { label: "Keep going:", text: "Small, regular practice at home makes the biggest difference." };
  const redo = (k: SkillRow | undefined) => (k ? wrongFor(k.skill).slice(0, 2).map((q) => q.n) : []);
  const third = weakFirst.find((k) => !builds.includes(k));
  const weekRow = (w: number, k: SkillRow | undefined) => {
    const qs = redo(k);
    return k
      ? { week: `Week ${w}`, focus: tips(k).focus, daily: withName(tips(k).week, first), sunday: qs.length ? `Redo ${qList(qs)}` : "One harder practice set" }
      : { week: `Week ${w}`, focus: "Mixed revision", daily: "Redo the questions from weeks 1 and 2 without looking at the answers.", sunday: "Redo the Sunday questions" };
  };
  const weeks = [weekRow(1, builds[0]), weekRow(2, builds[1] ?? third), weekRow(3, builds[1] ? third : undefined),
    { week: "Week 4", focus: "Mixed, timed", daily: "10 mixed questions in 10 minutes.", sunday: "One timed set of 20 questions" }];
  const trackQs = [...new Set([...builds, third].flatMap((k) => redo(k)).concat(concepts.map((c) => c.n)))].slice(0, 4).sort((a, b) => a - b);
  const talk = [...new Set([...builds.map((k) => tips(k).talk), `Which ${subject} question was the most fun to solve?`])].slice(0, 3);
  const lowCh = [...chapterStats].sort((a, b) => (b.qs.length >= MIN_Q ? 1 : 0) - (a.qs.length >= MIN_Q ? 1 : 0) || a.share - b.share).slice(0, 2).map((x) => x.c);
  // Topics only, no book chapter numbers: the book is the recommendation (Goghul 12-09).
  const book = `**iPlus ${BOOK_SUBJECT[s.olympiadCode] ?? subject} Plus Olympiad Book** for Class ${classNum}`;
  const topics = lowCh.length === 2 ? `**${lowCh[0]}** and **${lowCh[1]}**` : lowCh.length === 1 ? `**${lowCh[0]}**` : "";
  const practise = topics
    ? `The ${book} has practice questions on ${topics} and every other topic in this paper. Ask the school for a copy.`
    : `The ${book} has practice questions on every topic in this paper. Ask the school for a copy.`;

  return {
    name, first, subject, classNum, schoolName: clean(s.schoolName), roll: s.roll,
    oneLine: withName(s.text.one_line, first), skills, habits,
    card1Title: praiseFull ? `What ${first} does best` : `What ${first} does well`, card1: withName(s.text.best, first), card2: withName(s.text.next, first),
    chapters, chaptersAlso, concepts, wellDone, exam, hardLine,
    plan: {
      intro: `A short plan built from ${possessive(first)} skill profile: ${builds.length > 1 ? "build two skills" : "build one skill"}${keepers.length ? " and keep the strong ones strong." : ", a little every day."}`,
      builds: builds.map((k) => ({ title: `Build: ${k.skill}`, now: `Now: ${k.level}`, card: withName(tips(k).card, first) })),
      keep, weeks, working: builds[0] ? withName(tips(builds[0]).working, first) : `${first} explains each answer with a reason.`,
      talk: talk.map((x) => withName(x, first)),
      track: trackQs.length
        ? { text: `After 4 weeks, ask ${first} to try ${qList(trackQs)} again from the question paper.`, count: trackQs.length }
        : { text: `After 4 weeks, ask ${first} to try a fresh set of 10 questions from the Plus Olympiad book.`, count: 0 },
      practise,
    },
  };
}
