import { useQueryClient } from "@tanstack/react-query";

/** Invalidates the AI status queries for the project (the AI column, feedback, school analysis). */
export function useAiRefresh(projectId: string) {
  const qc = useQueryClient();
  return () => Promise.all([
    qc.invalidateQueries({ queryKey: ["results", "ai-status-by-school", projectId] }),
    qc.invalidateQueries({ queryKey: ["results", "school-analysis", projectId] }),
    qc.invalidateQueries({ queryKey: ["results", "feedback"] }),
  ]);
}
