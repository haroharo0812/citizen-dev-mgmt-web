import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../server/src/app.js';
import { closePool, execute, testConnection } from '../server/src/db/pool.js';
import type { AppItem, TaskInput, TaskItem } from '../shared/types.js';

/**
 * 実際の SQL Server（CitizenDevMgmtDb）に接続して API を検証する結合テスト。
 * 混合モード認証が未反映（SQL Server の再起動前）の場合はスキップする。
 */
let server: Server;
let baseUrl = '';
let cookie = '';
let skipReason = '';

async function call(
  path: string,
  init: RequestInit & { json?: unknown } = {},
): Promise<{ status: number; body: Record<string, unknown> }> {
  const { json, ...rest } = init;
  const response = await fetch(`${baseUrl}${path}`, {
    ...rest,
    headers: {
      ...(json === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...(cookie ? { Cookie: cookie } : {}),
      ...(rest.headers ?? {}),
    },
    body: json === undefined ? rest.body : JSON.stringify(json),
  });

  const setCookie = response.headers.get('set-cookie');
  if (setCookie) {
    cookie = setCookie.split(';')[0];
  }

  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : {} };
}

function uniqueCode(prefix: string): string {
  return `${prefix}${Math.random().toString(36).slice(2, 10).toUpperCase()}`;
}

async function createTask(overrides: Partial<TaskInput> = {}): Promise<TaskItem> {
  const masters = (await call('/api/masters')).body as Record<string, { categoryId?: number; statusId?: number; statusCode?: string }[]>;
  const categoryId = masters.categories[0].categoryId!;
  const statusId = masters.statuses.find((s) => s.statusCode === 'DEV')!.statusId!;

  const result = await call('/api/tasks', {
    method: 'POST',
    json: {
      taskId: 0,
      taskCode: uniqueCode('WT-'),
      title: 'Web版テストタスク',
      categoryId,
      statusId,
      priority: 2,
      plannedStartDate: '2026-09-01',
      plannedEndDate: '2026-09-30',
      actualStartDate: '2026-09-02',
      progressRate: 40,
      estimateHours: 10,
      actualHours: 4,
      isMilestone: false,
      sortOrder: 100,
      ...overrides,
    },
  });

  expect(result.status, JSON.stringify(result.body)).toBe(200);
  return result.body.task as TaskItem;
}

beforeAll(async () => {
  const connection = await testConnection();
  if (!connection.ok) {
    if (/trusted SQL Server connection|Login failed/i.test(connection.message)) {
      skipReason =
        'SQL Server が混合モード認証で再起動されていないため、API結合テストをスキップしました。' +
        '管理者権限で Restart-Service \'MSSQL$SQLEXPRESS\' -Force を実行してください。';
      return;
    }
    throw new Error(`DBに接続できません: ${connection.message}`);
  }

  server = createApp().listen(0);
  await new Promise<void>((resolve) => server.once('listening', () => resolve()));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}, 60_000);

afterAll(async () => {
  // 検証で作成したタスク（WT-xxxx）と、それにぶら下がる明細を完全に削除する
  if (baseUrl) {
    await execute(`
      DECLARE @ids TABLE(task_id int);
      INSERT INTO @ids SELECT task_id FROM dbo.t_task WHERE task_code LIKE 'WT-%';
      DELETE FROM dbo.t_task_comment_read WHERE task_id IN (SELECT task_id FROM @ids);
      DELETE FROM dbo.t_task_comment      WHERE task_id IN (SELECT task_id FROM @ids);
      DELETE FROM dbo.t_task_history      WHERE task_id IN (SELECT task_id FROM @ids);
      DELETE FROM dbo.t_task_dependency   WHERE predecessor_task_id IN (SELECT task_id FROM @ids)
                                             OR successor_task_id  IN (SELECT task_id FROM @ids);
      DELETE FROM dbo.t_task              WHERE task_id IN (SELECT task_id FROM @ids);
      DELETE FROM dbo.t_app               WHERE app_code LIKE 'WA-%';`);
  }

  server?.close();
  await closePool();
});

describe.skipIf(skipReason !== '')('API（実データベース）', () => {
  it('未ログインでは 401 を返す', async () => {
    const saved = cookie;
    cookie = '';
    const result = await call('/api/tasks');
    cookie = saved;
    expect(result.status).toBe(401);
  });

  it('誤ったパスワードではログインできない', async () => {
    const result = await call('/api/auth/login', { method: 'POST', json: { loginId: 'yamada', password: 'wrong' } });
    expect(result.status).toBe(401);
  });

  it('正しいパスワードでログインでき、セッションが維持される', async () => {
    const login = await call('/api/auth/login', { method: 'POST', json: { loginId: 'yamada', password: 'Passw0rd!' } });
    expect(login.status).toBe(200);
    expect((login.body.user as { userName: string }).userName).toBe('山田 健一');

    const me = await call('/api/auth/me');
    expect(me.status).toBe(200);
    expect((me.body.user as { roleCode: string }).roleCode).toBe('PM');
  });

  it('マスタが取得できる', async () => {
    const result = await call('/api/masters');
    expect(result.status).toBe(200);
    expect((result.body.categories as unknown[]).length).toBeGreaterThanOrEqual(8);
    expect((result.body.statuses as unknown[]).length).toBe(8);
    expect((result.body.users as unknown[]).length).toBeGreaterThanOrEqual(15);
  });

  it('タスク一覧が取得でき、日付が YYYY-MM-DD で返る', async () => {
    const result = await call('/api/tasks');
    expect(result.status).toBe(200);
    const tasks = result.body.tasks as TaskItem[];
    expect(tasks.length).toBeGreaterThan(50);
    for (const task of tasks.slice(0, 20)) {
      if (task.plannedStartDate) expect(task.plannedStartDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(task.categoryId).toBeGreaterThan(0);
    }
  });

  it('カテゴリで絞り込める', async () => {
    const masters = await call('/api/masters');
    const categoryId = (masters.body.categories as { categoryId: number }[])[2].categoryId;
    const result = await call(`/api/tasks?categoryId=${categoryId}`);
    const tasks = result.body.tasks as TaskItem[];
    expect(tasks.length).toBeGreaterThan(0);
    expect(tasks.every((task) => task.categoryId === categoryId)).toBe(true);
  });

  it('完了・中止を除外できる', async () => {
    const result = await call('/api/tasks?excludeClosed=1');
    const tasks = result.body.tasks as TaskItem[];
    expect(tasks.every((task) => task.statusKind !== 'DONE' && task.statusKind !== 'CANCELED')).toBe(true);
  });

  it('タスクを登録・更新・削除でき、履歴が残る', async () => {
    const task = await createTask();
    expect(task.taskId).toBeGreaterThan(0);

    const updated = await call(`/api/tasks/${task.taskId}`, {
      method: 'PUT',
      json: { ...task, title: '更新後のタイトル', progressRate: 80 },
    });
    expect(updated.status).toBe(200);
    expect((updated.body.task as TaskItem).title).toBe('更新後のタイトル');

    const history = await call(`/api/tasks/${task.taskId}/history`);
    const entries = history.body.history as { fieldName: string | null; newValue: string | null }[];
    expect(entries.some((entry) => entry.fieldName === 'title' && entry.newValue === '更新後のタイトル')).toBe(true);
    expect(entries.some((entry) => entry.fieldName === 'progress_rate' && entry.newValue === '80')).toBe(true);

    const removed = await call(`/api/tasks/${task.taskId}`, { method: 'DELETE' });
    expect(removed.status).toBe(200);
    expect((await call(`/api/tasks/${task.taskId}`)).status).toBe(404);
  });

  it('入力エラーは 400 とメッセージを返す', async () => {
    const result = await call('/api/tasks', {
      method: 'POST',
      json: { taskId: 0, taskCode: uniqueCode('WT-'), title: '', categoryId: 1, statusId: 1, priority: 2 },
    });
    expect(result.status).toBe(400);
    expect(String(result.body.message)).toContain('件名');
  });

  it('状態を完了にすると進捗が100になり、チャットへ自動投稿される', async () => {
    const task = await createTask();
    const masters = await call('/api/masters');
    const released = (masters.body.statuses as { statusId: number; statusCode: string }[]).find(
      (status) => status.statusCode === 'RELEASED',
    )!;

    const updated = await call(`/api/tasks/${task.taskId}`, {
      method: 'PUT',
      json: { ...task, statusId: released.statusId, actualEndDate: '2026-09-20' },
    });
    expect((updated.body.task as TaskItem).progressRate).toBe(100);

    const comments = await call(`/api/tasks/${task.taskId}/comments`);
    const list = comments.body.comments as { isSystem: boolean; body: string }[];
    expect(list.some((comment) => comment.isSystem && comment.body.includes('リリース済'))).toBe(true);

    await call(`/api/tasks/${task.taskId}`, { method: 'DELETE' });
  });

  it('チャットの投稿・編集・削除と未読管理ができる', async () => {
    const task = await createTask();

    const posted = await call(`/api/tasks/${task.taskId}/comments`, { method: 'POST', json: { body: '着手しました。' } });
    expect(posted.status).toBe(200);
    const commentId = (posted.body.comments as { commentId: number; body: string }[])[0].commentId;

    const edited = await call(`/api/comments/${commentId}`, { method: 'PUT', json: { body: '着手しました（修正）。' } });
    expect(edited.status).toBe(200);

    const thread = await call(`/api/tasks/${task.taskId}/comments`);
    const comments = thread.body.comments as { body: string; isEdited: boolean; isUnread: boolean }[];
    expect(comments[0].body).toBe('着手しました（修正）。');
    expect(comments[0].isEdited).toBe(true);
    expect(comments[0].isUnread).toBe(false); // 自分の投稿は未読にならない

    const deleted = await call(`/api/comments/${commentId}`, { method: 'DELETE' });
    expect(deleted.status).toBe(200);
    expect(((await call(`/api/tasks/${task.taskId}/comments`)).body.comments as unknown[]).length).toBe(0);

    await call(`/api/tasks/${task.taskId}`, { method: 'DELETE' });
  });

  it('空のチャット投稿はできない', async () => {
    const task = await createTask();
    const result = await call(`/api/tasks/${task.taskId}/comments`, { method: 'POST', json: { body: '   ' } });
    expect(result.status).toBe(400);
    await call(`/api/tasks/${task.taskId}`, { method: 'DELETE' });
  });

  it('依存関係を追加でき、重複と循環はエラーになる', async () => {
    const a = await createTask();
    const b = await createTask();
    const c = await createTask();

    expect(
      (await call('/api/dependencies', { method: 'POST', json: { predecessorTaskId: a.taskId, successorTaskId: b.taskId } }))
        .status,
    ).toBe(200);
    expect(
      (await call('/api/dependencies', { method: 'POST', json: { predecessorTaskId: b.taskId, successorTaskId: c.taskId } }))
        .status,
    ).toBe(200);

    // 同じ組み合わせ（向きが逆でも）は重複として弾く
    const duplicated = await call('/api/dependencies', {
      method: 'POST',
      json: { predecessorTaskId: b.taskId, successorTaskId: a.taskId },
    });
    expect(duplicated.status).toBe(400);
    expect(String(duplicated.body.message)).toContain('既に登録されています');

    // a → b → c があるところへ c → a を足すと循環になる
    const cycle = await call('/api/dependencies', {
      method: 'POST',
      json: { predecessorTaskId: c.taskId, successorTaskId: a.taskId },
    });
    expect(cycle.status).toBe(400);
    expect(String(cycle.body.message)).toContain('循環');

    for (const taskId of [a.taskId, b.taskId, c.taskId]) {
      const dependencies = (await call(`/api/tasks/${taskId}/dependencies`)).body.dependencies as {
        dependencyId: number;
      }[];
      for (const dependency of dependencies) {
        await call(`/api/dependencies/${dependency.dependencyId}`, { method: 'DELETE' });
      }
    }
    await call(`/api/tasks/${a.taskId}`, { method: 'DELETE' });
    await call(`/api/tasks/${b.taskId}`, { method: 'DELETE' });
    await call(`/api/tasks/${c.taskId}`, { method: 'DELETE' });
  });

  it('ダッシュボードの集計が取得できる', async () => {
    const result = await call('/api/reports/dashboard');
    expect(result.status).toBe(200);
    const summary = result.body.summary as Record<string, number>;
    expect(summary.totalTaskCount).toBeGreaterThan(0);
    expect(
      summary.notStartedCount + summary.inProgressCount + summary.doneCount + summary.suspendedCount + summary.canceledCount,
    ).toBe(summary.totalTaskCount);
    const masterCount = ((await call('/api/masters')).body.categories as unknown[]).length;
    expect((result.body.categories as unknown[]).length).toBe(masterCount);
  });

  it('月別開発状況が12か月分返り、将来月は仕掛を集計しない', async () => {
    const year = new Date().getFullYear();
    const result = await call(`/api/reports/monthly?year=${year}`);
    expect(result.status).toBe(200);
    const months = result.body.months as { month: number; isFuture: boolean; inProgressAtEnd: number }[];
    expect(months).toHaveLength(12);
    expect(months.filter((month) => month.isFuture).every((month) => month.inProgressAtEnd === 0)).toBe(true);
    const masterCount = ((await call('/api/masters')).body.categories as unknown[]).length;
    expect((result.body.categories as unknown[]).length).toBe(masterCount);
  });

  it('ガント用のデータに依存関係が含まれる', async () => {
    const result = await call('/api/reports/gantt?excludeClosed=1');
    expect(result.status).toBe(200);
    expect((result.body.tasks as unknown[]).length).toBeGreaterThan(0);
    expect(Array.isArray(result.body.dependencies)).toBe(true);
    expect(String(result.body.today)).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('アプリ台帳の取得と登録ができる', async () => {
    const list = await call('/api/apps');
    expect((list.body.apps as AppItem[]).length).toBe(12);

    const created = await call('/api/apps', {
      method: 'POST',
      json: { appCode: uniqueCode('WA-'), appName: 'Web版テストアプリ', lifecycleStatus: 'DEV', riskLevel: 'LOW' },
    });
    expect(created.status).toBe(200);

    const appId = created.body.appId as number;
    const fetched = await call(`/api/apps/${appId}`);
    expect((fetched.body.app as AppItem).appName).toBe('Web版テストアプリ');

    // 後始末：デモデータを汚さないよう削除する（タスクが無いので参照制約に掛からない）
    expect(await execute('DELETE FROM dbo.t_app WHERE app_id = @appId;', { appId })).toBe(1);
  });

  it('アプリコードの重複は登録できない', async () => {
    const apps = (await call('/api/apps')).body.apps as AppItem[];
    const result = await call('/api/apps', {
      method: 'POST',
      json: { appCode: apps[0].appCode, appName: '重複テスト' },
    });
    expect(result.status).toBe(400);
  });

  it('閲覧のみの利用者は更新できない', async () => {
    await call('/api/auth/login', { method: 'POST', json: { loginId: 'kimura', password: 'Passw0rd!' } });

    const tasks = (await call('/api/tasks')).body.tasks as TaskItem[];
    const target = tasks[0];
    const result = await call(`/api/tasks/${target.taskId}`, { method: 'PUT', json: { ...target, title: '権限テスト' } });
    expect(result.status).toBe(400);
    expect(String(result.body.message)).toContain('権限');

    const comment = await call(`/api/tasks/${target.taskId}/comments`, { method: 'POST', json: { body: '投稿します' } });
    expect(comment.status).toBe(400);

    // 以降のテストのために戻す
    await call('/api/auth/login', { method: 'POST', json: { loginId: 'yamada', password: 'Passw0rd!' } });
  });

  it('マスタ保守は権限のある役割だけが行える', async () => {
    await call('/api/auth/login', { method: 'POST', json: { loginId: 'suzuki', password: 'Passw0rd!' } });
    const denied = await call('/api/masters/categories', {
      method: 'POST',
      json: { categoryId: 0, categoryCode: uniqueCode('C-'), categoryName: '権限テスト' },
    });
    expect(denied.status).toBe(403);

    await call('/api/auth/login', { method: 'POST', json: { loginId: 'admin', password: 'Passw0rd!' } });
    const code = uniqueCode('C-');
    const allowed = await call('/api/masters/categories', {
      method: 'POST',
      json: {
        categoryId: 0,
        categoryCode: code,
        categoryName: 'Web版テストカテゴリ',
        colorHex: '#123456',
        displayOrder: 900,
        isActive: true,
      },
    });
    expect(allowed.status).toBe(200);

    // 後片付け：デモデータを汚さないよう、作成したカテゴリは削除する（未使用なので参照制約に掛からない）
    const deleted = await execute('DELETE FROM dbo.m_category WHERE category_id = @categoryId;', {
      categoryId: allowed.body.categoryId,
    });
    expect(deleted).toBe(1);
  });

  it('ログアウトするとセッションが切れる', async () => {
    await call('/api/auth/logout', { method: 'POST' });
    cookie = '';
    expect((await call('/api/auth/me')).status).toBe(401);
  });
});

if (skipReason) {
  describe('API結合テスト', () => {
    it.skip(skipReason, () => {
      /* SQL Server の再起動後に実行される */
    });
  });
}
