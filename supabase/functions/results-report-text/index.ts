// Writes the Skill Analysis Report sentences with Claude Sonnet 5.5 through the Message Batches API (half price).
// Actions: prepare (one school), collect (one school's open job), status (one school), report_data (one school, for the
// PDF generator), prepare_all (manager: start the all-schools run on the server), sweep (all complete schools;
// service role only, called by the night cron and the 15-minute collector). Names never leave our servers.
import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.55.0";
import { readAiError } from "../analyze-paper/aiError.ts";
import { batchPercent, parseResultLine, readLines } from "../results-feedback/prompt.ts";
import { buildInput, pyRound, type Question, type ReportInput } from "./inputs.ts";
import { ANTHROPIC_VERSION, buildBatchRequest, MAX_BATCH_REQUESTS, MODEL, PROMPT_VERSION, type ReportText, unpackCustomId } from "./prompt.ts";
import { check, varietyRewrites } from "./checks.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-sweep-token",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

class Fail extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

const API = "https://api.anthropic.com/v1";
const PAGE = 1000;
const MAX_ATTEMPT = 2; // retries of failed students before they are marked for review
const RETRY_RANK_SHIFT = 7; // a retry uses different openers and picks
const SWEEP_BUDGET_MS = 110_000;
const SWEEP_MAX_SCHOOLS = 20; // schools prepared per run before handing on (keeps each run inside the compute limit)
const SWEEP_MAX_COLLECTS = 15; // finished school jobs saved per run before handing on

// During one sweep, papers and "% of all takers right" are worked out once per base paper and reused for every school.
let sweepCache: { papers: Map<string, Question[]>; pct: Map<string, Map<number, number>> } | null = null;

// deno-lint-ignore no-explicit-any
type Db = any;

const apiHeaders = () => {
  const key = Deno.env.get("ANTHROPIC_API_KEY") ?? "";
  if (!key) throw new Fail(502, "The AI is not set up yet. Please contact the administrator.");
  return { "x-api-key": key, "anthropic-version": ANTHROPIC_VERSION, "content-type": "application/json" };
};

const adminClient = (): Db => {
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  if (!key) throw new Fail(502, "The server is not set up to save results yet. Please contact the administrator.");
  return createClient(Deno.env.get("SUPABASE_URL")!, key, { auth: { persistSession: false } });
};

const jwtPayload = (authHeader: string) => {
  try {
    const part = authHeader.replace(/^Bearer\s+/i, "").split(".")[1];
    return JSON.parse(atob(part.replace(/-/g, "+").replace(/_/g, "/")));
  } catch {
    return null;
  }
};

// ---- data -----------------------------------------------------------------

interface InputRow {
  enrollment_id: string; base_paper: string; class_code: string; olympiad_code: string;
  answers: string[]; class_rank: number; basis_hash: string;
}

async function paged<T>(make: (from: number, to: number) => Promise<{ data: T[] | null; error: unknown }>, what: string): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0;; from += PAGE) {
    const { data, error } = await make(from, from + PAGE - 1);
    if (error) throw new Fail(502, `We could not load ${what}. Please try again.`);
    out.push(...(data ?? []));
    if ((data ?? []).length < PAGE) break;
  }
  return out;
}

const loadRows = (db: Db, projectId: string, schoolId: string) =>
  paged<InputRow>((f, t) => db.rpc("results_report_inputs", { p_project: projectId, p_school: schoolId }).range(f, t), "the students");

async function loadPapers(db: Db, allBases: string[]): Promise<Map<string, Question[]>> {
  const cached = sweepCache?.papers;
  const bases = cached ? allBases.filter((b) => !cached.has(b)) : allBases;
  const out = await loadPapersNow(db, bases);
  if (!cached) return out;
  for (const [k, v] of out) cached.set(k, v);
  return new Map(allBases.filter((b) => cached.has(b)).map((b) => [b, cached.get(b)!]));
}

async function loadPapersNow(db: Db, bases: string[]): Promise<Map<string, Question[]>> {
  if (bases.length === 0) return new Map();
  const rows = await paged<Db>((f, t) => db.from("questions")
    .select("paper_id, question_number, correct_answer, also_correct, is_grace, report_skill, skill_description")
    .in("paper_id", bases).order("paper_id").order("question_number").range(f, t), "the questions");
  const out = new Map<string, Question[]>();
  for (const r of rows) {
    if (!out.has(r.paper_id)) out.set(r.paper_id, []);
    out.get(r.paper_id)!.push({
      n: r.question_number, correct: r.correct_answer, also: r.also_correct, grace: r.is_grace === true,
      skill: r.report_skill, description: r.skill_description,
    });
  }
  return out;
}

/** % of ALL takers of each base paper (every school, linked Slot 2 papers included) who got each question right. */
async function loadPct(db: Db, allPapers: Map<string, Question[]>): Promise<Map<string, Map<number, number>>> {
  const cached = sweepCache?.pct;
  const papers = cached ? new Map([...allPapers].filter(([b]) => !cached.has(b))) : allPapers;
  const out = await loadPctNow(db, papers);
  if (!cached) return out;
  for (const [k, v] of out) cached.set(k, v);
  return new Map([...allPapers.keys()].filter((b) => cached.has(b)).map((b) => [b, cached.get(b)!]));
}

async function loadPctNow(db: Db, papers: Map<string, Question[]>): Promise<Map<string, Map<number, number>>> {
  const bases = [...papers.keys()];
  if (bases.length === 0) return new Map();
  const { data: ps, error } = await db.from("question_papers").select("id, linked_from_paper_id")
    .or(`id.in.(${bases.join(",")}),linked_from_paper_id.in.(${bases.join(",")})`).is("deleted_at", null);
  if (error) throw new Fail(502, "We could not load the papers. Please try again.");
  const baseOf = new Map<string, string>((ps ?? []).map((p: Db) => [p.id, p.linked_from_paper_id ?? p.id]));
  const evs = await paged<Db>((f, t) => db.from("result_evaluations").select("id, paper_id, answers")
    .in("paper_id", [...baseOf.keys()]).eq("status", "evaluated").is("deleted_at", null).order("id").range(f, t), "the answers");
  const tally = new Map<string, { takers: number; right: Map<number, number> }>();
  for (const e of evs) {
    const base = baseOf.get(e.paper_id)!;
    const qs = papers.get(base) ?? [];
    if (!tally.has(base)) tally.set(base, { takers: 0, right: new Map() });
    const t = tally.get(base)!;
    t.takers++;
    for (const q of qs) {
      const a: string = (e.answers ?? [])[q.n - 1] ?? "";
      const ok = q.grace || (q.correct !== null && a.length === 1 && ((q.correct ?? "") + (q.also ?? "")).includes(a));
      if (ok) t.right.set(q.n, (t.right.get(q.n) ?? 0) + 1);
    }
  }
  const out = new Map<string, Map<number, number>>();
  for (const [base, t] of tally) {
    const m = new Map<number, number>();
    for (const q of papers.get(base) ?? []) m.set(q.n, pyRound((100 * (t.right.get(q.n) ?? 0)) / Math.max(1, t.takers)));
    out.set(base, m);
  }
  return out;
}

async function buildInputs(db: Db, rows: InputRow[], attempt: number): Promise<Map<string, ReportInput>> {
  const papers = await loadPapers(db, [...new Set(rows.map((r) => r.base_paper))]);
  const pct = await loadPct(db, papers);
  const out = new Map<string, ReportInput>();
  for (const r of rows) {
    out.set(r.enrollment_id, buildInput({
      enrollmentId: r.enrollment_id, classCode: r.class_code, olympiadCode: r.olympiad_code,
      answers: (r.answers ?? []).map((a) => a ?? ""), rank: r.class_rank + attempt * RETRY_RANK_SHIFT,
    }, papers.get(r.base_paper) ?? [], pct.get(r.base_paper) ?? new Map()));
  }
  return out;
}

async function currentHashes(db: Db, projectId: string, schoolId: string): Promise<Map<string, { hash: string; review: boolean }>> {
  const rows = await paged<Db>((f, t) => db.from("result_report_text").select("enrollment_id, basis_hash, needs_review")
    .eq("project_id", projectId).eq("school_id", schoolId).order("enrollment_id").range(f, t), "the report text");
  return new Map(rows.map((r: Db) => [r.enrollment_id, { hash: r.basis_hash, review: r.needs_review }]));
}

// ---- prepare --------------------------------------------------------------

const RUNNING_MSG = "Reports are already being written for this school. Please wait for that to finish.";

async function prepare(db: Db, projectId: string, schoolId: string, by: string | null, only: Set<string> | null = null, attempt = 0) {
  const rows = await loadRows(db, projectId, schoolId);
  const have = await currentHashes(db, projectId, schoolId);
  const todo = rows.filter((r) => only ? only.has(r.enrollment_id) : have.get(r.enrollment_id)?.hash !== r.basis_hash)
    .slice(0, MAX_BATCH_REQUESTS);
  if (todo.length === 0) return { total: 0, message: "Every student here already has an up-to-date report." };

  const { data: job, error: insErr } = await db.from("result_report_batches").insert({
    project_id: projectId, school_id: schoolId, attempt, status: "submitted", total: todo.length, created_by: by,
  }).select("id").single();
  if (insErr) {
    if (insErr.code === "23505") throw new Fail(409, RUNNING_MSG);
    throw new Fail(502, "We could not start writing the reports. Please try again.");
  }
  try {
    const inputs = await buildInputs(db, todo, attempt);
    const requests = todo.map((r) => buildBatchRequest(inputs.get(r.enrollment_id)!, r.basis_hash));
    const res = await fetch(`${API}/messages/batches`, { method: "POST", headers: apiHeaders(), body: JSON.stringify({ requests }) });
    if (!res.ok) throw new Fail(502, await readAiError(res));
    const anthropicId = (await res.json()).id;
    const { error } = await db.from("result_report_batches").update({ anthropic_batch_id: anthropicId }).eq("id", job.id);
    if (error) throw new Error("save");
  } catch (e) {
    const why = e instanceof Fail ? e.message : "The AI could not be reached. Please try again in a minute.";
    await db.from("result_report_batches").update({ status: "failed", error: why }).eq("id", job.id);
    throw e instanceof Fail ? e : new Fail(502, why);
  }
  console.log(JSON.stringify({ prepared: job.id, projectId, schoolId, students: todo.length, attempt, by }));
  return { batchId: job.id, total: todo.length, attempt };
}

// ---- collect --------------------------------------------------------------

async function openJob(db: Db, projectId: string, schoolId: string) {
  const { data, error } = await db.from("result_report_batches").select("*")
    .eq("project_id", projectId).eq("school_id", schoolId).eq("status", "submitted").maybeSingle();
  if (error) throw new Fail(502, "We could not check the report job. Please try again.");
  return data;
}

async function collect(db: Db, job: Db) {
  const res0 = await fetch(`${API}/messages/batches/${encodeURIComponent(job.anthropic_batch_id)}`, { headers: apiHeaders() });
  if (!res0.ok) throw new Fail(502, "We could not check on the AI job. Please try again in a minute.");
  const b = await res0.json();
  const rc = b?.request_counts ?? {};
  if (b.processing_status !== "ended") {
    const percent = batchPercent(job.total, Number(rc.processing ?? 0));
    await db.from("result_report_batches").update({ succeeded: Number(rc.succeeded ?? 0) }).eq("id", job.id);
    return { status: "writing", percent };
  }
  const res = await fetch(b.results_url, { headers: apiHeaders() });
  if (!res.ok || !res.body) throw new Fail(502, "We could not download the AI results. Please try again in a minute.");

  const rows = await loadRows(db, job.project_id, job.school_id);
  const rowById = new Map(rows.map((r) => [r.enrollment_id, r]));
  const inputs = await buildInputs(db, rows, job.attempt);
  const retry = new Set<string>();
  const failedText = new Map<string, { text: ReportText; issues: string[]; hash: string }>();
  const saved: Db[] = [];
  for await (const line of readLines(res.body)) {
    const r = parseResultLine(line);
    if (!r || r.kind === "invalid") continue;
    const ids = unpackCustomId(r.customId);
    if (!ids || !rowById.has(ids.enrollmentId)) continue;
    if (r.kind === "failed") { retry.add(ids.enrollmentId); continue; }
    let text: ReportText;
    try { text = JSON.parse(r.text); } catch { retry.add(ids.enrollmentId); continue; }
    const issues = check(inputs.get(ids.enrollmentId)!.text, text);
    if (issues.length) { retry.add(ids.enrollmentId); failedText.set(ids.enrollmentId, { text, issues, hash: ids.basisHash }); continue; }
    saved.push({ enrollment_id: ids.enrollmentId, project_id: job.project_id, school_id: job.school_id, text, model: r.model ?? MODEL,
      prompt_version: PROMPT_VERSION, basis_hash: ids.basisHash, batch_id: job.id, checks: [], needs_review: false });
  }
  for (let i = 0; i < saved.length; i += 200) {
    const { error } = await db.from("result_report_text").upsert(saved.slice(i, i + 200), { onConflict: "enrollment_id" });
    if (error) throw new Fail(502, "We could not save the reports. Please try again.");
  }

  // Classmates with an identical sentence: the later one is written again (only while retries are left).
  if (job.attempt < MAX_ATTEMPT) {
    const all = await paged<Db>((f, t) => db.from("result_report_text").select("enrollment_id, text")
      .eq("project_id", job.project_id).eq("school_id", job.school_id).order("enrollment_id").range(f, t), "the report text");
    const dup = varietyRewrites(all.filter((x: Db) => rowById.has(x.enrollment_id)).map((x: Db) => ({
      id: x.enrollment_id, basePaper: rowById.get(x.enrollment_id)!.base_paper, rank: rowById.get(x.enrollment_id)!.class_rank, text: x.text,
    })));
    const fresh = new Set(saved.map((s) => s.enrollment_id));
    for (const id of dup) if (fresh.has(id)) retry.add(id);
  }

  await db.from("result_report_batches").update({
    status: "collected", collected_at: new Date().toISOString(),
    succeeded: saved.length, errored: retry.size,
  }).eq("id", job.id);

  if (retry.size && job.attempt < MAX_ATTEMPT) {
    const next = await prepare(db, job.project_id, job.school_id, job.created_by, retry, job.attempt + 1);
    return { status: "writing", saved: saved.length, retrying: next.total };
  }
  // Out of retries: keep the best text we have, marked for review.
  const review = [...failedText].map(([id, f]) => ({
    enrollment_id: id, project_id: job.project_id, school_id: job.school_id, text: f.text, model: MODEL,
    prompt_version: PROMPT_VERSION, basis_hash: f.hash, batch_id: job.id, checks: f.issues, needs_review: true,
  }));
  if (review.length) await db.from("result_report_text").upsert(review, { onConflict: "enrollment_id" });
  return { status: "ready", saved: saved.length, needsReview: review.length, missing: retry.size - review.length };
}

// ---- status ---------------------------------------------------------------

async function status(db: Db, projectId: string, schoolId: string) {
  const rows = await loadRows(db, projectId, schoolId);
  const have = await currentHashes(db, projectId, schoolId);
  let ready = 0, review = 0;
  for (const r of rows) {
    const h = have.get(r.enrollment_id);
    if (h && h.hash === r.basis_hash) { ready++; if (h.review) review++; }
  }
  const job = await openJob(db, projectId, schoolId);
  return { papers: rows.length, ready, needsReview: review, waiting: rows.length - ready, writing: !!job, jobId: job?.id ?? null };
}

// ---- report data (for the PDF generator) ------------------------------------

/** Everything the browser needs to draw one school's reports: answers, question details, the share of all takers who
 *  got each question right (same numbers the AI was given), the saved sentences and the skill descriptions. */
async function reportData(db: Db, projectId: string, schoolId: string) {
  const rows = await loadRows(db, projectId, schoolId);
  const bases = [...new Set(rows.map((r) => r.base_paper))];
  if (bases.length === 0) return { students: [], papers: {}, skills: [] };
  const papers = await loadPapers(db, bases);
  const pct = await loadPct(db, papers);
  const qs = await paged<Db>((f, t) => db.from("questions")
    .select("paper_id, question_number, question_text, has_figure, option_a, option_b, option_c, option_d, correct_answer, also_correct, is_grace, report_skill, skill_description, skill_category, ai_reason")
    .in("paper_id", bases).order("paper_id").order("question_number").range(f, t), "the questions");
  const texts = await paged<Db>((f, t) => db.from("result_report_text").select("enrollment_id, text, basis_hash, needs_review")
    .eq("project_id", projectId).eq("school_id", schoolId).order("enrollment_id").range(f, t), "the report text");
  const textById = new Map(texts.map((x: Db) => [x.enrollment_id, x]));
  const { data: skills, error } = await db.from("result_report_skills").select("olympiad_code, skill, description, sort_order").order("sort_order");
  if (error) throw new Fail(502, "We could not load the skills. Please try again.");
  const outPapers: Record<string, unknown[]> = {};
  for (const q of qs) {
    (outPapers[q.paper_id] ??= []).push({
      n: q.question_number, text: q.question_text, figure: q.has_figure === true,
      options: [q.option_a, q.option_b, q.option_c, q.option_d], correct: q.correct_answer, also: q.also_correct,
      grace: q.is_grace === true, skill: q.report_skill, description: q.skill_description, chapter: q.skill_category,
      reason: q.ai_reason, pct: pct.get(q.paper_id)?.get(q.question_number) ?? null,
    });
  }
  return {
    students: rows.map((r) => {
      const t = textById.get(r.enrollment_id);
      const current = !!t && t.basis_hash === r.basis_hash;
      return {
        enrollmentId: r.enrollment_id, basePaper: r.base_paper, classCode: r.class_code, olympiadCode: r.olympiad_code,
        answers: (r.answers ?? []).map((a) => a ?? ""), text: current ? t.text : null, needsReview: current && t.needs_review === true,
      };
    }),
    papers: outPapers,
    skills: skills ?? [],
  };
}

// ---- sweep ----------------------------------------------------------------

/** One sweep fits in about 2 minutes. When time runs out with work left (and this run got something done), it starts
 *  the next sweep through the database (results_report_call), so a run over every school finishes on the server by itself. */
async function sweep(db: Db, projectId: string, mode: "full" | "collect") {
  const started = Date.now();
  const done: Db[] = [];
  let outOfTime = false, progress = 0, prepared = 0, saved = 0;
  const full = () => Date.now() - started > SWEEP_BUDGET_MS;
  sweepCache = { papers: new Map(), pct: new Map() };
  try {
    const { data: open } = await db.from("result_report_batches").select("*").eq("project_id", projectId).eq("status", "submitted");
    for (const job of open ?? []) {
      if (full() || saved >= SWEEP_MAX_COLLECTS) { outOfTime = true; break; }
      try {
        const r = await collect(db, job);
        if (r.status !== "writing" || "saved" in r) { progress++; saved++; }
        done.push({ school: job.school_id, ...r });
      } catch (e) { done.push({ school: job.school_id, error: String(e) }); }
    }
    if (mode === "full" && !outOfTime) {
      const { data: ready, error } = await db.rpc("results_report_ready_schools", { p_project: projectId });
      if (error) throw new Fail(502, "We could not list the schools.");
      const busy = new Set((open ?? []).map((j: Db) => j.school_id));
      for (const s of ready ?? []) {
        if (busy.has(s.school_id)) continue;
        if (full() || prepared >= SWEEP_MAX_SCHOOLS) { outOfTime = true; break; }
        try {
          const r = await prepare(db, projectId, s.school_id, null);
          if (r.total) { done.push({ school: s.school_id, prepared: r.total }); progress++; prepared++; }
        } catch (e) { done.push({ school: s.school_id, error: String(e) }); }
      }
    }
  } finally {
    sweepCache = null;
  }
  const chained = outOfTime && progress > 0;
  if (chained) {
    const { error } = await db.rpc("results_report_call", { p_action: mode === "full" ? "sweep" : "collect_all" });
    if (error) console.error(JSON.stringify({ sweepChainFailed: error.message }));
  }
  console.log(JSON.stringify({ sweep: mode, projectId, results: done.length, chained }));
  return { mode, results: done, chained };
}

// ---- http -----------------------------------------------------------------

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  try {
    const authHeader = req.headers.get("Authorization") ?? "";
    const body = await req.json().catch(() => ({}));
    const { action, projectId, schoolId } = body as { action?: string; projectId?: string; schoolId?: string };
    if (typeof projectId !== "string" || !projectId) throw new Fail(422, "Please choose a project.");

    // The night cron (and test calls made from inside the database) send a token the database keeps in Vault;
    // a service-role JWT also counts. Everyone else must be a signed-in manager.
    const admin = adminClient();
    const token = req.headers.get("x-sweep-token") ?? "";
    const { data: tokenOk } = token ? await admin.rpc("results_report_sweep_token_ok", { p_token: token }) : { data: false };
    const system = tokenOk === true || jwtPayload(authHeader)?.role === "service_role";

    if (action === "sweep" || action === "collect_all") {
      if (!system) throw new Fail(403, "Only the scheduled job can run the sweep.");
      return json(await sweep(admin, projectId, action === "sweep" ? "full" : "collect"));
    }
    if (!system) {
      const user = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: authHeader } } });
      const { data: allowed, error: roleError } = await user.rpc("is_manager_or_superadmin");
      if (roleError || allowed !== true) throw new Fail(403, "Only managers can prepare reports.");
    }
    if (action === "prepare_all") {
      // Starts the same run as the 10 pm sweep, on the server; the caller can close the page.
      const { error } = await admin.rpc("results_report_call", { p_action: "sweep" });
      if (error) throw new Fail(502, "We could not start the run. Please try again.");
      console.log(JSON.stringify({ prepareAll: projectId, by: jwtPayload(authHeader)?.sub ?? null }));
      return json({ started: true });
    }
    if (typeof schoolId !== "string" || !schoolId) throw new Fail(422, "Please choose a school.");
    const db = admin;
    const by = system ? null : jwtPayload(authHeader)?.sub ?? null;

    if (action === "prepare") return json(await prepare(db, projectId, schoolId, by));
    if (action === "status") return json(await status(db, projectId, schoolId));
    if (action === "report_data") return json(await reportData(db, projectId, schoolId));
    if (action === "collect") {
      const job = await openJob(db, projectId, schoolId);
      if (!job) return json({ status: "idle" });
      return json(await collect(db, job));
    }
    throw new Fail(422, "Unknown action.");
  } catch (e) {
    if (e instanceof Fail) return json({ error: e.message }, e.status);
    console.error(e);
    return json({ error: "Something went wrong while preparing the reports. Please try again." }, 500);
  }
});
