import { Sparkles } from "lucide-react";
import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { submitFeedback, useStudentFeedback } from "@/hooks/results/useSkills";
import { useSchoolFeedbackJobs } from "@/hooks/results/useAiCollect";
import { DoneTick, RunAgainButton } from "./AiButtons";

type Props = { projectId: string; schoolId: string | null; enrollmentId: string };

/** AI analysis for this one student: write it when missing or outdated; once done, a tick and a confirmed "Run again". */
export function StudentAiRun({ projectId, schoolId, enrollmentId }: Props) {
  const { data: fb, isLoading } = useStudentFeedback(enrollmentId, projectId, schoolId);
  const { writing, refresh } = useSchoolFeedbackJobs(projectId, schoolId);
  const run = useMutation({
    mutationFn: (rewrite: boolean) => submitFeedback(projectId, schoolId, [enrollmentId], rewrite),
    onSuccess: async (r) => {
      toast.success(r.total === 0 ? "This student already has up-to-date analysis."
        : "Claude has started writing this student's analysis. It usually takes a few minutes; you can leave this page and come back.");
      await refresh();
    },
    onError: async (e: Error) => { toast.error(e.message); await refresh(); },
  });
  const icon = <Sparkles className="mr-2 h-4 w-4" aria-hidden="true" />;

  if (run.isPending || writing) return <Button type="button" className="min-h-11" disabled>{icon}AI analysis is being written</Button>;
  if (fb && !fb.outdated) {
    return (
      <div className="flex flex-wrap items-center gap-3">
        <DoneTick>AI analysis done</DoneTick>
        <RunAgainButton title="Write this student's analysis again?"
          description="This student already has up-to-date analysis. Writing it again replaces it and uses AI credits."
          onConfirm={() => run.mutate(true)} />
      </div>
    );
  }
  return <Button type="button" className="min-h-11" disabled={isLoading} onClick={() => run.mutate(false)}>{icon}Run AI analysis</Button>;
}

const List = ({ title, items }: { title: string; items: string[] }) =>
  items.length === 0 ? null : (
    <div>
      <p className="text-sm font-medium">{title}</p>
      <ul className="list-disc pl-5 text-base">{items.map((t, i) => <li key={i}>{t}</li>)}</ul>
    </div>
  );

/** The student's AI analysis, as it goes into their skill report. */
export function StudentFeedbackCard({ projectId, schoolId, enrollmentId }: Props) {
  const { data: fb, isLoading } = useStudentFeedback(enrollmentId, projectId, schoolId);
  return (
    <section aria-labelledby="student-ai-h" className="space-y-3 rounded-lg border bg-card p-4">
      <div className="flex flex-wrap items-center gap-3">
        <h3 id="student-ai-h" className="text-lg font-semibold">AI analysis of this student</h3>
        {fb?.outdated && <Badge variant="outline" className="border-amber-600 bg-amber-50 text-sm text-amber-950">Outdated: the score changed. Use Run AI analysis at the top</Badge>}
      </div>
      <div aria-live="polite">
        {isLoading ? <p className="text-sm text-muted-foreground">Checking for an analysis…</p>
          : !fb ? <p className="text-base">No analysis has been written for this student yet. Use Run AI analysis at the top of this page.</p>
          : (
            <div className="space-y-3">
              <p className="text-base">{fb.feedback.overall}</p>
              <List title="Strengths" items={fb.feedback.strengths.map((s) => `${s.skill}: ${s.feedback}`)} />
              <List title="Areas to improve" items={fb.feedback.focus_areas.map((s) => `${s.skill}: ${s.feedback}`)} />
              <List title="Tips" items={fb.feedback.tips} />
              <List title="Goals" items={fb.feedback.goals} />
            </div>
          )}
      </div>
    </section>
  );
}
