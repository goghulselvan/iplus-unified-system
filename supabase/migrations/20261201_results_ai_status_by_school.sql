-- AI column on School Results: per school, how many evaluated students have up-to-date
-- feedback, and whether the school analysis exists / is outdated. Read-only; one call
-- for the whole list. Security invoker, so the caller's RLS on result_scores applies.
CREATE OR REPLACE FUNCTION public.results_ai_status_by_school(p_project_id uuid)
RETURNS TABLE(school_id uuid, scored int, with_feedback int, has_analysis boolean, analysis_outdated boolean)
LANGUAGE sql
STABLE
SET search_path TO 'public'
AS $function$
  WITH st AS (
    SELECT rs.school_id, fs.has_feedback, fs.is_outdated
      FROM public.results_feedback_status(p_project_id, NULL) fs
      JOIN public.result_scores rs ON rs.enrollment_id = fs.enrollment_id AND rs.project_id = p_project_id
  ), agg AS (
    SELECT st.school_id,
           count(*)::int AS scored,
           (count(*) FILTER (WHERE st.has_feedback AND NOT st.is_outdated))::int AS with_feedback
      FROM st
     GROUP BY st.school_id
  )
  SELECT agg.school_id, agg.scored, agg.with_feedback,
         a.school_id IS NOT NULL, COALESCE(a.outdated, false)
    FROM agg
    LEFT JOIN public.result_school_analysis a ON a.school_id = agg.school_id AND a.project_id = p_project_id
$function$;

REVOKE ALL ON FUNCTION public.results_ai_status_by_school(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.results_ai_status_by_school(uuid) TO authenticated;
