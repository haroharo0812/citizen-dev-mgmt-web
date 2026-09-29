import type { RecentComment, RoleCode, TaskComment, TaskHistoryEntry } from '../../../shared/types.js';
import { FIELD_LABELS } from '../../../shared/types.js';
import { bool, execute, num, numOrNull, query, queryOne, queryScalar, str, strOrNull } from '../db/pool.js';

/** タスクチャット（要件④）と変更履歴の読み書き。 */
const COMMENT_SELECT = `
SELECT c.comment_id, c.task_id, c.parent_comment_id, c.user_id, c.body,
       CONVERT(varchar(19), c.posted_at, 126) AS posted_at,
       CONVERT(varchar(19), c.updated_at, 126) AS updated_at,
       c.is_edited, c.is_system, c.is_deleted,
       u.user_name, u.role_code, ISNULL(d.department_name, N'') AS department_name
FROM dbo.t_task_comment c
INNER JOIN dbo.m_user u       ON u.user_id       = c.user_id
LEFT  JOIN dbo.m_department d ON d.department_id = u.department_id`;

function mapComment(row: Record<string, unknown>): TaskComment {
  return {
    commentId: num(row.comment_id),
    taskId: num(row.task_id),
    parentCommentId: numOrNull(row.parent_comment_id),
    userId: num(row.user_id),
    userName: str(row.user_name),
    roleCode: str(row.role_code, 'VIEWER') as RoleCode,
    departmentName: str(row.department_name),
    body: str(row.body),
    postedAt: str(row.posted_at),
    updatedAt: strOrNull(row.updated_at),
    isEdited: bool(row.is_edited),
    isSystem: bool(row.is_system),
    isDeleted: bool(row.is_deleted),
    isUnread: false,
  };
}

/** 1タスク分のチャットを古い順で取得する。 */
export async function getCommentsByTask(taskId: number): Promise<TaskComment[]> {
  const rows = await query(
    `${COMMENT_SELECT} WHERE c.task_id = @taskId AND c.is_deleted = 0 ORDER BY c.posted_at, c.comment_id;`,
    { taskId },
  );
  return rows.map(mapComment);
}

export async function getCommentById(commentId: number): Promise<TaskComment | null> {
  const row = await queryOne(`${COMMENT_SELECT} WHERE c.comment_id = @commentId;`, { commentId });
  return row ? mapComment(row) : null;
}

export async function insertComment(
  taskId: number,
  userId: number,
  body: string,
  parentCommentId: number | null = null,
  isSystem = false,
): Promise<number> {
  const id = await queryScalar<number>(
    `INSERT INTO dbo.t_task_comment(task_id, parent_comment_id, user_id, body, posted_at, is_system)
     OUTPUT INSERTED.comment_id
     VALUES(@taskId, @parentCommentId, @userId, @body, SYSDATETIME(), @isSystem);`,
    { taskId, parentCommentId, userId, body, isSystem },
  );
  return num(id);
}

export async function updateComment(commentId: number, body: string): Promise<void> {
  await execute(
    `UPDATE dbo.t_task_comment SET body = @body, updated_at = SYSDATETIME(), is_edited = 1
     WHERE comment_id = @commentId;`,
    { commentId, body },
  );
}

export async function softDeleteComment(commentId: number): Promise<void> {
  await execute(
    `UPDATE dbo.t_task_comment SET is_deleted = 1, updated_at = SYSDATETIME() WHERE comment_id = @commentId;`,
    { commentId },
  );
}

/** 指定タスクを既読にする。 */
export async function markAsRead(taskId: number, userId: number): Promise<void> {
  await execute(
    `DECLARE @lastId bigint = (SELECT MAX(comment_id) FROM dbo.t_task_comment WHERE task_id = @taskId AND is_deleted = 0);

     MERGE dbo.t_task_comment_read AS tgt
     USING (SELECT @taskId AS task_id, @userId AS user_id) AS src
        ON tgt.task_id = src.task_id AND tgt.user_id = src.user_id
     WHEN MATCHED THEN UPDATE SET last_read_comment_id = @lastId, last_read_at = SYSDATETIME()
     WHEN NOT MATCHED THEN INSERT(task_id, user_id, last_read_comment_id, last_read_at)
                           VALUES(@taskId, @userId, @lastId, SYSDATETIME());`,
    { taskId, userId },
  );
}

/** 利用者が最後に読んだ投稿ID（未読判定の境界）。 */
export async function getLastReadCommentId(taskId: number, userId: number): Promise<number | null> {
  const value = await queryScalar<number>(
    'SELECT last_read_comment_id FROM dbo.t_task_comment_read WHERE task_id = @taskId AND user_id = @userId;',
    { taskId, userId },
  );
  return numOrNull(value);
}

/** 利用者ごとの未読件数（タスクID→件数）。 */
export async function getUnreadCounts(userId: number): Promise<Record<number, number>> {
  const rows = await query(
    `SELECT c.task_id, COUNT(*) AS unread_count
     FROM dbo.t_task_comment c
     INNER JOIN dbo.t_task t ON t.task_id = c.task_id AND t.is_deleted = 0
     LEFT JOIN dbo.t_task_comment_read rd ON rd.task_id = c.task_id AND rd.user_id = @userId
     WHERE c.is_deleted = 0 AND c.user_id <> @userId
       AND (rd.last_read_comment_id IS NULL OR c.comment_id > rd.last_read_comment_id)
     GROUP BY c.task_id;`,
    { userId },
  );

  const result: Record<number, number> = {};
  for (const row of rows) {
    result[num(row.task_id)] = num(row.unread_count);
  }
  return result;
}

/** ダッシュボード用：最新投稿をタスク情報付きで取得する。 */
export async function getRecentComments(maxCount: number): Promise<RecentComment[]> {
  const limit = Math.max(1, Math.min(50, Math.trunc(maxCount)));
  const rows = await query(
    `SELECT TOP (${limit}) c.comment_id, c.task_id, c.parent_comment_id, c.user_id, c.body,
            CONVERT(varchar(19), c.posted_at, 126) AS posted_at,
            CONVERT(varchar(19), c.updated_at, 126) AS updated_at,
            c.is_edited, c.is_system, c.is_deleted,
            u.user_name, u.role_code, ISNULL(d.department_name, N'') AS department_name,
            t.title AS task_title, t.task_code
     FROM dbo.t_task_comment c
     INNER JOIN dbo.m_user u       ON u.user_id       = c.user_id
     LEFT  JOIN dbo.m_department d ON d.department_id = u.department_id
     INNER JOIN dbo.t_task t       ON t.task_id       = c.task_id
     WHERE c.is_deleted = 0 AND t.is_deleted = 0
     ORDER BY c.posted_at DESC, c.comment_id DESC;`,
  );

  return rows.map((row) => ({
    comment: mapComment(row),
    taskCode: str(row.task_code),
    taskTitle: str(row.task_title),
  }));
}

/* ---------------------------------------------------------------- 変更履歴 */

export async function getHistoryByTask(taskId: number): Promise<TaskHistoryEntry[]> {
  const rows = await query(
    `SELECT h.history_id, h.task_id, h.operation, h.field_name, h.old_value, h.new_value,
            CONVERT(varchar(19), h.changed_at, 126) AS changed_at,
            h.changed_by, ISNULL(u.user_name, N'') AS changed_by_name
     FROM dbo.t_task_history h
     LEFT JOIN dbo.m_user u ON u.user_id = h.changed_by
     WHERE h.task_id = @taskId
     ORDER BY h.changed_at DESC, h.history_id DESC;`,
    { taskId },
  );

  return rows.map((row) => {
    const fieldName = strOrNull(row.field_name);
    return {
      historyId: num(row.history_id),
      taskId: num(row.task_id),
      operation: str(row.operation, 'UPDATE') as TaskHistoryEntry['operation'],
      fieldName,
      fieldLabel: fieldName ? (FIELD_LABELS[fieldName] ?? fieldName) : null,
      oldValue: strOrNull(row.old_value),
      newValue: strOrNull(row.new_value),
      changedAt: str(row.changed_at),
      changedBy: numOrNull(row.changed_by),
      changedByName: str(row.changed_by_name),
    };
  });
}

export async function insertHistory(
  taskId: number,
  operation: 'INSERT' | 'UPDATE' | 'DELETE',
  fieldName: string | null,
  oldValue: string | null,
  newValue: string | null,
  changedBy: number | null,
): Promise<void> {
  const trim = (value: string | null) => (value && value.length > 400 ? value.slice(0, 400) : value);
  await execute(
    `INSERT INTO dbo.t_task_history(task_id, operation, field_name, old_value, new_value, changed_at, changed_by)
     VALUES(@taskId, @operation, @fieldName, @oldValue, @newValue, SYSDATETIME(), @changedBy);`,
    { taskId, operation, fieldName, oldValue: trim(oldValue), newValue: trim(newValue), changedBy },
  );
}
