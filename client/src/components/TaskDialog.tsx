import { useCallback, useEffect, useMemo, useState } from 'react';
import { formatDateTime, formatDisplay, todayString } from '@shared/dateUtil.js';
import {
  DEPENDENCY_TYPE_NAMES,
  priorityName,
  type TaskDependency,
  type TaskHistoryEntry,
  type TaskInput,
  type TaskItem,
} from '@shared/types.js';
import { useApp, useMasters } from '../AppContext';
import { appApi, dependencyApi, taskApi } from '../api/client';
import { ChatPanel } from './ChatPanel';
import { Modal } from './ui';

type TabKey = 'chat' | 'dependencies' | 'history';

const emptyInput = (today: string): TaskInput => ({
  taskId: 0,
  taskCode: '',
  title: '',
  description: null,
  appId: null,
  parentTaskId: null,
  categoryId: 0,
  statusId: 0,
  priority: 2,
  assigneeUserId: null,
  requesterUserId: null,
  plannedStartDate: today,
  plannedEndDate: today,
  actualStartDate: null,
  actualEndDate: null,
  progressRate: 0,
  estimateHours: 0,
  actualHours: 0,
  isMilestone: false,
  sortOrder: 100,
  rowVersion: null,
});

/** タスク詳細（要件①の詳細画面 ＋ 要件④のチャット）。 */
export function TaskDialog({
  taskId,
  defaultAppId,
  onClose,
  onSaved,
}: {
  taskId: number;
  defaultAppId?: number | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { user, canEdit } = useApp();
  const masters = useMasters();
  const today = todayString();

  const [input, setInput] = useState<TaskInput>(() => emptyInput(today));
  const [loaded, setLoaded] = useState<TaskItem | null>(null);
  const [parents, setParents] = useState<TaskItem[]>([]);
  const [dependencies, setDependencies] = useState<TaskDependency[]>([]);
  const [history, setHistory] = useState<TaskHistoryEntry[]>([]);
  const [tab, setTab] = useState<TabKey>('chat');
  const [message, setMessage] = useState<{ text: string; kind: 'ok' | 'warn' | 'error' } | null>(null);
  const [busy, setBusy] = useState(false);
  const [candidates, setCandidates] = useState<TaskItem[]>([]);
  const [dependencyTarget, setDependencyTarget] = useState<number>(0);
  const [apps, setApps] = useState<{ appId: number; label: string }[]>([]);

  const update = useCallback(<K extends keyof TaskInput>(key: K, value: TaskInput[K]) => {
    setInput((previous) => ({ ...previous, [key]: value }));
  }, []);

  // アプリ一覧（対象アプリの選択用）
  useEffect(() => {
    appApi
      .search({ includeInactive: false })
      .then((result) => setApps(result.apps.map((a) => ({ appId: a.appId, label: `${a.appCode}　${a.appName}` }))))
      .catch(() => setApps([]));
  }, []);

  const loadDetail = useCallback(async () => {
    if (taskId === 0) {
      const [{ taskCode }, parentResult] = await Promise.all([taskApi.newCode(), taskApi.parentCandidates(0)]);
      setParents(parentResult.tasks);
      setInput({
        ...emptyInput(today),
        taskCode,
        categoryId: masters.categories[0]?.categoryId ?? 0,
        statusId: masters.statuses[0]?.statusId ?? 0,
        appId: defaultAppId ?? null,
        assigneeUserId: user?.userId ?? null,
        requesterUserId: user?.userId ?? null,
        plannedStartDate: today,
        plannedEndDate: today,
      });
      setLoaded(null);
      return;
    }

    const [taskResult, parentResult, dependencyResult, historyResult] = await Promise.all([
      taskApi.get(taskId),
      taskApi.parentCandidates(taskId),
      taskApi.dependencies(taskId),
      taskApi.history(taskId),
    ]);

    const task = taskResult.task;
    setLoaded(task);
    setParents(parentResult.tasks);
    setDependencies(dependencyResult.dependencies);
    setHistory(historyResult.history);
    setInput({
      taskId: task.taskId,
      taskCode: task.taskCode,
      title: task.title,
      description: task.description,
      appId: task.appId,
      parentTaskId: task.parentTaskId,
      categoryId: task.categoryId,
      statusId: task.statusId,
      priority: task.priority,
      assigneeUserId: task.assigneeUserId,
      requesterUserId: task.requesterUserId,
      plannedStartDate: task.plannedStartDate,
      plannedEndDate: task.plannedEndDate,
      actualStartDate: task.actualStartDate,
      actualEndDate: task.actualEndDate,
      progressRate: task.progressRate,
      estimateHours: task.estimateHours,
      actualHours: task.actualHours,
      isMilestone: task.isMilestone,
      sortOrder: task.sortOrder,
      rowVersion: task.rowVersion,
    });
  }, [taskId, masters.categories, masters.statuses, defaultAppId, user?.userId, today]);

  useEffect(() => {
    loadDetail().catch((error: unknown) =>
      setMessage({ text: error instanceof Error ? error.message : String(error), kind: 'error' }),
    );
  }, [loadDetail]);

  const save = async () => {
    setBusy(true);
    try {
      const result = input.taskId === 0 ? await taskApi.create(input) : await taskApi.update(input);
      const warnings = result.validation?.warnings ?? [];
      setMessage({
        text: result.message + (warnings.length > 0 ? `　【注意】${warnings.join(' / ')}` : ''),
        kind: warnings.length > 0 ? 'warn' : 'ok',
      });
      onSaved();
      if (result.task) {
        setLoaded(result.task);
        setInput((previous) => ({ ...previous, taskId: result.task!.taskId, rowVersion: result.task!.rowVersion }));
        const [dependencyResult, historyResult] = await Promise.all([
          taskApi.dependencies(result.task.taskId),
          taskApi.history(result.task.taskId),
        ]);
        setDependencies(dependencyResult.dependencies);
        setHistory(historyResult.history);
      }
    } catch (error) {
      setMessage({ text: error instanceof Error ? error.message : String(error), kind: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!loaded || !window.confirm(`タスク「${loaded.title}」を削除します。よろしいですか？`)) return;
    try {
      await taskApi.remove(loaded.taskId);
      onSaved();
      onClose();
    } catch (error) {
      setMessage({ text: error instanceof Error ? error.message : String(error), kind: 'error' });
    }
  };

  const openDependencyPicker = async () => {
    if (input.taskId === 0) {
      setMessage({ text: '先にタスクを保存してください。', kind: 'warn' });
      return;
    }
    const result = await taskApi.search({});
    setCandidates(result.tasks.filter((t) => t.taskId !== input.taskId));
  };

  const addDependency = async () => {
    if (!dependencyTarget) return;
    try {
      await dependencyApi.add(dependencyTarget, input.taskId);
      const result = await taskApi.dependencies(input.taskId);
      setDependencies(result.dependencies);
      setDependencyTarget(0);
      setCandidates([]);
      onSaved();
    } catch (error) {
      setMessage({ text: error instanceof Error ? error.message : String(error), kind: 'error' });
    }
  };

  const removeDependency = async (dependencyId: number) => {
    if (!window.confirm('選択した依存関係を削除します。よろしいですか？')) return;
    await dependencyApi.remove(dependencyId);
    const result = await taskApi.dependencies(input.taskId);
    setDependencies(result.dependencies);
    onSaved();
  };

  const statusKind = useMemo(
    () => masters.statuses.find((s) => s.statusId === input.statusId)?.statusKind ?? 'NOT_STARTED',
    [masters.statuses, input.statusId],
  );

  const title = input.taskId === 0 ? 'タスクの新規登録' : `タスクの詳細　${input.taskCode}`;

  return (
    <Modal
      title={title}
      onClose={onClose}
      footer={
        <>
          {loaded && canEdit ? (
            <button type="button" className="btn danger" onClick={() => void remove()}>
              削除
            </button>
          ) : null}
          <div className={`message-line ${message?.kind ?? ''}`} style={{ marginLeft: 12 }}>
            {message?.text}
          </div>
          <span className="spacer" />
          <button type="button" className="btn" onClick={onClose}>
            閉じる
          </button>
          <button type="button" className="btn primary" onClick={() => void save()} disabled={!canEdit || busy}>
            保存
          </button>
        </>
      }
    >
      <div className="task-dialog-grid">
        {/* ------------------------------ 入力項目 ------------------------------ */}
        <div className="card" style={{ minWidth: 0 }}>
          <div className="form-grid">
            <label className="form-label">タスクコード</label>
            <input
              type="text"
              value={input.taskCode}
              onChange={(event) => update('taskCode', event.target.value)}
              disabled={!canEdit}
            />
            <label className="form-label">優先度</label>
            <select
              value={input.priority}
              onChange={(event) => update('priority', Number(event.target.value))}
              disabled={!canEdit}
            >
              {[1, 2, 3].map((priority) => (
                <option key={priority} value={priority}>
                  {priorityName(priority)}
                </option>
              ))}
            </select>

            <label className="form-label">件名</label>
            <input
              className="full"
              type="text"
              value={input.title}
              onChange={(event) => update('title', event.target.value)}
              disabled={!canEdit}
            />

            <label className="form-label">対象アプリ</label>
            <select
              value={input.appId ?? 0}
              onChange={(event) => update('appId', Number(event.target.value) || null)}
              disabled={!canEdit}
            >
              <option value={0}>（アプリ横断のタスク）</option>
              {apps.map((app) => (
                <option key={app.appId} value={app.appId}>
                  {app.label}
                </option>
              ))}
            </select>
            <label className="form-label">親タスク</label>
            <select
              value={input.parentTaskId ?? 0}
              onChange={(event) => update('parentTaskId', Number(event.target.value) || null)}
              disabled={!canEdit}
            >
              <option value={0}>（親タスクなし）</option>
              {parents
                .filter((parent) => !input.appId || parent.appId === input.appId || parent.appId === null)
                .map((parent) => (
                  <option key={parent.taskId} value={parent.taskId}>
                    {parent.taskCode}　{parent.title}
                  </option>
                ))}
            </select>

            <label className="form-label">目的別カテゴリ</label>
            <select
              value={input.categoryId}
              onChange={(event) => update('categoryId', Number(event.target.value))}
              disabled={!canEdit}
            >
              {masters.categories.map((category) => (
                <option key={category.categoryId} value={category.categoryId}>
                  {category.categoryName}
                </option>
              ))}
            </select>
            <label className="form-label">状態</label>
            <select
              value={input.statusId}
              onChange={(event) => update('statusId', Number(event.target.value))}
              disabled={!canEdit}
            >
              {masters.statuses.map((status) => (
                <option key={status.statusId} value={status.statusId}>
                  {status.statusName}
                </option>
              ))}
            </select>

            <label className="form-label">担当者</label>
            <select
              value={input.assigneeUserId ?? 0}
              onChange={(event) => update('assigneeUserId', Number(event.target.value) || null)}
              disabled={!canEdit}
            >
              <option value={0}>（未割当）</option>
              {masters.users.map((member) => (
                <option key={member.userId} value={member.userId}>
                  {member.userName}（{member.departmentName}）
                </option>
              ))}
            </select>
            <label className="form-label">依頼者</label>
            <select
              value={input.requesterUserId ?? 0}
              onChange={(event) => update('requesterUserId', Number(event.target.value) || null)}
              disabled={!canEdit}
            >
              <option value={0}>（未設定）</option>
              {masters.users.map((member) => (
                <option key={member.userId} value={member.userId}>
                  {member.userName}（{member.departmentName}）
                </option>
              ))}
            </select>

            <label className="form-label">予定開始日</label>
            <input
              type="date"
              value={input.plannedStartDate ?? ''}
              onChange={(event) => update('plannedStartDate', event.target.value || null)}
              disabled={!canEdit}
            />
            <label className="form-label">予定終了日</label>
            <input
              type="date"
              value={input.plannedEndDate ?? ''}
              onChange={(event) => update('plannedEndDate', event.target.value || null)}
              disabled={!canEdit || input.isMilestone}
            />

            <label className="form-label">実績開始日</label>
            <input
              type="date"
              value={input.actualStartDate ?? ''}
              onChange={(event) => update('actualStartDate', event.target.value || null)}
              disabled={!canEdit}
            />
            <label className="form-label">実績終了日</label>
            <input
              type="date"
              value={input.actualEndDate ?? ''}
              onChange={(event) => update('actualEndDate', event.target.value || null)}
              disabled={!canEdit}
            />

            <label className="form-label">進捗率</label>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <input
                type="number"
                min={0}
                max={100}
                step={5}
                value={input.progressRate}
                onChange={(event) => update('progressRate', Number(event.target.value))}
                style={{ width: 72 }}
                disabled={!canEdit}
              />
              <span className="muted">%</span>
              <input
                type="range"
                min={0}
                max={100}
                step={5}
                value={input.progressRate}
                onChange={(event) => update('progressRate', Number(event.target.value))}
                style={{ flex: 1 }}
                disabled={!canEdit}
              />
            </div>
            <label className="form-label">予定工数(h)</label>
            <input
              type="number"
              min={0}
              step={0.5}
              value={input.estimateHours}
              onChange={(event) => update('estimateHours', Number(event.target.value))}
              disabled={!canEdit}
            />

            <label className="form-label">実績工数(h)</label>
            <input
              type="number"
              min={0}
              step={0.5}
              value={input.actualHours}
              onChange={(event) => update('actualHours', Number(event.target.value))}
              disabled={!canEdit}
            />
            <label className="form-label">区分</label>
            <label className="checkbox">
              <input
                type="checkbox"
                checked={input.isMilestone}
                onChange={(event) => {
                  const checked = event.target.checked;
                  setInput((previous) => ({
                    ...previous,
                    isMilestone: checked,
                    plannedEndDate: checked ? previous.plannedStartDate : previous.plannedEndDate,
                  }));
                }}
                disabled={!canEdit}
              />
              マイルストーン
            </label>

            <label className="form-label">内容・メモ</label>
            <textarea
              className="full"
              rows={5}
              value={input.description ?? ''}
              onChange={(event) => update('description', event.target.value || null)}
              disabled={!canEdit}
            />
          </div>

          <div className="muted" style={{ marginTop: 8, fontSize: 11 }}>
            {loaded
              ? `登録 ${formatDateTime(loaded.createdAt)}　／　最終更新 ${formatDateTime(loaded.updatedAt)}　／　チャット ${loaded.commentCount}件${
                  loaded.delayDays > 0 ? `　／　遅延 ${loaded.delayDays}日` : ''
                }`
              : '新規タスク（保存するとチャットと履歴が利用できます）'}
            {statusKind === 'DONE' ? '　／　完了状態のため保存時に進捗100%へ補正されます' : ''}
          </div>
        </div>

        {/* ------------------------------ 右側タブ ------------------------------ */}
        <div className="card" style={{ minHeight: 470, minWidth: 0 }}>
          <div className="tabs">
            <button type="button" className={`tab${tab === 'chat' ? ' active' : ''}`} onClick={() => setTab('chat')}>
              チャット
            </button>
            <button
              type="button"
              className={`tab${tab === 'dependencies' ? ' active' : ''}`}
              onClick={() => setTab('dependencies')}
            >
              依存関係
            </button>
            <button
              type="button"
              className={`tab${tab === 'history' ? ' active' : ''}`}
              onClick={() => setTab('history')}
            >
              変更履歴
            </button>
          </div>

          {tab === 'chat' ? (
            input.taskId === 0 ? (
              <div className="empty">タスクを保存するとチャットが利用できます。</div>
            ) : (
              <ChatPanel taskId={input.taskId} onChanged={onSaved} />
            )
          ) : null}

          {tab === 'dependencies' ? (
            <div>
              <div className="toolbar">
                <button type="button" className="btn" onClick={() => void openDependencyPicker()} disabled={!canEdit}>
                  先行タスクを選ぶ
                </button>
                {candidates.length > 0 ? (
                  <>
                    <select value={dependencyTarget} onChange={(event) => setDependencyTarget(Number(event.target.value))}>
                      <option value={0}>（選択してください）</option>
                      {candidates.map((candidate) => (
                        <option key={candidate.taskId} value={candidate.taskId}>
                          {candidate.taskCode}　{candidate.title}
                        </option>
                      ))}
                    </select>
                    <button type="button" className="btn primary" onClick={() => void addDependency()}>
                      追加
                    </button>
                  </>
                ) : null}
              </div>

              <div className="grid-wrap">
                <table className="grid">
                  <thead>
                    <tr>
                      <th>区分</th>
                      <th>相手のタスク</th>
                      <th>種別</th>
                      <th className="num">ラグ</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {dependencies.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="muted">
                          依存関係は登録されていません。
                        </td>
                      </tr>
                    ) : null}
                    {dependencies.map((dependency) => {
                      const isPredecessor = dependency.successorTaskId === input.taskId;
                      return (
                        <tr key={dependency.dependencyId}>
                          <td>{isPredecessor ? '先行' : '後続'}</td>
                          <td>
                            {isPredecessor
                              ? `${dependency.predecessorCode}　${dependency.predecessorTitle}`
                              : `${dependency.successorCode}　${dependency.successorTitle}`}
                          </td>
                          <td>{DEPENDENCY_TYPE_NAMES[dependency.dependencyType]}</td>
                          <td className="num">{dependency.lagDays}日</td>
                          <td>
                            <button
                              type="button"
                              className="btn small danger"
                              onClick={() => void removeDependency(dependency.dependencyId)}
                              disabled={!canEdit}
                            >
                              削除
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          ) : null}

          {tab === 'history' ? (
            <div className="grid-wrap" style={{ maxHeight: 420 }}>
              <table className="grid">
                <thead>
                  <tr>
                    <th>日時</th>
                    <th>操作</th>
                    <th>項目</th>
                    <th>変更前</th>
                    <th>変更後</th>
                    <th>実施者</th>
                  </tr>
                </thead>
                <tbody>
                  {history.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="muted">
                        履歴はありません。
                      </td>
                    </tr>
                  ) : null}
                  {history.map((entry) => (
                    <tr key={entry.historyId}>
                      <td className="nowrap">{formatDateTime(entry.changedAt)}</td>
                      <td>{entry.operation === 'INSERT' ? '登録' : entry.operation === 'DELETE' ? '削除' : '更新'}</td>
                      <td>{entry.fieldLabel ?? ''}</td>
                      <td>{entry.oldValue ?? ''}</td>
                      <td>{entry.newValue ?? ''}</td>
                      <td className="nowrap">{entry.changedByName}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </div>
      </div>

      {loaded ? (
        <div className="muted" style={{ marginTop: 8, fontSize: 11 }}>
          対象アプリ: {loaded.appCode ? `${loaded.appCode} ${loaded.appName}` : '（アプリ横断）'}　／　予定 {formatDisplay(loaded.plannedStartDate)} ～{' '}
          {formatDisplay(loaded.plannedEndDate)}
        </div>
      ) : null}
    </Modal>
  );
}
