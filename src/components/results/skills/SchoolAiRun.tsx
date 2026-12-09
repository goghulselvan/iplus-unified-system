import { Sparkles } from "lucide-react";
import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useSchoolAnalysis, writeSchoolAnalysis } from "@/hooks/results/useSkills";
import { useAiRefresh } from "@/hooks/results/useAiCollect";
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
