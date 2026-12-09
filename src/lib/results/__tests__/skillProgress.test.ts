import { describe, it, expect } from "vitest";
import { withPercent, exportStage, percentOf } from "../skillProgress";

describe("progress text", () => {
  it("builds the export line", () => {
    expect(withPercent(exportStage(37, 212, "score sheets"), 17)).toBe("Making 37 of 212 score sheets · 17%");
  });
  it("percent is whole and capped", () => {
    expect([percentOf(1, 3), percentOf(5, 4), percentOf(1, 0)]).toEqual([33, 100, 0]);
  });
});
