import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TopStudents } from "./TopStudents";

const fetchTop = vi.fn();
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock("@/hooks/results/usePapers", () => ({ useClasses: () => ({ data: [{ code: "06", display_name: "Class 6" }] }) }));
vi.mock("@/hooks/results/useResultsReads", () => ({ useSchoolSummary: () => ({ data: [{ school_id: "s1", school_name: "Layola", evaluated: 13 }] }) }));
vi.mock("@/hooks/results/usePhase47", async () => {
  const { useQuery } = await import("@tanstack/react-query");
  return {
    fetchTopStudents: (...a: unknown[]) => fetchTop(...a),
    useAwardPlaces: () => ({ data: [{ level: "district", scope: "3338", label: "Madurai", students: 125 }, { level: "state", scope: "33", label: "Tamil Nadu", students: 900 }] }),
    useTopStudents: (p: string, f: unknown, page: number, size: number) =>
      useQuery({ queryKey: ["t", f, page], queryFn: () => fetchTop(p, f, page * size, size) }),
  };
});

const row = { enrollmentId: "e1", regNumber: "233030601020", name: "Kavin", schoolName: "Layola", classCode: "06", olympiad: "MPO", stateName: "Tamil Nadu", districtName: "Madurai", total: 56, percentage: 93, rank: 1, groupSize: 11, awards: "Medal of District Excellence" };
const show = () => render(<QueryClientProvider client={new QueryClient()}><TopStudents projectId="p" /></QueryClientProvider>);

beforeEach(() => { cleanup(); fetchTop.mockReset().mockResolvedValue({ rows: [row], total: 1 }); });

describe("TopStudents", () => {
  it("starts with the top 10 All-India and shows rank, group size and award", async () => {
    show();
    await waitFor(() => expect(screen.getByText("Kavin")).toBeTruthy());
    expect(fetchTop.mock.calls[0][1]).toMatchObject({ level: "national", scope: null, topN: 10, topPercent: null, minPercentage: null });
    expect(screen.getByText("of 11")).toBeTruthy();
    expect(screen.getByText("Medal of District Excellence")).toBeTruthy();
  });

  it("filters by district, top % and a minimum score", async () => {
    show();
    fireEvent.change(screen.getByLabelText("Level"), { target: { value: "district" } });
    fireEvent.change(screen.getByLabelText("District"), { target: { value: "3338" } });
    fireEvent.change(screen.getByLabelText("Show"), { target: { value: "top_percent" } });
    fireEvent.change(screen.getByLabelText("Top what %"), { target: { value: "10" } });
    fireEvent.change(screen.getByLabelText(/Scoring at least/), { target: { value: "70" } });
    await waitFor(() => expect(fetchTop.mock.calls.at(-1)![1]).toMatchObject({ level: "district", scope: "3338", topN: null, topPercent: 10, minPercentage: 70 }));
  });

  it("lists schools to pick at school level", () => {
    show();
    fireEvent.change(screen.getByLabelText("Level"), { target: { value: "school" } });
    expect(screen.getByRole("option", { name: "Layola" })).toBeTruthy();
  });
});
