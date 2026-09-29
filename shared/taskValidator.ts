import { compareDate, todayString, type DateOnly } from './dateUtil.js';
import type { StatusKind, TaskInput } from './types.js';

export const MAX_TITLE_LENGTH = 120;
export const MAX_CODE_LENGTH = 20;

export interface ValidationResult {
  errors: string[];
  warnings: string[];
}

export function isValid(result: ValidationResult): boolean {
  return result.errors.length === 0;
}

/**
 * タスク登録・更新時の入力チェック（画面とサーバの双方から使用する）。
 * WinForms 版 TaskValidator と同じ仕様。
 */
export function validateTask(task: TaskInput, statusKind: StatusKind, isParentTask = false): ValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  if (!task.taskCode?.trim()) {
    errors.push('タスクコードを入力してください。');
  } else if (task.taskCode.length > MAX_CODE_LENGTH) {
    errors.push(`タスクコードは${MAX_CODE_LENGTH}文字以内で入力してください。`);
  }

  if (!task.title?.trim()) {
    errors.push('件名を入力してください。');
  } else if (task.title.length > MAX_TITLE_LENGTH) {
    errors.push(`件名は${MAX_TITLE_LENGTH}文字以内で入力してください。`);
  }

  if (!task.categoryId || task.categoryId <= 0) {
    errors.push('目的別カテゴリを選択してください。');
  }

  if (!task.statusId || task.statusId <= 0) {
    errors.push('状態を選択してください。');
  }

  if (task.priority < 1 || task.priority > 3) {
    errors.push('優先度の値が不正です。');
  }

  if (task.progressRate < 0 || task.progressRate > 100) {
    errors.push('進捗率は0～100の範囲で入力してください。');
  }

  if (task.estimateHours < 0 || task.actualHours < 0) {
    errors.push('工数に負の値は入力できません。');
  }

  if (!isParentTask) {
    if (!task.plannedStartDate) errors.push('予定開始日を入力してください。');
    if (!task.plannedEndDate) errors.push('予定終了日を入力してください。');
  }

  if (task.plannedStartDate && task.plannedEndDate && compareDate(task.plannedStartDate, task.plannedEndDate) > 0) {
    errors.push('予定終了日は予定開始日以降の日付を入力してください。');
  }

  if (task.actualStartDate && task.actualEndDate && compareDate(task.actualStartDate, task.actualEndDate) > 0) {
    errors.push('実績終了日は実績開始日以降の日付を入力してください。');
  }

  if (task.isMilestone && task.plannedStartDate && task.plannedEndDate && task.plannedStartDate !== task.plannedEndDate) {
    errors.push('マイルストーンは予定開始日と予定終了日を同じ日付にしてください。');
  }

  if (task.parentTaskId !== null && task.parentTaskId === task.taskId && task.taskId !== 0) {
    errors.push('自分自身を親タスクに指定することはできません。');
  }

  switch (statusKind) {
    case 'DONE':
      if (!task.actualEndDate) {
        errors.push('完了状態のタスクには実績終了日が必要です。');
      }
      if (!task.actualStartDate) {
        warnings.push('実績開始日が未入力です。完了タスクは実績開始日も記録することを推奨します。');
      }
      if (task.progressRate !== 100) {
        warnings.push('完了状態のため、進捗率を100%として保存します。');
      }
      break;

    case 'IN_PROGRESS':
      if (!task.actualStartDate) {
        warnings.push('実績開始日が未入力です。着手日を入力すると月別の着手件数に反映されます。');
      }
      if (task.progressRate === 0) {
        warnings.push('進行中のタスクの進捗率が0%です。');
      }
      if (task.actualEndDate) {
        warnings.push('実績終了日が入力されていますが、状態が完了ではありません。');
      }
      break;

    case 'NOT_STARTED':
      if (task.progressRate > 0) {
        warnings.push('未着手のタスクに進捗率が入力されています。');
      }
      if (task.actualStartDate) {
        warnings.push('未着手のタスクに実績開始日が入力されています。');
      }
      break;

    default:
      break;
  }

  if (task.estimateHours > 0 && task.actualHours > task.estimateHours * 1.5) {
    warnings.push(`実績工数が予定工数の1.5倍（${(task.estimateHours * 1.5).toFixed(1)}h）を超えています。`);
  }

  return { errors, warnings };
}

/** 完了状態のとき進捗率を100%に補正するなど、保存前の値の整合を取る。 */
export function normalizeTask(task: TaskInput, statusKind: StatusKind, today: DateOnly = todayString()): TaskInput {
  const normalized: TaskInput = {
    ...task,
    title: (task.title ?? '').trim(),
    taskCode: (task.taskCode ?? '').trim(),
  };

  switch (statusKind) {
    case 'DONE':
      normalized.progressRate = 100;
      normalized.actualEndDate = normalized.actualEndDate ?? today;
      normalized.actualStartDate = normalized.actualStartDate ?? normalized.plannedStartDate ?? normalized.actualEndDate;
      break;

    case 'NOT_STARTED':
      normalized.progressRate = 0;
      normalized.actualStartDate = null;
      normalized.actualEndDate = null;
      break;

    case 'IN_PROGRESS':
      normalized.actualEndDate = null;
      if (normalized.progressRate >= 100) normalized.progressRate = 99;
      break;

    default:
      break;
  }

  if (normalized.isMilestone && normalized.plannedStartDate) {
    normalized.plannedEndDate = normalized.plannedStartDate;
  }

  return normalized;
}
