# Skill Analysis Report (student, Class 3–8) — design

Approved by Goghul on 2026-12-09. Design reference: canvas https://claude.ai/artifact/T3whLrm3g7WusM79WQFx3S
(boards SAR-P1..P4 = Aiswanth J, high score; SAR2-P1..P4 = S S Kugan, low score). Final HTML of the 8 pages,
scripts and sample PDFs: `~/Desktop/Claude-workspace/report-design-2026/`.

## Why
Parents get a report that shows how their child thinks in each subject skill and exactly what to practise,
not just a score. Exams are written at the schools, so claims stay positive but careful: levels, not decimals;
no state/national percentiles.

## Downloads (School Results → school page)
| Button | Asks | Output |
|---|---|---|
| **Print reports** | A4 or A3 booklet | ONE PDF, every evaluated student of the school, order Class → Subject → roll |
| **Skill-report zip** | nothing | A4 only, `Class N/<Subject>/<Name> - <roll>.pdf` |

Both show a progress bar with Cancel. PDFs are normal (vector), **greyscale only** (DeviceGray, so a colour
Xerox uses black toner only), **never encrypted** (a test fails if a PDF has /Encrypt). Target printer: Xerox
AltaLink C8000 series.

- A4: 4 pages per student, 1-2-3-4.
- A3 booklet: one A3 landscape sheet per student. Front = page 4 | page 1 (upright). Back = page 2 | page 3
  **rotated 180°**, so duplex with the default "flip on long edge" prints right in one go.

## Pages (A4, 794×1123 px design grid; never cut content)
1. **Header** (title "Skill Analysis Report", B&W tagline logo right), name, class · school, roll, "<Name> in one line"
   (AI). Section 1 **Skill profile**: horizontal bar per skill (bar length = share right, no numbers printed,
   dashed guides at 40/55/70/85, level names on the axis) + level symbol + level name; **Exam habits** rows
   (Attempting every question, Careful reading, One answer per question) with symbol + level; 2 cards
   ("What <Name> does best", "Next skill to build"); Levels legend above footer.
2. Section 2 **Skill analysis**: per skill — name · description, symbol + level, "✓ What <Name> does well:" and
   "→ Next step:" with question numbers (AI). Then **Chapter by chapter**: chapters (questions.skill_category)
   with ≥3 questions, 2 columns, strongest first, symbol + level + "Revisit Qx, Qy, Qz" (≤3 wrong) or
   "Every question right"; chapters with <3 questions → "Also in the paper: …". Levels legend.
3. Section 3 **Concepts to focus on**: one sample question per weak concept (up to 6, most marks to gain first):
   text questions printed with 4 options (right = thick solid border "✓ Right answer", child's = dashed
   "<Name> chose") + "Why:" (questions.ai_reason, cleaned); picture questions → short card pointing to the
   question paper. Then **1–2 "✓ Well done" cards** (hard questions the child got right; add the 2nd only if it
   fits; text questions with a confirmed key only). **Exam details**: marks, questions attempted, school rank or
   topper line (rules below), "Solved N questions that most students found hard: …".
4. Section 4 **The next 4 weeks**: 2 "Build" cards (skill, "Now: <level>", 10 minutes a day), "Keep strong",
   **Week by week** table (4 rows: focus · every day 10 min · on Sunday redo Qs / timed set), "You'll know it's
   working when …", "Talk with <Name>" (3 questions), "Track the change" (redo 4 Qs, Now solved __ of 4),
   **Practise with** ("<Subject> Plus Olympiad Book, Class N: the <A> and <B> chapters. Ask the school for a
   copy." — A/B = the 2 lowest chapters; book chapter titles mapped once Goghul sends contents pages), closing
   note "one paper written at school… a guide, not a judgement".

## Levels (skills, chapters, exam habits)
| Level | Symbol (B&W) | Share right |
|---|---|---|
| 5 Advanced | filled hexagon | ≥ 85% |
| 4 Secure | outline hexagon | 70–84% |
| 3 Developing | outline diamond | 55–69% |
| 2 Emerging | outline triangle | 40–54% |
| 1 Beginning | outline circle | < 40% |

Skills with < 3 questions are not given a level. No band words (Excellent/Good…) anywhere. No counts per skill.
"Hard" / "easy" questions = from all takers of the paper (linked Slot 2 papers included).

## Skills
Each question has ONE `questions.report_skill` from `result_report_skills` (5–6 per subject: Maths, Science,
English, GK & Social, Reasoning). `questions.skill_category` stays the chapter. Tags are stored on the Slot 1 (base) papers only: a guard blocks
edits to linked Slot 2 questions and `results_copy_questions` does not copy `report_skill`, so the generator reads
tags from `coalesce(paper.linked_from_paper_id, paper.id)` by question number. All 1,650 base questions tagged
2026-12-09 (source JSON: `~/Desktop/Claude-workspace/report-design-2026/tags/`). Skill sets: Maths 6, English 6,
Science 5, GK 5 (Everyday awareness replaced Current affairs), Reasoning 6 (Everyday judgement added).

## School rank (group = same school × class × olympiad, linked papers included)
- group ≥ 5: "School rank: 3rd in Class 5 Science" only if rank ≤ 10 AND rank ≤ group/2 AND score ≥ 50%. No "of N".
- group 3–4: rank-1 student (≥ 50%) gets "Highest marks in the school for Class 4 Maths" ("Joint highest…" on ties).
- group 1–2: nothing. Otherwise the tile shows "Questions attempted".

## Writing rules (AI and fixed text)
Parent is the reader; name only, never he/she; no over-precise or comparative claims; page-1 text never calls
a skill a strength unless page 2 rates it Advanced/Secure; hard questions solved = "a good sign to build on";
never "mistake"/"lost" (use "marks to gain"); no Tamil. Length caps: one line ≤ 140 chars, card text ≤ 300.

## AI (credit-efficient, no quality loss)
- **Model: Claude Sonnet 5.5** (`claude-sonnet-5-5`), prompt v5, effort medium — Goghul's decision 2026-12-09 after a blind
  test of 137 real papers (Sonnet 1/137 students rule-flagged vs Haiku 16/137). Cost ≈ ₹3,000 for 5,030 papers via the
  Batch API (50% off, any time of day; no night pricing). Prompt + input builder + checker:
  `~/Desktop/Claude-workspace/report-design-2026/ai/` (prompt_v5.md, build_inputs.py, validate.py).
- Question skill tags: done in Claude Code sessions (no API credits), reviewed.
- Paper library, once per paper × skill (~150 calls): home activity, week focus, talk question, keep-strong tip,
  "you'll know it's working when".
- Per student, the only per-student call: one line + per skill does-well/next-step (+ the 2 cards). Input =
  levels + right/wrong question numbers per skill with short sub-skill descriptors; no names. Batch API (half
  price), paper context in a cached prefix, JSON output, validator (pronouns, length, strength consistency),
  retry only failures, skip students whose basis hash is unchanged (result_feedback.basis_hash).
- Cost estimate shown to Goghul before any run.

## Not in scope
LKG–Class 2 reports, school analysis report (separate design), sending to parents.
