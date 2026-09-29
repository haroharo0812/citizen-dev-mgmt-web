import type { DateOnly } from './dateUtil.js';

/** タスク状態の区分（個々の状態を集計上の5区分に正規化したもの）。 */
export type StatusKind = 'NOT_STARTED' | 'IN_PROGRESS' | 'DONE' | 'SUSPENDED' | 'CANCELED';

/** 利用者の役割。 */
export type RoleCode = 'ADMIN' | 'PM' | 'DEV' | 'REVIEWER' | 'VIEWER';

export type LifecycleStatus = 'PLAN' | 'DEV' | 'PILOT' | 'PROD' | 'SUSPENDED' | 'RETIRED';

export type RiskLevel = 'LOW' | 'MID' | 'HIGH';

export type DependencyType = 'FS' | 'SS' | 'FF' | 'SF';

export interface Department {
  departmentId: number;
  departmentCode: string;
  departmentName: string;
  displayOrder: number;
  isActive: boolean;
}

export interface UserAccount {
  userId: number;
  loginId: string;
  userName: string;
  departmentId: number | null;
  departmentName: string;
  email: string | null;
  roleCode: RoleCode;
  isActive: boolean;
}

export interface Category {
  categoryId: number;
  categoryCode: string;
  categoryName: string;
  purposeNote: string | null;
  colorHex: string;
  displayOrder: number;
  isActive: boolean;
  usageCount?: number;
}

export interface PlatformItem {
  platformId: number;
  platformCode: string;
  platformName: string;
  vendorName: string | null;
  displayOrder: number;
  isActive: boolean;
}

export interface TaskStatusDef {
  statusId: number;
  statusCode: string;
  statusName: string;
  statusKind: StatusKind;
  colorHex: string;
  displayOrder: number;
  isActive: boolean;
}

export interface AppItem {
  appId: number;
  appCode: string;
  appName: string;
  description: string | null;
  departmentId: number | null;
  departmentName: string;
  ownerUserId: number | null;
  ownerName: string;
  developerUserId: number | null;
  developerName: string;
  platformId: number | null;
  platformName: string;
  categoryId: number | null;
  categoryName: string;
  lifecycleStatus: LifecycleStatus;
  riskLevel: RiskLevel;
  userCount: number;
  releasedOn: DateOnly | null;
  lastReviewOn: DateOnly | null;
  nextReviewOn: DateOnly | null;
  isActive: boolean;
  taskCount: number;
  doneTaskCount: number;
  estimateHours: number;
  actualHours: number;
}

export interface TaskItem {
  taskId: number;
  taskCode: string;
  title: string;
  description: string | null;
  appId: number | null;
  appCode: string;
  appName: string;
  parentTaskId: number | null;
  parentTitle: string;
  categoryId: number;
  categoryName: string;
  categoryColor: string;
  statusId: number;
  statusCode: string;
  statusName: string;
  statusKind: StatusKind;
  statusColor: string;
  priority: number;
  assigneeUserId: number | null;
  assigneeName: string;
  requesterUserId: number | null;
  requesterName: string;
  departmentName: string;
  plannedStartDate: DateOnly | null;
  plannedEndDate: DateOnly | null;
  actualStartDate: DateOnly | null;
  actualEndDate: DateOnly | null;
  progressRate: number;
  estimateHours: number;
  actualHours: number;
  isMilestone: boolean;
  sortOrder: number;
  commentCount: number;
  unreadCommentCount: number;
  delayDays: number;
  createdAt: string;
  updatedAt: string;
  rowVersion: string | null;
}

/** 新規登録・更新で送る内容。 */
export interface TaskInput {
  taskId: number;
  taskCode: string;
  title: string;
  description: string | null;
  appId: number | null;
  parentTaskId: number | null;
  categoryId: number;
  statusId: number;
  priority: number;
  assigneeUserId: number | null;
  requesterUserId: number | null;
  plannedStartDate: DateOnly | null;
  plannedEndDate: DateOnly | null;
  actualStartDate: DateOnly | null;
  actualEndDate: DateOnly | null;
  progressRate: number;
  estimateHours: number;
  actualHours: number;
  isMilestone: boolean;
  sortOrder: number;
  rowVersion: string | null;
}

export interface TaskDependency {
  dependencyId: number;
  predecessorTaskId: number;
  predecessorCode: string;
  predecessorTitle: string;
  successorTaskId: number;
  successorCode: string;
  successorTitle: string;
  dependencyType: DependencyType;
  lagDays: number;
}

export interface TaskComment {
  commentId: number;
  taskId: number;
  parentCommentId: number | null;
  userId: number;
  userName: string;
  roleCode: RoleCode;
  departmentName: string;
  body: string;
  postedAt: string;
  updatedAt: string | null;
  isEdited: boolean;
  isSystem: boolean;
  isDeleted: boolean;
  isUnread: boolean;
}

export interface TaskHistoryEntry {
  historyId: number;
  taskId: number;
  operation: 'INSERT' | 'UPDATE' | 'DELETE';
  fieldName: string | null;
  fieldLabel: string | null;
  oldValue: string | null;
  newValue: string | null;
  changedAt: string;
  changedBy: number | null;
  changedByName: string;
}

export interface TaskSearchCondition {
  keyword?: string | null;
  categoryId?: number | null;
  statusId?: number | null;
  statusKind?: StatusKind | null;
  assigneeUserId?: number | null;
  appId?: number | null;
  departmentId?: number | null;
  priority?: number | null;
  plannedFrom?: DateOnly | null;
  plannedTo?: DateOnly | null;
  excludeClosed?: boolean;
  onlyDelayed?: boolean;
  excludeParents?: boolean;
}

export interface MonthlyStatusRow {
  year: number;
  month: number;
  createdCount: number;
  startedCount: number;
  completedCount: number;
  inProgressAtEnd: number;
  delayedAtEnd: number;
  plannedHours: number;
  actualHours: number;
  releasedAppCount: number;
  isFuture: boolean;
}

export interface CategorySummaryRow {
  categoryId: number;
  categoryName: string;
  colorHex: string;
  totalCount: number;
  doneCount: number;
  inProgressCount: number;
  notStartedCount: number;
  delayedCount: number;
  estimateHours: number;
  actualHours: number;
  /** index 1..12 に各月の件数が入る（0 は未使用）。 */
  monthlyCounts: number[];
}

export interface DashboardSummary {
  totalTaskCount: number;
  notStartedCount: number;
  inProgressCount: number;
  doneCount: number;
  suspendedCount: number;
  canceledCount: number;
  delayedCount: number;
  dueWithin7DaysCount: number;
  completedThisMonthCount: number;
  createdThisMonthCount: number;
  myTaskCount: number;
  myUnreadCommentCount: number;
  appTotalCount: number;
  appInProductionCount: number;
  appHighRiskCount: number;
  appReviewOverdueCount: number;
  totalEstimateHours: number;
  totalActualHours: number;
}

export interface LifecycleCountRow {
  lifecycleStatus: LifecycleStatus;
  count: number;
}

export interface RecentComment {
  comment: TaskComment;
  taskCode: string;
  taskTitle: string;
}

export interface MasterBundle {
  categories: Category[];
  statuses: TaskStatusDef[];
  users: UserAccount[];
  departments: Department[];
  platforms: PlatformItem[];
}

// ---------------------------------------------------------------- 表示名の変換

export const ROLE_NAMES: Record<RoleCode, string> = {
  ADMIN: 'システム管理者',
  PM: '推進事務局',
  DEV: '市民開発者',
  REVIEWER: 'レビュア',
  VIEWER: '閲覧のみ',
};

export const STATUS_KIND_NAMES: Record<StatusKind, string> = {
  NOT_STARTED: '未着手',
  IN_PROGRESS: '進行中',
  DONE: '完了',
  SUSPENDED: '保留',
  CANCELED: '中止',
};

export const LIFECYCLE_NAMES: Record<LifecycleStatus, string> = {
  PLAN: '企画',
  DEV: '開発中',
  PILOT: '試行',
  PROD: '本番稼働',
  SUSPENDED: '一時停止',
  RETIRED: '廃止',
};

export const RISK_NAMES: Record<RiskLevel, string> = {
  LOW: '低',
  MID: '中',
  HIGH: '高',
};

export const LIFECYCLE_CODES: LifecycleStatus[] = ['PLAN', 'DEV', 'PILOT', 'PROD', 'SUSPENDED', 'RETIRED'];

export const RISK_CODES: RiskLevel[] = ['LOW', 'MID', 'HIGH'];

export const DEPENDENCY_TYPE_NAMES: Record<DependencyType, string> = {
  FS: '終了→開始 (FS)',
  SS: '開始→開始 (SS)',
  FF: '終了→終了 (FF)',
  SF: '開始→終了 (SF)',
};

export function priorityName(priority: number): string {
  return priority === 1 ? '高' : priority === 2 ? '中' : '低';
}

export function roleName(role: RoleCode): string {
  return ROLE_NAMES[role] ?? role;
}

/** タスクやアプリを登録・更新できる役割か。 */
export function canEdit(user: Pick<UserAccount, 'roleCode'> | null | undefined): boolean {
  return !!user && user.roleCode !== 'VIEWER';
}

/** マスタ保守が行える役割か。 */
export function canManageMaster(user: Pick<UserAccount, 'roleCode'> | null | undefined): boolean {
  return !!user && (user.roleCode === 'ADMIN' || user.roleCode === 'PM');
}

export function isClosed(task: Pick<TaskItem, 'statusKind'>): boolean {
  return task.statusKind === 'DONE' || task.statusKind === 'CANCELED';
}

/** 履歴に記録する項目名の日本語ラベル。 */
export const FIELD_LABELS: Record<string, string> = {
  title: '件名',
  description: '内容',
  category_id: 'カテゴリ',
  status_id: '状態',
  priority: '優先度',
  assignee_user_id: '担当者',
  requester_user_id: '依頼者',
  app_id: '対象アプリ',
  parent_task_id: '親タスク',
  planned_start_date: '予定開始日',
  planned_end_date: '予定終了日',
  actual_start_date: '実績開始日',
  actual_end_date: '実績終了日',
  progress_rate: '進捗率',
  estimate_hours: '予定工数',
  actual_hours: '実績工数',
  is_milestone: 'マイルストーン',
  sort_order: '表示順',
  task_code: 'タスクコード',
};
