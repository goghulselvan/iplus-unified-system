// Loads one school's Skill Analysis Report inputs (answers, questions, AI sentences) and talks to results-report-text
// for preparing the AI text. Used by the School Results page.
import { supabase } from "@/integrations/supabase/client";
import type { ClassOlympiadRow } from "@/hooks/results/useResultsReads";
import { fetchSchoolRankRows, fileSafe } from "@/lib/results/pdfData";
import { olympiadsForClass } from "@/lib/results/paperRules";
import type { SarQuestion, SarStudent, SarText } from "@/lib/results/pdf/sar";
import { displayName, SUBJECT } from "@/lib/results/pdf/sar/model";

/** Calls results-report-text; fetch errors and `{error}` bodies both become plain-English Errors. */
async function callReport<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke("results-report-text", { body });
  if (error) {
    let msg: string | undefined;
    try { msg = (await (error as { context?: Response }).context?.json?.())?.error; } catch { /* ignore */ }
    throw new Error(msg || "We could not reach the report writer. Please try again.");
  }
  if (data?.error) throw new Error(String(data.error));
  return data as T;
}

export interface ReportStatus { papers: number; ready: number; needsReview: number; waiting: number; writing: boolean }
export const reportStatus = (projectId: string, schoolId: string) => callReport<ReportStatus>({ action: "status", projectId, schoolId });
export const prepareReports = (projectId: string, schoolId: string) =>
  callReport<{ total: number; message?: string }>({ action: "prepare", projectId, schoolId });
/** Starts the all-schools run on the server (same as the 10 pm sweep); returns straight away. */
export const prepareAllReports = (projectId: string) => callReport<{ started: boolean }>({ action: "prepare_all", projectId });
/** Asks for any finished AI job to be collected now (the 15-minute job does the same). */
export const collectReports = (projectId: string, schoolId: string) =>
  callReport<{ status: string }>({ action: "collect", projectId, schoolId });

/** Sonnet 5.5 through the Batch API: about ₹3,000 for 5,030 papers in the 2026 test, so about 60 paise a paper. */
export const RUPEES_PER_PAPER = 0.6;

interface ReportData {
  students: { enrollmentId: string; basePaper: string; classCode: string; olympiadCode: string; answers: string[]; text: SarText | null; needsReview: boolean }[];
  papers: Record<string, SarQuestion[]>;
  skills: { olympiad_code: string; skill: string; description: string }[];
}

export interface SchoolReports {
  students: SarStudent[];
  /** Students with no up-to-date report text yet (not printed). */
  missing: string[];
  /** Printed, but the text did not pass every check after the retries. */
  review: string[];
}

const subjectOrder = (o: string) => { const i = (olympiadsForClass("05") as string[]).indexOf(o); return i < 0 ? 99 : i; };

/** Every Class 3-8 student of the school with report text, in print order: class, subject, roll number. */
export async function loadSchoolReports(projectId: string, schoolId: string, schoolName: string, groups: ClassOlympiadRow[]): Promise<SchoolReports> {
  const combos = groups.filter((g) => Number(g.evaluated ?? 0) > 0 && parseInt(g.class_code, 10) >= 3 && parseInt(g.class_code, 10) <= 8);
  const [data, ranks] = await Promise.all([
    callReport<ReportData>({ action: "report_data", projectId, schoolId }),
    fetchSchoolRankRows(projectId, schoolId, combos),
  ]);
  const rankBy = new Map(ranks.map((r) => [r.enrollment_id, r]));
  const groupSize = new Map<string, number>(), tops = new Map<string, number>();
  for (const r of ranks) {
    const k = `${r.class_code}|${r.olympiad_code}`;
    groupSize.set(k, (groupSize.get(k) ?? 0) + 1);
    if (r.rank_school === 1) tops.set(k, (tops.get(k) ?? 0) + 1);
  }
  const students: SarStudent[] = [], missing: string[] = [], review: string[] = [];
  for (const s of data.students) {
    const r = rankBy.get(s.enrollmentId);
    if (!r) continue; // not ranked (should not happen for evaluated students)
    if (!s.text) { missing.push(r.student_name); continue; }
    if (s.needsReview) review.push(r.student_name);
    const k = `${s.classCode}|${s.olympiadCode}`;
    students.push({
      enrollmentId: s.enrollmentId, name: r.student_name, roll: r.registration_number ?? "", classCode: s.classCode, olympiadCode: s.olympiadCode,
      schoolName, answers: s.answers, total: Number(r.total ?? 0), max: Number(r.max_marks ?? 0), percentage: Number(r.percentage ?? 0),
      rankSchool: r.rank_school ?? null, groupSize: groupSize.get(k) ?? 0, tiedTop: (tops.get(k) ?? 0) > 1,
      text: s.text, questions: data.papers[s.basePaper] ?? [],
      skillInfo: data.skills.filter((x) => x.olympiad_code === s.olympiadCode).map((x) => ({ skill: x.skill, description: x.description })),
    });
  }
  students.sort((a, b) => a.classCode.localeCompare(b.classCode) || subjectOrder(a.olympiadCode) - subjectOrder(b.olympiadCode) || a.roll.localeCompare(b.roll));
  return { students, missing, review };
}

/** Zip path for one student: "Class 5/Science/Name - roll.pdf". */
export const sarZipPath = (s: SarStudent) =>
  `Class ${parseInt(s.classCode, 10)}/${fileSafe(SUBJECT[s.olympiadCode] ?? s.olympiadCode)}/${fileSafe(displayName(s.name))} - ${s.roll}.pdf`;
