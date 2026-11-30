import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { SchoolAnalysisRun, SchoolStudentsRun } from "./SchoolAiRun";

const submit = vi.fn();
const write = vi.fn();
let batches: unknown[] = [];
let needs: { scored: number; needing: number } | undefined;
let analysis: { outdated: boolean } | null;
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock("@/hooks/results/useSkills", () => ({
  collectBatch: vi.fn().mockResolvedValue({ saved: 0, failedEnrollmentIds: [] }),
  submitFeedback: (...a: unknown[]) => submit(...a),
  writeSchoolAnalysis: (...a: unknown[]) => write(...a),
  useAiBatches: () => ({ data: batches }),
  useFeedbackNeeds: () => ({ data: needs, isLoading: false }),
  useSchoolAnalysis: () => ({ data: analysis, isLoading: false }),
}));

const wrap = (ui: React.ReactNode) => render(<QueryClientProvider client={new QueryClient()}>{ui}</QueryClientProvider>);
const confirmAgain = () => fireEvent.click(screen.getAllByRole("button", { name: "Run again" }).at(-1)!);

beforeEach(() => { cleanup(); submit.mockReset().mockResolvedValue({ total: 13 }); write.mockReset().mockResolvedValue({}); batches = []; });

describe("SchoolAnalysisRun", () => {
  it("writes the school analysis only (no student feedback)", async () => {
    analysis = null;
    wrap(<SchoolAnalysisRun projectId="p" schoolId="s1" evaluated={13} />);
    fireEvent.click(screen.getByRole("button", { name: "Run school AI analysis" }));
    await waitFor(() => expect(write).toHaveBeenCalledWith("p", "s1"));
    expect(submit).not.toHaveBeenCalled();
  });
  it("once done shows a tick and Run again asks first", async () => {
    analysis = { outdated: false };
    wrap(<SchoolAnalysisRun projectId="p" schoolId="s1" evaluated={13} />);
    expect(screen.getByText("School analysis done")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Run again" }));
    expect(write).not.toHaveBeenCalled();
    expect(screen.getByText(/uses AI credits/)).toBeTruthy();
    confirmAgain();
    await waitFor(() => expect(write).toHaveBeenCalledTimes(1));
  });
  it("is offered again when the analysis is outdated", () => {
    analysis = { outdated: true };
    wrap(<SchoolAnalysisRun projectId="p" schoolId="s1" evaluated={13} />);
    expect(screen.getByRole("button", { name: "Run school AI analysis" })).toBeTruthy();
  });
  it("is disabled before any student is evaluated", () => {
    analysis = null;
    wrap(<SchoolAnalysisRun projectId="p" schoolId="s1" evaluated={0} />);
    expect((screen.getByRole("button", { name: "Run school AI analysis" }) as HTMLButtonElement).disabled).toBe(true);
  });
});

describe("SchoolStudentsRun", () => {
  it("runs only the students who need it, showing how many", async () => {
    needs = { scored: 13, needing: 5 };
    wrap(<SchoolStudentsRun projectId="p" schoolId="s1" evaluated={13} />);
    fireEvent.click(screen.getByRole("button", { name: /Run student AI analysis \(5 of 13\)/ }));
    await waitFor(() => expect(submit).toHaveBeenCalledWith("p", "s1", undefined, false));
    expect(write).not.toHaveBeenCalled();
  });
  it("once all are done, Run again rewrites this school's students after confirming", async () => {
    needs = { scored: 13, needing: 0 };
    wrap(<SchoolStudentsRun projectId="p" schoolId="s1" evaluated={13} />);
    expect(screen.getByText(/Student analysis done/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Run again" }));
    confirmAgain();
    await waitFor(() => expect(submit).toHaveBeenCalledWith("p", "s1", undefined, true));
  });
  it("can't be clicked while this school's students are being written", () => {
    needs = { scored: 13, needing: 13 };
    batches = [{ id: "b1", school_id: "s1", status: "submitted" }];
    wrap(<SchoolStudentsRun projectId="p" schoolId="s1" evaluated={13} />);
    expect((screen.getByRole("button", { name: /being written/ }) as HTMLButtonElement).disabled).toBe(true);
  });
  it("is also locked while an all-schools job runs", () => {
    needs = { scored: 13, needing: 13 };
    batches = [{ id: "b2", school_id: null, status: "submitted" }];
    wrap(<SchoolStudentsRun projectId="p" schoolId="s1" evaluated={13} />);
    expect((screen.getByRole("button", { name: /being written/ }) as HTMLButtonElement).disabled).toBe(true);
  });
});
