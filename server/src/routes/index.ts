import { Router, type Request, type Response } from 'express';
import { addDays, todayString } from '../../../shared/dateUtil.js';
import { buildCategoryMatrix, buildMonthlyReport, detailTasks } from '../../../shared/monthlyReport.js';
import { findDependencyIssues } from '../../../shared/scheduleAnalyzer.js';
import {
  LIFECYCLE_CODES,
  RISK_CODES,
  type AppItem,
  type LifecycleStatus,
  type RiskLevel,
  type Category,
  type DependencyType,
  type RoleCode,
  type TaskInput,
  type TaskSearchCondition,
  type UserAccount,
} from '../../../shared/types.js';
import { config } from '../config.js';
import { clearSessionCookie, currentUser, requireAuth, requireMasterRole, setSessionCookie } from '../middleware/auth.js';
import * as appRepo from '../repositories/appRepository.js';
import * as commentRepo from '../repositories/commentRepository.js';
import * as masterRepo from '../repositories/masterRepository.js';
import * as reportRepo from '../repositories/reportRepository.js';
import * as taskRepo from '../repositories/taskRepository.js';
import { ConcurrencyConflictError } from '../repositories/taskRepository.js';
import * as auth from '../services/authService.js';
import * as commentService from '../services/commentService.js';
import * as taskService from '../services/taskService.js';

export const api = Router();

/* ================================================================ 認証 */

api.post('/auth/login', async (req, res) => {
  const { loginId, password } = req.body ?? {};
  const result = await auth.authenticate(String(loginId ?? ''), String(password ?? ''));
  if (!result.success || !result.user) {
    res.status(401).json({ message: result.message });
    return;
  }

  setSessionCookie(res, auth.createSessionToken(result.user.userId));
  res.json({ user: result.user, message: result.message });
});

api.post('/auth/logout', (_req, res) => {
  clearSessionCookie(res);
  res.json({ message: 'ログアウトしました。' });
});

api.get('/auth/me', (req, res) => {
  if (!req.currentUser) {
    res.status(401).json({ message: 'ログインが必要です。' });
    return;
  }
  res.json({ user: req.currentUser });
});

api.post('/auth/password', requireAuth, async (req, res) => {
  const { currentPassword, newPassword } = req.body ?? {};
  const result = await auth.changePassword(currentUser(req), String(currentPassword ?? ''), String(newPassword ?? ''));
  res.status(result.success ? 200 : 400).json({ message: result.message });
});

/** ログイン画面で利用者を選べるようにするための一覧（パスワードは含めない）。 */
api.get('/auth/users', async (_req, res) => {
  const users = await masterRepo.getUsers();
  res.json({
    organizationName: config.organizationName,
    users: users.map((u) => ({ loginId: u.loginId, userName: u.userName, roleCode: u.roleCode })),
  });
});

/* ================================================================ マスタ */

api.get('/masters', requireAuth, async (_req, res) => {
  const [categories, statuses, users, departments, platforms] = await Promise.all([
    masterRepo.getCategories(),
    masterRepo.getStatuses(),
    masterRepo.getUsers(),
    masterRepo.getDepartments(),
    masterRepo.getPlatforms(),
  ]);
  res.json({ categories, statuses, users, departments, platforms });
});

api.get('/masters/all', requireAuth, async (_req, res) => {
  const [categories, statuses, users, departments, platforms] = await Promise.all([
    masterRepo.getCategoriesWithUsage(),
    masterRepo.getStatuses(true),
    masterRepo.getUsers(true),
    masterRepo.getDepartments(true),
    masterRepo.getPlatforms(true),
  ]);
  res.json({ categories, statuses, users, departments, platforms });
});

api.post('/masters/categories', requireAuth, requireMasterRole, async (req, res) => {
  const body = req.body ?? {};
  const category: Category = {
    categoryId: Number(body.categoryId ?? 0),
    categoryCode: String(body.categoryCode ?? '').trim(),
    categoryName: String(body.categoryName ?? '').trim(),
    purposeNote: body.purposeNote ? String(body.purposeNote) : null,
    colorHex: String(body.colorHex ?? '#4A7EBB'),
    displayOrder: Number(body.displayOrder ?? 100),
    isActive: body.isActive !== false,
  };

  const errors: string[] = [];
  if (!category.categoryCode) errors.push('カテゴリコードを入力してください。');
  if (!category.categoryName) errors.push('カテゴリ名を入力してください。');
  if (!/^#[0-9A-Fa-f]{6}$/.test(category.colorHex)) errors.push('表示色は #RRGGBB 形式で指定してください。');
  if (!category.isActive && category.categoryId !== 0) {
    const usage = await masterRepo.countCategoryUsage(category.categoryId);
    if (usage > 0) errors.push(`このカテゴリは${usage}件のタスク・アプリで使用されているため、無効にできません。`);
  }

  if (errors.length > 0) {
    res.status(400).json({ message: errors.join('\n'), errors });
    return;
  }

  const categoryId = await masterRepo.saveCategory(category);
  res.json({ categoryId, message: 'カテゴリを保存しました。' });
});

api.post('/masters/users', requireAuth, requireMasterRole, async (req, res) => {
  const body = req.body ?? {};
  const user: UserAccount = {
    userId: Number(body.userId ?? 0),
    loginId: String(body.loginId ?? '').trim(),
    userName: String(body.userName ?? '').trim(),
    departmentId: body.departmentId ? Number(body.departmentId) : null,
    departmentName: '',
    email: body.email ? String(body.email).trim() : null,
    roleCode: (body.roleCode ?? 'DEV') as RoleCode,
    isActive: body.isActive !== false,
  };

  const errors: string[] = [];
  if (!user.loginId) errors.push('ログインIDを入力してください。');
  if (!user.userName) errors.push('氏名を入力してください。');
  if (user.userId === 0 && (await masterRepo.getUserByLogin(user.loginId))) {
    errors.push(`ログインID「${user.loginId}」は既に使用されています。`);
  }

  if (errors.length > 0) {
    res.status(400).json({ message: errors.join('\n'), errors });
    return;
  }

  const isNew = user.userId === 0;
  const userId = await masterRepo.saveUser(user);
  if (isNew) {
    // 新規作成時は初期パスワードを設定する
    const salt = auth.createSalt(user.loginId);
    await masterRepo.updatePassword(userId, auth.computeHash(salt, 'Passw0rd!'), salt);
  }

  res.json({ userId, message: isNew ? '利用者を登録しました（初期パスワード: Passw0rd!）。' : '利用者を更新しました。' });
});

/* ================================================================ タスク */

function parseCondition(query: Record<string, unknown>): TaskSearchCondition {
  const numberOrNull = (value: unknown) => {
    const parsed = Number(value);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
  };
  const flag = (value: unknown) => value === '1' || value === 'true' || value === true;

  return {
    keyword: value(query.keyword),
    categoryId: numberOrNull(query.categoryId),
    statusId: numberOrNull(query.statusId),
    assigneeUserId: numberOrNull(query.assigneeUserId),
    appId: numberOrNull(query.appId),
    departmentId: numberOrNull(query.departmentId),
    priority: numberOrNull(query.priority),
    plannedFrom: value(query.plannedFrom),
    plannedTo: value(query.plannedTo),
    excludeClosed: flag(query.excludeClosed),
    onlyDelayed: flag(query.onlyDelayed),
    excludeParents: flag(query.excludeParents),
  };

  function value(input: unknown): string | null {
    const text = input === undefined || input === null ? '' : String(input).trim();
    return text.length > 0 ? text : null;
  }
}

api.get('/tasks', requireAuth, async (req, res) => {
  const user = currentUser(req);
  const tasks = await taskRepo.searchTasks(parseCondition(req.query as Record<string, unknown>), user.userId);
  res.json({ tasks });
});

api.get('/tasks/new-code', requireAuth, async (_req, res) => {
  res.json({ taskCode: await taskRepo.generateTaskCode() });
});

api.get('/tasks/parent-candidates', requireAuth, async (req, res) => {
  const user = currentUser(req);
  const excludeTaskId = Number(req.query.excludeTaskId ?? 0) || 0;
  const candidates = await taskRepo.getParentCandidates(excludeTaskId, user.userId);
  res.json({ tasks: candidates });
});

api.get('/tasks/:taskId', requireAuth, async (req, res) => {
  const user = currentUser(req);
  const task = await taskRepo.getTaskById(Number(req.params.taskId), user.userId);
  if (!task) {
    res.status(404).json({ message: 'タスクが見つかりません。' });
    return;
  }
  res.json({ task });
});

function parseTaskInput(body: Record<string, unknown>): TaskInput {
  const numberOrNull = (value: unknown) => {
    if (value === null || value === undefined || value === '' || value === 0) return null;
    const parsed = Number(value);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
  };
  const dateOrNull = (value: unknown) => {
    const text = value === null || value === undefined ? '' : String(value).trim();
    return /^\d{4}-\d{2}-\d{2}$/.test(text) ? text : null;
  };

  return {
    taskId: Number(body.taskId ?? 0),
    taskCode: String(body.taskCode ?? '').trim(),
    title: String(body.title ?? '').trim(),
    description: body.description ? String(body.description) : null,
    appId: numberOrNull(body.appId),
    parentTaskId: numberOrNull(body.parentTaskId),
    categoryId: Number(body.categoryId ?? 0),
    statusId: Number(body.statusId ?? 0),
    priority: Number(body.priority ?? 2),
    assigneeUserId: numberOrNull(body.assigneeUserId),
    requesterUserId: numberOrNull(body.requesterUserId),
    plannedStartDate: dateOrNull(body.plannedStartDate),
    plannedEndDate: dateOrNull(body.plannedEndDate),
    actualStartDate: dateOrNull(body.actualStartDate),
    actualEndDate: dateOrNull(body.actualEndDate),
    progressRate: Number(body.progressRate ?? 0),
    estimateHours: Number(body.estimateHours ?? 0),
    actualHours: Number(body.actualHours ?? 0),
    isMilestone: body.isMilestone === true,
    sortOrder: Number(body.sortOrder ?? 100),
    rowVersion: body.rowVersion ? String(body.rowVersion) : null,
  };
}

api.post('/tasks', requireAuth, async (req, res) => {
  const user = currentUser(req);
  const input = parseTaskInput(req.body ?? {});
  const result = await taskService.saveTask(input, user);
  if (!result.success) {
    res.status(400).json(result);
    return;
  }

  const task = await taskRepo.getTaskById(result.taskId, user.userId);
  res.json({ ...result, task });
});

api.put('/tasks/:taskId', requireAuth, async (req, res) => {
  const user = currentUser(req);
  const input = { ...parseTaskInput(req.body ?? {}), taskId: Number(req.params.taskId) };

  try {
    const result = await taskService.saveTask(input, user);
    if (!result.success) {
      res.status(400).json(result);
      return;
    }
    const task = await taskRepo.getTaskById(result.taskId, user.userId);
    res.json({ ...result, task });
  } catch (error) {
    if (error instanceof ConcurrencyConflictError) {
      res.status(409).json({ success: false, message: error.message, validation: { errors: [error.message], warnings: [] } });
      return;
    }
    throw error;
  }
});

api.patch('/tasks/:taskId/progress', requireAuth, async (req, res) => {
  const user = currentUser(req);
  const result = await taskService.updateProgress(Number(req.params.taskId), Number(req.body?.progressRate), user);
  res.status(result.success ? 200 : 400).json(result);
});

api.delete('/tasks/:taskId', requireAuth, async (req, res) => {
  const user = currentUser(req);
  const result = await taskService.deleteTask(Number(req.params.taskId), user);
  res.status(result.success ? 200 : 400).json(result);
});

/* ================================================================ チャット */

api.get('/tasks/:taskId/comments', requireAuth, async (req, res) => {
  const user = currentUser(req);
  const taskId = Number(req.params.taskId);
  const comments = await commentService.getThread(taskId, user.userId);
  res.json({ comments });
});

api.post('/tasks/:taskId/comments', requireAuth, async (req, res) => {
  const user = currentUser(req);
  const taskId = Number(req.params.taskId);
  const result = await commentService.postComment(taskId, user, String(req.body?.body ?? ''));
  if (!result.success) {
    res.status(400).json(result);
    return;
  }
  const comments = await commentService.getThread(taskId, user.userId);
  res.json({ ...result, comments });
});

api.post('/tasks/:taskId/read', requireAuth, async (req, res) => {
  const user = currentUser(req);
  await commentRepo.markAsRead(Number(req.params.taskId), user.userId);
  res.json({ message: '既読にしました。' });
});

api.put('/comments/:commentId', requireAuth, async (req, res) => {
  const user = currentUser(req);
  const result = await commentService.editComment(Number(req.params.commentId), user, String(req.body?.body ?? ''));
  res.status(result.success ? 200 : 400).json(result);
});

api.delete('/comments/:commentId', requireAuth, async (req, res) => {
  const user = currentUser(req);
  const result = await commentService.deleteComment(Number(req.params.commentId), user);
  res.status(result.success ? 200 : 400).json(result);
});

api.get('/comments/recent', requireAuth, async (req, res) => {
  const maxCount = Number(req.query.limit ?? 12);
  res.json({ comments: await commentRepo.getRecentComments(maxCount) });
});

/* ================================================================ 履歴・依存関係 */

api.get('/tasks/:taskId/history', requireAuth, async (req, res) => {
  res.json({ history: await commentRepo.getHistoryByTask(Number(req.params.taskId)) });
});

api.get('/tasks/:taskId/dependencies', requireAuth, async (req, res) => {
  res.json({ dependencies: await taskRepo.getDependenciesOf(Number(req.params.taskId)) });
});

api.get('/dependencies', requireAuth, async (_req, res) => {
  res.json({ dependencies: await taskRepo.getAllDependencies() });
});

api.post('/dependencies', requireAuth, async (req, res) => {
  const user = currentUser(req);
  const predecessorTaskId = Number(req.body?.predecessorTaskId ?? 0);
  const successorTaskId = Number(req.body?.successorTaskId ?? 0);
  const dependencyType = String(req.body?.dependencyType ?? 'FS') as DependencyType;
  const lagDays = Number(req.body?.lagDays ?? 0);

  const result = await taskService.addDependency(predecessorTaskId, successorTaskId, dependencyType, lagDays, user);
  res.status(result.success ? 200 : 400).json(result);
});

api.delete('/dependencies/:dependencyId', requireAuth, async (req, res) => {
  const user = currentUser(req);
  if (user.roleCode === 'VIEWER') {
    res.status(403).json({ message: 'この操作を行う権限がありません。' });
    return;
  }
  await taskRepo.removeDependency(Number(req.params.dependencyId));
  res.json({ message: '依存関係を削除しました。' });
});

/* ================================================================ アプリ台帳 */

api.get('/apps', requireAuth, async (req, res) => {
  const keyword = req.query.keyword ? String(req.query.keyword) : null;
  const departmentId = Number(req.query.departmentId ?? 0) || null;
  const categoryId = Number(req.query.categoryId ?? 0) || null;
  const lifecycleStatus = req.query.lifecycleStatus ? String(req.query.lifecycleStatus) : null;
  const includeInactive = req.query.includeInactive === '1' || req.query.includeInactive === 'true';

  const apps = await appRepo.searchApps(keyword, departmentId, categoryId, lifecycleStatus, includeInactive);
  res.json({ apps });
});

api.get('/apps/new-code', requireAuth, async (_req, res) => {
  res.json({ appCode: await appRepo.generateAppCode() });
});

api.get('/apps/:appId', requireAuth, async (req, res) => {
  const app = await appRepo.getAppById(Number(req.params.appId));
  if (!app) {
    res.status(404).json({ message: 'アプリが見つかりません。' });
    return;
  }
  res.json({ app });
});

api.post('/apps', requireAuth, async (req, res) => {
  await saveApp(req, res);
});

api.put('/apps/:appId', requireAuth, async (req, res) => {
  await saveApp(req, res, Number(req.params.appId));
});

async function saveApp(req: Request, res: Response, appId?: number): Promise<void> {
  const user = currentUser(req);
  if (user.roleCode === 'VIEWER') {
    res.status(403).json({ message: 'この操作を行う権限がありません。' });
    return;
  }

  const body = req.body ?? {};
  const dateOrNull = (value: unknown) => {
    const text = value === null || value === undefined ? '' : String(value).trim();
    return /^\d{4}-\d{2}-\d{2}$/.test(text) ? text : null;
  };

  const app: AppItem = {
    appId: appId ?? Number(body.appId ?? 0),
    appCode: String(body.appCode ?? '').trim(),
    appName: String(body.appName ?? '').trim(),
    description: body.description ? String(body.description) : null,
    departmentId: Number(body.departmentId ?? 0) || null,
    departmentName: '',
    ownerUserId: Number(body.ownerUserId ?? 0) || null,
    ownerName: '',
    developerUserId: Number(body.developerUserId ?? 0) || null,
    developerName: '',
    platformId: Number(body.platformId ?? 0) || null,
    platformName: '',
    categoryId: Number(body.categoryId ?? 0) || null,
    categoryName: '',
    lifecycleStatus: LIFECYCLE_CODES.includes(body.lifecycleStatus as LifecycleStatus)
      ? (body.lifecycleStatus as LifecycleStatus)
      : 'PLAN',
    riskLevel: RISK_CODES.includes(body.riskLevel as RiskLevel) ? (body.riskLevel as RiskLevel) : 'LOW',
    userCount: Number(body.userCount ?? 0),
    releasedOn: dateOrNull(body.releasedOn),
    lastReviewOn: dateOrNull(body.lastReviewOn),
    nextReviewOn: dateOrNull(body.nextReviewOn),
    isActive: body.isActive !== false,
    taskCount: 0,
    doneTaskCount: 0,
    estimateHours: 0,
    actualHours: 0,
  };

  const errors: string[] = [];
  if (!app.appCode) errors.push('アプリコードを入力してください。');
  else if (await appRepo.existsAppCode(app.appCode, app.appId)) {
    errors.push(`アプリコード「${app.appCode}」は既に使用されています。`);
  }
  if (!app.appName) errors.push('アプリ名を入力してください。');
  if (app.releasedOn && app.nextReviewOn && app.releasedOn > app.nextReviewOn) {
    errors.push('次回棚卸日はリリース日以降の日付にしてください。');
  }
  if (app.userCount < 0) errors.push('利用者数に負の値は入力できません。');

  if (errors.length > 0) {
    res.status(400).json({ message: errors.join('\n'), errors });
    return;
  }

  const savedId = await appRepo.saveApp(app, user.userId);
  res.json({ appId: savedId, message: `アプリ「${app.appName}」を保存しました。` });
}

/* ================================================================ 集計 */

api.get('/reports/dashboard', requireAuth, async (req, res) => {
  const user = currentUser(req);
  const today = todayString();
  const [summary, categories, lifecycle, recent, attention] = await Promise.all([
    reportRepo.getDashboardSummary(user.userId, today),
    reportRepo.getCategorySummary(null),
    appRepo.getLifecycleCounts(),
    commentRepo.getRecentComments(12),
    taskRepo.searchTasks({ excludeClosed: true, excludeParents: true, plannedTo: addDays(today, 7) }, user.userId),
  ]);

  const attentionTasks = attention
    .filter((t) => t.plannedEndDate !== null && t.plannedEndDate <= addDays(today, 7))
    .sort((a, b) => b.delayDays - a.delayDays || (a.plannedEndDate ?? '').localeCompare(b.plannedEndDate ?? ''))
    .slice(0, 60);

  res.json({ summary, categories, lifecycle, recentComments: recent, attentionTasks, today });
});

api.get('/reports/years', requireAuth, async (_req, res) => {
  res.json({ years: await reportRepo.getAvailableYears() });
});

api.get('/reports/monthly', requireAuth, async (req, res) => {
  const user = currentUser(req);
  const year = Number(req.query.year ?? new Date().getFullYear());
  const today = todayString();

  const [tasks, released, categories] = await Promise.all([
    taskRepo.getTasksForYear(year, user.userId),
    reportRepo.getMonthlyReleasedAppCounts(year),
    masterRepo.getCategories(),
  ]);

  const months = buildMonthlyReport(tasks, year, released, today);
  const categoryMatrix = buildCategoryMatrix(tasks, year, categories);

  res.json({
    year,
    today,
    months,
    categories: categoryMatrix,
    detailTaskCount: detailTasks(tasks).length,
  });
});

api.get('/reports/gantt', requireAuth, async (req, res) => {
  const user = currentUser(req);
  const condition = parseCondition(req.query as Record<string, unknown>);
  const tasks = await taskRepo.searchTasks(condition, user.userId);
  const visibleIds = new Set(tasks.map((t) => t.taskId));
  const dependencies = (await taskRepo.getAllDependencies()).filter(
    (d) => visibleIds.has(d.predecessorTaskId) && visibleIds.has(d.successorTaskId),
  );
  const issues = findDependencyIssues(tasks, dependencies).filter((i) => i.level === 'error');

  res.json({ tasks, dependencies, issues, today: todayString() });
});

/* ================================================================ 稼働確認 */

api.get('/health', async (_req, res) => {
  res.json({ status: 'ok', organizationName: config.organizationName, chatRefreshSeconds: config.chatRefreshSeconds });
});
