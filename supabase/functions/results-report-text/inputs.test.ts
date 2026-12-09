import { assertEquals } from "https://deno.land/std@0.190.0/testing/asserts.ts";
import { buildInput, pyRound } from "./inputs.ts";

// Real Vijay Vidyalaya students; "expected" is what the tested Python reference produced.
const fixtures = JSON.parse(await Deno.readTextFile(new URL("./fixtures.json", import.meta.url)));

Deno.test("buildInput gives the same text as the tested reference", () => {
  for (const f of fixtures) {
    const pct = new Map<number, number>(Object.entries(f.pct).map(([n, p]) => [Number(n), p as number]));
    const got = buildInput(f.row, f.paper, pct);
    assertEquals(got.text, f.expected.text, `student ${f.row.enrollmentId}`);
    assertEquals(got.skills, f.expected.skills);
  }
});

Deno.test("pyRound rounds halves to even like Python", () => {
  assertEquals([pyRound(0.5), pyRound(1.5), pyRound(2.5), pyRound(70.4), pyRound(69.6)], [0, 2, 2, 70, 70]);
});
