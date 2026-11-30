import { useEffect, useRef, useState } from "react";
import { CheckCircle2, Sparkles } from "lucide-react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  collectBatch, submitFeedback, useAiBatches, useFeedbackNeeds, useSchoolAnalysis, writeSchoolAnalysis,
} from "@/hooks/results/useSkills";

/**
 * "Run AI analysis" for one school: writes feedback for its students who don't have up-to-date feedback,
 * and the school analysis if it is missing or outdated. Once everything is done it shows a tick, and
 * running again (which rewrites the school analysis and uses AI credits) needs a confirmation.
 */
export function SchoolAiRun({ projectId, schoolId, evaluated }: { projectId: string; schoolId: string; evaluated: number }) {
  const qc = useQueryClient();
  const { data: batches } = useAiBatches(projectId);
  const { data: needs, isLoading: loadingNeeds } = useFeedbackNeeds(projectId, schoolId);
  const { data: analysis, isLoading: loadingAnalysis } = useSchoolAnalysis(projectId, schoolId);
  const [confirm, setConfirm] = useState(false);
  const inFlight = useRef(new Set<string>());

  const refresh = () => Promise.all([
    qc.invalidateQueries({ queryKey: ["results", "ai-batches", projectId] }),
    qc.invalidateQueries({ queryKey: ["results", "feedback-needs", projectId] }),
    qc.invalidateQueries({ queryKey: ["results", "school-analysis", projectId, schoolId] }),
    qc.invalidateQueries({ queryKey: ["results", "ai-status-by-school", projectId] }),
  ]);

  // Save this school's finished feedback jobs, so they don't wait for someone to open Skill Analysis.
  const ended = (batches ?? []).filter((b) => b.status === "ended" && b.school_id === schoolId);
  const endedKey = ended.map((b) => b.id).join(",");
  useEffect(() => {
    ended.filter((b) => !inFlight.current.has(b.id)).forEach((b) => {
      inFlight.current.add(b.id);
      collectBatch(b.id)
        .catch((e: Error) => { inFlight.current.delete(b.id); toast.error(e.message); })
        .then(() => { void refresh(); });
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [endedKey]);

  const run = useMutation({
    mutationFn: async (again: boolean) => {
      let students = 0;
      if ((needs?.needing ?? 0) > 0) students = (await submitFeedback(projectId, schoolId)).total;
      const wrote = again || !analysis || analysis.outdated;
      if (wrote) await writeSchoolAnalysis(projectId, schoolId);
      return { students, wrote };
    },
    onSuccess: async ({ students, wrote }) => {
      const parts = [
        wrote ? "The school analysis is ready." : null,
        students > 0 ? `Claude has started writing feedback for ${students.toLocaleString("en-IN")} students. You can leave this page and come back.` : null,
      ].filter(Boolean);
      toast.success(parts.join(" ") || "Everything for this school is already up to date.");
      await refresh();
    },
    onError: async (e: Error) => { toast.error(e.message); await refresh(); },
  });

  const writing = (batches ?? []).some((b) => (b.status === "submitted" || b.status === "ended") && (b.school_id === schoolId || b.school_id === null));
  const loading = loadingNeeds || loadingAnalysis;
  const done = !!needs && needs.needing === 0 && !!analysis && !analysis.outdated;

  if (evaluated === 0) {
    return (
      <Button type="button" className="min-h-11" disabled title="Available once this school has evaluated students">
        <Sparkles className="mr-2 h-4 w-4" aria-hidden="true" />Run AI analysis
      </Button>
    );
  }
  if (run.isPending || writing) {
    return (
      <Button type="button" className="min-h-11" disabled>
        <Sparkles className="mr-2 h-4 w-4" aria-hidden="true" />
        {run.isPending ? "Claude is writing… about half a minute" : "Student feedback is being written"}
      </Button>
    );
  }
  if (done) {
    return (
      <div className="flex flex-wrap items-center gap-3">
        <span className="inline-flex items-center gap-1.5 text-base font-medium text-green-800">
          <CheckCircle2 className="h-5 w-5" aria-hidden="true" />AI analysis done
        </span>
        <Button type="button" variant="outline" className="min-h-11" onClick={() => setConfirm(true)}>Run again</Button>
        <AlertDialog open={confirm} onOpenChange={setConfirm}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Run the AI analysis again?</AlertDialogTitle>
              <AlertDialogDescription className="text-base">
                This school already has its AI analysis and every evaluated student has up-to-date feedback. Running again rewrites the school analysis and uses AI credits. Student feedback that is already up to date is not rewritten.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel className="min-h-11">Cancel</AlertDialogCancel>
              <AlertDialogAction className="min-h-11" onClick={() => run.mutate(true)}>Run again</AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
    );
  }
  return (
    <Button type="button" className="min-h-11" disabled={loading} onClick={() => run.mutate(false)}>
      <Sparkles className="mr-2 h-4 w-4" aria-hidden="true" />Run AI analysis
    </Button>
  );
}
