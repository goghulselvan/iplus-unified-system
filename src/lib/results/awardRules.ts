import type { AwardLevel, AwardRule } from "@/hooks/results/usePhase47";
import { OLYMPIAD_NAMES, type OlympiadCode } from "@/lib/results/paperRules";

export const AWARD_LEVELS: Record<AwardLevel, string> = { national: "All-India", state: "State", district: "District", school: "School" };

/** A rule in plain English, e.g. "the top 3 at District level, scoring at least 70%, in groups of 10 or more students (Class 6, Maths)". */
export function ruleSentence(r: AwardRule, className: (c: string) => string) {
  const who = [r.class_code ? className(r.class_code) : "every class", r.olympiad_code ? OLYMPIAD_NAMES[r.olympiad_code as OlympiadCode] : "every olympiad"].join(", ");
  const what = r.rule_type === "top_n" ? `the top ${r.value} at ${AWARD_LEVELS[r.level]} level`
    : r.rule_type === "top_percent" ? `the top ${r.value}% at ${AWARD_LEVELS[r.level]} level`
    : `everyone who scores ${r.value}% or more`;
  const floor = r.min_percentage != null && r.rule_type !== "min_percentage" ? `, scoring at least ${r.min_percentage}%` : "";
  const size = r.pool_min != null && r.pool_max != null ? `, in groups of ${r.pool_min} to ${r.pool_max} students`
    : r.pool_min != null ? `, in groups of ${r.pool_min} or more students`
    : r.pool_max != null ? `, in groups of up to ${r.pool_max} students` : "";
  return `${what}${floor}${size} (${who})`;
}

