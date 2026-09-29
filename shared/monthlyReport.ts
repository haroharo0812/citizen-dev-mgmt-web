import {
  compareDate,
  dateOfTimestamp,
  diffDays,
  monthEnd,
  monthStart,
  monthOf,
  yearOf,
  todayString,
  type DateOnly,
} from './dateUtil.js';
import type { Category, CategorySummaryRow, MonthlyStatusRow, TaskItem } from './types.js';

/**
 * 月別開発状況（要件③）の集計。DBに依存しないため単体テストで検証できる。
 * 集計対象は「明細タスク」（子タスクを持つサマリ行を除いたタスク）とする。
 */

/** 子タスクを持つタスク（サマリ行）の taskId を集める。 */
export function collectSummaryTaskIds(tasks: TaskItem[]): Set<number> {
  const ids = new Set<number>();
  for (const task of tasks) {
    if (task.parentTaskId !== null) ids.add(task.parentTaskId);
  }
  return ids;
}

/** 集計対象（サマリ行ではない明細タスク）かどうか。 */
export function isDetailTask(task: TaskItem, summaryTaskIds: ReadonlySet<number>): boolean {
  return !summaryTaskIds.has(task.taskId);
}

/** 集計対象のタスクだけを抽出する。 */
export function detailTasks(tasks: TaskItem[]): TaskItem[] {
  const summaryIds = collectSummaryTaskIds(tasks);
  return tasks.filter((t) => isDetailTask(t, summaryIds));
}

function inMonth(value: DateOnly | null, year: number, month: number): boolean {
  return !!value && yearOf(value) === year && monthOf(value) === month;
}

/**
 * 月別集計を作る。
 * 当月は基準日時点、過去月は月末時点で「仕掛」「遅延」を数え、
 * 基準日より後に始まる月は実績が存在しないため集計しない。
 */
export function buildMonthlyReport(
  tasks: TaskItem[],
  year: number,
  releasedAppCounts?: Record<number, number> | null,
  today: DateOnly = todayString(),
): MonthlyStatusRow[] {
  const targets = detailTasks(tasks);
  const rows: MonthlyStatusRow[] = [];

  for (let month = 1; month <= 12; month++) {
    const start = monthStart(year, month);
    const end = monthEnd(year, month);
    const isFuture = compareDate(start, today) > 0;
    const evalDate = compareDate(end, today) <= 0 ? end : today;

    const row: MonthlyStatusRow = {
      year,
      month,
      createdCount: 0,
      startedCount: 0,
      completedCount: 0,
      inProgressAtEnd: 0,
      delayedAtEnd: 0,
      plannedHours: 0,
      actualHours: 0,
      releasedAppCount: releasedAppCounts?.[month] ?? 0,
      isFuture,
    };

    for (const task of targets) {
      if (inMonth(dateOfTimestamp(task.createdAt), year, month)) {
        row.createdCount++;
      }

      if (inMonth(task.actualStartDate, year, month)) {
        row.startedCount++;
      }

      if (inMonth(task.actualEndDate, year, month)) {
        row.completedCount++;
        row.actualHours += task.actualHours;
      }

      // 月末（当月は基準日）時点で着手済み・未完了
      if (
        !isFuture &&
        task.actualStartDate &&
        compareDate(task.actualStartDate, evalDate) <= 0 &&
        (task.actualEndDate === null || compareDate(task.actualEndDate, evalDate) > 0) &&
        task.statusKind !== 'CANCELED'
      ) {
        row.inProgressAtEnd++;
      }

      // 月末（当月は基準日）時点で予定終了日を超過していて未完了
      if (
        !isFuture &&
        task.plannedEndDate &&
        compareDate(task.plannedEndDate, evalDate) <= 0 &&
        (task.actualEndDate === null || compareDate(task.actualEndDate, evalDate) > 0) &&
        task.statusKind !== 'CANCELED'
      ) {
        row.delayedAtEnd++;
      }

      row.plannedHours += prorateHours(task, start, end);
    }

    row.plannedHours = round(row.plannedHours, 1);
    row.actualHours = round(row.actualHours, 1);
    rows.push(row);
  }

  return rows;
}

/**
 * 予定工数を予定期間の日数で按分し、その月に重なる分だけを返す。
 * 予定期間が未設定のタスクは按分しない（0）。
 */
export function prorateHours(task: TaskItem, periodStart: DateOnly, periodEnd: DateOnly): number {
  if (!task.plannedStartDate || !task.plannedEndDate || task.estimateHours <= 0) return 0;

  const totalDays = diffDays(task.plannedEndDate, task.plannedStartDate) + 1;
  if (totalDays <= 0) return 0;

  const overlapStart = compareDate(task.plannedStartDate, periodStart) > 0 ? task.plannedStartDate : periodStart;
  const overlapEnd = compareDate(task.plannedEndDate, periodEnd) < 0 ? task.plannedEndDate : periodEnd;
  const overlapDays = diffDays(overlapEnd, overlapStart) + 1;
  if (overlapDays <= 0) return 0;

  return round((task.estimateHours * overlapDays) / totalDays, 2);
}

/** カテゴリ別×月別の件数（予定開始月で分類）。 */
export function buildCategoryMatrix(tasks: TaskItem[], year: number, categories: Category[]): CategorySummaryRow[] {
  const targets = detailTasks(tasks);

  return [...categories]
    .sort((a, b) => a.displayOrder - b.displayOrder)
    .map((category) => {
      const row: CategorySummaryRow = {
        categoryId: category.categoryId,
        categoryName: category.categoryName,
        colorHex: category.colorHex,
        totalCount: 0,
        doneCount: 0,
        inProgressCount: 0,
        notStartedCount: 0,
        delayedCount: 0,
        estimateHours: 0,
        actualHours: 0,
        monthlyCounts: new Array<number>(13).fill(0),
      };

      for (const task of targets.filter((t) => t.categoryId === category.categoryId)) {
        row.totalCount++;
        row.estimateHours += task.estimateHours;
        row.actualHours += task.actualHours;

        if (task.statusKind === 'DONE') row.doneCount++;
        else if (task.statusKind === 'IN_PROGRESS') row.inProgressCount++;
        else if (task.statusKind === 'NOT_STARTED') row.notStartedCount++;

        if (task.delayDays > 0) row.delayedCount++;

        const basis = task.plannedStartDate ?? dateOfTimestamp(task.createdAt);
        if (basis && yearOf(basis) === year) {
          row.monthlyCounts[monthOf(basis)]++;
        }
      }

      row.estimateHours = round(row.estimateHours, 1);
      row.actualHours = round(row.actualHours, 1);
      return row;
    });
}

/** 完了 ÷ 起票（%）。 */
export function completionRatio(row: MonthlyStatusRow): number {
  return row.createdCount === 0 ? 0 : round((row.completedCount / row.createdCount) * 100, 1);
}

/** 完了率（%）。 */
export function doneRatio(row: CategorySummaryRow): number {
  return row.totalCount === 0 ? 0 : round((row.doneCount / row.totalCount) * 100, 1);
}

function round(value: number, digits: number): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}
