import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { RerunAllButton } from "./RerunAllButton";

const submit = vi.fn();
const write = vi.fn();
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn(), warning: vi.fn() } }));
vi.mock("@/hooks/results/useSkills", () => ({
  submitFeedback: (...a: unknown[]) => submit(...a),
  writeSchoolAnalysis: (...a: unknown[]) => write(...a),
}));

const schools = [{ school_id: "s1", school_name: "A" }, { school_id: "s2", school_name: "B" }];
const show = (busy = false) =>
  render(<QueryClientProvider client={new QueryClient()}><RerunAllButton projectId="p" students={931} schools={schools} busy={busy} /></QueryClientProvider>);

beforeEach(() => { cleanup(); submit.mockReset().mockResolvedValue({ total: 931 }); write.mockReset().mockResolvedValue({}); });

describe("RerunAllButton", () => {
  it("stays locked until REWRITE is typed, then rewrites students and every school", async () => {
    show();
    fireEvent.click(screen.getByRole("button", { name: /Rerun analysis/ }));
    const go = screen.getAllByRole("button", { name: "Rerun analysis" }).at(-1) as HTMLButtonElement;
    expect(go.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText(/Type REWRITE/), { target: { value: "rewrite" } });
    expect(go.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText(/Type REWRITE/), { target: { value: "REWRITE" } });
    expect(go.disabled).toBe(false);
    fireEvent.click(go);
    await waitFor(() => expect(write).toHaveBeenCalledTimes(2));
    expect(submit).toHaveBeenCalledWith("p", null, undefined, true);
    expect(write).toHaveBeenNthCalledWith(1, "p", "s1");
    expect(write).toHaveBeenNthCalledWith(2, "p", "s2");
  });

  it("can rewrite only the school analyses", async () => {
    show();
    fireEvent.click(screen.getByRole("button", { name: /Rerun analysis/ }));
    fireEvent.click(screen.getByRole("checkbox", { name: /Student feedback/ }));
    fireEvent.change(screen.getByLabelText(/Type REWRITE/), { target: { value: "REWRITE" } });
    fireEvent.click(screen.getAllByRole("button", { name: "Rerun analysis" }).at(-1)!);
    await waitFor(() => expect(write).toHaveBeenCalledTimes(2));
    expect(submit).not.toHaveBeenCalled();
  });

  it("is locked while an AI job is running", () => {
    show(true);
    expect((screen.getByRole("button", { name: /Rerun analysis/ }) as HTMLButtonElement).disabled).toBe(true);
  });
});
