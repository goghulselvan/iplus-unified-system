import { assertEquals } from "https://deno.land/std@0.190.0/testing/asserts.ts";
import { check, varietyRewrites } from "./checks.ts";

// Real AI outputs (Sonnet v7 + Haiku v5 answers checked against v7 inputs, so many cases have issues);
// "expected" is what the tested Python checker reported.
const cases = JSON.parse(await Deno.readTextFile(new URL("./check_fixtures.json", import.meta.url)));

Deno.test("check reports the same issues as the reference checker", () => {
  // One deliberate change since: the modest-praise word check no longer looks at next / next_step.
  // Two deliberate changes since: the modest-praise word check no longer looks at next / next_step, and the new
  // "calls Qn hard" check (not in the reference) is left out of the comparison.
  const praiseInNext = /^(next|.+\.next_step): '.+' with modest praise level$/;
  for (const c of cases) {
    const got = check(c.input, c.out).filter((x) => !/: calls Q[\d, Q]+ hard, but it is not one of the questions most students found hard$/.test(x));
    assertEquals(got, c.expected.filter((x: string) => !praiseInNext.test(x)));
  }
});

Deno.test("flags 'most students found hard' on a question that was not tagged hard", () => {
  const input = "Skill: Calculation | Level: Secure\n  Right: Q4 adding (most found it hard); Q9 subtracting (most got it right)";
  const out = (dw: string) => ({ one_line: "x", best: "b", next: "n", skills: [{ skill: "Calculation", does_well: dw, next_step: "" }] });
  const flagged = (dw: string) => check(input, out(dw)).some((i) => i.includes("not one of the questions most students found hard"));
  assertEquals(flagged("{NAME} subtracted well (Q9), a question most students found hard."), true);
  assertEquals(flagged("{NAME} added well (Q4), a question most students found hard."), false);
  assertEquals(flagged("{NAME} subtracted (Q9) and added (Q4), a question most students found hard."), false);
});

Deno.test("varietyRewrites flags the later classmate sharing an identical sentence", () => {
  const t = (line: string) => ({ one_line: line, best: "b", next: "n", skills: [] });
  const r = varietyRewrites([
    { id: "a", basePaper: "p", rank: 0, text: t("Same sentence.") },
    { id: "b", basePaper: "p", rank: 1, text: t("same  sentence.") },
    { id: "c", basePaper: "q", rank: 0, text: t("Same sentence.") },
  ]);
  assertEquals([...r], ["b"]);
});

Deno.test("his/her about a named person is allowed, about the child is not", () => {
  const out = (ns: string) => ({ one_line: "x", best: "b", next: "n", skills: [{ skill: "Connecting facts", does_well: "", next_step: ns }] });
  const flagged = (ns: string) => check("", out(ns)).some((i) => i.includes("pronoun"));
  assertEquals(flagged("Look again at Sarojini Naidu and her title (Q29)."), false);
  assertEquals(flagged("Next, practise why Ashoka changed his path (Q23)."), false);
  assertEquals(flagged("Next, {NAME} should check her answers (Q5)."), true);
  assertEquals(flagged("She did well on Q5."), true);
});
