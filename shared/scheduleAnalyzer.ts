import { addDays, compareDate, diffDays, formatDisplay, todayString, type DateOnly } from './dateUtil.js';
import { isClosed, type TaskDependency, type TaskItem } from './types.js';

export type ScheduleIssueLevel = 'warning' | 'error';

export interface ScheduleIssue {
  taskId: number;
  taskCode: string;
  message: string;
  level: ScheduleIssueLevel;
}

/**
 * 依存関係と日程の整合性を判定する（DB非依存。単体テスト対象）。
 * WinForms 版 ScheduleAnalyzer と同じ仕様。
 */

/** 先行 → 後続 の依存を追加したときに循環が生じるかを判定する。 */
export function wouldCreateCycle(
  existing: readonly TaskDependency[],
  predecessorTaskId: number,
  successorTaskId: number,
): boolean {
  if (predecessorTaskId === successorTaskId) return true;

  const map = new Map<number, number[]>();
  for (const dependency of existing) {
    const list = map.get(dependency.predecessorTaskId);
    if (list) list.push(dependency.successorTaskId);
    else map.set(dependency.predecessorTaskId, [dependency.successorTaskId]);
  }

  // 後続タスクから辿って先行タスクに戻れるなら循環になる
  const visited = new Set<number>();
  const stack = [successorTaskId];
  while (stack.length > 0) {
    const current = stack.pop()!;
    if (current === predecessorTaskId) return true;
    if (visited.has(current)) continue;
    visited.add(current);
    const next = map.get(current);
    if (next) stack.push(...next);
  }

  return false;
}

/** 依存関係に対して日程が矛盾していないかを検証する。 */
export function findDependencyIssues(tasks: TaskItem[], dependencies: readonly TaskDependency[]): ScheduleIssue[] {
  const byId = new Map(tasks.map((t) => [t.taskId, t]));
  const issues: ScheduleIssue[] = [];

  for (const dependency of dependencies) {
    const pre = byId.get(dependency.predecessorTaskId);
    const suc = byId.get(dependency.successorTaskId);
    if (!pre || !suc) continue;

    const lag = dependency.lagDays;

    if (dependency.dependencyType === 'FS' && pre.plannedEndDate && suc.plannedStartDate) {
      if (compareDate(suc.plannedStartDate, addDays(pre.plannedEndDate, lag)) < 0) {
        issues.push({
          taskId: suc.taskId,
          taskCode: suc.taskCode,
          message: `「${suc.title}」の予定開始日(${formatDisplay(suc.plannedStartDate)})が、先行タスク「${pre.title}」の予定終了日(${formatDisplay(pre.plannedEndDate)})より前になっています。`,
          level: 'error',
        });
      }
    } else if (dependency.dependencyType === 'SS' && pre.plannedStartDate && suc.plannedStartDate) {
      if (compareDate(suc.plannedStartDate, addDays(pre.plannedStartDate, lag)) < 0) {
        issues.push({
          taskId: suc.taskId,
          taskCode: suc.taskCode,
          message: `「${suc.title}」の予定開始日が、先行タスク「${pre.title}」の予定開始日より前になっています。`,
          level: 'error',
        });
      }
    } else if (dependency.dependencyType === 'FF' && pre.plannedEndDate && suc.plannedEndDate) {
      if (compareDate(suc.plannedEndDate, addDays(pre.plannedEndDate, lag)) < 0) {
        issues.push({
          taskId: suc.taskId,
          taskCode: suc.taskCode,
          message: `「${suc.title}」の予定終了日が、先行タスク「${pre.title}」の予定終了日より前になっています。`,
          level: 'error',
        });
      }
    }

    // 先行タスクが未完了なのに後続が着手済みのケース
    if (dependency.dependencyType === 'FS' && pre.statusKind !== 'DONE' && suc.actualStartDate) {
      issues.push({
        taskId: suc.taskId,
        taskCode: suc.taskCode,
        message: `先行タスク「${pre.title}」が未完了のまま、「${suc.title}」が着手されています。`,
        level: 'warning',
      });
    }
  }

  return issues;
}

/** 遅延日数（予定終了日を過ぎた未完了タスク）。完了・中止は0。 */
export function calculateDelayDays(task: TaskItem, today: DateOnly = todayString()): number {
  if (isClosed(task) || !task.plannedEndDate) return 0;
  const days = diffDays(today, task.plannedEndDate);
  return days > 0 ? days : 0;
}

/**
 * 進捗の健全性を判定する。
 * 経過日数の割合に対して進捗率が閾値以上不足していれば注意、期限超過かつ未完了ならエラー。
 */
export function evaluateProgressHealth(
  task: TaskItem,
  today: DateOnly = todayString(),
  thresholdPoints = 20,
): ScheduleIssueLevel | null {
  if (isClosed(task) || !task.plannedStartDate || !task.plannedEndDate) return null;
  if (compareDate(today, task.plannedStartDate) < 0) return null;

  const totalDays = diffDays(task.plannedEndDate, task.plannedStartDate) + 1;
  const elapsedDays = Math.min(diffDays(today, task.plannedStartDate) + 1, totalDays);
  const expected = totalDays <= 0 ? 100 : Math.round((elapsedDays * 100) / totalDays);
  const gap = expected - task.progressRate;

  if (compareDate(today, task.plannedEndDate) > 0 && task.progressRate < 100) return 'error';
  return gap >= thresholdPoints ? 'warning' : null;
}
