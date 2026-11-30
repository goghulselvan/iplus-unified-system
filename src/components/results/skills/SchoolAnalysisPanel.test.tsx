import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { SchoolAnalysisPanel } from "./SchoolAnalysisPanel";
import { resetSchoolRun } from "@/lib/results/schoolAnalysisRun";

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

beforeEach(() => { cleanup(); resetSchoolRun(); write.mockReset().mockResolvedValue({}); role = "manager"; });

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

describe("SchoolAnalysisPanel while running", () => {
  it("shows the do-not-close warning with progress, and warns before the tab closes", async () => {
    status = new Map([st("a", {}), st("b", {})]);
    let release: () => void = () => {};
    write.mockImplementation(() => new Promise<void>((r) => { release = r; }));
    const add = vi.spyOn(window, "addEventListener");
    show();
    fireEvent.click(screen.getByRole("button", { name: "Run school AI analysis for 2 schools" }));
    await waitFor(() => expect(screen.getByText(/Do not close or refresh this tab/)).toBeTruthy());
    expect(screen.getByText("Writing school analysis 1 of 2")).toBeTruthy();
    expect(add.mock.calls.some(([type]) => type === "beforeunload")).toBe(true);
    expect((screen.getByRole("button", { name: /Run school AI analysis/ }) as HTMLButtonElement).disabled).toBe(true);
    release();
    await waitFor(() => expect(write).toHaveBeenCalledTimes(2));
    release();
    await waitFor(() => expect(screen.queryByText(/Do not close or refresh this tab/)).toBeNull());
  });

  it("keeps running after leaving the page and shows progress on return", async () => {
    status = new Map([st("a", {}), st("b", {})]);
    let release: () => void = () => {};
    write.mockImplementation(() => new Promise<void>((r) => { release = r; }));
    const first = show();
    fireEvent.click(screen.getByRole("button", { name: "Run school AI analysis for 2 schools" }));
    await waitFor(() => expect(write).toHaveBeenCalledTimes(1));
    first.unmount();
    release();
    await waitFor(() => expect(write).toHaveBeenCalledTimes(2));
    show();
    expect(screen.getByText("Writing school analysis 2 of 2")).toBeTruthy();
    release();
  });
});
