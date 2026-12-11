// Rule checks on the AI's report text, and the classmate variety check. Ported from the tested reference
// (report-design-2026/ai/validate.py + variety.py); checks.test.ts compares it with the reference on 117 real reports.
import type { ReportText } from "./prompt.ts";

const CAPS: Record<string, number> = { one_line: 140, best: 260, next: 260, does_well: 230, next_step: 200 };
const PRONOUNS = /\b(he|she|his|her|hers|him|himself|herself)\b/i;
const BANNED = /\b(mistakes?|wrong|failed|fail|lost|weak(er|est|ness)?|poor)\b/i;
const NUMBERS = /\d+\s*(%|percent|out of|\/\s*\d)|\b\d+ of \d+\b/i;
const STRONG = new Set(["Secure", "Advanced"]);
/** A he/she/his/her that is about the child. One right after a named person ("Sarojini Naidu and her title",
 *  "why Ashoka changed his path") is about that person and is allowed. */
function childPronoun(t: string): string | null {
  const words = [...t.matchAll(/\S+/g)].map((w) => ({ w: w[0], at: w.index!, start: w.index === 0 || /[.!?:]\s*$/.test(t.slice(0, w.index)) }));
  for (const m of t.matchAll(new RegExp(PRONOUNS.source, "gi"))) {
    const before = words.filter((w) => w.at < m.index!).slice(-4);
    const named = before.some((w) => /^[A-Z][a-z]/.test(w.w) && !w.start && !w.w.includes("{NAME}"));
    if (!named) return m[0];
  }
  return null;
}
const qnums = (t: string) => [...t.matchAll(/Q(\d+)/g)].map((m) => Number(m[1]));
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

interface SkillFacts { level: string; states: Map<number, string>; nextAllowed: Set<number>; wellPicked: Set<number> | null }

export function parseInput(text: string): Map<string, SkillFacts> {
  const skills = new Map<string, SkillFacts>();
  let cur: SkillFacts | null = null;
  for (const line of text.split("\n")) {
    const m = line.match(/^Skill: (.+?) \| Level: (.+)$/);
    if (m) {
      cur = { level: m[2], states: new Map(), nextAllowed: new Set(), wellPicked: null };
      skills.set(m[1], cur);
      continue;
    }
    if (!cur) continue;
    const t = line.trim();
    if (t.startsWith("Right:")) qnums(line).forEach((q) => cur!.states.set(q, "right"));
    else if (t.startsWith("To work on:")) qnums(line).forEach((q) => cur!.states.set(q, "not right"));
    else if (t.startsWith("Use for next_step:")) qnums(line.split("|")[0]).forEach((q) => cur!.nextAllowed.add(q));
    else if (t.startsWith("Use for does_well:")) cur.wellPicked = new Set(qnums(line));
  }
  return skills;
}

const sorted = (xs: Iterable<number>) => [...xs].sort((a, b) => a - b);
const fmtList = (xs: Iterable<number>) => `[${sorted(xs).join(", ")}]`;

/** Problems in one student's text; empty means it passes. Messages match the reference checker. */
export function check(inputText: string, out: ReportText): string[] {
  const issues: string[] = [];
  const skills = parseInput(inputText);
  const texts: [string, string][] = [["one_line", out.one_line], ["best", out.best], ["next", out.next]];
  for (const s of out.skills) texts.push([`${s.skill}.does_well`, s.does_well], [`${s.skill}.next_step`, s.next_step]);
  for (const [field, t] of texts) {
    const cap = CAPS[field.split(".").pop()!];
    if (t.length > cap) issues.push(`${field}: ${t.length} chars > ${cap}`);
    const p = childPronoun(t); if (p) issues.push(`${field}: pronoun '${p}'`);
    const b = t.match(BANNED); if (b) issues.push(`${field}: banned word '${b[0]}'`);
    const n = t.match(NUMBERS); if (n) issues.push(`${field}: number/score '${n[0]}'`);
  }
  for (const s of out.skills) {
    const f = skills.get(s.skill);
    const states = f?.states ?? new Map<number, string>();
    const cited = qnums(s.does_well);
    for (const q of cited) if (states.get(q) !== "right") issues.push(`${s.skill}.does_well cites Q${q} (${states.get(q) ?? "not in skill"})`);
    if (f?.wellPicked) {
      const c = new Set(cited);
      const same = c.size === f.wellPicked.size && [...c].every((q) => f.wellPicked!.has(q));
      if (!same) issues.push(`${s.skill}.does_well cites ${fmtList(c)}, picked ${fmtList(f.wellPicked)}`);
    }
    for (const q of qnums(s.next_step)) {
      const st = states.get(q);
      if (st === undefined || st === "right") issues.push(`${s.skill}.next_step cites Q${q} (${st ?? "not in skill"})`);
      const allowed = f?.nextAllowed ?? new Set<number>();
      if (allowed.size && !allowed.has(q)) issues.push(`${s.skill}.next_step cites Q${q}, not one of the picked ${fmtList(allowed)}`);
    }
  }
  if (inputText.includes("Praise level: modest")) {
    // Praise fields only: a next step names quiz topics ("the maximum strength of the Lok Sabha"), not praise.
    for (const [field, t] of texts.filter(([f]) => !/(^next|\.next_step)$/.test(f))) {
      const m = t.match(/\b(excellent|outstanding|strong|strength|strongest|impressive)\b/i);
      if (m) issues.push(`${field}: '${m[0]}' with modest praise level`);
    }
  }
  for (const [field, t] of texts) {
    const m = t.match(/great job|keep it up|amazing|well done!|fantastic/i);
    if (m) issues.push(`${field}: generic praise '${m[0]}'`);
  }
  const op = inputText.match(/Open "best" with: "(.+?)" and "next" with: "(.+?)"/);
  if (op) {
    for (const [field, o] of [["best", op[1]], ["next", op[2]]] as const) {
      if (!out[field].startsWith(o)) issues.push(`${field}: does not start with '${o}'`);
    }
  }
  // "Most students found it hard" may only describe questions the input tagged that way.
  const hard = new Set([...inputText.matchAll(/Q(\d+) [^;\n]*?\(most found it hard\)/g)].map((m) => Number(m[1])));
  for (const [field, t] of texts) {
    for (const m of t.matchAll(/(most|many) students found (it |them )?(hard|difficult|tricky)/gi)) {
      const before = t.slice(0, m.index);
      const clause = before.slice(Math.max(before.lastIndexOf(". "), before.lastIndexOf("; ")) + 1);
      const qs = qnums(clause);
      if (!qs.length) continue;
      const near = /\bboth\b|questions/i.test(t.slice(Math.max(0, (m.index ?? 0) - 25), m.index)) ? qs : [qs[qs.length - 1]];
      const wrong = near.filter((q) => !hard.has(q));
      if (wrong.length) issues.push(`${field}: calls ${wrong.map((q) => `Q${q}`).join(", ")} hard, but it is not one of the questions most students found hard`);
    }
  }
  const allt = texts.map(([, t]) => t).join(" ").toLowerCase();
  for (const ph of ["good sign to build on", "a positive start", "a good sign", "a promising sign", "something to build on"]) {
    const c = allt.split(ph).length - 1;
    if (c > 1) issues.push(`phrase used ${c} times: '${ph}'`);
  }
  const judged = [...skills].filter(([, v]) => !v.level.startsWith("not judged")).map(([k]) => k);
  if (JSON.stringify(out.skills.map((s) => s.skill).sort()) !== JSON.stringify([...judged].sort())) issues.push("skills list differs from judged skills");
  const weak = [...skills].filter(([, v]) => !STRONG.has(v.level) && !v.level.startsWith("not judged"));
  for (const field of ["one_line", "best"] as const) {
    for (const [k, v] of weak) {
      if (new RegExp(`\\b${escapeRe(k)}\\b`, "i").test(out[field]) && /strong|strength|excellent|great at|very good/i.test(out[field])) {
        issues.push(`${field}: may call '${k}' (${v.level}) a strength`);
      }
    }
  }
  return issues;
}

const sentences = (o: ReportText) =>
  [o.one_line, o.best, o.next, ...o.skills.flatMap((s) => [s.does_well, s.next_step])].map((x) => x.trim().replace(/\s+/g, " ").toLowerCase());

/** Classmates (same base paper) sharing an identical sentence: returns the later student of each pair to rewrite. */
export function varietyRewrites(reports: { id: string; basePaper: string; rank: number; text: ReportText }[]): Set<string> {
  const out = new Set<string>();
  const groups = new Map<string, typeof reports>();
  for (const r of reports) {
    if (!groups.has(r.basePaper)) groups.set(r.basePaper, []);
    groups.get(r.basePaper)!.push(r);
  }
  for (const g of groups.values()) {
    const seen = new Map<string, string>();
    for (const r of [...g].sort((a, b) => a.rank - b.rank)) {
      if (out.has(r.id)) continue;
      const mine = sentences(r.text);
      if (mine.some((s) => seen.has(s))) { out.add(r.id); continue; }
      mine.forEach((s) => seen.set(s, r.id));
    }
  }
  return out;
}
