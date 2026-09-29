import { formatDisplay, todayString, type DateOnly } from '../../../shared/dateUtil.js';
import { wouldCreateCycle } from '../../../shared/scheduleAnalyzer.js';
import { normalizeTask, validateTask, type ValidationResult } from '../../../shared/taskValidator.js';
import {
  canEdit,
  priorityName,
  type DependencyType,
  type StatusKind,
  type TaskInput,
  type TaskItem,
  type UserAccount,
} from '../../../shared/types.js';
import * as appRepo from '../repositories/appRepository.js';
import * as comments from '../repositories/commentRepository.js';
import * as masters from '../repositories/masterRepository.js';
import * as tasks from '../repositories/taskRepository.js';

export interface SaveResult {
  success: boolean;
  taskId: number;
  message: string;
  validation: ValidationResult;
}

function failure(validation: ValidationResult): SaveResult {
  return { success: false, taskId: 0, message: validation.errors.join('\n'), validation };
}

/**
 * タスクの登録・更新・削除。
 * 入力チェック、変更履歴の記録、状態変更のチャット自動投稿をまとめて行う
 * （WinForms 版 TaskService と同じ仕様）。
 */
export async function saveTask(input: TaskInput, user: UserAccount, today: DateOnly = todayString()): Promise<SaveResult> {
  const statusList = await masters.getStatuses(true);
  const status = statusList.find((s) => s.statusId === input.statusId);
  const kind: StatusKind = status?.statusKind ?? 'NOT_STARTED';

  const isParent = input.taskId !== 0 && (await tasks.countChildren(input.taskId)) > 0;

  const task = normalizeTask(input, kind, today);
  const validation = validateTask(task, kind, isParent);

  if (!canEdit(user)) {
    validation.errors.push('この操作を行う権限がありません（閲覧のみの利用者です）。');
  }

  if (!task.taskCode) {
    task.taskCode = await tasks.generateTaskCode();
  } else if (await tasks.existsTaskCode(task.taskCode, task.taskId)) {
    validation.errors.push(`タスクコード「${task.taskCode}」は既に使用されています。`);
  }

  if (task.parentTaskId !== null && task.taskId !== 0 && isParent) {
    validation.errors.push('子タスクを持つタスクに、さらに親タスクを設定することはできません。');
  }

  if (validation.errors.length > 0) {
    return failure(validation);
  }

  if (task.taskId === 0) {
    const newId = await tasks.insertTask(task, user.userId);
    await comments.insertHistory(newId, 'INSERT', null, null, `${task.taskCode} ${task.title}`, user.userId);
    if (task.parentTaskId !== null) {
      await tasks.recalculateParent(task.parentTaskId);
    }
    return { success: true, taskId: newId, message: `タスク「${task.title}」を登録しました。`, validation };
  }

  const original = await tasks.getTaskById(task.taskId, user.userId);
  if (!original) {
    validation.errors.push('更新対象のタスクが見つかりません。既に削除された可能性があります。');
    return failure(validation);
  }

  await tasks.updateTask(task, user.userId);

  const changes = await buildHistoryEntries(original, task);
  for (const change of changes) {
    await comments.insertHistory(task.taskId, 'UPDATE', change.field, change.oldValue, change.newValue, user.userId);
  }

  if (original.statusId !== task.statusId) {
    const newStatusName = status?.statusName ?? '';
    await comments.insertComment(
      task.taskId,
      user.userId,
      `状態を「${original.statusName}」から「${newStatusName}」へ変更しました。（進捗 ${task.progressRate}%）`,
      null,
      true,
    );
  }

  const parentIds = new Set<number>();
  if (original.parentTaskId !== null) parentIds.add(original.parentTaskId);
  if (task.parentTaskId !== null) parentIds.add(task.parentTaskId);
  for (const parentId of parentIds) {
    await tasks.recalculateParent(parentId);
  }

  const message =
    changes.length === 0 ? '変更はありませんでした。' : `タスク「${task.title}」を更新しました。（${changes.length}項目）`;
  return { success: true, taskId: task.taskId, message, validation };
}

/** タスクを削除（論理削除）する。子タスクがある場合は削除できない。 */
export async function deleteTask(taskId: number, user: UserAccount): Promise<SaveResult> {
  const validation: ValidationResult = { errors: [], warnings: [] };

  if (!canEdit(user)) {
    validation.errors.push('この操作を行う権限がありません。');
    return failure(validation);
  }

  const task = await tasks.getTaskById(taskId, user.userId);
  if (!task) {
    validation.errors.push('対象のタスクが見つかりません。');
    return failure(validation);
  }

  const childCount = await tasks.countChildren(taskId);
  if (childCount > 0) {
    validation.errors.push(`このタスクには子タスクが${childCount}件あります。先に子タスクを削除してください。`);
    return failure(validation);
  }

  await tasks.softDeleteTask(taskId, user.userId);
  await comments.insertHistory(taskId, 'DELETE', null, `${task.taskCode} ${task.title}`, null, user.userId);

  if (task.parentTaskId !== null) {
    await tasks.recalculateParent(task.parentTaskId);
  }

  return { success: true, taskId, message: `タスク「${task.title}」を削除しました。`, validation };
}

/** 進捗率だけを更新する（一覧からのインライン更新用）。 */
export async function updateProgress(taskId: number, progressRate: number, user: UserAccount): Promise<SaveResult> {
  const validation: ValidationResult = { errors: [], warnings: [] };

  if (!canEdit(user)) {
    validation.errors.push('この操作を行う権限がありません。');
    return failure(validation);
  }

  if (!Number.isInteger(progressRate) || progressRate < 0 || progressRate > 100) {
    validation.errors.push('進捗率は0～100の範囲で入力してください。');
    return failure(validation);
  }

  const task = await tasks.getTaskById(taskId, user.userId);
  if (!task) {
    validation.errors.push('対象のタスクが見つかりません。');
    return failure(validation);
  }

  const old = task.progressRate;
  await tasks.updateTask({ ...toInput(task), progressRate }, user.userId);
  await comments.insertHistory(taskId, 'UPDATE', 'progress_rate', String(old), String(progressRate), user.userId);

  if (task.parentTaskId !== null) {
    await tasks.recalculateParent(task.parentTaskId);
  }

  return { success: true, taskId, message: `進捗率を${progressRate}%に更新しました。`, validation };
}

export async function addDependency(
  predecessorTaskId: number,
  successorTaskId: number,
  dependencyType: DependencyType,
  lagDays: number,
  user: UserAccount,
): Promise<SaveResult> {
  const validation: ValidationResult = { errors: [], warnings: [] };

  if (!canEdit(user)) {
    validation.errors.push('この操作を行う権限がありません。');
    return failure(validation);
  }

  if (predecessorTaskId === successorTaskId) {
    validation.errors.push('同じタスクを先行・後続に指定することはできません。');
    return failure(validation);
  }

  if (await tasks.existsDependency(predecessorTaskId, successorTaskId)) {
    validation.errors.push('同じ組み合わせの依存関係が既に登録されています。');
    return failure(validation);
  }

  const existing = await tasks.getAllDependencies();
  if (wouldCreateCycle(existing, predecessorTaskId, successorTaskId)) {
    validation.errors.push('この依存関係を追加すると循環参照になります。');
    return failure(validation);
  }

  const id = await tasks.addDependency(predecessorTaskId, successorTaskId, dependencyType, lagDays, user.userId);
  return { success: true, taskId: id, message: '依存関係を追加しました。', validation };
}

/** TaskItem を編集用の入力値へ変換する。 */
export function toInput(task: TaskItem): TaskInput {
  return {
    taskId: task.taskId,
    taskCode: task.taskCode,
    title: task.title,
    description: task.description,
    appId: task.appId,
    parentTaskId: task.parentTaskId,
    categoryId: task.categoryId,
    statusId: task.statusId,
    priority: task.priority,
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
    rowVersion: task.rowVersion,
  };
}

interface HistoryChange {
  field: string;
  oldValue: string;
  newValue: string;
}

/**
 * 更新前後を比較して履歴エントリを作る。
 * ID項目はマスタから名称を引いて記録する（履歴を後から読んで分かるようにするため）。
 */
export async function buildHistoryEntries(original: TaskItem, updated: TaskInput): Promise<HistoryChange[]> {
  const [categories, statusList, users, apps] = await Promise.all([
    masters.getCategories(true),
    masters.getStatuses(true),
    masters.getUsers(true),
    appRepo.getAllApps(true),
  ]);

  const categoryName = (id: number | null) => categories.find((c) => c.categoryId === id)?.categoryName ?? '';
  const statusName = (id: number | null) => statusList.find((s) => s.statusId === id)?.statusName ?? '';
  const userName = (id: number | null) => (id === null ? '' : (users.find((u) => u.userId === id)?.userName ?? String(id)));
  const appName = (id: number | null) => (id === null ? '' : (apps.find((a) => a.appId === id)?.appName ?? String(id)));

  let parentTitle = '';
  if (updated.parentTaskId !== null) {
    const parent = await tasks.getTaskById(updated.parentTaskId, 0);
    parentTitle = parent?.title ?? String(updated.parentTaskId);
  }

  const changes: HistoryChange[] = [];
  const compare = (field: string, oldValue: string | null, newValue: string | null) => {
    const a = oldValue ?? '';
    const b = newValue ?? '';
    if (a !== b) changes.push({ field, oldValue: a, newValue: b });
  };

  const money = (value: number) => (Number.isInteger(value) ? String(value) : String(Math.round(value * 100) / 100));
  const date = (value: DateOnly | null) => (value ? formatDisplay(value) : '');

  compare('task_code', original.taskCode, updated.taskCode);
  compare('title', original.title, updated.title);
  compare('description', original.description, updated.description);
  compare('category_id', original.categoryName, categoryName(updated.categoryId));
  compare('status_id', original.statusName, statusName(updated.statusId));
  compare('priority', priorityName(original.priority), priorityName(updated.priority));
  compare('assignee_user_id', original.assigneeName, userName(updated.assigneeUserId));
  compare('requester_user_id', original.requesterName, userName(updated.requesterUserId));
  compare('app_id', original.appName, appName(updated.appId));
  compare('parent_task_id', original.parentTitle, parentTitle);
  compare('planned_start_date', date(original.plannedStartDate), date(updated.plannedStartDate));
  compare('planned_end_date', date(original.plannedEndDate), date(updated.plannedEndDate));
  compare('actual_start_date', date(original.actualStartDate), date(updated.actualStartDate));
  compare('actual_end_date', date(original.actualEndDate), date(updated.actualEndDate));
  compare('progress_rate', String(original.progressRate), String(updated.progressRate));
  compare('estimate_hours', money(original.estimateHours), money(updated.estimateHours));
  compare('actual_hours', money(original.actualHours), money(updated.actualHours));
  compare('is_milestone', original.isMilestone ? 'あり' : 'なし', updated.isMilestone ? 'あり' : 'なし');

  return changes;
}
