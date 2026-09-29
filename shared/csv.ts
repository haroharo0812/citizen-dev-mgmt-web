import { formatDisplay } from './dateUtil.js';
import { completionRatio } from './monthlyReport.js';
import { LIFECYCLE_NAMES, RISK_NAMES, priorityName, type AppItem, type MonthlyStatusRow, type TaskItem } from './types.js';

export interface CsvColumn<T> {
  header: string;
  value: (row: T) => unknown;
}

/** CSVの1値をエスケープする。 */
export function escapeCsv(value: string | null | undefined): string {
  const text = value ?? '';
  const needsQuote = text.includes(',') || text.includes('"') || text.includes('\n') || text.includes('\r');
  const escaped = text.replace(/"/g, '""');
  return needsQuote ? `"${escaped}"` : escaped;
}

function formatValue(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'boolean') return value ? '○' : '';
  if (typeof value === 'number') return Number.isInteger(value) ? `${value}` : `${Math.round(value * 100) / 100}`;
  return `${value}`;
}

/** 行の配列をCSV文字列に変換する。 */
export function buildCsv<T>(rows: T[], columns: CsvColumn<T>[]): string {
  const lines = [columns.map((c) => escapeCsv(c.header)).join(',')];
  for (const row of rows) {
    lines.push(columns.map((c) => escapeCsv(formatValue(c.value(row)))).join(','));
  }
  return lines.join('\r\n') + '\r\n';
}

/** タスク一覧の標準的な出力項目。 */
export const TASK_COLUMNS: CsvColumn<TaskItem>[] = [
  { header: 'タスクコード', value: (t) => t.taskCode },
  { header: '件名', value: (t) => t.title },
  { header: '対象アプリ', value: (t) => (t.appCode ? `${t.appCode} ${t.appName}` : '（アプリ横断）') },
  { header: '親タスク', value: (t) => t.parentTitle },
  { header: '目的別カテゴリ', value: (t) => t.categoryName },
  { header: '状態', value: (t) => t.statusName },
  { header: '優先度', value: (t) => priorityName(t.priority) },
  { header: '担当者', value: (t) => t.assigneeName },
  { header: '依頼者', value: (t) => t.requesterName },
  { header: '部署', value: (t) => t.departmentName },
  { header: '予定開始日', value: (t) => formatDisplay(t.plannedStartDate, '') },
  { header: '予定終了日', value: (t) => formatDisplay(t.plannedEndDate, '') },
  { header: '実績開始日', value: (t) => formatDisplay(t.actualStartDate, '') },
  { header: '実績終了日', value: (t) => formatDisplay(t.actualEndDate, '') },
  { header: '進捗率(%)', value: (t) => t.progressRate },
  { header: '予定工数(h)', value: (t) => t.estimateHours },
  { header: '実績工数(h)', value: (t) => t.actualHours },
  { header: '遅延日数', value: (t) => t.delayDays },
  { header: 'マイルストーン', value: (t) => t.isMilestone },
  { header: 'チャット件数', value: (t) => t.commentCount },
];

/** 月別開発状況の出力項目。 */
export const MONTHLY_COLUMNS: CsvColumn<MonthlyStatusRow>[] = [
  { header: '年月', value: (m) => `${m.year}年${m.month}月` },
  { header: '起票件数', value: (m) => m.createdCount },
  { header: '着手件数', value: (m) => m.startedCount },
  { header: '完了件数', value: (m) => m.completedCount },
  { header: '月末仕掛', value: (m) => (m.isFuture ? '' : m.inProgressAtEnd) },
  { header: '月末遅延', value: (m) => (m.isFuture ? '' : m.delayedAtEnd) },
  { header: '予定工数(h)', value: (m) => m.plannedHours },
  { header: '実績工数(h)', value: (m) => m.actualHours },
  { header: 'リリースアプリ数', value: (m) => m.releasedAppCount },
  { header: '完了率(%)', value: (m) => completionRatio(m) },
];

/** アプリ台帳の出力項目。 */
export const APP_COLUMNS: CsvColumn<AppItem>[] = [
  { header: 'アプリコード', value: (a) => a.appCode },
  { header: 'アプリ名', value: (a) => a.appName },
  { header: '所管部署', value: (a) => a.departmentName },
  { header: '業務オーナー', value: (a) => a.ownerName },
  { header: '開発担当', value: (a) => a.developerName },
  { header: 'プラットフォーム', value: (a) => a.platformName },
  { header: '目的別カテゴリ', value: (a) => a.categoryName },
  { header: '稼働状態', value: (a) => LIFECYCLE_NAMES[a.lifecycleStatus] },
  { header: 'リスク', value: (a) => RISK_NAMES[a.riskLevel] },
  { header: '利用者数', value: (a) => a.userCount },
  { header: 'リリース日', value: (a) => formatDisplay(a.releasedOn, '') },
  { header: '次回棚卸日', value: (a) => formatDisplay(a.nextReviewOn, '') },
  { header: 'タスク数', value: (a) => a.taskCount },
  { header: '完了タスク数', value: (a) => a.doneTaskCount },
  { header: '予定工数(h)', value: (a) => a.estimateHours },
  { header: '実績工数(h)', value: (a) => a.actualHours },
];
