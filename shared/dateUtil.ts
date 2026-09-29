/**
 * 日付ユーティリティ。
 * 画面・API・集計を通して日付は "YYYY-MM-DD" の文字列で扱う。
 * Date 型でやり取りすると JSON 変換時に UTC へずれて前日になるため、
 * 日付だけを持つ項目（予定日・実績日）は必ず文字列で保持する。
 */
export type DateOnly = string;

const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})/;

/** "YYYY-MM-DD"（または ISO 文字列）をローカル日付の Date に変換する。 */
export function parseDate(value: DateOnly | null | undefined): Date | null {
  if (!value) return null;
  const matched = DATE_PATTERN.exec(value);
  if (!matched) return null;
  return new Date(Number(matched[1]), Number(matched[2]) - 1, Number(matched[3]));
}

/** Date を "YYYY-MM-DD" に整形する（ローカル時刻基準）。 */
export function formatDate(date: Date): DateOnly {
  const year = date.getFullYear();
  const month = `${date.getMonth() + 1}`.padStart(2, '0');
  const day = `${date.getDate()}`.padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/** 表示用の "YYYY/MM/DD"。 */
export function formatDisplay(value: DateOnly | null | undefined, fallback = '－'): string {
  const date = parseDate(value);
  return date ? `${date.getFullYear()}/${`${date.getMonth() + 1}`.padStart(2, '0')}/${`${date.getDate()}`.padStart(2, '0')}` : fallback;
}

/** 表示用の "MM/DD"。 */
export function formatShort(value: DateOnly | null | undefined, fallback = '－'): string {
  const date = parseDate(value);
  return date ? `${`${date.getMonth() + 1}`.padStart(2, '0')}/${`${date.getDate()}`.padStart(2, '0')}` : fallback;
}

/** 日時（ISO文字列）の表示用整形。 */
export function formatDateTime(value: string | null | undefined, fallback = '－'): string {
  if (!value) return fallback;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return fallback;
  const pad = (n: number) => `${n}`.padStart(2, '0');
  return `${date.getFullYear()}/${pad(date.getMonth() + 1)}/${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function todayString(): DateOnly {
  return formatDate(new Date());
}

export function addDays(value: DateOnly, days: number): DateOnly {
  const date = parseDate(value);
  if (!date) return value;
  date.setDate(date.getDate() + days);
  return formatDate(date);
}

export function addMonths(value: DateOnly, months: number): DateOnly {
  const date = parseDate(value);
  if (!date) return value;
  date.setMonth(date.getMonth() + months);
  return formatDate(date);
}

/** a - b の日数。 */
export function diffDays(a: DateOnly, b: DateOnly): number {
  const dateA = parseDate(a);
  const dateB = parseDate(b);
  if (!dateA || !dateB) return 0;
  return Math.round((dateA.getTime() - dateB.getTime()) / 86_400_000);
}

export function compareDate(a: DateOnly | null, b: DateOnly | null): number {
  if (a === b) return 0;
  if (!a) return -1;
  if (!b) return 1;
  return a < b ? -1 : 1;
}

export function minDate(...values: (DateOnly | null | undefined)[]): DateOnly | null {
  const list = values.filter((v): v is DateOnly => Boolean(v));
  return list.length === 0 ? null : list.reduce((min, v) => (v < min ? v : min));
}

export function maxDate(...values: (DateOnly | null | undefined)[]): DateOnly | null {
  const list = values.filter((v): v is DateOnly => Boolean(v));
  return list.length === 0 ? null : list.reduce((max, v) => (v > max ? v : max));
}

export function monthStart(year: number, month: number): DateOnly {
  return `${year}-${`${month}`.padStart(2, '0')}-01`;
}

export function daysInMonth(year: number, month: number): number {
  return new Date(year, month, 0).getDate();
}

export function monthEnd(year: number, month: number): DateOnly {
  return `${year}-${`${month}`.padStart(2, '0')}-${`${daysInMonth(year, month)}`.padStart(2, '0')}`;
}

/** 曜日（0=日曜）。 */
export function dayOfWeek(value: DateOnly): number {
  return parseDate(value)?.getDay() ?? 0;
}

export function yearOf(value: DateOnly): number {
  return Number(value.slice(0, 4));
}

export function monthOf(value: DateOnly): number {
  return Number(value.slice(5, 7));
}

/** ISO 日時文字列から日付部分（ローカル時刻）を取り出す。 */
export function dateOfTimestamp(value: string | null | undefined): DateOnly | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : formatDate(date);
}
