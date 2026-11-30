import { Sparkles, Users } from "lucide-react";
import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { submitFeedback, useFeedbackNeeds, useSchoolAnalysis, writeSchoolAnalysis } from "@/hooks/results/useSkills";
import { useAiRefresh, useSchoolFeedbackJobs } from "@/hooks/results/useAiCollect";
import { useSchoolRun } from "@/lib/results/schoolAnalysisRun";
import { DoneTick, RunAgainButton } from "./AiButtons";

type Props = { projectId: string; schoolId: string; evaluated: number };

const NotYet = ({ icon, label }: { icon: React.ReactNode; label: string }) => (
  <Button type="button" className="min-h-11" disabled title="Available once this school has evaluated students">{icon}{label}</Button>
);

/** School analysis for one school: write it when missing or outdated; once done, a tick and a confirmed "Run again". */
export function SchoolAnalysisRun({ projectId, schoolId, evaluated }: Props) {
  const { data: analysis, isLoading } = useSchoolAnalysis(projectId, schoolId);
  const refresh = useAiRefresh(projectId);
  const bulk = useSchoolRun().running;
  const run = useMutation({
    mutationFn: () => writeSchoolAnalysis(projectId, schoolId),
    onSuccess: async () => { toast.success("The school analysis is ready."); await refresh(); },
    onError: (e: Error) => toast.error(e.message),
  });
  const icon = <Sparkles className="mr-2 h-4 w-4" aria-hidden="true" />;

  if (evaluated === 0) return <NotYet icon={icon} label="Run school AI analysis" />;
  if (run.isPending) return <Button type="button" className="min-h-11" disabled>{icon}Writing the school analysis… about half a minute</Button>;
  if (bulk) return <Button type="button" className="min-h-11" disabled>{icon}All-schools analysis is running</Button>;
  if (analysis && !analysis.outdated) {
    return (
      <div className="flex flex-wrap items-center gap-3">
        <DoneTick>School analysis done</DoneTick>
        <RunAgainButton title="Write the school analysis again?"
          description="This school already has an up-to-date analysis. Writing it again replaces it and uses AI credits."
          onConfirm={() => run.mutate()} />
      </div>
    );
  }
  return <Button type="button" className="min-h-11" disabled={isLoading} onClick={() => run.mutate()}>{icon}Run school AI analysis</Button>;
}

/** Student feedback for this school's students: only those without up-to-date feedback; once all are done, a confirmed "Run again". */
export function SchoolStudentsRun({ projectId, schoolId, evaluated }: Props) {
  const { data: needs, isLoading } = useFeedbackNeeds(projectId, schoolId);
  const { writing, refresh } = useSchoolFeedbackJobs(projectId, schoolId);
  const run = useMutation({
    mutationFn: (rewrite: boolean) => submitFeedback(projectId, schoolId, undefined, rewrite),
    onSuccess: async (r) => {
      toast.success(r.total === 0 ? (r.message ?? "Every student here already has up-to-date feedback.")
        : `Claude has started writing feedback for ${r.total.toLocaleString("en-IN")} students. You can leave this page and come back.`);
      await refresh();
    },
    onError: async (e: Error) => { toast.error(e.message); await refresh(); },
  });
  const icon = <Users className="mr-2 h-4 w-4" aria-hidden="true" />;

  if (evaluated === 0) return <NotYet icon={icon} label="Run student AI analysis" />;
  if (run.isPending || writing) return <Button type="button" className="min-h-11" disabled>{icon}Student analysis is being written</Button>;
  if (needs && needs.scored > 0 && needs.needing === 0) {
    return (
      <div className="flex flex-wrap items-center gap-3">
        <DoneTick>Student analysis done ({needs.scored})</DoneTick>
        <RunAgainButton title="Write every student's analysis again?"
          description={`All ${needs.scored} evaluated students here already have up-to-date analysis. Writing it again replaces it for all of them and uses AI credits.`}
          onConfirm={() => run.mutate(true)} />
      </div>
    );
  }
  return (
    <Button type="button" className="min-h-11" disabled={isLoading || !needs} onClick={() => run.mutate(false)}>
      {icon}{needs ? `Run student AI analysis (${needs.needing} of ${needs.scored})` : "Run student AI analysis"}
    </Button>
  );
}
