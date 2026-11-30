import { describe, it, expect } from "vitest";
import { ruleSentence } from "../awardRules";
import type { AwardRule } from "@/hooks/results/usePhase47";

const base: AwardRule = { id: "r", award_name: "X", level: "district", rule_type: "top_n", value: 3, class_code: null, olympiad_code: null, sort_order: 1, min_percentage: null, pool_min: null, pool_max: null };
const cls = (c: string) => `Class ${Number(c)}`;

describe("ruleSentence", () => {
  it("top N with a minimum score and a group size", () => {
    expect(ruleSentence({ ...base, min_percentage: 70, pool_min: 10 }, cls))
      .toBe("the top 3 at District level, scoring at least 70%, in groups of 10 or more students (every class, every olympiad)");
  });
  it("top percent for big school groups", () => {
    expect(ruleSentence({ ...base, level: "school", rule_type: "top_percent", value: 10, pool_min: 31, min_percentage: 60, class_code: "06", olympiad_code: "MPO" }, cls))
      .toBe("the top 10% at School level, scoring at least 60%, in groups of 31 or more students (Class 6, Maths)");
  });
  it("a size range and an upper limit", () => {
    expect(ruleSentence({ ...base, pool_min: 11, pool_max: 30 }, cls)).toContain("in groups of 11 to 30 students");
    expect(ruleSentence({ ...base, pool_max: 9, value: 1 }, cls)).toContain("the top 1 at District level, in groups of up to 9 students");
  });
  it("minimum-percentage rules don't repeat the floor", () => {
    expect(ruleSentence({ ...base, rule_type: "min_percentage", value: 80, min_percentage: 50 }, cls))
      .toBe("everyone who scores 80% or more (every class, every olympiad)");
  });
});
