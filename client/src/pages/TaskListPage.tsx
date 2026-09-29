import { useCallback, useEffect, useState } from 'react';
import { buildCsv, TASK_COLUMNS } from '@shared/csv.js';
import { formatDisplay, formatShort } from '@shared/dateUtil.js';
import { priorityName, type TaskItem, type TaskSearchCondition } from '@shared/types.js';
import { useApp, useMasters } from '../AppContext';
import { appApi, taskApi } from '../api/client';
import { TaskDialog } from '../components/TaskDialog';
import { Badge, Card, ErrorBanner, Loading } from '../components/ui';
import { downloadCsv } from '../utils/download';

/** タスク一覧（要件①）。目的別カテゴリなどで絞り込み、詳細とチャットを開く。 */
export function TaskListPage() {
  const { setStatus, canEdit } = useApp();
  const masters = useMasters();

  const [condition, setCondition] = useState<TaskSearchCondition>({});
  const [keyword, setKeyword] = useState('');
  const [tasks, setTasks] = useState<TaskItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [dialogTaskId, setDialogTaskId] = useState<number | null>(null);
  const [apps, setApps] = useState<{ appId: number; label: string }[]>([]);

  useEffect(() => {
    appApi
      .search({})
      .then((result) => setApps(result.apps.map((a) => ({ appId: a.appId, label: `${a.appCode}　${a.appName}` }))))
      .catch(() => setApps([]));
  }, []);

  const load = useCallback(async () => {
    try {
      const result = await taskApi.search({ ...condition, keyword: keyword.trim() || null });
      setTasks(result.tasks);
      setError(null);
      const delayed = result.tasks.filter((t) => t.delayDays > 0).length;
      const unread = result.tasks.reduce((sum, t) => sum + t.unreadCommentCount, 0);
      setStatus(`タスク一覧: ${result.tasks.length}件を表示しました（遅延 ${delayed}件 / 未読 ${unread}件）`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    }
  }, [condition, keyword, setStatus]);

  useEffect(() => {
    void load();
  }, [load]);

  const update = <K extends keyof TaskSearchCondition>(key: K, value: TaskSearchCondition[K]) =>
    setCondition((previous) => ({ ...previous, [key]: value }));

  const clearFilters = () => {
    setKeyword('');
    setCondition({});
  };

  const exportCsv = () => {
    if (!tasks || tasks.length === 0) return;
    downloadCsv(`タスク一覧_${new Date().toISOString().slice(0, 10)}.csv`, buildCsv(tasks, TASK_COLUMNS));
    setStatus('CSVを出力しました。');
  };

  const removeSelected = async () => {
    const task = tasks?.find((t) => t.taskId === selectedId);
    if (!task || !window.confirm(`タスク「${task.title}」を削除します。よろしいですか？`)) return;
    try {
      const result = await taskApi.remove(task.taskId);
      setStatus(result.message);
      await load();
    } catch (caught) {
      window.alert(caught instanceof Error ? caught.message : String(caught));
    }
  };

  const delayedCount = tasks?.filter((t) => t.delayDays > 0).length ?? 0;
  const unreadCount = tasks?.reduce((sum, t) => sum + t.unreadCommentCount, 0) ?? 0;

  return (
    <div>
      <h1 className="view-title">タスク一覧・詳細</h1>
      <p className="view-desc">
        目的別カテゴリ・状態・担当者で絞り込み、行をダブルクリックすると詳細とチャットを開きます。
      </p>

      <ErrorBanner message={error} />

      <Card>
        <div className="filter-bar">
          <div className="field">
            <label>キーワード</label>
            <input
              type="text"
              value={keyword}
              placeholder="件名・コード・担当"
              onChange={(event) => setKeyword(event.target.value)}
              onKeyDown={(event) => event.key === 'Enter' && void load()}
              style={{ width: 200 }}
            />
          </div>

          <div className="field">
            <label>カテゴリ</label>
            <select
              value={condition.categoryId ?? 0}
              onChange={(event) => update('categoryId', Number(event.target.value) || null)}
            >
              <option value={0}>（すべて）</option>
              {masters.categories.map((category) => (
                <option key={category.categoryId} value={category.categoryId}>
                  {category.categoryName}
                </option>
              ))}
            </select>
          </div>

          <div className="field">
            <label>状態</label>
            <select value={condition.statusId ?? 0} onChange={(event) => update('statusId', Number(event.target.value) || null)}>
              <option value={0}>（すべて）</option>
              {masters.statuses.map((status) => (
                <option key={status.statusId} value={status.statusId}>
                  {status.statusName}
                </option>
              ))}
            </select>
          </div>

          <div className="field">
            <label>担当者</label>
            <select
              value={condition.assigneeUserId ?? 0}
              onChange={(event) => update('assigneeUserId', Number(event.target.value) || null)}
            >
              <option value={0}>（すべて）</option>
              {masters.users.map((member) => (
                <option key={member.userId} value={member.userId}>
                  {member.userName}
                </option>
              ))}
            </select>
          </div>

          <div className="field">
            <label>優先度</label>
            <select value={condition.priority ?? 0} onChange={(event) => update('priority', Number(event.target.value) || null)}>
              <option value={0}>（すべて）</option>
              <option value={1}>高</option>
              <option value={2}>中</option>
              <option value={3}>低</option>
            </select>
          </div>

          <div className="field">
            <label>対象アプリ</label>
            <select value={condition.appId ?? 0} onChange={(event) => update('appId', Number(event.target.value) || null)}>
              <option value={0}>（すべて）</option>
              {apps.map((app) => (
                <option key={app.appId} value={app.appId}>
                  {app.label}
                </option>
              ))}
            </select>
          </div>

          <label className="checkbox">
            <input
              type="checkbox"
              checked={condition.excludeClosed ?? false}
              onChange={(event) => update('excludeClosed', event.target.checked)}
            />
            完了・中止を除く
          </label>
          <label className="checkbox">
            <input
              type="checkbox"
              checked={condition.onlyDelayed ?? false}
              onChange={(event) => update('onlyDelayed', event.target.checked)}
            />
            遅延のみ
          </label>

          <button type="button" className="btn primary" onClick={() => void load()}>
            検索
          </button>
          <button type="button" className="btn" onClick={clearFilters}>
            条件クリア
          </button>
        </div>

        <div className="toolbar">
          <button type="button" className="btn primary" onClick={() => setDialogTaskId(0)} disabled={!canEdit}>
            新規登録
          </button>
          <button type="button" className="btn" onClick={() => selectedId && setDialogTaskId(selectedId)} disabled={!selectedId}>
            詳細・編集
          </button>
          <button type="button" className="btn danger" onClick={() => void removeSelected()} disabled={!selectedId || !canEdit}>
            削除
          </button>
          <span className="spacer" />
          <span className="count-label">
            該当 {tasks?.length ?? 0} 件　／　遅延 {delayedCount} 件　／　未読チャット {unreadCount} 件
          </span>
          <button type="button" className="btn" onClick={exportCsv} disabled={!tasks || tasks.length === 0}>
            CSV出力
          </button>
        </div>

        {!tasks ? (
          <Loading />
        ) : (
          <div className="grid-wrap" style={{ maxHeight: 'calc(100vh - 340px)' }}>
            <table className="grid wide">
              <thead>
                <tr>
                  <th style={{ width: 14 }} />
                  <th style={{ width: 100 }}>コード</th>
                  <th style={{ minWidth: 260 }}>件名</th>
                  <th style={{ width: 150 }}>目的別カテゴリ</th>
                  <th style={{ width: 150 }}>対象アプリ</th>
                  <th style={{ width: 100 }}>状態</th>
                  <th style={{ width: 46 }} className="center">
                    優先
                  </th>
                  <th style={{ width: 92 }}>担当者</th>
                  <th style={{ width: 150 }}>予定期間</th>
                  <th style={{ width: 60 }} className="num">
                    進捗
                  </th>
                  <th style={{ width: 96 }} className="num">
                    工数(予/実)
                  </th>
                  <th style={{ width: 58 }} className="num">
                    遅延
                  </th>
                  <th style={{ width: 110 }}>チャット</th>
                </tr>
              </thead>
              <tbody>
                {tasks.length === 0 ? (
                  <tr>
                    <td colSpan={13} className="muted">
                      条件に一致するタスクがありません。
                    </td>
                  </tr>
                ) : null}
                {tasks.map((task) => (
                  <tr
                    key={task.taskId}
                    className={`clickable${task.taskId === selectedId ? ' selected' : ''}`}
                    onClick={() => setSelectedId(task.taskId)}
                    onDoubleClick={() => setDialogTaskId(task.taskId)}
                  >
                    <td>
                      <span className="category-mark" style={{ background: task.categoryColor }} />
                    </td>
                    <td className="nowrap">{task.taskCode}</td>
                    <td className={task.parentTaskId === null ? 'bold' : 'child-title'}>
                      {task.parentTaskId === null ? task.title : `└ ${task.title}`}
                    </td>
                    <td className="nowrap">{task.categoryName}</td>
                    <td className="nowrap">{task.appCode ? task.appName : '（アプリ横断）'}</td>
                    <td>
                      <Badge text={task.statusName} color={task.statusColor} />
                    </td>
                    <td className="center">{priorityName(task.priority)}</td>
                    <td className="nowrap">{task.assigneeName}</td>
                    <td className="nowrap">
                      {task.plannedStartDate && task.plannedEndDate
                        ? `${formatDisplay(task.plannedStartDate)} ～ ${formatShort(task.plannedEndDate)}`
                        : '－'}
                    </td>
                    <td className="num">{task.progressRate}%</td>
                    <td className="num nowrap">
                      {task.estimateHours} / {task.actualHours}
                    </td>
                    <td className={`num${task.delayDays > 0 ? ' danger-text bold' : ''}`}>
                      {task.delayDays > 0 ? `${task.delayDays}日` : ''}
                    </td>
                    <td className={task.unreadCommentCount > 0 ? 'danger-text nowrap' : 'nowrap'}>
                      {task.commentCount === 0
                        ? '－'
                        : task.unreadCommentCount > 0
                          ? `● ${task.commentCount}（未読${task.unreadCommentCount}）`
                          : `${task.commentCount}`}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div className="muted" style={{ fontSize: 11, marginTop: 6 }}>
          行の左端の色は目的別カテゴリ、● は未読チャットがあることを示します。
        </div>
      </Card>

      {dialogTaskId !== null ? (
        <TaskDialog
          taskId={dialogTaskId}
          defaultAppId={condition.appId ?? null}
          onClose={() => setDialogTaskId(null)}
          onSaved={() => void load()}
        />
      ) : null}
    </div>
  );
}
