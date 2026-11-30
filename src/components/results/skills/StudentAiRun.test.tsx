import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StudentAiRun, StudentFeedbackCard } from "./StudentAiRun";

const submit = vi.fn();
let batches: unknown[] = [];
let fb: unknown = null;
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock("@/hooks/results/useSkills", () => ({
  collectBatch: vi.fn().mockResolvedValue({ saved: 0, failedEnrollmentIds: [] }),
  submitFeedback: (...a: unknown[]) => submit(...a),
  useAiBatches: () => ({ data: batches }),
  useStudentFeedback: () => ({ data: fb, isLoading: false }),
}));

const wrap = (ui: React.ReactNode) => render(<QueryClientProvider client={new QueryClient()}>{ui}</QueryClientProvider>);
const feedback = { overall: "Good work overall.", strengths: [{ skill: "Grammar", feedback: "Strong." }], focus_areas: [{ skill: "Vocabulary", feedback: "Read more." }], tips: ["Read daily"], goals: ["Learn 5 words a day"] };

beforeEach(() => { cleanup(); submit.mockReset().mockResolvedValue({ total: 1 }); batches = []; });

describe("StudentAiRun", () => {
  it("runs the analysis for this one student only", async () => {
    fb = null;
    wrap(<StudentAiRun projectId="p" schoolId="s1" enrollmentId="e1" />);
    fireEvent.click(screen.getByRole("button", { name: "Run AI analysis" }));
    await waitFor(() => expect(submit).toHaveBeenCalledWith("p", "s1", ["e1"], false));
  });
  it("once done, Run again rewrites this student after confirming", async () => {
    fb = { enrollment_id: "e1", feedback, outdated: false };
    wrap(<StudentAiRun projectId="p" schoolId="s1" enrollmentId="e1" />);
    expect(screen.getByText("AI analysis done")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Run again" }));
    expect(submit).not.toHaveBeenCalled();
    fireEvent.click(screen.getAllByRole("button", { name: "Run again" }).at(-1)!);
    await waitFor(() => expect(submit).toHaveBeenCalledWith("p", "s1", ["e1"], true));
  });
  it("is offered again when the analysis is outdated", () => {
    fb = { enrollment_id: "e1", feedback, outdated: true };
    wrap(<StudentAiRun projectId="p" schoolId="s1" enrollmentId="e1" />);
    expect(screen.getByRole("button", { name: "Run AI analysis" })).toBeTruthy();
  });
});

describe("StudentFeedbackCard", () => {
  it("shows the analysis", () => {
    fb = { enrollment_id: "e1", feedback, outdated: false };
    wrap(<StudentFeedbackCard projectId="p" schoolId="s1" enrollmentId="e1" />);
    expect(screen.getByText("Good work overall.")).toBeTruthy();
    expect(screen.getByText("Grammar: Strong.")).toBeTruthy();
    expect(screen.getByText("Learn 5 words a day")).toBeTruthy();
  });
  it("says when there is none yet", () => {
    fb = null;
    wrap(<StudentFeedbackCard projectId="p" schoolId="s1" enrollmentId="e1" />);
    expect(screen.getByText(/No analysis has been written for this student yet/)).toBeTruthy();
  });
});
