-- Skill Analysis Report (2026): each question gets ONE subject skill, used for the report's
-- skill profile. questions.skill_category stays as the chapter (used for "Chapter by chapter").

create table if not exists public.result_report_skills (
  olympiad_code text not null,
  skill text not null,
  description text not null,
  sort_order int not null,
  primary key (olympiad_code, skill)
);

alter table public.result_report_skills enable row level security;

create policy "report skills readable by signed-in users"
  on public.result_report_skills for select to authenticated using (true);

insert into public.result_report_skills (olympiad_code, skill, description, sort_order) values
  ('MPO', 'Concept knowledge', 'Knows number facts and Maths terms', 1),
  ('MPO', 'Calculation', 'Works out answers accurately', 2),
  ('MPO', 'Understanding', 'Knows why a method works', 3),
  ('MPO', 'Interpretation', 'Reads graphs, charts and pictures', 4),
  ('MPO', 'Problem solving', 'Uses Maths in everyday word problems', 5),
  ('MPO', 'Logical reasoning', 'Finds patterns and missing numbers', 6),
  ('SPO', 'Concept knowledge', 'Knows science facts, terms and definitions', 1),
  ('SPO', 'Understanding', 'Knows why and how things happen', 2),
  ('SPO', 'Observation & interpretation', 'Reads diagrams, pictures and experiment set-ups', 3),
  ('SPO', 'Application in daily life', 'Uses science to make sensible everyday choices', 4),
  ('SPO', 'Scientific reasoning', 'Works out cause and effect, spots the odd one out', 5),
  ('EPO', 'Grammar', 'Uses tenses, parts of speech and sentence rules correctly', 1),
  ('EPO', 'Vocabulary', 'Knows word meanings, opposites and word families', 2),
  ('EPO', 'Reading & understanding', 'Understands passages, poems and what a text means', 3),
  ('EPO', 'Sentence building', 'Puts words and sentences in the right order', 4),
  ('EPO', 'Spelling & punctuation', 'Spells words and uses punctuation correctly', 5),
  ('EPO', 'Thinking & reasoning', 'Works out analogies, odd ones out and meaning from context', 6),
  ('GKSSPO', 'General awareness', 'Knows facts about India and the world', 1),
  ('GKSSPO', 'Understanding', 'Knows why things happen in history, civics and the environment', 2),
  ('GKSSPO', 'Map & picture reading', 'Reads maps, symbols and pictures', 3),
  ('GKSSPO', 'Everyday awareness', 'Knows about health, safety, money, transport and services in daily life', 4),
  ('GKSSPO', 'Connecting facts', 'Links people, places and events', 5),
  ('LRPO', 'Pattern recognition', 'Spots number, letter and figure patterns', 1),
  ('LRPO', 'Verbal reasoning', 'Solves analogies, classification and coding with words', 2),
  ('LRPO', 'Spatial reasoning', 'Pictures shapes, mirror images, directions and folding', 3),
  ('LRPO', 'Analytical puzzles', 'Solves ranking, calendar, clock and logic puzzles', 4),
  ('LRPO', 'Coding & series', 'Completes series and decodes number and letter codes', 5),
  ('LRPO', 'Everyday judgement', 'Chooses the sensible thing to do in real situations', 6)
on conflict (olympiad_code, skill) do update set description = excluded.description, sort_order = excluded.sort_order;

alter table public.questions add column if not exists report_skill text;
