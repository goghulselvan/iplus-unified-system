import { useState } from "react";
import { RotateCcw } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { ProgressPanel } from "@/components/results/ProgressPanel";
import { submitFeedback, writeSchoolAnalysis } from "@/hooks/results/useSkills";
import { percentOf } from "@/lib/results/skillProgress";

const WORD = "REWRITE";

/**
 * Superadmin only: rewrite the AI analysis for everyone, including what is already up to date.
 * Student feedback goes as one background job; school analyses are written one school at a time
 * while this page stays open. Locked while anything is running.
 */
export function RerunAllButton({ projectId, students, schools, busy }: {
  projectId: string; students: number; schools: { school_id: string; school_name: string | null }[]; busy: boolean;
}) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [doStudents, setDoStudents] = useState(true);
  const [doSchools, setDoSchools] = useState(true);
  const [typed, setTyped] = useState("");
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [failed, setFailed] = useState<string[]>([]);

  const start = async () => {
    setOpen(false); setTyped(""); setRunning(true); setFailed([]);
    try {
      if (doStudents) {
        try {
          const r = await submitFeedback(projectId, null, undefined, true);
          toast.success(`Claude has started rewriting feedback for ${r.total.toLocaleString("en-IN")} students.`);
          if (r.warning) toast.warning(r.warning);
        } catch (e) {
          toast.error((e as Error).message);
        }
        await qc.invalidateQueries({ queryKey: ["results", "ai-batches", projectId] });
      }
      if (doSchools) {
        const bad: string[] = [];
        setProgress({ done: 0, total: schools.length });
        for (const [i, s] of schools.entries()) {
          try { await writeSchoolAnalysis(projectId, s.school_id); } catch { bad.push(s.school_name ?? "Unnamed school"); }
          setProgress({ done: i + 1, total: schools.length });
        }
        setFailed(bad);
        toast.success(`School analyses rewritten: ${schools.length - bad.length} of ${schools.length}.`);
      }
    } finally {
      setRunning(false); setProgress(null);
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["results", "feedback-needs", projectId] }),
        qc.invalidateQueries({ queryKey: ["results", "school-analysis", projectId] }),
        qc.invalidateQueries({ queryKey: ["results", "ai-status-by-school", projectId] }),
      ]);
    }
  };

  const nothing = !doStudents && !doSchools;
  return (
    <>
      <Button type="button" variant="outline" className="min-h-11" disabled={busy || running} onClick={() => setOpen(true)}>
        <RotateCcw className="mr-2 h-4 w-4" aria-hidden="true" />Rerun analysis
      </Button>
      {progress && (
        <div className="basis-full">
          <ProgressPanel stage={`Rewriting school analyses: ${Math.min(progress.done + 1, progress.total)} of ${progress.total}. Keep this page open.`} percent={percentOf(progress.done, progress.total)} />
        </div>
      )}
      {failed.length > 0 && (
        <p className="basis-full text-base text-red-800">Could not rewrite the analysis for: {failed.join(", ")}. Use Run AI analysis on those school pages.</p>
      )}
      <AlertDialog open={open} onOpenChange={(o) => { setOpen(o); if (!o) setTyped(""); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Rerun the AI analysis for everyone?</AlertDialogTitle>
            <AlertDialogDescription className="text-base">
              This rewrites everything you tick below, including analysis that is already up to date, and uses AI credits.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="space-y-3 text-base">
            <label className="flex items-center gap-3">
              <Checkbox checked={doStudents} onCheckedChange={(v) => setDoStudents(v === true)} />
              Student feedback for {students.toLocaleString("en-IN")} students (runs in the background)
            </label>
            <label className="flex items-center gap-3">
              <Checkbox checked={doSchools} onCheckedChange={(v) => setDoSchools(v === true)} />
              School analysis for {schools.length.toLocaleString("en-IN")} schools (about half a minute each; keep this page open)
            </label>
            <div className="space-y-1">
              <Label htmlFor="rerun-word" className="text-sm">Type {WORD} to confirm</Label>
              <Input id="rerun-word" className="min-h-11" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" />
            </div>
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel className="min-h-11">Cancel</AlertDialogCancel>
            <Button type="button" className="min-h-11" disabled={typed.trim() !== WORD || nothing} onClick={() => void start()}>Rerun analysis</Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
