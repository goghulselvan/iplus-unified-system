import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { SchoolAiRun } from "./SchoolAiRun";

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

const show = (evaluated = 13) =>
  render(<QueryClientProvider client={new QueryClient()}><SchoolAiRun projectId="p" schoolId="s1" evaluated={evaluated} /></QueryClientProvider>);

beforeEach(() => { cleanup(); submit.mockReset(); write.mockReset(); batches = []; });

describe("SchoolAiRun", () => {
  it("first run writes the students' feedback and the school analysis", async () => {
    needs = { scored: 13, needing: 13 }; analysis = null;
    submit.mockResolvedValue({ total: 13 }); write.mockResolvedValue({});
    show();
    fireEvent.click(screen.getByRole("button", { name: "Run AI analysis" }));
    await waitFor(() => expect(write).toHaveBeenCalledWith("p", "s1"));
    expect(submit).toHaveBeenCalledWith("p", "s1");
  });

  it("skips the students when they already have feedback and only writes the missing school analysis", async () => {
    needs = { scored: 13, needing: 0 }; analysis = null;
    write.mockResolvedValue({});
    show();
    fireEvent.click(screen.getByRole("button", { name: "Run AI analysis" }));
    await waitFor(() => expect(write).toHaveBeenCalledTimes(1));
    expect(submit).not.toHaveBeenCalled();
  });

  it("once done shows a tick, and running again needs a confirmation", async () => {
    needs = { scored: 13, needing: 0 }; analysis = { outdated: false };
    write.mockResolvedValue({});
    show();
    expect(screen.getByText("AI analysis done")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Run AI analysis" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Run again" }));
    expect(write).not.toHaveBeenCalled();
    expect(screen.getByText(/uses AI credits/)).toBeTruthy();
    fireEvent.click(screen.getAllByRole("button", { name: "Run again" }).at(-1)!);
    await waitFor(() => expect(write).toHaveBeenCalledTimes(1));
    expect(submit).not.toHaveBeenCalled();
  });

  it("can't be clicked while this school's feedback is being written", () => {
    needs = { scored: 13, needing: 13 }; analysis = null;
    batches = [{ id: "b1", school_id: "s1", status: "submitted" }];
    show();
    expect((screen.getByRole("button", { name: /being written/ }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("is disabled before any student is evaluated", () => {
    needs = { scored: 0, needing: 0 }; analysis = null;
    show(0);
    expect((screen.getByRole("button", { name: "Run AI analysis" }) as HTMLButtonElement).disabled).toBe(true);
  });
});
