import { assertEquals } from "https://deno.land/std@0.190.0/testing/asserts.ts";
import { check, varietyRewrites } from "./checks.ts";

// Real AI outputs (Sonnet v7 + Haiku v5 answers checked against v7 inputs, so many cases have issues);
// "expected" is what the tested Python checker reported.
const cases = JSON.parse(await Deno.readTextFile(new URL("./check_fixtures.json", import.meta.url)));

Deno.test("check reports the same issues as the reference checker", () => {
  // One deliberate change since: the modest-praise word check no longer looks at next / next_step.
  const praiseInNext = /^(next|.+\.next_step): '.+' with modest praise level$/;
  for (const c of cases) assertEquals(check(c.input, c.out), c.expected.filter((x: string) => !praiseInNext.test(x)));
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
