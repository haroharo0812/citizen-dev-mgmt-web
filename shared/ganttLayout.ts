import {
  addDays,
  compareDate,
  daysInMonth,
  diffDays,
  formatDate,
  maxDate,
  minDate,
  monthStart,
  parseDate,
  type DateOnly,
} from './dateUtil.js';
import type { TaskItem } from './types.js';

/** ガントチャートの時間軸の粒度。 */
export type GanttScale = 'day' | 'week' | 'month';

export const PIXELS_PER_DAY: Record<GanttScale, number> = {
  day: 26,
  week: 8,
  month: 3,
};

export const DEFAULT_ROW_HEIGHT = 26;

export interface GanttRow {
  task: TaskItem;
  /** 0始まりの行番号。 */
  rowIndex: number;
  /** 子タスクなら1、親タスク・独立タスクなら0。 */
  indentLevel: number;
}

export interface GanttBar {
  x: number;
  width: number;
  isMilestone: boolean;
}

export interface GanttTick {
  date: DateOnly;
  x: number;
  width: number;
  label: string;
}

/**
 * ガントチャートの座標計算。描画ライブラリに依存しないため単体テストで検証できる。
 * （WinForms 版 CitizenDevMgmt.Core.Services.GanttLayout と同じ仕様）
 */
export class GanttLayout {
  readonly rangeStart: DateOnly;
  readonly rangeEnd: DateOnly;
  readonly scale: GanttScale;
  readonly rows: GanttRow[];
  readonly rowHeight: number;

  private constructor(rangeStart: DateOnly, rangeEnd: DateOnly, scale: GanttScale, rows: GanttRow[], rowHeight: number) {
    this.rangeStart = rangeStart;
    this.rangeEnd = rangeEnd;
    this.scale = scale;
    this.rows = rows;
    this.rowHeight = rowHeight;
  }

  get pixelsPerDay(): number {
    return PIXELS_PER_DAY[this.scale];
  }

  /** 時間軸全体の幅（px）。 */
  get totalWidth(): number {
    return Math.max(1, diffDays(this.rangeEnd, this.rangeStart) + 1) * this.pixelsPerDay;
  }

  /** 行領域全体の高さ（px）。 */
  get totalHeight(): number {
    return this.rows.length * this.rowHeight;
  }

  /**
   * 表示対象のタスクから配置を計算する。
   * 親タスク → その子タスク の順に並べ、日付が未設定のタスクも行だけ確保する。
   */
  static create(tasks: TaskItem[], scale: GanttScale, today: DateOnly, rowHeight = DEFAULT_ROW_HEIGHT): GanttLayout {
    const rows: GanttRow[] = [];
    let index = 0;

    const byOrder = (a: TaskItem, b: TaskItem) => a.sortOrder - b.sortOrder || a.taskId - b.taskId;

    const parents = tasks
      .filter((t) => t.parentTaskId === null)
      .sort((a, b) => (a.appCode || 'ZZZ').localeCompare(b.appCode || 'ZZZ') || byOrder(a, b));

    const childLookup = new Map<number, TaskItem[]>();
    for (const task of tasks) {
      if (task.parentTaskId === null) continue;
      const list = childLookup.get(task.parentTaskId);
      if (list) list.push(task);
      else childLookup.set(task.parentTaskId, [task]);
    }

    for (const parent of parents) {
      rows.push({ task: parent, rowIndex: index++, indentLevel: 0 });
      const children = childLookup.get(parent.taskId);
      if (!children) continue;
      for (const child of [...children].sort(byOrder)) {
        rows.push({ task: child, rowIndex: index++, indentLevel: 1 });
      }
      childLookup.delete(parent.taskId);
    }

    // 親が表示対象外の子タスクも取りこぼさない
    const orphans = [...childLookup.values()].flat().sort((a, b) => a.taskId - b.taskId);
    for (const orphan of orphans) {
      rows.push({ task: orphan, rowIndex: index++, indentLevel: 1 });
    }

    const { start, end } = GanttLayout.calculateRange(tasks, today, scale);
    return new GanttLayout(start, end, scale, rows, rowHeight);
  }

  /** 表示範囲（月初と月末に丸める）。 */
  static calculateRange(tasks: TaskItem[], today: DateOnly, scale: GanttScale): { start: DateOnly; end: DateOnly } {
    const dates: DateOnly[] = [];
    for (const task of tasks) {
      if (task.plannedStartDate) dates.push(task.plannedStartDate);
      if (task.plannedEndDate) dates.push(task.plannedEndDate);
      if (task.actualStartDate) dates.push(task.actualStartDate);
      if (task.actualEndDate) dates.push(task.actualEndDate);
    }
    if (dates.length === 0) dates.push(today);

    let min = minDate(...dates)!;
    let max = maxDate(...dates)!;

    // 今日が範囲外でも今日線を描けるようにする
    if (compareDate(today, min) < 0) min = today;
    if (compareDate(today, max) > 0) max = today;

    const padding = scale === 'day' ? 3 : scale === 'week' ? 7 : 15;
    min = addDays(min, -padding);
    max = addDays(max, padding);

    const minDateObj = parseDate(min)!;
    const maxDateObj = parseDate(max)!;
    const start = monthStart(minDateObj.getFullYear(), minDateObj.getMonth() + 1);
    const endYear = maxDateObj.getFullYear();
    const endMonth = maxDateObj.getMonth() + 1;
    const end = formatDate(new Date(endYear, endMonth - 1, daysInMonth(endYear, endMonth)));
    return { start, end };
  }

  /** 日付に対応するX座標（px）。範囲開始日が0。 */
  xOf(date: DateOnly): number {
    return diffDays(date, this.rangeStart) * this.pixelsPerDay;
  }

  /** X座標に対応する日付。 */
  dateOf(x: number): DateOnly {
    return addDays(this.rangeStart, Math.floor(x / this.pixelsPerDay));
  }

  /** 行番号に対応するY座標（px）。 */
  yOf(rowIndex: number): number {
    return rowIndex * this.rowHeight;
  }

  /** Y座標に対応する行（範囲外は null）。 */
  rowAt(y: number): GanttRow | null {
    if (y < 0) return null;
    const index = Math.floor(y / this.rowHeight);
    return index >= 0 && index < this.rows.length ? this.rows[index] : null;
  }

  /** 予定期間のバー。日付が無い場合は null。 */
  plannedBar(task: TaskItem): GanttBar | null {
    if (!task.plannedStartDate || !task.plannedEndDate) return null;
    return this.buildBar(task.plannedStartDate, task.plannedEndDate, task.isMilestone);
  }

  /** 実績期間のバー。未着手なら null、未完了なら本日までを描く。 */
  actualBar(task: TaskItem, today: DateOnly): GanttBar | null {
    if (!task.actualStartDate) return null;
    let end = task.actualEndDate ?? today;
    if (compareDate(end, task.actualStartDate) < 0) end = task.actualStartDate;
    return this.buildBar(task.actualStartDate, end, false);
  }

  private buildBar(start: DateOnly, end: DateOnly, isMilestone: boolean): GanttBar {
    const x = this.xOf(start);
    let width = (diffDays(end, start) + 1) * this.pixelsPerDay;
    if (isMilestone) {
      width = Math.max(this.pixelsPerDay, this.rowHeight * 0.6);
    }
    return { x, width: Math.max(width, 3), isMilestone };
  }

  /** 時間軸の上段目盛り（年月）。 */
  majorTicks(): GanttTick[] {
    const ticks: GanttTick[] = [];
    const startDate = parseDate(this.rangeStart)!;
    let cursorYear = startDate.getFullYear();
    let cursorMonth = startDate.getMonth() + 1;

    while (true) {
      const cursor = monthStart(cursorYear, cursorMonth);
      if (compareDate(cursor, this.rangeEnd) > 0) break;

      const nextMonth = cursorMonth === 12 ? monthStart(cursorYear + 1, 1) : monthStart(cursorYear, cursorMonth + 1);
      const from = compareDate(cursor, this.rangeStart) < 0 ? this.rangeStart : cursor;
      const to = compareDate(nextMonth, this.rangeEnd) > 0 ? addDays(this.rangeEnd, 1) : nextMonth;
      ticks.push({
        date: cursor,
        x: this.xOf(from),
        width: diffDays(to, from) * this.pixelsPerDay,
        label: `${cursorYear}年${cursorMonth}月`,
      });

      if (cursorMonth === 12) {
        cursorYear += 1;
        cursorMonth = 1;
      } else {
        cursorMonth += 1;
      }
    }

    return ticks;
  }

  /** 時間軸の下段目盛り。 */
  minorTicks(): GanttTick[] {
    if (this.scale === 'day') {
      const ticks: GanttTick[] = [];
      for (let date = this.rangeStart; compareDate(date, this.rangeEnd) <= 0; date = addDays(date, 1)) {
        ticks.push({ date, x: this.xOf(date), width: this.pixelsPerDay, label: `${Number(date.slice(8, 10))}` });
      }
      return ticks;
    }

    if (this.scale === 'week') {
      const ticks: GanttTick[] = [];
      const startDate = parseDate(this.rangeStart)!;
      let weekStart = addDays(this.rangeStart, -startDate.getDay());
      while (compareDate(weekStart, this.rangeEnd) <= 0) {
        const from = compareDate(weekStart, this.rangeStart) < 0 ? this.rangeStart : weekStart;
        const weekEnd = addDays(weekStart, 7);
        const to = compareDate(weekEnd, this.rangeEnd) > 0 ? addDays(this.rangeEnd, 1) : weekEnd;
        ticks.push({
          date: from,
          x: this.xOf(from),
          width: diffDays(to, from) * this.pixelsPerDay,
          label: `${Number(from.slice(5, 7))}/${Number(from.slice(8, 10))}`,
        });
        weekStart = weekEnd;
      }
      return ticks;
    }

    return this.majorTicks().map((tick) => ({ ...tick, label: `${Number(tick.date.slice(5, 7))}月` }));
  }
}
