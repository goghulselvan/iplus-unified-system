import { useState } from "react";
import { CheckCircle2, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { ProgressPanel } from "@/components/results/ProgressPanel";
import { useAuth } from "@/hooks/useAuth";
import { useAiStatusBySchool, writeSchoolAnalysis } from "@/hooks/results/useSkills";
import { useSchoolSummary } from "@/hooks/results/useResultsReads";
import { useAiRefresh } from "@/hooks/results/useAiCollect";
import { percentOf } from "@/lib/results/skillProgress";
import { RewriteAllButton } from "./AiButtons";

/**
 * School AI analysis for every school (Skill Analysis): writes it for schools that have none or an outdated one,
 * one school at a time while the page is open. When every school is done it says so and points to the school page.
 */
export function SchoolAnalysisPanel({ projectId }: { projectId: string }) {
  const isSuperadmin = useAuth().profile?.role === "superadmin";
  const { data: status } = useAiStatusBySchool(projectId);
  const { data: schools } = useSchoolSummary(projectId);
  const refresh = useAiRefresh(projectId);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [failed, setFailed] = useState<string[]>([]);

  const name = new Map((schools ?? []).map((s) => [s.school_id, s.school_name ?? "Unnamed school"]));
  const evaluated = [...(status?.values() ?? [])].filter((s) => s.scored > 0);
  const needing = evaluated.filter((s) => !s.has_analysis || s.analysis_outdated);
  const running = !!progress;
  const allDone = !!status && evaluated.length > 0 && needing.length === 0 && !running;

  const runFor = async (ids: string[]) => {
    const bad: string[] = [];
    setFailed([]);
    setProgress({ done: 0, total: ids.length });
    for (const [i, id] of ids.entries()) {
      try { await writeSchoolAnalysis(projectId, id); } catch { bad.push(name.get(id) ?? "Unnamed school"); }
      setProgress({ done: i + 1, total: ids.length });
    }
    setProgress(null);
    setFailed(bad);
    toast.success(`School analysis written for ${ids.length - bad.length} of ${ids.length} schools.`);
    await refresh();
  };

  return (
    <section aria-labelledby="school-ai-h" className="space-y-4 rounded-lg border bg-card p-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-1">
          <h3 id="school-ai-h" className="text-lg font-semibold">School AI analysis</h3>
          <p className="text-sm text-muted-foreground">Claude writes one analysis per school from its class averages and skills compared with the state. About half a minute per school; keep this page open while it runs.</p>
        </div>
        {!allDone && (
          <Button type="button" className="min-h-11" disabled={running || needing.length === 0} onClick={() => void runFor(needing.map((s) => s.school_id))}>
            <Sparkles className="mr-2 h-4 w-4" aria-hidden="true" />
            {needing.length > 0 ? `Run school AI analysis for ${needing.length} schools` : "Run school AI analysis for all schools"}
          </Button>
        )}
        {isSuperadmin && evaluated.length > 0 && (
          <RewriteAllButton label="Rerun all school analysis" disabled={running}
            title="Rewrite every school's AI analysis?"
            description={`This rewrites the analysis for all ${evaluated.length} schools with results, including those already up to date, and uses AI credits. Keep this page open while it runs.`}
            onConfirm={() => void runFor(evaluated.map((s) => s.school_id))} />
        )}
      </div>

      {progress && (
        <ProgressPanel stage={`Writing school analysis ${Math.min(progress.done + 1, progress.total)} of ${progress.total}. Keep this page open.`}
          percent={percentOf(progress.done, progress.total)} />
      )}
      {failed.length > 0 && (
        <p className="text-base text-red-800">Could not write the analysis for: {failed.join(", ")}. Click the button again to retry them.</p>
      )}
      {allDone && (
        <Alert className="border-green-700 bg-green-50 text-green-950 [&>svg]:text-green-800">
          <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
          <AlertTitle className="text-base">All {evaluated.length} schools have AI analysis</AlertTitle>
          <AlertDescription className="text-base">
            To run it again for one school, open School Results, choose the school and click Run school AI analysis at the top of its page.
          </AlertDescription>
        </Alert>
      )}
    </section>
  );
}
