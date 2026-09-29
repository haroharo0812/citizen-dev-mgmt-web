import { useCallback, useEffect, useState } from 'react';
import type { GanttScale } from '@shared/ganttLayout.js';
import type { TaskItem, TaskSearchCondition } from '@shared/types.js';
import { useApp, useMasters } from '../AppContext';
import { appApi, reportApi, type GanttResponse } from '../api/client';
import { GanttChart } from '../components/GanttChart';
import { Card, ErrorBanner, Loading } from '../components/ui';
import { TaskDialog } from '../components/TaskDialog';

/** ガントチャート画面（要件②）。 */
export function GanttPage() {
  const { setStatus } = useApp();
  const masters = useMasters();

  const [condition, setCondition] = useState<TaskSearchCondition>({ excludeClosed: true });
  const [scale, setScale] = useState<GanttScale>('week');
  const [data, setData] = useState<GanttResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<TaskItem | null>(null);
  const [dialogTaskId, setDialogTaskId] = useState<number | null>(null);
  const [apps, setApps] = useState<{ appId: number; label: string }[]>([]);
  const [scrollKey, setScrollKey] = useState(0);

  useEffect(() => {
    appApi
      .search({})
      .then((result) => setApps(result.apps.map((a) => ({ appId: a.appId, label: `${a.appCode}　${a.appName}` }))))
      .catch(() => setApps([]));
  }, []);

  const load = useCallback(async () => {
    try {
      const result = await reportApi.gantt(condition);
      setData(result);
      setError(null);
      setScrollKey((previous) => previous + 1);
      setStatus(`ガントチャート: ${result.tasks.length}行を表示しました。`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    }
  }, [condition, setStatus]);

  useEffect(() => {
    void load();
  }, [load]);

  const update = <K extends keyof TaskSearchCondition>(key: K, value: TaskSearchCondition[K]) =>
    setCondition((previous) => ({ ...previous, [key]: value }));

  const delayed = data?.tasks.filter((t) => t.delayDays > 0).length ?? 0;
  const milestones = data?.tasks.filter((t) => t.isMilestone).length ?? 0;

  return (
    <div>
      <h1 className="view-title">ガントチャート</h1>
      <p className="view-desc">
        予定期間・進捗・依存関係を時系列で表示します。行をダブルクリックすると詳細を開きます。
      </p>

      <ErrorBanner message={error} />

      <Card>
        <div className="filter-bar">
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

          <label className="checkbox">
            <input
              type="checkbox"
              checked={condition.excludeClosed ?? false}
              onChange={(event) => update('excludeClosed', event.target.checked)}
            />
            完了・中止を除く
          </label>

          <div className="field">
            <label>表示単位</label>
            <div style={{ display: 'flex', gap: 10, height: 30, alignItems: 'center' }}>
              {(
                [
                  ['day', '日'],
                  ['week', '週'],
                  ['month', '月'],
                ] as [GanttScale, string][]
              ).map(([value, label]) => (
                <label className="checkbox" key={value}>
                  <input type="radio" name="scale" checked={scale === value} onChange={() => setScale(value)} />
                  {label}
                </label>
              ))}
            </div>
          </div>

          <button type="button" className="btn" onClick={() => setScrollKey((previous) => previous + 1)}>
            本日へ移動
          </button>
          <button
            type="button"
            className="btn"
            onClick={() => selected && setDialogTaskId(selected.taskId)}
            disabled={!selected}
          >
            詳細を開く
          </button>
        </div>

        {!data ? (
          <Loading />
        ) : (
          <GanttChart
            tasks={data.tasks}
            dependencies={data.dependencies}
            scale={scale}
            today={data.today}
            selectedTaskId={selected?.taskId ?? null}
            onSelect={(task) => {
              setSelected(task);
              setStatus(`${task.taskCode} ${task.title}（${task.statusName} / 進捗 ${task.progressRate}%）`);
            }}
            onOpen={(task) => setDialogTaskId(task.taskId)}
            scrollToTodayKey={scrollKey}
          />
        )}

        {data ? (
          <>
            <div className="gantt-summary" style={{ color: data.issues.length > 0 ? 'var(--danger-text)' : undefined }}>
              表示 {data.tasks.length} 行　／　遅延 {delayed} 件　／　マイルストーン {milestones} 件　／　依存関係{' '}
              {data.dependencies.length} 件
              {data.issues.length > 0 ? `　／　日程の矛盾 ${data.issues.length} 件` : ''}
            </div>
            <div className="gantt-legend">
              バーの色は目的別カテゴリ、濃い部分が進捗、下の細い線が実績期間、赤枠は遅延、◆はマイルストーンです。
            </div>
          </>
        ) : null}
      </Card>

      {dialogTaskId !== null ? (
        <TaskDialog taskId={dialogTaskId} onClose={() => setDialogTaskId(null)} onSaved={() => void load()} />
      ) : null}
    </div>
  );
}
