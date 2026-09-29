import type { CategorySummaryRow, DashboardSummary } from '../../../shared/types.js';
import { num, query, queryOne, str } from '../db/pool.js';

/** ダッシュボード・月別集計のための集計クエリ。 */

export async function getDashboardSummary(currentUserId: number, today: string): Promise<DashboardSummary> {
  const row = await queryOne(
    `DECLARE @today date = @todayValue;
     DECLARE @monthStart date = DATEFROMPARTS(YEAR(@today), MONTH(@today), 1);
     DECLARE @nextMonth  date = DATEADD(month, 1, @monthStart);

     SELECT
       (SELECT COUNT(*) FROM dbo.v_task_list) AS total_count,
       (SELECT COUNT(*) FROM dbo.v_task_list WHERE status_kind = N'NOT_STARTED') AS not_started_count,
       (SELECT COUNT(*) FROM dbo.v_task_list WHERE status_kind = N'IN_PROGRESS') AS in_progress_count,
       (SELECT COUNT(*) FROM dbo.v_task_list WHERE status_kind = N'DONE')        AS done_count,
       (SELECT COUNT(*) FROM dbo.v_task_list WHERE status_kind = N'SUSPENDED')   AS suspended_count,
       (SELECT COUNT(*) FROM dbo.v_task_list WHERE status_kind = N'CANCELED')    AS canceled_count,
       (SELECT COUNT(*) FROM dbo.v_task_list WHERE delay_days > 0)               AS delayed_count,
       (SELECT COUNT(*) FROM dbo.v_task_list
         WHERE status_kind NOT IN (N'DONE', N'CANCELED')
           AND planned_end_date BETWEEN @today AND DATEADD(day, 7, @today))      AS due7_count,
       (SELECT COUNT(*) FROM dbo.v_task_list
         WHERE actual_end_date >= @monthStart AND actual_end_date < @nextMonth)  AS completed_this_month,
       (SELECT COUNT(*) FROM dbo.v_task_list
         WHERE created_at >= @monthStart AND created_at < @nextMonth)            AS created_this_month,
       (SELECT COUNT(*) FROM dbo.v_task_list
         WHERE assignee_user_id = @currentUserId
           AND status_kind NOT IN (N'DONE', N'CANCELED'))                        AS my_task_count,
       (SELECT COUNT(*) FROM dbo.t_task_comment c
          INNER JOIN dbo.t_task t ON t.task_id = c.task_id AND t.is_deleted = 0
          LEFT JOIN dbo.t_task_comment_read rd ON rd.task_id = c.task_id AND rd.user_id = @currentUserId
         WHERE c.is_deleted = 0 AND c.user_id <> @currentUserId
           AND (rd.last_read_comment_id IS NULL OR c.comment_id > rd.last_read_comment_id)) AS my_unread_count,
       (SELECT COUNT(*) FROM dbo.t_app WHERE is_active = 1)                       AS app_total,
       (SELECT COUNT(*) FROM dbo.t_app WHERE is_active = 1 AND lifecycle_status = N'PROD') AS app_prod,
       (SELECT COUNT(*) FROM dbo.t_app WHERE is_active = 1 AND risk_level = N'HIGH')       AS app_high_risk,
       (SELECT COUNT(*) FROM dbo.t_app WHERE is_active = 1 AND next_review_on < @today)    AS app_review_overdue,
       (SELECT ISNULL(SUM(v.estimate_hours), 0) FROM dbo.v_task_list v
         WHERE NOT EXISTS (SELECT 1 FROM dbo.t_task ct WHERE ct.parent_task_id = v.task_id AND ct.is_deleted = 0)) AS total_estimate,
       (SELECT ISNULL(SUM(v.actual_hours), 0)   FROM dbo.v_task_list v
         WHERE NOT EXISTS (SELECT 1 FROM dbo.t_task ct WHERE ct.parent_task_id = v.task_id AND ct.is_deleted = 0)) AS total_actual;`,
    { currentUserId, todayValue: today },
  );

  return {
    totalTaskCount: num(row?.total_count),
    notStartedCount: num(row?.not_started_count),
    inProgressCount: num(row?.in_progress_count),
    doneCount: num(row?.done_count),
    suspendedCount: num(row?.suspended_count),
    canceledCount: num(row?.canceled_count),
    delayedCount: num(row?.delayed_count),
    dueWithin7DaysCount: num(row?.due7_count),
    completedThisMonthCount: num(row?.completed_this_month),
    createdThisMonthCount: num(row?.created_this_month),
    myTaskCount: num(row?.my_task_count),
    myUnreadCommentCount: num(row?.my_unread_count),
    appTotalCount: num(row?.app_total),
    appInProductionCount: num(row?.app_prod),
    appHighRiskCount: num(row?.app_high_risk),
    appReviewOverdueCount: num(row?.app_review_overdue),
    totalEstimateHours: num(row?.total_estimate),
    totalActualHours: num(row?.total_actual),
  };
}

/** カテゴリ別の件数・工数（全期間、または年指定）。 */
export async function getCategorySummary(year: number | null): Promise<CategorySummaryRow[]> {
  const rows = await query(
    `SELECT c.category_id, c.category_name, c.color_hex,
            COUNT(v.task_id) AS total_count,
            SUM(CASE WHEN v.status_kind = N'DONE' THEN 1 ELSE 0 END)        AS done_count,
            SUM(CASE WHEN v.status_kind = N'IN_PROGRESS' THEN 1 ELSE 0 END) AS in_progress_count,
            SUM(CASE WHEN v.status_kind = N'NOT_STARTED' THEN 1 ELSE 0 END) AS not_started_count,
            SUM(CASE WHEN v.delay_days > 0 THEN 1 ELSE 0 END)               AS delayed_count,
            ISNULL(SUM(v.estimate_hours), 0)                                AS estimate_hours,
            ISNULL(SUM(v.actual_hours), 0)                                  AS actual_hours
     FROM dbo.m_category c
     LEFT JOIN dbo.v_task_list v
            ON v.category_id = c.category_id
           /* 子タスクを持つサマリ行は二重計上になるため除外する */
           AND NOT EXISTS (SELECT 1 FROM dbo.t_task ct WHERE ct.parent_task_id = v.task_id AND ct.is_deleted = 0)
           AND (@year IS NULL OR YEAR(ISNULL(v.planned_start_date, v.created_at)) = @year)
     WHERE c.is_active = 1
     GROUP BY c.category_id, c.category_name, c.color_hex, c.display_order
     ORDER BY c.display_order;`,
    { year },
  );

  return rows.map((r) => ({
    categoryId: num(r.category_id),
    categoryName: str(r.category_name),
    colorHex: str(r.color_hex, '#4A7EBB'),
    totalCount: num(r.total_count),
    doneCount: num(r.done_count),
    inProgressCount: num(r.in_progress_count),
    notStartedCount: num(r.not_started_count),
    delayedCount: num(r.delayed_count),
    estimateHours: num(r.estimate_hours),
    actualHours: num(r.actual_hours),
    monthlyCounts: new Array<number>(13).fill(0),
  }));
}

/** 月別のアプリ本番リリース件数（リリース日ベース）。 */
export async function getMonthlyReleasedAppCounts(year: number): Promise<Record<number, number>> {
  const rows = await query(
    `SELECT MONTH(released_on) AS m, COUNT(*) AS cnt
     FROM dbo.t_app
     WHERE released_on IS NOT NULL AND YEAR(released_on) = @year
     GROUP BY MONTH(released_on);`,
    { year },
  );

  const result: Record<number, number> = {};
  for (const row of rows) {
    result[num(row.m)] = num(row.cnt);
  }
  return result;
}

/** タスクを持つ年の一覧（月別画面の年選択用）。 */
export async function getAvailableYears(): Promise<number[]> {
  const rows = await query(
    `SELECT DISTINCT y FROM (
        SELECT YEAR(planned_start_date) AS y FROM dbo.v_task_list WHERE planned_start_date IS NOT NULL
        UNION SELECT YEAR(planned_end_date) FROM dbo.v_task_list WHERE planned_end_date IS NOT NULL
        UNION SELECT YEAR(created_at)       FROM dbo.v_task_list
     ) x
     WHERE y IS NOT NULL
     ORDER BY y;`,
  );

  const years = rows.map((r) => num(r.y)).filter((y) => y > 0);
  return years.length > 0 ? years : [new Date().getFullYear()];
}
