import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AiFeedbackPanel } from "./AiFeedbackPanel";

const collect = vi.fn();
const submit = vi.fn();
let batches: unknown[] = [];
let needs: { scored: number; needing: number } | undefined = { scored: 10, needing: 10 };
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn(), message: vi.fn(), warning: vi.fn() } }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
let role = "manager";
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ profile: { role } }) }));
vi.mock("@/hooks/results/useResultsReads", () => ({ useSchoolSummary: () => ({ data: [{ school_id: "s1", school_name: "A", evaluated: 13 }] }) }));
vi.mock("@/hooks/results/useSkills", () => ({
  collectBatch: (...a: unknown[]) => collect(...a),
  submitFeedback: (...a: unknown[]) => submit(...a),
  useAiBatches: () => ({ isError: false, data: batches }),
  useFeedbackNeeds: () => ({ data: needs }),
}));

afterEach(() => cleanup());

describe("AiFeedbackPanel saving", () => {
  it("shows the failure, clears the saving bar, and 'Try saving again' collects again", async () => {
    batches = [{ id: "b1", project_id: "p", school_id: null, status: "ended", total: 10, succeeded: 10, errored: 0, errored_enrollment_ids: null, error: null, created_at: "", collected_at: null }];
    collect.mockRejectedValueOnce(new Error("Claude is slow today.")).mockResolvedValue({ saved: 10, failedEnrollmentIds: [] });
    render(<QueryClientProvider client={new QueryClient()}><AiFeedbackPanel projectId="p" /></QueryClientProvider>);
    await waitFor(() => expect(screen.getByText("Claude is slow today.")).toBeTruthy());
    expect(screen.queryByText(/Saving the feedback/)).toBeNull();
    expect(collect).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Try saving again" }));
    await waitFor(() => expect(collect).toHaveBeenCalledTimes(2));
  });

  it("'Try again for these N students' submits exactly the failed enrolment ids", async () => {
    batches = [{ id: "b2", project_id: "p", school_id: "s1", status: "collected", total: 3, succeeded: 1, errored: 2, errored_enrollment_ids: ["e1", "e2"], error: null, created_at: "", collected_at: "x" }];
    submit.mockResolvedValue({ total: 2, batches: ["b3"] });
    render(<QueryClientProvider client={new QueryClient()}><AiFeedbackPanel projectId="p" /></QueryClientProvider>);
    fireEvent.click(screen.getByRole("button", { name: /Try again for these 2 students/ }));
    await waitFor(() => expect(submit).toHaveBeenCalledWith("p", "s1", ["e1", "e2"]));
  });
});

describe("AiFeedbackPanel when everyone is done", () => {
  it("hides the bulk button and points to the school page", () => {
    batches = [];
    needs = { scored: 931, needing: 0 };
    render(<QueryClientProvider client={new QueryClient()}><AiFeedbackPanel projectId="p" /></QueryClientProvider>);
    expect(screen.getByText("All 931 evaluated students have AI feedback")).toBeTruthy();
    expect(screen.getByText(/click Run AI analysis at the top/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Generate AI feedback/ })).toBeNull();
  });

  it("names how many students still need feedback on the button", () => {
    batches = [];
    needs = { scored: 931, needing: 13 };
    render(<QueryClientProvider client={new QueryClient()}><AiFeedbackPanel projectId="p" /></QueryClientProvider>);
    expect(screen.getByRole("button", { name: /Generate AI feedback for 13 students/ })).toBeTruthy();
  });
});

describe("Rerun analysis button", () => {
  it("is shown only to a superadmin, even when everyone is done", () => {
    batches = [];
    needs = { scored: 931, needing: 0 };
    role = "manager";
    render(<QueryClientProvider client={new QueryClient()}><AiFeedbackPanel projectId="p" /></QueryClientProvider>);
    expect(screen.queryByRole("button", { name: /Rerun analysis/ })).toBeNull();
    cleanup();
    role = "superadmin";
    render(<QueryClientProvider client={new QueryClient()}><AiFeedbackPanel projectId="p" /></QueryClientProvider>);
    expect(screen.getByRole("button", { name: /Rerun analysis/ })).toBeTruthy();
    role = "manager";
  });
});
