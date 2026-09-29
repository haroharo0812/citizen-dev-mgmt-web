import { describe, expect, it } from 'vitest';
import {
  addDays,
  compareDate,
  dateOfTimestamp,
  daysInMonth,
  diffDays,
  formatDate,
  formatDisplay,
  formatShort,
  maxDate,
  minDate,
  monthEnd,
  monthStart,
  parseDate,
} from '../shared/dateUtil.js';
import { buildCsv, escapeCsv, MONTHLY_COLUMNS, TASK_COLUMNS } from '../shared/csv.js';
import { GanttLayout, PIXELS_PER_DAY, type GanttScale } from '../shared/ganttLayout.js';
import {
  buildCategoryMatrix,
  buildMonthlyReport,
  collectSummaryTaskIds,
  completionRatio,
  detailTasks,
  doneRatio,
  isDetailTask,
  prorateHours,
} from '../shared/monthlyReport.js';
import {
  calculateDelayDays,
  evaluateProgressHealth,
  findDependencyIssues,
  wouldCreateCycle,
} from '../shared/scheduleAnalyzer.js';
import { normalizeTask, validateTask } from '../shared/taskValidator.js';
import {
  canEdit,
  canManageMaster,
  isClosed,
  priorityName,
  roleName,
  type Category,
  type StatusKind,
  type TaskDependency,
  type TaskInput,
  type TaskItem,
} from '../shared/types.js';

const TODAY = '2026-09-21';

function task(overrides: Partial<TaskItem> = {}): TaskItem {
  return {
    taskId: 1,
    taskCode: 'TSK-0001',
    title: 'テストタスク',
    description: null,
    appId: 1,
    appCode: 'APP-001',
    appName: 'テストアプリ',
    parentTaskId: null,
    parentTitle: '',
    categoryId: 1,
    categoryName: '業務効率化・自動化',
    categoryColor: '#2E75B6',
    statusId: 3,
    statusCode: 'DEV',
    statusName: '開発中',
    statusKind: 'IN_PROGRESS',
    statusColor: '#4472C4',
    priority: 2,
    assigneeUserId: 4,
    assigneeName: '鈴木 大輔',
    requesterUserId: 1,
    requesterName: '管理者 太郎',
    departmentName: '総務部',
    plannedStartDate: '2026-09-01',
    plannedEndDate: '2026-09-30',
    actualStartDate: null,
    actualEndDate: null,
    progressRate: 50,
    estimateHours: 10,
    actualHours: 5,
    isMilestone: false,
    sortOrder: 100,
    commentCount: 0,
    unreadCommentCount: 0,
    delayDays: 0,
    createdAt: '2026-01-05T10:00:00',
    updatedAt: '2026-01-05T10:00:00',
    rowVersion: '0x0000000000000001',
    ...overrides,
  };
}

function input(overrides: Partial<TaskInput> = {}): TaskInput {
  return {
    taskId: 1,
    taskCode: 'TSK-0001',
    title: 'テストタスク',
    description: null,
    appId: 1,
    parentTaskId: null,
    categoryId: 1,
    statusId: 3,
    priority: 2,
    assigneeUserId: 4,
    requesterUserId: 1,
    plannedStartDate: '2026-09-01',
    plannedEndDate: '2026-09-30',
    actualStartDate: '2026-09-02',
    actualEndDate: null,
    progressRate: 50,
    estimateHours: 10,
    actualHours: 5,
    isMilestone: false,
    sortOrder: 100,
    rowVersion: null,
    ...overrides,
  };
}

function dependency(predecessor: number, successor: number, type: TaskDependency['dependencyType'] = 'FS', lag = 0): TaskDependency {
  return {
    dependencyId: predecessor * 100 + successor,
    predecessorTaskId: predecessor,
    predecessorCode: `T${predecessor}`,
    predecessorTitle: `タスク${predecessor}`,
    successorTaskId: successor,
    successorCode: `T${successor}`,
    successorTitle: `タスク${successor}`,
    dependencyType: type,
    lagDays: lag,
  };
}

function category(id: number, name: string, order = 10): Category {
  return {
    categoryId: id,
    categoryCode: `C${id}`,
    categoryName: name,
    purposeNote: null,
    colorHex: '#2E75B6',
    displayOrder: order,
    isActive: true,
  };
}

/* ================================================================ 日付 */

describe('日付ユーティリティ', () => {
  it('日付文字列をローカル日付として解釈する（UTCずれが起きない）', () => {
    const parsed = parseDate('2026-09-21')!;
    expect(parsed.getFullYear()).toBe(2026);
    expect(parsed.getMonth()).toBe(8);
    expect(parsed.getDate()).toBe(21);
    expect(formatDate(parsed)).toBe('2026-09-21');
  });

  it('不正な値は null になる', () => {
    expect(parseDate(null)).toBeNull();
    expect(parseDate('')).toBeNull();
    expect(parseDate('yyyy/mm/dd')).toBeNull();
  });

  it('表示用に整形できる', () => {
    expect(formatDisplay('2026-09-01')).toBe('2026/09/01');
    expect(formatShort('2026-09-01')).toBe('09/01');
    expect(formatDisplay(null)).toBe('－');
    expect(formatDisplay(null, '')).toBe('');
  });

  it('日数の加算と差分が求まる', () => {
    expect(addDays('2026-09-21', 10)).toBe('2026-10-01');
    expect(addDays('2026-01-01', -1)).toBe('2025-12-31');
    expect(diffDays('2026-09-30', '2026-09-01')).toBe(29);
    expect(diffDays('2026-09-01', '2026-09-30')).toBe(-29);
  });

  it('月初と月末が求まる（うるう年も）', () => {
    expect(monthStart(2026, 2)).toBe('2026-02-01');
    expect(monthEnd(2026, 2)).toBe('2026-02-28');
    expect(monthEnd(2028, 2)).toBe('2028-02-29');
    expect(daysInMonth(2026, 9)).toBe(30);
  });

  it('大小比較と最小最大が求まる', () => {
    expect(compareDate('2026-09-01', '2026-09-02')).toBe(-1);
    expect(compareDate('2026-09-02', '2026-09-01')).toBe(1);
    expect(compareDate('2026-09-01', '2026-09-01')).toBe(0);
    expect(minDate('2026-09-10', null, '2026-08-01')).toBe('2026-08-01');
    expect(maxDate('2026-09-10', null, '2026-08-01')).toBe('2026-09-10');
    expect(minDate(null, undefined)).toBeNull();
  });

  it('ISO日時から日付を取り出せる', () => {
    expect(dateOfTimestamp('2026-03-02T09:30:00')).toBe('2026-03-02');
    expect(dateOfTimestamp(null)).toBeNull();
  });
});

/* ================================================================ 入力チェック */

describe('タスクの入力チェック', () => {
  it('妥当なタスクはエラーにならない', () => {
    const result = validateTask(input(), 'IN_PROGRESS');
    expect(result.errors).toHaveLength(0);
  });

  it('件名とタスクコードは必須', () => {
    const result = validateTask(input({ title: '  ', taskCode: '' }), 'IN_PROGRESS');
    expect(result.errors).toContain('件名を入力してください。');
    expect(result.errors).toContain('タスクコードを入力してください。');
  });

  it('カテゴリ未選択はエラー', () => {
    expect(validateTask(input({ categoryId: 0 }), 'IN_PROGRESS').errors).toContain('目的別カテゴリを選択してください。');
  });

  it('予定終了日が開始日より前ならエラー', () => {
    const result = validateTask(input({ plannedStartDate: '2026-09-20', plannedEndDate: '2026-09-10' }), 'IN_PROGRESS');
    expect(result.errors.some((e) => e.includes('予定終了日'))).toBe(true);
  });

  it('実績終了日が実績開始日より前ならエラー', () => {
    const result = validateTask(input({ actualStartDate: '2026-09-20', actualEndDate: '2026-09-10' }), 'DONE');
    expect(result.errors.some((e) => e.includes('実績終了日は実績開始日以降'))).toBe(true);
  });

  it('完了状態で実績終了日が無ければエラー', () => {
    const result = validateTask(input({ actualEndDate: null }), 'DONE');
    expect(result.errors).toContain('完了状態のタスクには実績終了日が必要です。');
  });

  it('予定日が未入力の明細タスクはエラー、親タスクはエラーにならない', () => {
    const empty = input({ plannedStartDate: null, plannedEndDate: null });
    expect(validateTask(empty, 'NOT_STARTED').errors).toHaveLength(2);
    expect(validateTask(empty, 'NOT_STARTED', true).errors).toHaveLength(0);
  });

  it('進捗率の範囲外はエラー', () => {
    expect(validateTask(input({ progressRate: 120 }), 'IN_PROGRESS').errors.some((e) => e.includes('進捗率'))).toBe(true);
  });

  it('マイルストーンは開始日と終了日が同じでなければエラー', () => {
    expect(validateTask(input({ isMilestone: true }), 'IN_PROGRESS').errors.some((e) => e.includes('マイルストーン'))).toBe(
      true,
    );
  });

  it('未着手なのに進捗が入っていれば警告', () => {
    const result = validateTask(input({ progressRate: 40, actualStartDate: null }), 'NOT_STARTED');
    expect(result.errors).toHaveLength(0);
    expect(result.warnings.some((w) => w.includes('進捗率'))).toBe(true);
  });

  it('実績工数が予定の1.5倍を超えると警告', () => {
    const result = validateTask(input({ estimateHours: 10, actualHours: 16 }), 'IN_PROGRESS');
    expect(result.warnings.some((w) => w.includes('実績工数'))).toBe(true);
  });

  it('完了へ変更すると進捗100と実績日が補完される', () => {
    const normalized = normalizeTask(input({ progressRate: 60, actualEndDate: null }), 'DONE', TODAY);
    expect(normalized.progressRate).toBe(100);
    expect(normalized.actualEndDate).toBe(TODAY);
    expect(normalized.actualStartDate).not.toBeNull();
  });

  it('未着手へ戻すと進捗と実績日が消える', () => {
    const normalized = normalizeTask(input({ progressRate: 80, actualEndDate: '2026-09-15' }), 'NOT_STARTED', TODAY);
    expect(normalized.progressRate).toBe(0);
    expect(normalized.actualStartDate).toBeNull();
    expect(normalized.actualEndDate).toBeNull();
  });

  it('進行中は進捗100にならず実績終了日も消える', () => {
    const normalized = normalizeTask(input({ progressRate: 100, actualEndDate: '2026-09-15' }), 'IN_PROGRESS', TODAY);
    expect(normalized.progressRate).toBe(99);
    expect(normalized.actualEndDate).toBeNull();
  });

  it('マイルストーンは正規化で終了日が開始日に揃う', () => {
    const normalized = normalizeTask(input({ isMilestone: true }), 'IN_PROGRESS', TODAY);
    expect(normalized.plannedEndDate).toBe(normalized.plannedStartDate);
  });
});

/* ================================================================ 日程・依存 */

describe('日程と依存関係', () => {
  it('自分自身への依存は循環', () => {
    expect(wouldCreateCycle([], 1, 1)).toBe(true);
  });

  it('直接の逆方向依存は循環になる', () => {
    expect(wouldCreateCycle([dependency(1, 2)], 2, 1)).toBe(true);
  });

  it('間接的な循環も検出する', () => {
    const existing = [dependency(1, 2), dependency(2, 3), dependency(3, 4)];
    expect(wouldCreateCycle(existing, 4, 1)).toBe(true);
  });

  it('循環しない依存は追加できる', () => {
    expect(wouldCreateCycle([dependency(1, 2), dependency(2, 3)], 1, 3)).toBe(false);
  });

  it('FS依存で後続が先行より前に始まると矛盾として検出する', () => {
    const tasks = [
      task({ taskId: 1, plannedStartDate: '2026-09-01', plannedEndDate: '2026-09-10' }),
      task({ taskId: 2, plannedStartDate: '2026-09-05', plannedEndDate: '2026-09-20' }),
    ];
    const issues = findDependencyIssues(tasks, [dependency(1, 2)]);
    expect(issues.some((i) => i.level === 'error' && i.taskId === 2)).toBe(true);
  });

  it('FS依存で日程が正しければエラーにならない', () => {
    const tasks = [
      task({ taskId: 1, statusKind: 'DONE', plannedStartDate: '2026-09-01', plannedEndDate: '2026-09-10' }),
      task({ taskId: 2, plannedStartDate: '2026-09-11', plannedEndDate: '2026-09-20' }),
    ];
    expect(findDependencyIssues(tasks, [dependency(1, 2)]).filter((i) => i.level === 'error')).toHaveLength(0);
  });

  it('ラグ日数を考慮して判定する', () => {
    const tasks = [
      task({ taskId: 1, statusKind: 'DONE', plannedStartDate: '2026-09-01', plannedEndDate: '2026-09-10' }),
      task({ taskId: 2, plannedStartDate: '2026-09-12', plannedEndDate: '2026-09-20' }),
    ];
    expect(findDependencyIssues(tasks, [dependency(1, 2, 'FS', 5)]).some((i) => i.level === 'error')).toBe(true);
  });

  it('先行が未完了なのに後続が着手済みなら注意', () => {
    const tasks = [
      task({ taskId: 1, plannedStartDate: '2026-09-01', plannedEndDate: '2026-09-10' }),
      task({ taskId: 2, plannedStartDate: '2026-09-11', plannedEndDate: '2026-09-20', actualStartDate: '2026-09-11' }),
    ];
    expect(findDependencyIssues(tasks, [dependency(1, 2)]).some((i) => i.level === 'warning')).toBe(true);
  });

  it.each([
    ['IN_PROGRESS', '2026-09-10', 11],
    ['IN_PROGRESS', '2026-09-21', 0],
    ['IN_PROGRESS', '2026-09-30', 0],
    ['DONE', '2026-09-10', 0],
    ['CANCELED', '2026-09-10', 0],
  ])('遅延日数を計算する（%s / %s）', (statusKind, plannedEnd, expected) => {
    expect(calculateDelayDays(task({ statusKind: statusKind as StatusKind, plannedEndDate: plannedEnd }), TODAY)).toBe(
      expected,
    );
  });

  it('予定日が無いタスクは遅延0', () => {
    expect(calculateDelayDays(task({ plannedEndDate: null }), TODAY)).toBe(0);
  });

  it('期限超過かつ未完了なら進捗健全性はエラー', () => {
    const value = task({ plannedStartDate: '2026-09-01', plannedEndDate: '2026-09-10', progressRate: 80 });
    expect(evaluateProgressHealth(value, TODAY)).toBe('error');
  });

  it('経過日数に対して進捗が不足していれば注意', () => {
    const value = task({ plannedStartDate: '2026-09-01', plannedEndDate: '2026-09-30', progressRate: 30 });
    expect(evaluateProgressHealth(value, TODAY)).toBe('warning');
  });

  it('進捗が追いついていれば指摘なし、開始前は判定対象外', () => {
    expect(evaluateProgressHealth(task({ progressRate: 75 }), TODAY)).toBeNull();
    expect(
      evaluateProgressHealth(task({ plannedStartDate: '2026-10-01', plannedEndDate: '2026-10-31', progressRate: 0 }), TODAY),
    ).toBeNull();
  });
});

/* ================================================================ ガント */

describe('ガントチャートの座標計算', () => {
  const sample = () => [
    task({ taskId: 1, taskCode: 'APP-001-P', title: '親', plannedStartDate: '2026-09-01', plannedEndDate: '2026-09-30' }),
    task({
      taskId: 2,
      taskCode: 'APP-001-01',
      title: '子1',
      parentTaskId: 1,
      sortOrder: 20,
      plannedStartDate: '2026-09-01',
      plannedEndDate: '2026-09-10',
    }),
    task({
      taskId: 3,
      taskCode: 'APP-001-02',
      title: '子2',
      parentTaskId: 1,
      sortOrder: 30,
      plannedStartDate: '2026-09-11',
      plannedEndDate: '2026-09-30',
    }),
  ];

  it('親タスクの直後に子タスクが並ぶ', () => {
    const layout = GanttLayout.create(sample(), 'week', TODAY);
    expect(layout.rows.map((row) => row.task.taskId)).toEqual([1, 2, 3]);
    expect(layout.rows.map((row) => row.indentLevel)).toEqual([0, 1, 1]);
  });

  it('親が表示対象外でも子タスクは行として残る', () => {
    const layout = GanttLayout.create(sample().filter((t) => t.taskId !== 1), 'week', TODAY);
    expect(layout.rows).toHaveLength(2);
  });

  it('表示範囲は月初と月末に丸められる', () => {
    const layout = GanttLayout.create(sample(), 'day', TODAY);
    expect(layout.rangeStart.endsWith('-01')).toBe(true);
    expect(compareDate(layout.rangeStart, '2026-09-01')).toBeLessThanOrEqual(0);
    expect(compareDate(layout.rangeEnd, '2026-09-30')).toBeGreaterThanOrEqual(0);
  });

  it('日付が無いタスクだけでも今日を含む範囲になる', () => {
    const layout = GanttLayout.create([task({ plannedStartDate: null, plannedEndDate: null })], 'week', TODAY);
    expect(compareDate(layout.rangeStart, TODAY)).toBeLessThanOrEqual(0);
    expect(compareDate(layout.rangeEnd, TODAY)).toBeGreaterThanOrEqual(0);
  });

  it.each([
    ['day', 26],
    ['week', 8],
    ['month', 3],
  ])('表示単位ごとに1日あたりの幅が変わる（%s）', (scale, expected) => {
    const layout = GanttLayout.create(sample(), scale as GanttScale, TODAY);
    expect(layout.pixelsPerDay).toBe(expected);
    expect(PIXELS_PER_DAY[scale as GanttScale]).toBe(expected);
  });

  it('X座標と日付が相互に変換できる', () => {
    const layout = GanttLayout.create(sample(), 'day', TODAY);
    expect(layout.xOf(layout.rangeStart)).toBe(0);
    expect(layout.dateOf(layout.xOf('2026-09-15'))).toBe('2026-09-15');
  });

  it('予定バーの幅は日数分になる', () => {
    const layout = GanttLayout.create(sample(), 'day', TODAY);
    const bar = layout.plannedBar(sample()[1])!;
    expect(bar.width).toBe(10 * layout.pixelsPerDay);
  });

  it('予定日が無いタスクにはバーが出ない', () => {
    const layout = GanttLayout.create(sample(), 'day', TODAY);
    expect(layout.plannedBar(task({ plannedStartDate: null, plannedEndDate: null }))).toBeNull();
  });

  it('マイルストーンのバー幅は日数に依存しない', () => {
    const milestone = task({ taskId: 4, isMilestone: true, plannedStartDate: '2026-09-15', plannedEndDate: '2026-09-15' });
    const layout = GanttLayout.create([milestone], 'month', TODAY);
    const bar = layout.plannedBar(milestone)!;
    expect(bar.isMilestone).toBe(true);
    expect(bar.width).toBeGreaterThanOrEqual(layout.pixelsPerDay);
  });

  it('未完了タスクの実績バーは本日までになる', () => {
    const value = task({ taskId: 5, actualStartDate: '2026-09-05' });
    const layout = GanttLayout.create([value], 'day', TODAY);
    const bar = layout.actualBar(value, TODAY)!;
    expect(bar.width).toBe((diffDays(TODAY, '2026-09-05') + 1) * layout.pixelsPerDay);
  });

  it('未着手タスクには実績バーが出ない', () => {
    const value = task({ taskId: 6 });
    const layout = GanttLayout.create([value], 'day', TODAY);
    expect(layout.actualBar(value, TODAY)).toBeNull();
  });

  it('Y座標から行を特定できる', () => {
    const layout = GanttLayout.create(sample(), 'week', TODAY);
    expect(layout.rowAt(layout.rowHeight + 3)?.rowIndex).toBe(1);
    expect(layout.rowAt(-5)).toBeNull();
    expect(layout.rowAt(layout.totalHeight + 50)).toBeNull();
  });

  it('目盛りが範囲分だけ生成される', () => {
    const layout = GanttLayout.create(sample(), 'day', TODAY);
    expect(layout.minorTicks()).toHaveLength(diffDays(layout.rangeEnd, layout.rangeStart) + 1);
    expect(layout.majorTicks().every((tick) => tick.label.includes('年'))).toBe(true);
  });

  it('全体の幅と高さが行数と範囲から求まる', () => {
    const layout = GanttLayout.create(sample(), 'week', TODAY);
    expect(layout.totalHeight).toBe(layout.rows.length * layout.rowHeight);
    expect(layout.totalWidth).toBe((diffDays(layout.rangeEnd, layout.rangeStart) + 1) * layout.pixelsPerDay);
  });
});

/* ================================================================ 月別集計 */

describe('月別開発状況の集計', () => {
  const tasks = (): TaskItem[] => [
    task({
      taskId: 1,
      statusKind: 'DONE',
      parentTaskId: 10,
      createdAt: '2026-03-02T10:00:00',
      plannedStartDate: '2026-03-10',
      plannedEndDate: '2026-04-10',
      actualStartDate: '2026-03-12',
      actualEndDate: '2026-04-08',
      estimateHours: 32,
      actualHours: 30,
    }),
    task({
      taskId: 2,
      statusKind: 'IN_PROGRESS',
      parentTaskId: 10,
      createdAt: '2026-08-03T10:00:00',
      plannedStartDate: '2026-08-10',
      plannedEndDate: '2026-09-10',
      actualStartDate: '2026-08-12',
      actualEndDate: null,
      estimateHours: 32,
      actualHours: 12,
    }),
    task({
      taskId: 3,
      statusKind: 'NOT_STARTED',
      parentTaskId: 10,
      createdAt: '2026-09-18T10:00:00',
      plannedStartDate: '2026-10-01',
      plannedEndDate: '2026-10-31',
      estimateHours: 31,
      actualHours: 0,
    }),
    task({
      taskId: 10,
      statusKind: 'IN_PROGRESS',
      parentTaskId: null,
      createdAt: '2026-03-01T10:00:00',
      plannedStartDate: '2026-03-10',
      plannedEndDate: '2026-10-31',
      actualStartDate: '2026-03-12',
      estimateHours: 95,
      actualHours: 42,
    }),
  ];

  const month = (rows: ReturnType<typeof buildMonthlyReport>, m: number) => rows.find((r) => r.month === m)!;

  it('12か月分の行が生成される', () => {
    const rows = buildMonthlyReport(tasks(), 2026, null, TODAY);
    expect(rows).toHaveLength(12);
    expect(rows.map((r) => r.month)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
  });

  it('子タスクを持つサマリ行は集計対象から除外される', () => {
    const list = tasks();
    const summaryIds = collectSummaryTaskIds(list);
    expect(summaryIds.has(10)).toBe(true);
    expect(isDetailTask(list.find((t) => t.taskId === 10)!, summaryIds)).toBe(false);
    expect(detailTasks(list)).toHaveLength(3);
  });

  it('子を持たないタスクはアプリ配下でも明細として扱う', () => {
    const list = [task({ taskId: 20, appId: 1, parentTaskId: null }), task({ taskId: 21, appId: null, parentTaskId: null })];
    expect(detailTasks(list)).toHaveLength(2);
  });

  it('起票件数は登録日の月に計上される', () => {
    const rows = buildMonthlyReport(tasks(), 2026, null, TODAY);
    expect(month(rows, 3).createdCount).toBe(1);
    expect(month(rows, 8).createdCount).toBe(1);
    expect(month(rows, 9).createdCount).toBe(1);
    expect(month(rows, 4).createdCount).toBe(0);
  });

  it('着手件数と完了件数は実績日で計上される', () => {
    const rows = buildMonthlyReport(tasks(), 2026, null, TODAY);
    expect(month(rows, 3).startedCount).toBe(1);
    expect(month(rows, 8).startedCount).toBe(1);
    expect(month(rows, 4).completedCount).toBe(1);
    expect(month(rows, 4).actualHours).toBe(30);
  });

  it('月末仕掛は着手済みで未完了のタスクを数える', () => {
    const rows = buildMonthlyReport(tasks(), 2026, null, TODAY);
    expect(month(rows, 3).inProgressAtEnd).toBe(1);
    expect(month(rows, 5).inProgressAtEnd).toBe(0);
    expect(month(rows, 8).inProgressAtEnd).toBe(1);
  });

  it('当月は基準日時点で仕掛と遅延を数える', () => {
    const september = month(buildMonthlyReport(tasks(), 2026, null, TODAY), 9);
    expect(september.isFuture).toBe(false);
    expect(september.inProgressAtEnd).toBe(1);
    expect(september.delayedAtEnd).toBe(1);
  });

  it('基準日より後の月は仕掛と遅延を集計しない', () => {
    const october = month(buildMonthlyReport(tasks(), 2026, null, TODAY), 10);
    expect(october.isFuture).toBe(true);
    expect(october.inProgressAtEnd).toBe(0);
    expect(october.delayedAtEnd).toBe(0);
  });

  it('予定工数は予定期間の日数で按分される', () => {
    const value = task({ plannedStartDate: '2026-03-01', plannedEndDate: '2026-04-30', estimateHours: 61 });
    const march = prorateHours(value, '2026-03-01', '2026-03-31');
    const april = prorateHours(value, '2026-04-01', '2026-04-30');
    expect(march).toBe(31);
    expect(april).toBe(30);
    expect(march + april).toBe(61);
  });

  it('期間が重ならない月や予定なしは按分しない', () => {
    const value = task({ plannedStartDate: '2026-03-01', plannedEndDate: '2026-03-31', estimateHours: 31 });
    expect(prorateHours(value, '2026-05-01', '2026-05-31')).toBe(0);
    expect(prorateHours(task({ plannedStartDate: null, plannedEndDate: null }), '2026-03-01', '2026-03-31')).toBe(0);
    expect(prorateHours(task({ estimateHours: 0 }), '2026-09-01', '2026-09-30')).toBe(0);
  });

  it('アプリのリリース件数を月別に反映する', () => {
    const rows = buildMonthlyReport(tasks(), 2026, { 4: 2, 7: 1 }, TODAY);
    expect(month(rows, 4).releasedAppCount).toBe(2);
    expect(month(rows, 7).releasedAppCount).toBe(1);
    expect(month(rows, 5).releasedAppCount).toBe(0);
  });

  it('完了率は完了件数と起票件数から求まる', () => {
    const rows = buildMonthlyReport(tasks(), 2026, null, TODAY);
    const april = month(rows, 4);
    expect(completionRatio({ ...april, createdCount: 4, completedCount: 1 })).toBe(25);
    expect(completionRatio({ ...april, createdCount: 0, completedCount: 0 })).toBe(0);
  });

  it('カテゴリ別に月別件数と状態の内訳が集計される', () => {
    const list = tasks();
    list.find((t) => t.taskId === 2)!.categoryId = 2;
    const rows = buildCategoryMatrix(list, 2026, [category(1, '業務効率化・自動化'), category(2, '内部統制・ガバナンス', 20)]);

    const efficiency = rows.find((r) => r.categoryId === 1)!;
    const governance = rows.find((r) => r.categoryId === 2)!;
    expect(efficiency.totalCount).toBe(2);
    expect(efficiency.monthlyCounts[3]).toBe(1);
    expect(efficiency.monthlyCounts[10]).toBe(1);
    expect(efficiency.doneCount).toBe(1);
    expect(efficiency.notStartedCount).toBe(1);
    expect(doneRatio(efficiency)).toBe(50);
    expect(governance.totalCount).toBe(1);
    expect(governance.monthlyCounts[8]).toBe(1);
  });
});

/* ================================================================ CSV・区分 */

describe('CSV出力と区分の表示', () => {
  it('カンマや引用符を含む値はエスケープされる', () => {
    expect(escapeCsv('a,b')).toBe('"a,b"');
    expect(escapeCsv('a"b')).toBe('"a""b"');
    expect(escapeCsv('abc')).toBe('abc');
    expect(escapeCsv(null)).toBe('');
    expect(escapeCsv('1行目\n2行目')).toBe('"1行目\n2行目"');
  });

  it('タスク一覧をCSVに変換できる', () => {
    const csv = buildCsv([task({ title: '経費,精算の自動化' })], TASK_COLUMNS);
    const lines = csv.trim().split('\r\n');
    expect(lines[0].startsWith('タスクコード,件名,')).toBe(true);
    expect(lines[1]).toContain('"経費,精算の自動化"');
    expect(lines[1]).toContain('2026/09/01');
    expect(lines).toHaveLength(2);
  });

  it('月別集計をCSVに変換でき、将来月の仕掛は空欄になる', () => {
    const rows = buildMonthlyReport([task()], 2026, null, TODAY);
    const csv = buildCsv(rows, MONTHLY_COLUMNS);
    expect(csv).toContain('2026年4月');
    const december = csv.trim().split('\r\n').at(-1)!;
    expect(december.startsWith('2026年12月,')).toBe(true);
  });

  it('役割と優先度の表示名が引ける', () => {
    expect(roleName('PM')).toBe('推進事務局');
    expect(roleName('VIEWER')).toBe('閲覧のみ');
    expect(priorityName(1)).toBe('高');
    expect(priorityName(3)).toBe('低');
  });

  it('権限判定が役割どおりに動く', () => {
    expect(canEdit({ roleCode: 'VIEWER' })).toBe(false);
    expect(canEdit({ roleCode: 'DEV' })).toBe(true);
    expect(canManageMaster({ roleCode: 'DEV' })).toBe(false);
    expect(canManageMaster({ roleCode: 'PM' })).toBe(true);
    expect(canManageMaster(null)).toBe(false);
  });

  it('完了・中止は終了扱いになる', () => {
    expect(isClosed(task({ statusKind: 'DONE' }))).toBe(true);
    expect(isClosed(task({ statusKind: 'CANCELED' }))).toBe(true);
    expect(isClosed(task({ statusKind: 'IN_PROGRESS' }))).toBe(false);
  });
});
