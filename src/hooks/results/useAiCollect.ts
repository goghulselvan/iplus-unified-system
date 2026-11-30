import { useEffect, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { collectBatch, useAiBatches, type AiBatchRow } from "@/hooks/results/useSkills";

/** Invalidates every AI status query for the project (jobs, counts, the AI column, feedback, school analysis). */
export function useAiRefresh(projectId: string) {
  const qc = useQueryClient();
  return () => Promise.all([
    qc.invalidateQueries({ queryKey: ["results", "ai-batches", projectId] }),
    qc.invalidateQueries({ queryKey: ["results", "feedback-needs", projectId] }),
    qc.invalidateQueries({ queryKey: ["results", "ai-status-by-school", projectId] }),
    qc.invalidateQueries({ queryKey: ["results", "school-analysis", projectId] }),
    qc.invalidateQueries({ queryKey: ["results", "feedback"] }),
  ]);
}

/**
 * Feedback jobs for `schoolId` (or any school's when `schoolId` is undefined): whether one is running,
 * and saving the finished ones while this page is open, so nobody has to visit another page to save them.
 */
export function useSchoolFeedbackJobs(projectId: string, schoolId: string | null | undefined) {
  const { data: batches } = useAiBatches(projectId);
  const refresh = useAiRefresh(projectId);
  const inFlight = useRef(new Set<string>());
  const mine = (b: AiBatchRow) => schoolId === undefined || b.school_id === schoolId;
  const ended = (batches ?? []).filter((b) => b.status === "ended" && mine(b));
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
  // A whole-project job also covers this school's students.
  const writing = (batches ?? []).some((b) => (b.status === "submitted" || b.status === "ended") && (mine(b) || b.school_id === null));
  return { writing, refresh };
}
