import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
import { AiStatus } from "./SchoolResultsPage";

const st = (o: Partial<{ scored: number; with_feedback: number; has_analysis: boolean; analysis_outdated: boolean }>) =>
  ({ school_id: "s", scored: 13, with_feedback: 13, has_analysis: true, analysis_outdated: false, ...o });

afterEach(() => cleanup());

describe("AiStatus column", () => {
  it("shows Done only when all students and the school analysis are current", () => {
    render(<AiStatus st={st({})} />);
    expect(screen.getByText("Done")).toBeTruthy();
  });
  it("shows how many students are done and the school analysis state", () => {
    render(<AiStatus st={st({ with_feedback: 8, has_analysis: false })} />);
    expect(screen.getByText(/8 of 13 students/)).toBeTruthy();
    expect(screen.getByText("School analysis: not yet")).toBeTruthy();
  });
  it("is not Done when the school analysis is outdated", () => {
    render(<AiStatus st={st({ analysis_outdated: true })} />);
    expect(screen.queryByText("Done")).toBeNull();
    expect(screen.getByText("School analysis: outdated")).toBeTruthy();
  });
  it("shows a dash before anyone is evaluated", () => {
    const { container } = render(<AiStatus st={undefined} />);
    expect(container.textContent).toBe("—");
  });
});
