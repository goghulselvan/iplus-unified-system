import { Badge } from "@/components/ui/badge";
import { useSchoolAnalysis } from "@/hooks/results/useSkills";

const List = ({ title, items }: { title: string; items: string[] }) =>
  items.length === 0 ? null : (
    <div>
      <p className="text-sm font-medium">{title}</p>
      <ul className="list-disc pl-5 text-base">{items.map((t, i) => <li key={i}>{t}</li>)}</ul>
    </div>
  );

/** Shows the school's AI analysis (if any). It is written by "Run AI analysis" at the top of the school's page. */
export function SchoolAnalysisCard({ projectId, schoolId }: { projectId: string; schoolId: string }) {
  const { data: a, isLoading } = useSchoolAnalysis(projectId, schoolId);

  return (
    <section aria-labelledby={`ai-${schoolId}`} className="space-y-3 rounded-lg border bg-card p-4">
      <div className="flex flex-wrap items-center gap-3">
        <h4 id={`ai-${schoolId}`} className="text-lg font-semibold">AI analysis of this school</h4>
        {a?.outdated && <Badge variant="outline" className="border-amber-600 bg-amber-50 text-sm text-amber-950">Outdated — use Run AI analysis at the top</Badge>}
      </div>
      <div aria-live="polite">
        {isLoading ? <p className="text-sm text-muted-foreground">Checking for an analysis…</p>
          : !a ? <p className="text-base">No analysis has been written for this school yet. Use Run AI analysis at the top of this page.</p>
          : (
            <div className="space-y-3">
              <p className="text-base">{a.analysis.overview}</p>
              <List title="Strengths" items={a.analysis.strengths} />
              <List title="Areas to improve" items={a.analysis.focus_areas} />
              <List title="Suggestions" items={a.analysis.suggestions} />
              <p className="text-sm text-muted-foreground">Written {new Date(a.created_at).toLocaleDateString("en-IN")}</p>
            </div>
          )}
      </div>
    </section>
  );
}
