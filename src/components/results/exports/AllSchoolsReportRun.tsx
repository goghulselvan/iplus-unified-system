import { useEffect, useRef, useState } from "react";
import { Sparkles } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { ProgressPanel } from "@/components/results/ProgressPanel";
import { supabase } from "@/integrations/supabase/client";
import { prepareAllReports, reportStatus, RUPEES_PER_PAPER } from "@/lib/results/sarData";
import { percentOf } from "@/lib/results/skillProgress";

interface Todo { schoolId: string; name: string; waiting: number }
const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en-IN")} ${n === 1 ? one : many}`;
const rupees = (n: number) => `₹${Math.max(1, Math.round(n)).toLocaleString("en-IN")}`;

/** Runs `fn` over `items`, `limit` at a time. */
async function pool<T, R>(items: T[], limit: number, fn: (t: T) => Promise<R>, onDone: () => void): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]);
      onDone();
    }
  }));
  return out;
}

/** Students & Attendance: prepare the Skill Analysis Report text for every school whose Class 3-8 results are complete,
 *  one school at a time. Each school's Print and Zip buttons unlock as soon as its reports are written. */
export function AllSchoolsReportRun({ projectId }: { projectId: string }) {
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<{ stage: string; percent: number; detail?: string } | null>(null);
  const [plan, setPlan] = useState<{ todo: Todo[]; writing: number; done: number } | null>(null);
  const cancel = useRef(false);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; cancel.current = true; }; }, []);

  const check = async () => {
    cancel.current = false;
    setBusy(true);
    try {
      setProgress({ stage: "Finding the schools with complete Class 3 to 8 results", percent: 2 });
      const { data, error } = await supabase.rpc("results_report_ready_schools" as never, { p_project: projectId } as never);
      if (error) throw new Error("We could not list the schools. Please try again.");
      const ids = ((data ?? []) as { school_id: string }[]).map((r) => r.school_id);
      if (ids.length === 0) { toast.message("No school has complete Class 3 to 8 results yet."); return; }
      const names = new Map<string, string>();
      for (let i = 0; i < ids.length; i += 200) {
        const { data: s } = await supabase.from("schools").select("id, school_name").in("id", ids.slice(i, i + 200));
        for (const r of s ?? []) names.set(r.id, r.school_name ?? "School");
      }
      let checked = 0;
      const statuses = await pool(ids, 6, async (id) => {
        if (cancel.current) return null;
        try { return { id, s: await reportStatus(projectId, id) }; } catch { return null; }
      }, () => {
        checked++;
        if (mounted.current) setProgress({ stage: `Checking each school: ${checked} of ${ids.length}`, percent: percentOf(checked, ids.length) });
      });
      if (cancel.current) { toast.message("Stopped. Nothing was sent."); return; }
      const ok = statuses.filter((x): x is NonNullable<typeof x> => !!x);
      const todo = ok.filter((x) => !x.s.writing && x.s.waiting > 0)
        .map((x) => ({ schoolId: x.id, name: names.get(x.id) ?? "School", waiting: x.s.waiting }))
        .sort((a, b) => a.name.localeCompare(b.name));
      const writing = ok.filter((x) => x.s.writing).length;
      const done = ok.filter((x) => !x.s.writing && x.s.waiting === 0).length;
      if (todo.length === 0) {
        toast.message(writing ? `Nothing new to send. ${plural(writing, "school is", "schools are")} still being written.` : "Every complete school already has its reports.");
        return;
      }
      setPlan({ todo, writing, done });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "That did not work. Please try again.");
    } finally {
      if (mounted.current) { setBusy(false); setProgress(null); }
    }
  };

  const run = async () => {
    setBusy(true);
    try {
      setProgress({ stage: "Starting the run on the server", percent: 50 });
      await prepareAllReports(projectId);
      toast.success("Started on the server. You can close this page. Schools are sent one by one; each school's Print and Zip buttons unlock when its reports are ready, usually within an hour.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "That did not work. Please try again.");
    } finally {
      if (mounted.current) { setBusy(false); setProgress(null); }
    }
  };

  const total = plan?.todo.reduce((n, t) => n + t.waiting, 0) ?? 0;
  return (
    <section aria-labelledby="sar-all-h" className="space-y-4 rounded-lg border bg-card p-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-1">
          <h3 id="sar-all-h" className="text-lg font-semibold">Skill Analysis Reports (Class 3 to 8)</h3>
          <p className="text-sm text-muted-foreground">
            Writes the report text for every school whose Class 3 to 8 results are complete, school by school on the server, so you can close this page. Names are never sent.
            Each school's Print and Zip buttons unlock as soon as its reports are ready. Every night at 10 pm the same runs by itself for anything left.
          </p>
        </div>
        <Button type="button" className="min-h-11" disabled={busy} onClick={() => void check()}>
          <Sparkles className="mr-2 h-4 w-4" aria-hidden="true" />Prepare reports for all schools
        </Button>
      </div>
      {busy && progress && <ProgressPanel stage={progress.stage} percent={progress.percent} detail={progress.detail} onCancel={() => { cancel.current = true; }} />}

      <AlertDialog open={!!plan} onOpenChange={(o) => !o && setPlan(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Prepare reports for {plural(plan?.todo.length ?? 0, "school")}?</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-2 text-base text-foreground">
                <p>{plural(total, "paper")} still need the report text. Estimated cost: about {rupees(total * RUPEES_PER_PAPER)}.</p>
                {plan && (plan.done > 0 || plan.writing > 0) && (
                  <p>Skipped: {plural(plan.done, "school")} already ready{plan.writing ? `, ${plural(plan.writing, "school")} being written now` : ""}.</p>
                )}
                <p>It runs on the server, school by school, so you can close this page. Schools with Class 3 to 8 results still pending are not included; open the school to prepare it on its own.</p>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="min-h-11">Cancel</AlertDialogCancel>
            <AlertDialogAction className="min-h-11" onClick={() => { setPlan(null); void run(); }}>Start on the server</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
