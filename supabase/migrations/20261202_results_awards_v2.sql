-- Awards v2: rules can combine a rank with a minimum score, give "top X%", and apply only to
-- groups of a given size (tiers such as 1-10 students -> top 1, 11-30 -> top 3, over 30 -> top 10%).
-- Allotting also reports ties of more than 10 students on one awarded rank, for a person to decide.
-- Plus a read-only "top students" list filtered by level (All-India / state / district / school).

-- 1. Rule columns ------------------------------------------------------------
ALTER TABLE public.result_award_rules
  ADD COLUMN IF NOT EXISTS min_percentage numeric,
  ADD COLUMN IF NOT EXISTS pool_min integer,
  ADD COLUMN IF NOT EXISTS pool_max integer;

ALTER TABLE public.result_award_rules
  DROP CONSTRAINT IF EXISTS result_award_rules_rule_type_check,
  DROP CONSTRAINT IF EXISTS result_award_rules_value_kind_check;

ALTER TABLE public.result_award_rules
  ADD CONSTRAINT result_award_rules_rule_type_check
    CHECK (rule_type IN ('top_n', 'min_percentage', 'top_percent')),
  ADD CONSTRAINT result_award_rules_value_kind_check
    CHECK ((rule_type = 'top_n' AND value = trunc(value))
        OR (rule_type IN ('min_percentage', 'top_percent') AND value <= 100)),
  ADD CONSTRAINT result_award_rules_min_percentage_check
    CHECK (min_percentage IS NULL OR (min_percentage >= 0 AND min_percentage <= 100)),
  ADD CONSTRAINT result_award_rules_pool_check
    CHECK ((pool_min IS NULL OR pool_min >= 1) AND (pool_max IS NULL OR pool_max >= 1)
       AND (pool_min IS NULL OR pool_max IS NULL OR pool_min <= pool_max));

-- 2. Allot -------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.results_allot_awards(p_project_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_deleted int;
  v_res     jsonb;
BEGIN
  IF NOT public.is_manager_or_superadmin() THEN
    RAISE EXCEPTION 'Only managers can do this.';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('results_awards|' || p_project_id::text, 0));

  CREATE TEMPORARY TABLE IF NOT EXISTS results_award_hits (
    rule_id uuid, award_name text, sort_order int, enrollment_id uuid,
    level text, scope text, class_code text, olympiad_code text, rk bigint
  ) ON COMMIT DROP;
  CREATE TEMPORARY TABLE IF NOT EXISTS results_award_want (
    enrollment_id uuid, award_name text, rule_id uuid
  ) ON COMMIT DROP;
  TRUNCATE pg_temp.results_award_hits;
  TRUNCATE pg_temp.results_award_want;

  INSERT INTO pg_temp.results_award_hits
  WITH excluded AS (
    SELECT DISTINCT f.school_id FROM public.result_integrity_flags f
     WHERE f.project_id = p_project_id AND f.status = 'verified'
  ),
  elig AS (
    SELECT rs.* FROM public.result_scores rs
     WHERE rs.project_id = p_project_id
       AND (rs.school_id IS NULL OR rs.school_id NOT IN (SELECT excluded.school_id FROM excluded))
  )
  SELECT r.id, btrim(r.award_name), r.sort_order, y.enrollment_id, r.level, y.scope, y.class_code, y.olympiad_code, y.rk
    FROM public.result_award_rules r
   CROSS JOIN LATERAL (
          SELECT z.*,
                 rank()   OVER (PARTITION BY z.class_code, z.olympiad_code, z.scope ORDER BY z.total DESC) AS rk,
                 count(*) OVER (PARTITION BY z.class_code, z.olympiad_code, z.scope) AS pool
            FROM (SELECT e.enrollment_id, e.percentage, e.total, e.class_code, e.olympiad_code,
                         CASE r.level WHEN 'national' THEN ''
                                      WHEN 'state'    THEN e.state_code
                                      WHEN 'district' THEN e.district_key
                                      ELSE e.school_id::text END AS scope
                    FROM elig e
                   WHERE (r.class_code IS NULL OR e.class_code = r.class_code)
                     AND (r.olympiad_code IS NULL OR e.olympiad_code = r.olympiad_code)
                     AND (r.level <> 'school' OR e.school_id IS NOT NULL)) z
        ) y
   WHERE r.project_id = p_project_id
     AND (r.pool_min IS NULL OR y.pool >= r.pool_min)
     AND (r.pool_max IS NULL OR y.pool <= r.pool_max)
     AND (r.min_percentage IS NULL OR y.percentage >= r.min_percentage)
     AND ((r.rule_type = 'top_n'          AND y.rk <= r.value)
       OR (r.rule_type = 'min_percentage' AND y.percentage >= r.value)
       OR (r.rule_type = 'top_percent'    AND y.rk <= GREATEST(1, ceil(y.pool * r.value / 100.0))));

  -- Highest award only: the rule listed first wins for each student and subject (enrolment).
  INSERT INTO pg_temp.results_award_want
  SELECT DISTINCT ON (h.enrollment_id) h.enrollment_id, h.award_name, h.rule_id
    FROM pg_temp.results_award_hits h
   ORDER BY h.enrollment_id, h.sort_order, h.award_name, h.rule_id;

  -- 1. Drop rule rows that match no wanted award (by rule or by name) for that student.
  DELETE FROM public.result_awards a
   WHERE a.project_id = p_project_id
     AND a.source = 'rule'
     AND NOT EXISTS (SELECT 1 FROM pg_temp.results_award_want w
                      WHERE w.enrollment_id = a.enrollment_id
                        AND (w.rule_id = a.rule_id OR w.award_name = a.award_name));
  GET DIAGNOSTICS v_deleted = ROW_COUNT;

  -- 2. If a student has both a row from the wanted rule and a same-name row from another
  --    rule, keep the wanted rule's row (it carries any "removed" decision).
  DELETE FROM public.result_awards a
   USING pg_temp.results_award_want w
   WHERE a.project_id = p_project_id
     AND a.source = 'rule'
     AND w.enrollment_id = a.enrollment_id
     AND a.rule_id IS DISTINCT FROM w.rule_id
     AND EXISTS (SELECT 1 FROM public.result_awards b
                  WHERE b.project_id = p_project_id AND b.source = 'rule'
                    AND b.enrollment_id = a.enrollment_id AND b.rule_id = w.rule_id);

  -- 3. Bring the kept rows up to date (a renamed rule renames its awards; removed stays).
  UPDATE public.result_awards a
     SET award_name = w.award_name, rule_id = w.rule_id
    FROM pg_temp.results_award_want w
   WHERE a.project_id = p_project_id
     AND a.source = 'rule'
     AND w.enrollment_id = a.enrollment_id
     AND (w.rule_id = a.rule_id OR w.award_name = a.award_name)
     AND (a.award_name, a.rule_id) IS DISTINCT FROM (w.award_name, w.rule_id);

  -- 4. New awards.
  INSERT INTO public.result_awards (project_id, enrollment_id, award_name, source, rule_id)
  SELECT p_project_id, w.enrollment_id, w.award_name, 'rule', w.rule_id
    FROM pg_temp.results_award_want w
   WHERE NOT EXISTS (SELECT 1 FROM public.result_awards a
                      WHERE a.project_id = p_project_id AND a.source = 'rule'
                        AND a.enrollment_id = w.enrollment_id)
  ON CONFLICT (project_id, enrollment_id, award_name) WHERE source = 'rule' DO NOTHING;

  SELECT jsonb_build_object(
           'awarded', (SELECT count(*) FROM public.result_awards a
                        WHERE a.project_id = p_project_id AND a.source = 'rule' AND NOT a.removed),
           'removedKept', (SELECT count(*) FROM public.result_awards a
                            WHERE a.project_id = p_project_id AND a.source = 'rule' AND a.removed),
           'deleted', v_deleted,
           'byAward', COALESCE((SELECT jsonb_agg(jsonb_build_object('award', z.award_name, 'students', z.k)
                                                 ORDER BY z.so, z.award_name)
                                  FROM (SELECT a.award_name, count(*) AS k,
                                               min(COALESCE(r.sort_order, 2147483647)) AS so
                                          FROM public.result_awards a
                                          LEFT JOIN public.result_award_rules r ON r.id = a.rule_id
                                         WHERE a.project_id = p_project_id AND a.source = 'rule' AND NOT a.removed
                                         GROUP BY a.award_name) z), '[]'::jsonb),
           -- More than 10 students sharing one awarded rank in one group: listed for a person to decide.
           'bigTies', COALESCE((SELECT jsonb_agg(jsonb_build_object(
                                         'award', t.award_name, 'level', t.level, 'classCode', t.class_code,
                                         'olympiad', t.olympiad_code, 'rank', t.rk, 'students', t.k,
                                         'scope', CASE t.level WHEN 'national' THEN 'All-India'
                                                    WHEN 'state' THEN (SELECT s.state_name FROM public.state_codes s WHERE s.state_code = t.scope LIMIT 1)
                                                    WHEN 'district' THEN (SELECT d.district_name FROM public.district_codes d
                                                                           WHERE d.state_code = left(t.scope, 2) AND d.district_code ~ '^[0-9]+$'
                                                                             AND d.district_code::int = NULLIF(right(t.scope, 2), '')::int LIMIT 1)
                                                    ELSE (SELECT sc.school_name FROM public.schools sc WHERE sc.id::text = t.scope) END)
                                       ORDER BY t.award_name, t.class_code, t.olympiad_code)
                                  FROM (SELECT h.award_name, h.level, h.scope, h.class_code, h.olympiad_code, h.rk, count(*) AS k
                                          FROM pg_temp.results_award_hits h
                                          JOIN pg_temp.results_award_want w ON w.enrollment_id = h.enrollment_id AND w.rule_id = h.rule_id
                                         GROUP BY 1, 2, 3, 4, 5, 6
                                        HAVING count(*) > 10) t), '[]'::jsonb),
           'manualReview', COALESCE((SELECT jsonb_agg(jsonb_build_object('schoolId', z.school_id,
                                                                         'schoolName', sc.school_name,
                                                                         'verifiedFlags', z.k)
                                                      ORDER BY sc.school_name, z.school_id)
                                       FROM (SELECT f.school_id, count(*) AS k
                                               FROM public.result_integrity_flags f
                                              WHERE f.project_id = p_project_id AND f.status = 'verified'
                                              GROUP BY f.school_id) z
                                       LEFT JOIN public.schools sc ON sc.id = z.school_id), '[]'::jsonb))
    INTO v_res;
  TRUNCATE pg_temp.results_award_hits;
  TRUNCATE pg_temp.results_award_want;
  RETURN v_res;
END
$function$;

-- 3. Top students (read-only) -------------------------------------------------
-- Ranks within class x olympiad at the chosen level; optional scope (a state code, district key
-- or school id), top N, top X% of each group, and a minimum score. Paged; total_count on every row.
CREATE OR REPLACE FUNCTION public.results_top_students(
  p_project_id uuid, p_level text, p_scope text DEFAULT NULL,
  p_class_code text DEFAULT NULL, p_olympiad_code text DEFAULT NULL,
  p_top_n integer DEFAULT NULL, p_top_percent numeric DEFAULT NULL, p_min_percentage numeric DEFAULT NULL,
  p_limit integer DEFAULT 100, p_offset integer DEFAULT 0)
RETURNS TABLE(enrollment_id uuid, registration_number text, student_name text, school_name text,
              class_code text, olympiad_code text, state_name text, district_name text,
              total numeric, percentage numeric, rank_in_group integer, group_size integer,
              awards text, total_count bigint)
LANGUAGE sql
STABLE
SET search_path TO 'public'
AS $function$
  WITH base AS (
    SELECT rs.enrollment_id, rs.school_id, rs.class_code, rs.olympiad_code, rs.state_code, rs.district_key,
           rs.total, rs.percentage,
           CASE p_level WHEN 'national' THEN '' WHEN 'state' THEN rs.state_code
                        WHEN 'district' THEN rs.district_key ELSE rs.school_id::text END AS scope
      FROM public.result_scores rs
     WHERE rs.project_id = p_project_id
       AND (p_class_code IS NULL OR rs.class_code = p_class_code)
       AND (p_olympiad_code IS NULL OR rs.olympiad_code = p_olympiad_code)
  ), ranked AS (
    SELECT b.*,
           rank()   OVER (PARTITION BY b.class_code, b.olympiad_code, b.scope ORDER BY b.total DESC) AS rk,
           count(*) OVER (PARTITION BY b.class_code, b.olympiad_code, b.scope) AS pool
      FROM base b
     WHERE b.scope IS NOT NULL
  ), picked AS (
    SELECT r.* FROM ranked r
     WHERE (p_scope IS NULL OR r.scope = p_scope)
       AND (p_top_n IS NULL OR r.rk <= p_top_n)
       AND (p_top_percent IS NULL OR r.rk <= GREATEST(1, ceil(r.pool * p_top_percent / 100.0)))
       AND (p_min_percentage IS NULL OR r.percentage >= p_min_percentage)
  )
  SELECT p.enrollment_id, pe.registration_number, st.student_name, sc.school_name,
         p.class_code, p.olympiad_code,
         (SELECT s.state_name FROM public.state_codes s WHERE s.state_code = p.state_code LIMIT 1),
         (SELECT d.district_name FROM public.district_codes d
           WHERE d.state_code = left(p.district_key, 2) AND d.district_code ~ '^[0-9]+$'
             AND d.district_code::int = NULLIF(right(p.district_key, 2), '')::int LIMIT 1),
         p.total, p.percentage, p.rk::int, p.pool::int,
         (SELECT string_agg(a.award_name, ', ' ORDER BY a.award_name) FROM public.result_awards a
           WHERE a.project_id = p_project_id AND a.enrollment_id = p.enrollment_id AND NOT a.removed),
         count(*) OVER ()
    FROM picked p
    JOIN public.portal_student_enrollments pe ON pe.id = p.enrollment_id
    JOIN public.portal_registered_students st ON st.id = pe.student_id
    LEFT JOIN public.schools sc ON sc.id = p.school_id
   ORDER BY p.class_code, p.olympiad_code, p.scope, p.rk, pe.registration_number
   LIMIT LEAST(GREATEST(COALESCE(p_limit, 100), 1), 1000) OFFSET GREATEST(COALESCE(p_offset, 0), 0)
$function$;

-- States and districts that have results, for the filters.
CREATE OR REPLACE FUNCTION public.results_award_places(p_project_id uuid)
RETURNS TABLE(level text, scope text, label text, students bigint)
LANGUAGE sql
STABLE
SET search_path TO 'public'
AS $function$
  SELECT 'state', rs.state_code,
         COALESCE((SELECT s.state_name FROM public.state_codes s WHERE s.state_code = rs.state_code LIMIT 1), rs.state_code),
         count(*)
    FROM public.result_scores rs
   WHERE rs.project_id = p_project_id AND rs.state_code IS NOT NULL
   GROUP BY rs.state_code
  UNION ALL
  SELECT 'district', rs.district_key,
         COALESCE((SELECT d.district_name FROM public.district_codes d
                    WHERE d.state_code = left(rs.district_key, 2) AND d.district_code ~ '^[0-9]+$'
                      AND d.district_code::int = NULLIF(right(rs.district_key, 2), '')::int LIMIT 1), rs.district_key),
         count(*)
    FROM public.result_scores rs
   WHERE rs.project_id = p_project_id AND rs.district_key IS NOT NULL
   GROUP BY rs.district_key
   ORDER BY 1, 3
$function$;

REVOKE ALL ON FUNCTION public.results_top_students(uuid, text, text, text, text, integer, numeric, numeric, integer, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.results_top_students(uuid, text, text, text, text, integer, numeric, numeric, integer, integer) TO authenticated;
REVOKE ALL ON FUNCTION public.results_award_places(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.results_award_places(uuid) TO authenticated;

-- 4. Per-project award settings (the participation certificate's name changes year to year).
CREATE TABLE IF NOT EXISTS public.result_award_settings (
  project_id uuid PRIMARY KEY REFERENCES public.olympiad_projects(id),
  participation_name text NOT NULL DEFAULT 'Certificate of Appreciation' CHECK (btrim(participation_name) <> ''),
  updated_by uuid DEFAULT auth.uid(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.result_award_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.result_award_settings FROM anon;
GRANT SELECT, INSERT, UPDATE ON public.result_award_settings TO authenticated;
DROP POLICY IF EXISTS results_select_award_settings ON public.result_award_settings;
CREATE POLICY results_select_award_settings ON public.result_award_settings FOR SELECT TO authenticated USING (public.is_manager_or_superadmin());
DROP POLICY IF EXISTS results_insert_award_settings ON public.result_award_settings;
CREATE POLICY results_insert_award_settings ON public.result_award_settings FOR INSERT TO authenticated WITH CHECK (public.is_manager_or_superadmin());
DROP POLICY IF EXISTS results_update_award_settings ON public.result_award_settings;
CREATE POLICY results_update_award_settings ON public.result_award_settings FOR UPDATE TO authenticated
  USING (public.is_manager_or_superadmin()) WITH CHECK (public.is_manager_or_superadmin());
