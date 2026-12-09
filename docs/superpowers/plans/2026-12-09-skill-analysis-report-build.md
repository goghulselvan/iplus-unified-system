# Skill Analysis Report — build plan

Spec: `docs/superpowers/specs/2026-12-09-skill-analysis-report-design.md`. Reference implementation of the AI part
(tested on 137 real papers): `~/Desktop/Claude-workspace/report-design-2026/ai/` — `build_inputs.py` (input builder),
`prompt_v7.md` (final prompt), `validate.py` (rule checker), `variety.py` (school variety check).

## Global constraints
- Model `claude-sonnet-5-5`, effort `medium`, `max_tokens` 6000, structured output (JSON schema per student), Message
  Batches API, system prompt cached. Names never leave our servers (`{NAME}` placeholder, filled at render time).
- Skill tags read from the base paper: `coalesce(paper.linked_from_paper_id, paper.id)`.
- Openers / praise phrases / does_well picks rotate by the student's position in the class list (same base paper +
  same school, ordered by enrollment id).
- Text is written once per student and only rewritten when its basis hash (answers + keys + tags) changes.
- PDFs: greyscale (DeviceGray), never encrypted, every page measured; A3 booklet back side rotated 180°.
- Migrations are shown to Goghul and applied only after his yes. Frontend deploy = manual zip (see deployment memory).

## Tasks
1. **DB** — migration `20261210_results_report_text.sql`: table `result_report_text` (enrollment_id PK → enrollments,
   project_id, school_id, text jsonb, model, prompt_version, basis_hash, batch_id → result_ai_batches, checks jsonb,
   created_at), RLS read for managers/superadmin; RPC `results_report_inputs(project, school)` returning per student:
   base paper, class, olympiad, answers, rank in class list; RPC `results_report_ready_schools(project)` = schools with
   Class 3–8 students and no pending Class 3–8 result. Keep the old `result_feedback` untouched.
2. **Edge function `results-report-text`** — port `build_inputs.py`, `prompt_v7.md`, `validate.py`, `variety.py` to TS
   (Deno tests from the Python fixtures). Actions: `prepare` (school → submit batch for students whose text is missing
   or outdated), `collect` (poll + store passing results; failed or variety-flagged students go into one retry batch;
   after 2 retries mark them for review), `sweep` (all ready schools; called by cron). Auth: manager/superadmin JWT for
   prepare/collect; sweep only with the service role.
3. **Night sweep** — `pg_cron` job at 22:00 IST calling `sweep` via `net.http_post` with the service key from Vault, plus
   a collect job every 15 minutes while batches are open.
4. **Report renderer** — `src/lib/results/pdf/skillAnalysisReport.ts`: jsPDF, Sora + Hanken Grotesk embedded, exact
   canvas design (4 pages), level symbols, chapter by chapter, Well done cards (fit-based), school rank rule, book
   card; greyscale colours only; page-fit check (shorten optional lines → smaller font → fail loudly). A3 booklet via
   pdf-lib (front p4|p1, back p2|p3 rotated 180°). Test: no /Encrypt, 4 pages, no overflow, DeviceGray only.
5. **School page** — "Prepare reports" (status: not started / writing / ready / N need review), "Print reports" (A4 or
   A3 booklet → one PDF, Class → Subject → roll), "Skill-report zip" (A4, `Class N/<Subject>/<Name> - <roll>.pdf`),
   both with progress + cancel. Replaces the old skill-report zip.
6. **Verify on Casa Di Mir + Vijay Vidyalaya** — compare against the canvas, test-print A3 on the AltaLink, then deploy.
7. **Clean-up** — remove the temporary `results-report-sample` function (ask first).
