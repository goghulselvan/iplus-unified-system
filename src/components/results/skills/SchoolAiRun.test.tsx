import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { SchoolAnalysisRun } from "./SchoolAiRun";

const write = vi.fn();
let analysis: { outdated: boolean } | null;
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock("@/hooks/results/useSkills", () => ({
  writeSchoolAnalysis: (...a: unknown[]) => write(...a),
  useSchoolAnalysis: () => ({ data: analysis, isLoading: false }),
}));

const wrap = (ui: React.ReactNode) => render(<QueryClientProvider client={new QueryClient()}>{ui}</QueryClientProvider>);
const confirmAgain = () => fireEvent.click(screen.getAllByRole("button", { name: "Run again" }).at(-1)!);

beforeEach(() => { cleanup(); write.mockReset().mockResolvedValue({}); });

describe("SchoolAnalysisRun", () => {
  it("writes the school analysis only (no student feedback)", async () => {
    analysis = null;
    wrap(<SchoolAnalysisRun projectId="p" schoolId="s1" evaluated={13} />);
    fireEvent.click(screen.getByRole("button", { name: "Run school AI analysis" }));
    await waitFor(() => expect(write).toHaveBeenCalledWith("p", "s1"));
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
