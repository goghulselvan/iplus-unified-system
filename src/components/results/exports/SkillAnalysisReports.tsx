import { useCallback, useEffect, useRef, useState } from "react";
import { Archive, Printer, RefreshCw, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Label } from "@/components/ui/label";
import { ProgressPanel } from "@/components/results/ProgressPanel";
import type { ClassOlympiadRow, SchoolSummaryRow } from "@/hooks/results/useResultsReads";
import logoUrl from "@/assets/iplus-logo-bw-tagline.png";
import { loadSarResources, makeSarPrint, makeSarSingle, SarCancelled, type SarResources } from "@/lib/results/pdf/sar";
import {
  collectReports, loadSchoolReports, prepareReports, reportStatus, RUPEES_PER_PAPER, sarZipPath,
  type ReportStatus, type SchoolReports,
} from "@/lib/results/sarData";
import { streamZipParts, zipPartName } from "@/lib/results/zipParts";
import { downloadBlob } from "@/lib/results/downloadBlob";
import { fileSafe } from "@/lib/results/pdfData";
import { percentOf } from "@/lib/results/skillProgress";

let resources: Promise<SarResources> | null = null;
const getResources = () => {
  resources ??= loadSarResources(logoUrl).catch((e) => { resources = null; throw e; });
  return resources;
};
const yieldToUi = () => new Promise<void>((r) => setTimeout(r, 0));
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const rupees = (n: number) => `₹${Math.max(1, Math.round(n)).toLocaleString("en-IN")}`;

/** Skill Analysis Reports (Class 3-8) for one school: prepare the AI text, then print or zip the 4-page reports. */
export function SkillAnalysisReports({ projectId, school, groups }: { projectId: string; school: SchoolSummaryRow; groups: ClassOlympiadRow[] }) {
  const [status, setStatus] = useState<ReportStatus | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<{ stage: string; percent: number; detail?: string } | null>(null);
  const [confirmPrepare, setConfirmPrepare] = useState(false);
  const [askFormat, setAskFormat] = useState(false);
  const [format, setFormat] = useState<"a4" | "a3">("a3");
  const [notes, setNotes] = useState<string[]>([]);
  const cancel = useRef(false);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; cancel.current = true; }; }, []);

  const schoolName = school.school_name ?? "School";
  const hasPapers = groups.some((g) => Number(g.evaluated ?? 0) > 0 && parseInt(g.class_code, 10) >= 3 && parseInt(g.class_code, 10) <= 8);

  const refresh = useCallback(async (collect = false) => {
    try {
      if (collect) await collectReports(projectId, school.school_id).catch(() => undefined);
      const s = await reportStatus(projectId, school.school_id);
      if (mounted.current) { setStatus(s); setStatusError(null); }
    } catch (e) {
      if (mounted.current) setStatusError(e instanceof Error ? e.message : "We could not check the reports.");
    }
  }, [projectId, school.school_id]);

  useEffect(() => { if (hasPapers) void refresh(); }, [hasPapers, refresh]);
  // While the AI is writing, check every minute.
  useEffect(() => {
    if (!status?.writing) return;
    const t = setInterval(() => void refresh(true), 60_000);
    return () => clearInterval(t);
  }, [status?.writing, refresh]);

  const run = async (job: () => Promise<void>) => {
    cancel.current = false;
    setBusy(true);
    setNotes([]);
    try {
      await job();
    } catch (e) {
      if (e instanceof SarCancelled) toast.message("Stopped. Nothing was downloaded.");
      else toast.error(e instanceof Error ? e.message : "That did not work. Please try again.");
    } finally {
      if (mounted.current) { setBusy(false); setProgress(null); }
    }
  };

  const prepare = () => run(async () => {
    setProgress({ stage: "Sending the papers to the report writer", percent: 30 });
    const r = await prepareReports(projectId, school.school_id);
    if (r.total === 0) toast.message(r.message ?? "Every paper here already has its report text.");
    else toast.success(`${plural(r.total, "paper")} sent. The reports are usually written within an hour; you can leave this page.`);
    await refresh();
  });

  const load = async (): Promise<{ data: SchoolReports; res: SarResources }> => {
    setProgress({ stage: "Loading this school's answers and report text", percent: 3 });
    const [data, res] = await Promise.all([loadSchoolReports(projectId, school.school_id, schoolName, groups), getResources()]);
    if (data.students.length === 0) throw new Error("No reports are ready for this school yet. Use Prepare reports first.");
    const n: string[] = [];
    if (data.missing.length) n.push(`${plural(data.missing.length, "paper")} left out because the report text is not ready yet: ${list(data.missing)}.`);
    if (data.review.length) n.push(`${plural(data.review.length, "report")} printed with text that did not pass every check, so please read ${data.review.length === 1 ? "it" : "them"} before giving out: ${list(data.review)}.`);
    setNotes(n);
    return { data, res };
  };

  const print = () => run(async () => {
    const { data, res } = await load();
    const total = data.students.length;
    const { blob, squeezed } = await makeSarPrint(data.students, res, format, {
      cancelled: () => cancel.current,
      onStudent: async (done) => {
        setProgress({ stage: `Making the reports: ${done} of ${total}`, percent: percentOf(done, total) * 0.95 });
        await yieldToUi();
      },
    });
    if (cancel.current) throw new SarCancelled();
    downloadBlob(`${fileSafe(schoolName)} - Skill Analysis Reports - ${format === "a3" ? "A3 booklet" : "A4"}.pdf`, blob);
    if (squeezed.length) console.info("Reports with tighter spacing to fit the page:", squeezed);
    toast.success(format === "a3"
      ? `Done: ${plural(total, "report")}, one A3 sheet each. Print on A3, both sides, "flip on long edge", then fold.`
      : `Done: ${plural(total, "report")}, 4 A4 pages each.`);
  });

  const zip = () => run(async () => {
    const { data, res } = await load();
    const total = data.students.length;
    let done = 0, parts = 0;
    await streamZipParts(data.students.map((s) => ({
      name: sarZipPath(s),
      make: async () => {
        if (cancel.current) throw new SarCancelled();
        await yieldToUi();
        const b = makeSarSingle(s, res).blob;
        done++;
        setProgress({ stage: `Making the reports: ${done} of ${total}`, percent: percentOf(done, total) });
        return b;
      },
    })), {
      count: total,
      partName: zipPartName(schoolName, "Skill Analysis Reports"),
      onPart: (p) => { parts++; downloadBlob(p.name, p.blob); },
    });
    toast.success(`Done. ${plural(parts, "zip file")} downloaded, with a folder for each class and subject.`);
  });

  if (!hasPapers) return null;
  const ready = status?.ready ?? 0;
  const waiting = status?.waiting ?? 0;

  return (
    <section aria-labelledby="sar-h" className="space-y-3 rounded-lg border p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h4 id="sar-h" className="text-lg font-semibold">Skill Analysis Reports (Class 3 to 8)</h4>
        <Button type="button" variant="ghost" size="sm" className="min-h-11" disabled={busy} onClick={() => void refresh(true)}>
          <RefreshCw className="mr-2 h-4 w-4" aria-hidden="true" />Check again
        </Button>
      </div>
      <p className="text-base" role="status">
        {statusError ? statusError
          : !status ? "Checking the reports…"
            : status.writing ? `The AI is writing ${plural(waiting, "report")} now. Ready: ${ready} of ${status.papers}. This page checks every minute.`
              : waiting === 0 ? `All ${plural(status.papers, "report")} are ready to print.`
                : `${ready} of ${status.papers} reports are ready. ${plural(waiting, "paper")} still ${waiting === 1 ? "needs" : "need"} the report text.`}
        {status && status.needsReview > 0 && ` ${plural(status.needsReview, "report")} did not pass every check; read ${status.needsReview === 1 ? "it" : "them"} before giving out.`}
      </p>
      <div className="flex flex-wrap gap-3">
        <Button type="button" variant="outline" className="min-h-11" disabled={busy || !status || status.writing || waiting === 0} onClick={() => setConfirmPrepare(true)}>
          <Sparkles className="mr-2 h-4 w-4" aria-hidden="true" />Prepare reports
        </Button>
        <Button type="button" variant="outline" className="min-h-11" disabled={busy || ready === 0} onClick={() => setAskFormat(true)}>
          <Printer className="mr-2 h-4 w-4" aria-hidden="true" />Print reports
        </Button>
        <Button type="button" variant="outline" className="min-h-11" disabled={busy || ready === 0} onClick={() => void zip()}>
          <Archive className="mr-2 h-4 w-4" aria-hidden="true" />Skill-report zip
        </Button>
      </div>
      {busy && progress && <ProgressPanel stage={progress.stage} percent={progress.percent} detail={progress.detail} onCancel={() => { cancel.current = true; }} />}
      {!busy && notes.map((n, i) => <p key={i} className="text-base">{n}</p>)}

      <AlertDialog open={confirmPrepare} onOpenChange={setConfirmPrepare}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Prepare the report text?</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-2 text-base text-foreground">
                <p>The AI will write the personal sentences for {plural(waiting, "paper")} at this school. Papers that already have up-to-date text are not written again.</p>
                <p>Estimated cost: about {rupees(waiting * RUPEES_PER_PAPER)}. It usually takes under an hour; you can leave this page.</p>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="min-h-11">Cancel</AlertDialogCancel>
            <AlertDialogAction className="min-h-11" onClick={() => { setConfirmPrepare(false); void prepare(); }}>Prepare reports</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={askFormat} onOpenChange={setAskFormat}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>How do you want to print?</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-3 text-base text-foreground">
                <p>One PDF with every ready report, in order of class, subject and roll number. Greyscale, so the printer uses black toner only.</p>
                <RadioGroup value={format} onValueChange={(v) => setFormat(v as "a4" | "a3")} className="space-y-2">
                  <div className="flex items-start gap-3">
                    <RadioGroupItem value="a3" id="sar-a3" className="mt-1" />
                    <Label htmlFor="sar-a3" className="text-base font-normal">
                      <span className="font-semibold">A3 booklet</span>: one A3 sheet per report. Print both sides with "flip on long edge", then fold in half.
                    </Label>
                  </div>
                  <div className="flex items-start gap-3">
                    <RadioGroupItem value="a4" id="sar-a4" className="mt-1" />
                    <Label htmlFor="sar-a4" className="text-base font-normal"><span className="font-semibold">A4</span>: four A4 pages per report.</Label>
                  </div>
                </RadioGroup>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="min-h-11">Cancel</AlertDialogCancel>
            <AlertDialogAction className="min-h-11" onClick={() => { setAskFormat(false); void print(); }}>Make the PDF</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}

const list = (names: string[]) => (names.length > 10 ? `${names.slice(0, 10).join(", ")} and ${names.length - 10} more` : names.join(", "));
