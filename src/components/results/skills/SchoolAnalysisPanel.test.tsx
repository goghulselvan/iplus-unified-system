import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { SchoolAnalysisPanel } from "./SchoolAnalysisPanel";

const write = vi.fn();
let role = "manager";
let status = new Map<string, unknown>();
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ profile: { role } }) }));
vi.mock("@/hooks/results/useResultsReads", () => ({ useSchoolSummary: () => ({ data: [] }) }));
vi.mock("@/hooks/results/useSkills", () => ({
  writeSchoolAnalysis: (...a: unknown[]) => write(...a),
  useAiStatusBySchool: () => ({ data: status }),
  useAiBatches: () => ({ data: [] }),
}));

const st = (id: string, o: object) => [id, { school_id: id, scored: 10, with_feedback: 0, has_analysis: false, analysis_outdated: false, ...o }] as const;
const show = () => render(<QueryClientProvider client={new QueryClient()}><SchoolAnalysisPanel projectId="p" /></QueryClientProvider>);

beforeEach(() => { cleanup(); write.mockReset().mockResolvedValue({}); role = "manager"; });

describe("SchoolAnalysisPanel", () => {
  it("writes only the schools that have none or an outdated one", async () => {
    status = new Map([st("a", {}), st("b", { has_analysis: true }), st("c", { has_analysis: true, analysis_outdated: true }), st("d", { scored: 0 })]);
    show();
    fireEvent.click(screen.getByRole("button", { name: "Run school AI analysis for 2 schools" }));
    await waitFor(() => expect(write).toHaveBeenCalledTimes(2));
    expect(write).toHaveBeenCalledWith("p", "a");
    expect(write).toHaveBeenCalledWith("p", "c");
  });
  it("when every school is done, hides the button and points to the school page", () => {
    status = new Map([st("a", { has_analysis: true }), st("b", { has_analysis: true })]);
    show();
    expect(screen.getByText("All 2 schools have AI analysis")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Run school AI analysis/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /Rerun all school analysis/ })).toBeNull();
  });
  it("superadmin rerun rewrites every school after REWRITE is typed", async () => {
    role = "superadmin";
    status = new Map([st("a", { has_analysis: true }), st("b", { has_analysis: true })]);
    show();
    fireEvent.click(screen.getByRole("button", { name: /Rerun all school analysis/ }));
    const go = screen.getAllByRole("button", { name: /Rerun all school analysis/ }).at(-1) as HTMLButtonElement;
    expect(go.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText(/Type REWRITE/), { target: { value: "REWRITE" } });
    fireEvent.click(go);
    await waitFor(() => expect(write).toHaveBeenCalledTimes(2));
  });
});
