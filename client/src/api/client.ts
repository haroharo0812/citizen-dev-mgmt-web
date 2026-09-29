import type {
  AppItem,
  Category,
  CategorySummaryRow,
  DashboardSummary,
  DependencyType,
  LifecycleCountRow,
  MasterBundle,
  MonthlyStatusRow,
  RecentComment,
  TaskComment,
  TaskDependency,
  TaskHistoryEntry,
  TaskInput,
  TaskItem,
  TaskSearchCondition,
  UserAccount,
} from '@shared/types.js';
import type { ScheduleIssue } from '@shared/scheduleAnalyzer.js';

export class ApiError extends Error {
  readonly status: number;
  readonly errors: string[];

  constructor(status: number, message: string, errors: string[] = []) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.errors = errors;
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`/api${path}`, {
    credentials: 'include',
    headers: init?.body ? { 'Content-Type': 'application/json' } : undefined,
    ...init,
  });

  const text = await response.text();
  const payload = text ? (JSON.parse(text) as Record<string, unknown>) : {};

  if (!response.ok) {
    const message = typeof payload.message === 'string' ? payload.message : `通信に失敗しました（${response.status}）`;
    const errors = Array.isArray(payload.errors) ? (payload.errors as string[]) : [];
    throw new ApiError(response.status, message, errors);
  }

  return payload as T;
}

function toQuery(params: Record<string, unknown>): string {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === null || value === undefined || value === '' || value === false) continue;
    query.set(key, value === true ? '1' : String(value));
  }
  const text = query.toString();
  return text ? `?${text}` : '';
}

/* ---------------------------------------------------------------- 認証 */

export const authApi = {
  login: (loginId: string, password: string) =>
    request<{ user: UserAccount; message: string }>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ loginId, password }),
    }),
  logout: () => request<{ message: string }>('/auth/logout', { method: 'POST' }),
  me: () => request<{ user: UserAccount }>('/auth/me'),
  users: () =>
    request<{ organizationName: string; users: { loginId: string; userName: string; roleCode: string }[] }>(
      '/auth/users',
    ),
  changePassword: (currentPassword: string, newPassword: string) =>
    request<{ message: string }>('/auth/password', {
      method: 'POST',
      body: JSON.stringify({ currentPassword, newPassword }),
    }),
};

/* ---------------------------------------------------------------- マスタ */

export const masterApi = {
  bundle: () => request<MasterBundle>('/masters'),
  all: () => request<MasterBundle>('/masters/all'),
  saveCategory: (category: Partial<Category>) =>
    request<{ categoryId: number; message: string }>('/masters/categories', {
      method: 'POST',
      body: JSON.stringify(category),
    }),
  saveUser: (user: Partial<UserAccount>) =>
    request<{ userId: number; message: string }>('/masters/users', { method: 'POST', body: JSON.stringify(user) }),
};

/* ---------------------------------------------------------------- タスク */

export interface SaveTaskResponse {
  success: boolean;
  taskId: number;
  message: string;
  validation: { errors: string[]; warnings: string[] };
  task?: TaskItem;
}

export const taskApi = {
  search: (condition: TaskSearchCondition) =>
    request<{ tasks: TaskItem[] }>(`/tasks${toQuery(condition as Record<string, unknown>)}`),
  get: (taskId: number) => request<{ task: TaskItem }>(`/tasks/${taskId}`),
  newCode: () => request<{ taskCode: string }>('/tasks/new-code'),
  parentCandidates: (excludeTaskId: number) =>
    request<{ tasks: TaskItem[] }>(`/tasks/parent-candidates${toQuery({ excludeTaskId })}`),
  create: (task: TaskInput) => request<SaveTaskResponse>('/tasks', { method: 'POST', body: JSON.stringify(task) }),
  update: (task: TaskInput) =>
    request<SaveTaskResponse>(`/tasks/${task.taskId}`, { method: 'PUT', body: JSON.stringify(task) }),
  updateProgress: (taskId: number, progressRate: number) =>
    request<SaveTaskResponse>(`/tasks/${taskId}/progress`, {
      method: 'PATCH',
      body: JSON.stringify({ progressRate }),
    }),
  remove: (taskId: number) => request<SaveTaskResponse>(`/tasks/${taskId}`, { method: 'DELETE' }),
  history: (taskId: number) => request<{ history: TaskHistoryEntry[] }>(`/tasks/${taskId}/history`),
  dependencies: (taskId: number) => request<{ dependencies: TaskDependency[] }>(`/tasks/${taskId}/dependencies`),
};

/* ---------------------------------------------------------------- チャット */

export const commentApi = {
  list: (taskId: number) => request<{ comments: TaskComment[] }>(`/tasks/${taskId}/comments`),
  post: (taskId: number, body: string) =>
    request<{ success: boolean; message: string; comments: TaskComment[] }>(`/tasks/${taskId}/comments`, {
      method: 'POST',
      body: JSON.stringify({ body }),
    }),
  edit: (commentId: number, body: string) =>
    request<{ success: boolean; message: string }>(`/comments/${commentId}`, {
      method: 'PUT',
      body: JSON.stringify({ body }),
    }),
  remove: (commentId: number) =>
    request<{ success: boolean; message: string }>(`/comments/${commentId}`, { method: 'DELETE' }),
  markRead: (taskId: number) => request<{ message: string }>(`/tasks/${taskId}/read`, { method: 'POST' }),
  recent: (limit = 12) => request<{ comments: RecentComment[] }>(`/comments/recent${toQuery({ limit })}`),
};

/* ---------------------------------------------------------------- 依存関係 */

export const dependencyApi = {
  all: () => request<{ dependencies: TaskDependency[] }>('/dependencies'),
  add: (predecessorTaskId: number, successorTaskId: number, dependencyType: DependencyType = 'FS', lagDays = 0) =>
    request<{ success: boolean; message: string }>('/dependencies', {
      method: 'POST',
      body: JSON.stringify({ predecessorTaskId, successorTaskId, dependencyType, lagDays }),
    }),
  remove: (dependencyId: number) => request<{ message: string }>(`/dependencies/${dependencyId}`, { method: 'DELETE' }),
};

/* ---------------------------------------------------------------- アプリ台帳 */

export const appApi = {
  search: (params: {
    keyword?: string;
    departmentId?: number | null;
    categoryId?: number | null;
    lifecycleStatus?: string | null;
    includeInactive?: boolean;
  }) => request<{ apps: AppItem[] }>(`/apps${toQuery(params)}`),
  get: (appId: number) => request<{ app: AppItem }>(`/apps/${appId}`),
  newCode: () => request<{ appCode: string }>('/apps/new-code'),
  create: (app: Partial<AppItem>) =>
    request<{ appId: number; message: string }>('/apps', { method: 'POST', body: JSON.stringify(app) }),
  update: (app: Partial<AppItem>) =>
    request<{ appId: number; message: string }>(`/apps/${app.appId}`, { method: 'PUT', body: JSON.stringify(app) }),
};

/* ---------------------------------------------------------------- 集計 */

export interface DashboardResponse {
  summary: DashboardSummary;
  categories: CategorySummaryRow[];
  lifecycle: LifecycleCountRow[];
  recentComments: RecentComment[];
  attentionTasks: TaskItem[];
  today: string;
}

export interface MonthlyResponse {
  year: number;
  today: string;
  months: MonthlyStatusRow[];
  categories: CategorySummaryRow[];
  detailTaskCount: number;
}

export interface GanttResponse {
  tasks: TaskItem[];
  dependencies: TaskDependency[];
  issues: ScheduleIssue[];
  today: string;
}

export const reportApi = {
  dashboard: () => request<DashboardResponse>('/reports/dashboard'),
  years: () => request<{ years: number[] }>('/reports/years'),
  monthly: (year: number) => request<MonthlyResponse>(`/reports/monthly${toQuery({ year })}`),
  gantt: (condition: TaskSearchCondition) =>
    request<GanttResponse>(`/reports/gantt${toQuery(condition as Record<string, unknown>)}`),
  health: () => request<{ status: string; organizationName: string; chatRefreshSeconds: number }>('/health'),
};
