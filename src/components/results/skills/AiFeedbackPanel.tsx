import { useEffect, useRef, useState } from "react";
import { CheckCircle2, Sparkles } from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { ProgressPanel } from "@/components/results/ProgressPanel";
import { RewriteAllButton } from "@/components/results/skills/AiButtons";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { collectBatch, submitFeedback, useAiBatches, useFeedbackNeeds, type AiBatchRow } from "@/hooks/results/useSkills";
import { feedbackStage, jobsNeedingRetry, latestFailedJobs, percentOf, retryLabel, summariseBatches } from "@/lib/results/skillProgress";

function useStudentNames(ids: string[]) {
  const key = ids.slice(0, 20).join(",");
  return useQuery({
    queryKey: ["results", "student-names", key],
    enabled: ids.length > 0,
    queryFn: async () => {
      const { data } = await supabase.from("portal_student_enrollments")
        .select("id, portal_registered_students(student_name)").in("id", ids.slice(0, 20));
      return ((data ?? []) as unknown as { id: string; portal_registered_students: { student_name: string } | null }[])
        .map((r) => r.portal_registered_students?.student_name ?? "A student");
    },
  });
}

export function ErrorList({ job, ids, onRetry, busy }: { job: AiBatchRow; ids: string[]; onRetry: () => void; busy: boolean }) {
  const { data: names } = useStudentNames(ids);
  return (
    <Alert variant="destructive" className="border-amber-600 bg-amber-50 text-amber-950 [&>svg]:text-amber-950">
      <AlertTitle className="text-base">Claude could not write feedback for {job.errored} {job.errored === 1 ? "student" : "students"}</AlertTitle>
      <AlertDescription className="space-y-3 text-base">
        {names && names.length > 0 && (
          <p className="text-sm">{names.join(", ")}{job.errored > names.length ? ` and ${job.errored - names.length} more` : ""}</p>
        )}
        <Button type="button" className="min-h-11" disabled={busy} onClick={onRetry}>{retryLabel(job.errored)}</Button>
      </AlertDescription>
    </Alert>
  );
}

/** Student AI analysis for every school (Students & Attendance): live progress, saving, the retry list and the superadmin rewrite. */
export function AiFeedbackPanel({ projectId }: { projectId: string }) {
  const qc = useQueryClient();
  const { data: batches, isError } = useAiBatches(projectId);
  const { data: needs } = useFeedbackNeeds(projectId, null);
  const isSuperadmin = useAuth().profile?.role === "superadmin";
  const [confirm, setConfirm] = useState(false);
  const [failedIds, setFailedIds] = useState<Record<string, string[]>>({});
  const [saving, setSaving] = useState<{ done: number; total: number } | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [retryTick, setRetryTick] = useState(0);
  const inFlight = useRef(new Set<string>());

  const rows = batches ?? [];
  const sum = summariseBatches(rows);
  const refresh = () => Promise.all([
    qc.invalidateQueries({ queryKey: ["results", "ai-batches", projectId] }),
    qc.invalidateQueries({ queryKey: ["results", "feedback-needs", projectId] }),
    qc.invalidateQueries({ queryKey: ["results", "ai-status-by-school", projectId] }),
  ]);

  const submit = useMutation({
    mutationFn: (v: { schoolId: string | null; enrollmentIds?: string[]; rewrite?: boolean }) => submitFeedback(projectId, v.schoolId, v.enrollmentIds, v.rewrite),
    onSuccess: async (r) => {
      if (r.total === 0) toast.message(r.message ?? "Everyone already has up-to-date feedback.");
      else toast.success(`Claude has started writing feedback for ${r.total.toLocaleString("en-IN")} students.`);
      if (r.warning) toast.warning(r.warning);
      await refresh();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const ended = rows.filter((b) => b.status === "ended");
  const endedKey = ended.map((b) => b.id).join(",");
  useEffect(() => {
    const todo = ended.filter((b) => !inFlight.current.has(b.id));
    if (todo.length === 0) return;
    setSaveError(null);
    setSaving((s) => ({ done: s?.done ?? 0, total: (s?.total ?? 0) + todo.length }));
    todo.forEach((b) => {
      inFlight.current.add(b.id);
      collectBatch(b.id)
        .then((r) => { setFailedIds((f) => ({ ...f, [b.id]: r.failedEnrollmentIds })); })
        .catch((e: Error) => { inFlight.current.delete(b.id); setSaveError(e.message); setSaving(null); })
        .then(() => {
          setSaving((s) => (s ? { ...s, done: s.done + 1 } : s));
          void refresh();
        });
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [endedKey, retryTick]);
  useEffect(() => { if (saving && saving.done >= saving.total && ended.length === 0) setSaving(null); }, [saving, ended.length]);

  const retries = jobsNeedingRetry(rows);
  const failedJobs = latestFailedJobs(rows);
  const working = sum.running || sum.waitingToCollect || submit.isPending || !!saving;
  const allDone = !!needs && needs.scored > 0 && needs.needing === 0 && !working;

  return (
    <section aria-labelledby="ai-all-h" className="space-y-4 rounded-lg border bg-card p-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-1">
          <h3 id="ai-all-h" className="text-lg font-semibold">Student AI analysis</h3>
          <p className="text-sm text-muted-foreground">Claude writes a short analysis for each student from their scores and skills. Names are never sent. It can take a while, and you can leave this page and come back.</p>
        </div>
        {!allDone && (
          <Button type="button" className="min-h-11" disabled={working || !needs || needs.needing === 0} onClick={() => setConfirm(true)}>
            <Sparkles className="mr-2 h-4 w-4" aria-hidden="true" />
            {needs && needs.needing > 0 ? `Run student AI analysis for ${needs.needing.toLocaleString("en-IN")} students` : "Run student AI analysis for all students"}
          </Button>
        )}
        {isSuperadmin && needs && needs.scored > 0 && (
          <RewriteAllButton label="Rerun all student analysis" disabled={working}
            title="Rewrite every student's AI analysis?"
            description={`This rewrites the analysis for all ${needs.scored.toLocaleString("en-IN")} evaluated students, including those already up to date, and uses AI credits. It runs in the background.`}
            onConfirm={() => submit.mutate({ schoolId: null, rewrite: true })} />
        )}
      </div>

      {allDone && (
        <Alert className="border-green-700 bg-green-50 text-green-950 [&>svg]:text-green-800">
          <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
          <AlertTitle className="text-base">All {needs.scored.toLocaleString("en-IN")} evaluated students have AI analysis</AlertTitle>
          <AlertDescription className="text-base">
            To run it again for one school's students, open School Results, choose the school and click Run student AI analysis at the top. For one student, open the student and click Run AI analysis at the top.
          </AlertDescription>
        </Alert>
      )}

      {isError && <p className="text-base text-red-800">We could not check on the feedback jobs. Please refresh.</p>}

      {sum.running && (
        <ProgressPanel stage={feedbackStage(sum.done, sum.total)} percent={sum.percent} detail="We check again every 20 seconds while this page is open." />
      )}
      {saving && (
        <ProgressPanel
          stage={`Saving the feedback: part ${Math.min(saving.done + 1, saving.total)} of ${saving.total}`}
          percent={percentOf(saving.done, saving.total)}
        />
      )}
      {saveError && (
        <Alert variant="destructive"><AlertTitle>The feedback could not be saved yet</AlertTitle>
          <AlertDescription className="space-y-2 text-base"><p>{saveError}</p>
            <Button type="button" variant="outline" className="min-h-11" onClick={() => { setSaveError(null); setRetryTick((t) => t + 1); }}>Try saving again</Button>
          </AlertDescription>
        </Alert>
      )}

      {failedJobs.map((job) => (
        <Alert key={job.id} variant="destructive" className="border-amber-600 bg-amber-50 text-amber-950 [&>svg]:text-amber-950">
          <AlertTitle className="text-base">An AI job did not finish</AlertTitle>
          <AlertDescription className="space-y-3 text-base">
            <p>{job.error || "Claude could not finish this job. It may have taken too long and expired."}</p>
            <Button type="button" className="min-h-11" disabled={working} onClick={() => submit.mutate({ schoolId: job.school_id })}>Try again</Button>
          </AlertDescription>
        </Alert>
      ))}
      {retries.map((job) => (
        <ErrorList key={job.id} job={job} busy={working} ids={failedIds[job.id] ?? job.errored_enrollment_ids ?? []} onRetry={() => submit.mutate({ schoolId: job.school_id, enrollmentIds: failedIds[job.id] ?? job.errored_enrollment_ids ?? [] })} />
      ))}

      <AlertDialog open={confirm} onOpenChange={setConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Run student AI analysis?</AlertDialogTitle>
            <AlertDialogDescription className="text-base">
              Claude will write the analysis for {needs?.needing.toLocaleString("en-IN") ?? "every"} evaluated students who do not have an up-to-date one yet. Only class, olympiad and skill scores are sent, never names. Students who already have a fresh analysis are skipped.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="min-h-11">Cancel</AlertDialogCancel>
            <AlertDialogAction className="min-h-11" onClick={() => submit.mutate({ schoolId: null })}>Start writing</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
