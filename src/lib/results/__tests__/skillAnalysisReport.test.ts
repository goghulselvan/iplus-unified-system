import { describe, expect, it } from "vitest";
import fs from "fs";
import zlib from "zlib";
import { buildModel, cleanReason, displayName, firstName, level, type SarQuestion, type SarStudent } from "@/lib/results/pdf/sar/model";
import { FONT_FILES, makeSarPrint, makeSarSingle, type SarResources } from "@/lib/results/pdf/sar";
import type { Font } from "@/lib/results/pdf/sar/render";

const SKILLS = ["Concept knowledge", "Understanding", "Observation & interpretation", "Application in daily life", "Scientific reasoning"];

function student(over: Partial<SarStudent> = {}, rightUpTo = 30): SarStudent {
  const questions: SarQuestion[] = Array.from({ length: 50 }, (_, i) => ({
    n: i + 1, text: `Which of these is example ${i + 1}?`, figure: i === 9, options: ["Alpha", "Beta", "Gamma", "Delta"],
    correct: "A", also: null, grace: false, skill: SKILLS[i % 5], description: `idea ${i % 7}`, chapter: `Chapter ${i % 4}`,
    reason: "Alpha is the only one that fits, so option a is correct.", pct: i < 5 ? 20 : 60,
  }));
  return {
    enrollmentId: "e1", name: "S S KAVYA", roll: "3-33-38-08-05-006", classCode: "05", olympiadCode: "SPO", schoolName: "Test School",
    answers: questions.map((q) => (q.n <= rightUpTo ? "A" : q.n === 50 ? "" : "B")), total: rightUpTo, max: 50, percentage: (rightUpTo / 50) * 100,
    rankSchool: 2, groupSize: 12, tiedTop: false,
    text: {
      one_line: "{NAME} reads diagrams well.", best: "{NAME} shows care.", next: "The next step for {NAME} is daily-life science.",
      skills: SKILLS.map((s) => ({ skill: s, does_well: `{NAME} got Q1 right in ${s}.`, next_step: "Work on Q31." })),
    },
    questions, skillInfo: SKILLS.map((s) => ({ skill: s, description: `About ${s}` })),
    ...over,
  };
}

const resources = (): SarResources => {
  const fonts = Object.fromEntries((Object.keys(FONT_FILES) as Font[]).map((k) => [k, fs.readFileSync(`public/fonts/report/${FONT_FILES[k]}`).toString("base64")])) as Record<Font, string>;
  const logo = fs.readFileSync("src/assets/iplus-logo-bw-tagline.png");
  return { fonts, assets: { logo: { data: `data:image/png;base64,${logo.toString("base64")}`, w: logo.readUInt32BE(16), h: logo.readUInt32BE(20) } } };
};

describe("Skill Analysis Report rules", () => {
  it("names: title case for capitals, first name skips initials", () => {
    expect(displayName("S S KAVYA")).toBe("S S Kavya");
    expect(firstName("S S Kavya")).toBe("Kavya");
    expect(firstName("Aiswanth J")).toBe("Aiswanth");
  });

  it("levels follow the 85/70/55/40 cut-offs", () => {
    expect([90, 85, 84, 70, 69, 55, 54, 40, 39].map(level)).toEqual(
      ["Advanced", "Advanced", "Secure", "Secure", "Developing", "Developing", "Emerging", "Emerging", "Beginning"]);
  });

  it("fills the name, orders skills strongest first and words the habits", () => {
    const m = buildModel(student());
    expect(m.oneLine).toBe("Kavya reads diagrams well.");
    expect(m.skills.map((s) => s.share)).toEqual([...m.skills.map((s) => s.share)].sort((a, b) => b - a));
    expect(m.habits[0].note).toBe("One question was left blank.");
    expect(m.exam).toContainEqual({ label: "School rank", value: "2nd in Class 5 Science" });
  });

  it("school rank only for the top half, top 10 and 50% or more", () => {
    const noRank = (o: Partial<SarStudent>) => !buildModel(student(o)).exam.some((e) => e.label === "School rank" || e.label === "In the school");
    expect(noRank({ rankSchool: 7, groupSize: 12 })).toBe(true);
    expect(noRank({ rankSchool: 2, groupSize: 12, percentage: 48 })).toBe(true);
    expect(noRank({ rankSchool: 1, groupSize: 2 })).toBe(true);
    expect(buildModel(student({ rankSchool: 1, groupSize: 3, tiedTop: true })).exam).toContainEqual({ label: "In the school", value: "Joint highest marks for Class 5 Science" });
  });

  it("concept cards come from wrong answers; picture questions point to the paper", () => {
    const m = buildModel(student({}, 9)); // Q10 (a picture question) is wrong
    expect(m.concepts.length).toBeGreaterThan(0);
    expect(m.concepts.every((c) => c.options.some((o) => o.state === "right"))).toBe(true);
    expect(m.concepts.find((c) => c.n === 10)?.picture ?? true).toBe(true);
    expect(cleanReason("Alpha fits, so option a is correct.")).toBe("Alpha fits.");
  });
});

describe("Skill Analysis Report PDFs", () => {
  const r = resources();
  const contentOps = async (blob: Blob) => {
    const d = Buffer.from(await blob.arrayBuffer());
    const ops = new Set<string>();
    let text = "";
    for (const m of d.toString("latin1").matchAll(/stream\r?\n([\s\S]*?)\r?\nendstream/g)) {
      let t: string;
      try { t = zlib.inflateSync(Buffer.from(m[1], "latin1")).toString("latin1"); } catch { continue; }
      text += t;
      for (const op of [" rg", " RG", " k", " K"]) if (t.includes(`${op}\n`)) ops.add(op.trim());
    }
    return { raw: d.toString("latin1"), ops, text };
  };

  it("A4: 4 pages, never encrypted, greyscale only", async () => {
    const { blob } = makeSarSingle(student(), r);
    const { raw, ops } = await contentOps(blob);
    expect(raw).not.toContain("/Encrypt");
    expect(raw).not.toContain("/DeviceRGB");
    expect([...ops]).toEqual([]);
    expect(raw.match(/\/Type \/Page\b/g)?.length).toBe(4);
  });

  it("A3 booklet: two landscape sheets per student", async () => {
    const { blob } = await makeSarPrint([student(), student({ enrollmentId: "e2" }, 45)], r, "a3");
    const { raw, text } = await contentOps(blob);
    expect(raw.match(/\/Type \/Page\b/g)?.length).toBe(4);
    expect(raw).toMatch(/\/MediaBox \[0 0 1190\.\d+ 841\.\d+\]/);
    expect(text).toContain("q -1 0 0 -1 "); // back of each sheet is upside down
  });
});
