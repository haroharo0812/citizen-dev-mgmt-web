import type {
  DependencyType,
  StatusKind,
  TaskDependency,
  TaskInput,
  TaskItem,
  TaskSearchCondition,
} from '../../../shared/types.js';
import { bool, execute, num, numOrNull, query, queryOne, queryScalar, str, strOrNull } from '../db/pool.js';

/** 更新が競合したときに送出するエラー。 */
export class ConcurrencyConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ConcurrencyConflictError';
  }
}

/**
 * タスクおよび依存関係の読み書き。
 * date 型は char(10)、datetime2 は ISO 文字列へ SQL 側で変換して返す
 * （ドライバのタイムゾーン変換で日付がずれるのを避けるため）。
 */
const TASK_SELECT = `
SELECT v.task_id, v.task_code, v.title, v.description,
       v.app_id, v.app_code, v.app_name,
       v.parent_task_id, v.parent_title,
       v.category_id, v.category_name, v.category_color,
       v.status_id, v.status_code, v.status_name, v.status_kind, v.status_color,
       v.priority, v.assignee_user_id, v.assignee_name, v.requester_user_id, v.requester_name,
       v.department_name,
       CONVERT(char(10), v.planned_start_date, 23) AS planned_start_date,
       CONVERT(char(10), v.planned_end_date, 23)   AS planned_end_date,
       CONVERT(char(10), v.actual_start_date, 23)  AS actual_start_date,
       CONVERT(char(10), v.actual_end_date, 23)    AS actual_end_date,
       v.progress_rate, v.estimate_hours, v.actual_hours, v.is_milestone, v.sort_order,
       v.comment_count, v.delay_days,
       CONVERT(varchar(19), v.created_at, 126) AS created_at,
       CONVERT(varchar(19), v.updated_at, 126) AS updated_at,
       /* rowversion(timestamp) は CONVERT の style 1 が効かないため、いったん binary(8) にしてから16進文字列にする */
       CONVERT(char(18), CONVERT(binary(8), t.row_version), 1) AS row_version,
       (SELECT COUNT(*)
          FROM dbo.t_task_comment cm
          LEFT JOIN dbo.t_task_comment_read rd
                 ON rd.task_id = cm.task_id AND rd.user_id = @currentUserId
         WHERE cm.task_id = v.task_id
           AND cm.is_deleted = 0
           AND cm.user_id <> @currentUserId
           AND (rd.last_read_comment_id IS NULL OR cm.comment_id > rd.last_read_comment_id)) AS unread_count
FROM dbo.v_task_list v
INNER JOIN dbo.t_task t ON t.task_id = v.task_id`;

export function mapTask(row: Record<string, unknown>): TaskItem {
  return {
    taskId: num(row.task_id),
    taskCode: str(row.task_code),
    title: str(row.title),
    description: strOrNull(row.description),
    appId: numOrNull(row.app_id),
    appCode: str(row.app_code),
    appName: str(row.app_name),
    parentTaskId: numOrNull(row.parent_task_id),
    parentTitle: str(row.parent_title),
    categoryId: num(row.category_id),
    categoryName: str(row.category_name),
    categoryColor: str(row.category_color, '#4A7EBB'),
    statusId: num(row.status_id),
    statusCode: str(row.status_code),
    statusName: str(row.status_name),
    statusKind: str(row.status_kind, 'NOT_STARTED') as StatusKind,
    statusColor: str(row.status_color, '#808080'),
    priority: num(row.priority, 2),
    assigneeUserId: numOrNull(row.assignee_user_id),
    assigneeName: str(row.assignee_name),
    requesterUserId: numOrNull(row.requester_user_id),
    requesterName: str(row.requester_name),
    departmentName: str(row.department_name),
    plannedStartDate: strOrNull(row.planned_start_date),
    plannedEndDate: strOrNull(row.planned_end_date),
    actualStartDate: strOrNull(row.actual_start_date),
    actualEndDate: strOrNull(row.actual_end_date),
    progressRate: num(row.progress_rate),
    estimateHours: num(row.estimate_hours),
    actualHours: num(row.actual_hours),
    isMilestone: bool(row.is_milestone),
    sortOrder: num(row.sort_order, 100),
    commentCount: num(row.comment_count),
    unreadCommentCount: num(row.unread_count),
    delayDays: num(row.delay_days),
    createdAt: str(row.created_at),
    updatedAt: str(row.updated_at),
    rowVersion: strOrNull(row.row_version),
  };
}

const ORDER_BY = `
ORDER BY ISNULL(v.app_code, N'ZZZ'),
         ISNULL(v.parent_task_id, v.task_id),
         CASE WHEN v.parent_task_id IS NULL THEN 0 ELSE 1 END,
         v.sort_order, v.task_id`;

/** 条件に一致するタスクを取得する。 */
export async function searchTasks(condition: TaskSearchCondition, currentUserId: number): Promise<TaskItem[]> {
  const where: string[] = ['1 = 1'];
  const params: Record<string, unknown> = { currentUserId };

  if (condition.keyword && condition.keyword.trim()) {
    where.push(
      `(v.title LIKE @keyword OR v.task_code LIKE @keyword OR v.description LIKE @keyword
        OR v.app_name LIKE @keyword OR v.assignee_name LIKE @keyword)`,
    );
    params.keyword = `%${condition.keyword.trim()}%`;
  }
  if (condition.categoryId) {
    where.push('v.category_id = @categoryId');
    params.categoryId = condition.categoryId;
  }
  if (condition.statusId) {
    where.push('v.status_id = @statusId');
    params.statusId = condition.statusId;
  }
  if (condition.statusKind) {
    where.push('v.status_kind = @statusKind');
    params.statusKind = condition.statusKind;
  }
  if (condition.assigneeUserId) {
    where.push('v.assignee_user_id = @assigneeUserId');
    params.assigneeUserId = condition.assigneeUserId;
  }
  if (condition.appId) {
    where.push('v.app_id = @appId');
    params.appId = condition.appId;
  }
  if (condition.departmentId) {
    where.push('v.department_id = @departmentId');
    params.departmentId = condition.departmentId;
  }
  if (condition.priority) {
    where.push('v.priority = @priority');
    params.priority = condition.priority;
  }
  if (condition.plannedFrom) {
    where.push('(v.planned_end_date IS NULL OR v.planned_end_date >= @plannedFrom)');
    params.plannedFrom = condition.plannedFrom;
  }
  if (condition.plannedTo) {
    where.push('(v.planned_start_date IS NULL OR v.planned_start_date <= @plannedTo)');
    params.plannedTo = condition.plannedTo;
  }
  if (condition.excludeClosed) where.push(`v.status_kind NOT IN (N'DONE', N'CANCELED')`);
  if (condition.onlyDelayed) where.push('v.delay_days > 0');
  if (condition.excludeParents) where.push('v.parent_task_id IS NOT NULL');

  const rows = await query(`${TASK_SELECT} WHERE ${where.join(' AND ')} ${ORDER_BY};`, params);
  return rows.map(mapTask);
}

export async function getTaskById(taskId: number, currentUserId: number): Promise<TaskItem | null> {
  const row = await queryOne(`${TASK_SELECT} WHERE v.task_id = @taskId;`, { taskId, currentUserId });
  return row ? mapTask(row) : null;
}

export async function getChildren(parentTaskId: number, currentUserId: number): Promise<TaskItem[]> {
  const rows = await query(
    `${TASK_SELECT} WHERE v.parent_task_id = @parentTaskId ORDER BY v.sort_order, v.task_id;`,
    { parentTaskId, currentUserId },
  );
  return rows.map(mapTask);
}

/** 親タスクの候補（自分自身は除く）。 */
export async function getParentCandidates(excludeTaskId: number, currentUserId: number): Promise<TaskItem[]> {
  const rows = await query(
    `${TASK_SELECT}
     WHERE v.parent_task_id IS NULL AND v.task_id <> @excludeTaskId
     ORDER BY ISNULL(v.app_code, N'ZZZ'), v.task_id;`,
    { excludeTaskId, currentUserId },
  );
  return rows.map(mapTask);
}

/** 指定年に予定・実績・起票が重なるタスク（月別集計用）。 */
export async function getTasksForYear(year: number, currentUserId: number): Promise<TaskItem[]> {
  const from = `${year}-01-01`;
  const to = `${year}-12-31`;
  const rows = await query(
    `${TASK_SELECT}
     WHERE (v.planned_start_date <= @to AND ISNULL(v.planned_end_date, v.planned_start_date) >= @from)
        OR (v.actual_start_date <= @to AND ISNULL(v.actual_end_date, @to) >= @from)
        OR (v.created_at >= @from AND v.created_at < DATEADD(day, 1, @to))
     ORDER BY v.task_id;`,
    { from, to, currentUserId },
  );
  return rows.map(mapTask);
}

/** 新しいタスクコードを採番する（TSK-0001 形式）。 */
export async function generateTaskCode(): Promise<string> {
  const max = await queryScalar<number>(`
SELECT ISNULL(MAX(TRY_CONVERT(int, SUBSTRING(task_code, 5, 10))), 0)
FROM dbo.t_task
WHERE task_code LIKE N'TSK-%' AND TRY_CONVERT(int, SUBSTRING(task_code, 5, 10)) IS NOT NULL;`);
  return `TSK-${String(num(max) + 1).padStart(4, '0')}`;
}

export async function existsTaskCode(taskCode: string, excludeTaskId = 0): Promise<boolean> {
  const count = await queryScalar<number>(
    'SELECT COUNT(*) FROM dbo.t_task WHERE task_code = @taskCode AND task_id <> @excludeTaskId;',
    { taskCode, excludeTaskId },
  );
  return num(count) > 0;
}

function taskParams(task: TaskInput, operatorUserId: number): Record<string, unknown> {
  return {
    taskId: task.taskId,
    taskCode: task.taskCode,
    appId: task.appId,
    parentTaskId: task.parentTaskId,
    categoryId: task.categoryId,
    statusId: task.statusId,
    priority: task.priority,
    title: task.title,
    description: task.description,
    assigneeUserId: task.assigneeUserId,
    requesterUserId: task.requesterUserId,
    plannedStartDate: task.plannedStartDate,
    plannedEndDate: task.plannedEndDate,
    actualStartDate: task.actualStartDate,
    actualEndDate: task.actualEndDate,
    progressRate: task.progressRate,
    estimateHours: task.estimateHours,
    actualHours: task.actualHours,
    isMilestone: task.isMilestone,
    sortOrder: task.sortOrder,
    operatorUserId,
  };
}

export async function insertTask(task: TaskInput, operatorUserId: number): Promise<number> {
  const id = await queryScalar<number>(
    `INSERT INTO dbo.t_task
        (task_code, app_id, parent_task_id, category_id, status_id, priority, title, description,
         assignee_user_id, requester_user_id, planned_start_date, planned_end_date,
         actual_start_date, actual_end_date, progress_rate, estimate_hours, actual_hours,
         is_milestone, sort_order, created_by, updated_by)
     OUTPUT INSERTED.task_id
     VALUES
        (@taskCode, @appId, @parentTaskId, @categoryId, @statusId, @priority, @title, @description,
         @assigneeUserId, @requesterUserId, @plannedStartDate, @plannedEndDate,
         @actualStartDate, @actualEndDate, @progressRate, @estimateHours, @actualHours,
         @isMilestone, @sortOrder, @operatorUserId, @operatorUserId);`,
    taskParams(task, operatorUserId),
  );
  return num(id);
}

/** タスクを更新する。row_version が一致しない場合は ConcurrencyConflictError。 */
export async function updateTask(task: TaskInput, operatorUserId: number): Promise<void> {
  const affected = await execute(
    `UPDATE dbo.t_task
     SET task_code = @taskCode, app_id = @appId, parent_task_id = @parentTaskId, category_id = @categoryId,
         status_id = @statusId, priority = @priority, title = @title, description = @description,
         assignee_user_id = @assigneeUserId, requester_user_id = @requesterUserId,
         planned_start_date = @plannedStartDate, planned_end_date = @plannedEndDate,
         actual_start_date = @actualStartDate, actual_end_date = @actualEndDate,
         progress_rate = @progressRate, estimate_hours = @estimateHours, actual_hours = @actualHours,
         is_milestone = @isMilestone, sort_order = @sortOrder,
         updated_at = SYSDATETIME(), updated_by = @operatorUserId
     WHERE task_id = @taskId
       AND (@rowVersion IS NULL OR row_version = CONVERT(binary(8), @rowVersion, 1));`,
    { ...taskParams(task, operatorUserId), rowVersion: task.rowVersion },
  );

  if (affected === 0) {
    throw new ConcurrencyConflictError(
      '他の利用者が先にこのタスクを更新したため、保存できませんでした。画面を再読み込みしてからやり直してください。',
    );
  }
}

export async function countChildren(taskId: number): Promise<number> {
  const count = await queryScalar<number>(
    'SELECT COUNT(*) FROM dbo.t_task WHERE parent_task_id = @taskId AND is_deleted = 0;',
    { taskId },
  );
  return num(count);
}

export async function softDeleteTask(taskId: number, operatorUserId: number): Promise<void> {
  await execute(
    `UPDATE dbo.t_task SET is_deleted = 1, updated_at = SYSDATETIME(), updated_by = @operatorUserId
     WHERE task_id = @taskId;`,
    { taskId, operatorUserId },
  );
}

/** 親タスクの期間・工数・進捗を子タスクから再集計する。 */
export async function recalculateParent(parentTaskId: number): Promise<void> {
  await execute(
    `UPDATE p
     SET planned_start_date = c.min_start,
         planned_end_date   = c.max_end,
         actual_start_date  = c.min_actual_start,
         actual_end_date    = CASE WHEN c.open_count = 0 THEN c.max_actual_end ELSE NULL END,
         estimate_hours     = c.sum_estimate,
         actual_hours       = c.sum_actual,
         progress_rate      = CASE WHEN c.sum_estimate = 0 THEN c.avg_progress
                                   ELSE CAST(ROUND(c.weighted_progress / c.sum_estimate, 0) AS int) END,
         updated_at         = SYSDATETIME()
     FROM dbo.t_task p
     INNER JOIN (
         SELECT parent_task_id,
                MIN(planned_start_date) AS min_start,
                MAX(planned_end_date)   AS max_end,
                MIN(actual_start_date)  AS min_actual_start,
                MAX(actual_end_date)    AS max_actual_end,
                SUM(estimate_hours)     AS sum_estimate,
                SUM(actual_hours)       AS sum_actual,
                SUM(estimate_hours * progress_rate) AS weighted_progress,
                AVG(progress_rate)      AS avg_progress,
                SUM(CASE WHEN actual_end_date IS NULL THEN 1 ELSE 0 END) AS open_count
         FROM dbo.t_task
         WHERE parent_task_id = @parentTaskId AND is_deleted = 0
         GROUP BY parent_task_id
     ) c ON c.parent_task_id = p.task_id
     WHERE p.task_id = @parentTaskId;`,
    { parentTaskId },
  );
}

/* ---------------------------------------------------------------- 依存関係 */

const DEPENDENCY_SELECT = `
SELECT d.dependency_id, d.predecessor_task_id, d.successor_task_id, d.dependency_type, d.lag_days,
       pre.task_code AS predecessor_code, pre.title AS predecessor_title,
       suc.task_code AS successor_code,   suc.title AS successor_title
FROM dbo.t_task_dependency d
INNER JOIN dbo.t_task pre ON pre.task_id = d.predecessor_task_id
INNER JOIN dbo.t_task suc ON suc.task_id = d.successor_task_id
WHERE pre.is_deleted = 0 AND suc.is_deleted = 0`;

function mapDependency(row: Record<string, unknown>): TaskDependency {
  return {
    dependencyId: num(row.dependency_id),
    predecessorTaskId: num(row.predecessor_task_id),
    predecessorCode: str(row.predecessor_code),
    predecessorTitle: str(row.predecessor_title),
    successorTaskId: num(row.successor_task_id),
    successorCode: str(row.successor_code),
    successorTitle: str(row.successor_title),
    dependencyType: str(row.dependency_type, 'FS') as DependencyType,
    lagDays: num(row.lag_days),
  };
}

export async function getAllDependencies(): Promise<TaskDependency[]> {
  const rows = await query(`${DEPENDENCY_SELECT} ORDER BY d.dependency_id;`);
  return rows.map(mapDependency);
}

export async function getDependenciesOf(taskId: number): Promise<TaskDependency[]> {
  const rows = await query(
    `${DEPENDENCY_SELECT} AND (d.predecessor_task_id = @taskId OR d.successor_task_id = @taskId)
     ORDER BY d.dependency_id;`,
    { taskId },
  );
  return rows.map(mapDependency);
}

export async function addDependency(
  predecessorTaskId: number,
  successorTaskId: number,
  dependencyType: DependencyType,
  lagDays: number,
  operatorUserId: number,
): Promise<number> {
  const id = await queryScalar<number>(
    `INSERT INTO dbo.t_task_dependency(predecessor_task_id, successor_task_id, dependency_type, lag_days, created_by)
     OUTPUT INSERTED.dependency_id
     VALUES(@predecessorTaskId, @successorTaskId, @dependencyType, @lagDays, @operatorUserId);`,
    { predecessorTaskId, successorTaskId, dependencyType, lagDays, operatorUserId },
  );
  return num(id);
}

export async function removeDependency(dependencyId: number): Promise<void> {
  await execute('DELETE FROM dbo.t_task_dependency WHERE dependency_id = @dependencyId;', { dependencyId });
}

export async function existsDependency(predecessorTaskId: number, successorTaskId: number): Promise<boolean> {
  const count = await queryScalar<number>(
    `SELECT COUNT(*) FROM dbo.t_task_dependency
     WHERE (predecessor_task_id = @predecessorTaskId AND successor_task_id = @successorTaskId)
        OR (predecessor_task_id = @successorTaskId   AND successor_task_id = @predecessorTaskId);`,
    { predecessorTaskId, successorTaskId },
  );
  return num(count) > 0;
}
