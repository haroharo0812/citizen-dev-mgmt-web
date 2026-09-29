import type { AppItem, LifecycleCountRow, LifecycleStatus, RiskLevel } from '../../../shared/types.js';
import { bool, execute, num, numOrNull, query, queryOne, queryScalar, str, strOrNull } from '../db/pool.js';

/** 市民開発アプリ台帳の読み書き。 */
const APP_SELECT = `
SELECT a.app_id, a.app_code, a.app_name, a.description, a.department_id, a.owner_user_id,
       a.developer_user_id, a.platform_id, a.category_id, a.lifecycle_status, a.risk_level,
       a.user_count,
       CONVERT(char(10), a.released_on, 23)     AS released_on,
       CONVERT(char(10), a.last_review_on, 23)  AS last_review_on,
       CONVERT(char(10), a.next_review_on, 23)  AS next_review_on,
       a.is_active,
       ISNULL(d.department_name, N'') AS department_name,
       ISNULL(ou.user_name, N'')      AS owner_name,
       ISNULL(du.user_name, N'')      AS developer_name,
       ISNULL(p.platform_name, N'')   AS platform_name,
       ISNULL(c.category_name, N'')   AS category_name,
       (SELECT COUNT(*) FROM dbo.t_task t WHERE t.app_id = a.app_id AND t.is_deleted = 0) AS task_count,
       (SELECT COUNT(*) FROM dbo.t_task t INNER JOIN dbo.m_status s ON s.status_id = t.status_id
         WHERE t.app_id = a.app_id AND t.is_deleted = 0 AND s.status_kind = N'DONE')      AS done_task_count,
       (SELECT ISNULL(SUM(t.estimate_hours), 0) FROM dbo.t_task t WHERE t.app_id = a.app_id AND t.is_deleted = 0) AS estimate_hours,
       (SELECT ISNULL(SUM(t.actual_hours), 0)   FROM dbo.t_task t WHERE t.app_id = a.app_id AND t.is_deleted = 0) AS actual_hours
FROM dbo.t_app a
LEFT JOIN dbo.m_department d ON d.department_id = a.department_id
LEFT JOIN dbo.m_user ou      ON ou.user_id      = a.owner_user_id
LEFT JOIN dbo.m_user du      ON du.user_id      = a.developer_user_id
LEFT JOIN dbo.m_platform p   ON p.platform_id   = a.platform_id
LEFT JOIN dbo.m_category c   ON c.category_id   = a.category_id`;

function mapApp(row: Record<string, unknown>): AppItem {
  return {
    appId: num(row.app_id),
    appCode: str(row.app_code),
    appName: str(row.app_name),
    description: strOrNull(row.description),
    departmentId: numOrNull(row.department_id),
    departmentName: str(row.department_name),
    ownerUserId: numOrNull(row.owner_user_id),
    ownerName: str(row.owner_name),
    developerUserId: numOrNull(row.developer_user_id),
    developerName: str(row.developer_name),
    platformId: numOrNull(row.platform_id),
    platformName: str(row.platform_name),
    categoryId: numOrNull(row.category_id),
    categoryName: str(row.category_name),
    lifecycleStatus: str(row.lifecycle_status, 'PLAN') as LifecycleStatus,
    riskLevel: str(row.risk_level, 'LOW') as RiskLevel,
    userCount: num(row.user_count),
    releasedOn: strOrNull(row.released_on),
    lastReviewOn: strOrNull(row.last_review_on),
    nextReviewOn: strOrNull(row.next_review_on),
    isActive: bool(row.is_active),
    taskCount: num(row.task_count),
    doneTaskCount: num(row.done_task_count),
    estimateHours: num(row.estimate_hours),
    actualHours: num(row.actual_hours),
  };
}

export async function getAllApps(includeInactive = false): Promise<AppItem[]> {
  const rows = await query(`${APP_SELECT} WHERE (@includeInactive = 1 OR a.is_active = 1) ORDER BY a.app_code;`, {
    includeInactive,
  });
  return rows.map(mapApp);
}

export async function searchApps(
  keyword: string | null,
  departmentId: number | null,
  categoryId: number | null,
  lifecycleStatus: string | null,
  includeInactive = false,
): Promise<AppItem[]> {
  const rows = await query(
    `${APP_SELECT}
     WHERE (@includeInactive = 1 OR a.is_active = 1)
       AND (@keyword IS NULL OR a.app_name LIKE @keyword OR a.app_code LIKE @keyword OR a.description LIKE @keyword)
       AND (@departmentId IS NULL OR a.department_id = @departmentId)
       AND (@categoryId IS NULL OR a.category_id = @categoryId)
       AND (@lifecycleStatus IS NULL OR a.lifecycle_status = @lifecycleStatus)
     ORDER BY a.app_code;`,
    {
      includeInactive,
      keyword: keyword && keyword.trim() ? `%${keyword.trim()}%` : null,
      departmentId,
      categoryId,
      lifecycleStatus: lifecycleStatus || null,
    },
  );
  return rows.map(mapApp);
}

export async function getAppById(appId: number): Promise<AppItem | null> {
  const row = await queryOne(`${APP_SELECT} WHERE a.app_id = @appId;`, { appId });
  return row ? mapApp(row) : null;
}

export async function existsAppCode(appCode: string, excludeAppId = 0): Promise<boolean> {
  const count = await queryScalar<number>(
    'SELECT COUNT(*) FROM dbo.t_app WHERE app_code = @appCode AND app_id <> @excludeAppId;',
    { appCode, excludeAppId },
  );
  return num(count) > 0;
}

export async function generateAppCode(): Promise<string> {
  const max = await queryScalar<number>(`
SELECT ISNULL(MAX(TRY_CONVERT(int, SUBSTRING(app_code, 5, 10))), 0)
FROM dbo.t_app
WHERE app_code LIKE N'APP-%' AND TRY_CONVERT(int, SUBSTRING(app_code, 5, 10)) IS NOT NULL;`);
  return `APP-${String(num(max) + 1).padStart(3, '0')}`;
}

export async function saveApp(app: AppItem, operatorUserId: number): Promise<number> {
  const params = {
    appId: app.appId,
    appCode: app.appCode,
    appName: app.appName,
    description: app.description,
    departmentId: app.departmentId,
    ownerUserId: app.ownerUserId,
    developerUserId: app.developerUserId,
    platformId: app.platformId,
    categoryId: app.categoryId,
    lifecycleStatus: app.lifecycleStatus,
    riskLevel: app.riskLevel,
    userCount: app.userCount,
    releasedOn: app.releasedOn,
    lastReviewOn: app.lastReviewOn,
    nextReviewOn: app.nextReviewOn,
    isActive: app.isActive,
    operatorUserId,
  };

  if (app.appId === 0) {
    const id = await queryScalar<number>(
      `INSERT INTO dbo.t_app
          (app_code, app_name, description, department_id, owner_user_id, developer_user_id,
           platform_id, category_id, lifecycle_status, risk_level, user_count,
           released_on, last_review_on, next_review_on, is_active, created_by, updated_by)
       OUTPUT INSERTED.app_id
       VALUES
          (@appCode, @appName, @description, @departmentId, @ownerUserId, @developerUserId,
           @platformId, @categoryId, @lifecycleStatus, @riskLevel, @userCount,
           @releasedOn, @lastReviewOn, @nextReviewOn, @isActive, @operatorUserId, @operatorUserId);`,
      params,
    );
    return num(id);
  }

  await execute(
    `UPDATE dbo.t_app
     SET app_code = @appCode, app_name = @appName, description = @description,
         department_id = @departmentId, owner_user_id = @ownerUserId, developer_user_id = @developerUserId,
         platform_id = @platformId, category_id = @categoryId, lifecycle_status = @lifecycleStatus,
         risk_level = @riskLevel, user_count = @userCount, released_on = @releasedOn,
         last_review_on = @lastReviewOn, next_review_on = @nextReviewOn, is_active = @isActive,
         updated_at = SYSDATETIME(), updated_by = @operatorUserId
     WHERE app_id = @appId;`,
    params,
  );
  return app.appId;
}

export async function setAppActive(appId: number, isActive: boolean, operatorUserId: number): Promise<void> {
  await execute(
    `UPDATE dbo.t_app SET is_active = @isActive, updated_at = SYSDATETIME(), updated_by = @operatorUserId
     WHERE app_id = @appId;`,
    { appId, isActive, operatorUserId },
  );
}

export async function getLifecycleCounts(): Promise<LifecycleCountRow[]> {
  const rows = await query(
    `SELECT lifecycle_status, COUNT(*) AS cnt FROM dbo.t_app WHERE is_active = 1 GROUP BY lifecycle_status;`,
  );
  return rows.map((r) => ({
    lifecycleStatus: str(r.lifecycle_status, 'PLAN') as LifecycleStatus,
    count: num(r.cnt),
  }));
}
