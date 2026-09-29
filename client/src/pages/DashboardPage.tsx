import { useCallback, useEffect, useState } from 'react';
import { diffDays, formatDateTime, formatShort } from '@shared/dateUtil.js';
import { LIFECYCLE_CODES, LIFECYCLE_NAMES } from '@shared/types.js';
import { useApp } from '../AppContext';
import { reportApi, type DashboardResponse } from '../api/client';
import { HorizontalBarChart } from '../components/charts';
import { TaskDialog } from '../components/TaskDialog';
import { Card, ErrorBanner, KpiTile, Loading } from '../components/ui';

const LIFECYCLE_COLORS: Record<string, string> = {
  PLAN: '#9e9e9e',
  DEV: '#4472c4',
  PILOT: '#ed7d31',
  PROD: '#548235',
  SUSPENDED: '#a6a600',
  RETIRED: '#7f7f7f',
};

/** ダッシュボード（全体の概況）。 */
export function DashboardPage() {
  const { user, setStatus } = useApp();
  const [data, setData] = useState<DashboardResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [openTaskId, setOpenTaskId] = useState<number | null>(null);

  const load = useCallback(async () => {
    try {
      const result = await reportApi.dashboard();
      setData(result);
      setError(null);
      setStatus(`ダッシュボード を更新しました（${new Date().toLocaleTimeString('ja-JP')}）`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    }
  }, [setStatus]);

  useEffect(() => {
    void load();
  }, [load]);

  if (error) return <ErrorBanner message={error} />;
  if (!data) return <Loading />;

  const { summary, categories, lifecycle, recentComments, attentionTasks, today } = data;

  return (
    <div>
      <h1 className="view-title">ダッシュボード</h1>
      <p className="view-desc">タスク・アプリの全体状況と、対応が必要なものを確認します。</p>

      <div className="kpi-row">
        <KpiTile
          caption="全タスク"
          value={summary.totalTaskCount}
          note={`完了 ${summary.doneCount}件（${summary.totalTaskCount === 0 ? 0 : Math.round((summary.doneCount / summary.totalTaskCount) * 1000) / 10}%）`}
        />
        <KpiTile
          caption="進行中"
          value={summary.inProgressCount}
          accent="#4472c4"
          note={`未着手 ${summary.notStartedCount}件 / 保留 ${summary.suspendedCount}件`}
        />
        <KpiTile
          caption="遅延"
          value={summary.delayedCount}
          alert={summary.delayedCount > 0}
          note={summary.delayedCount > 0 ? '予定終了日を超過しています' : '遅延はありません'}
        />
        <KpiTile caption="7日以内が期限" value={summary.dueWithin7DaysCount} accent="#ed7d31" note={`本日 ${today} 基準`} />
        <KpiTile
          caption="今月の完了"
          value={summary.completedThisMonthCount}
          accent="#548235"
          note={`今月の起票 ${summary.createdThisMonthCount}件`}
        />
        <KpiTile caption="自分の担当（未完了）" value={summary.myTaskCount} accent="#7030a0" note={user?.userName ?? ''} />
        <KpiTile
          caption="未読チャット"
          value={summary.myUnreadCommentCount}
          alert={summary.myUnreadCommentCount > 0}
          note={summary.myUnreadCommentCount > 0 ? '未読の投稿があります' : 'すべて既読です'}
        />
        <KpiTile
          caption="登録アプリ"
          value={summary.appTotalCount}
          accent="#46566e"
          note={`本番 ${summary.appInProductionCount} / 高リスク ${summary.appHighRiskCount}`}
        />
      </div>

      <div className="dashboard-columns">
        <div className="stack">
          <Card title="目的別カテゴリ別のタスク件数">
            <HorizontalBarChart
              items={categories.map((category) => ({
                label: category.categoryName,
                value: category.totalCount,
                color: category.colorHex,
                valueText: `${category.totalCount}件`,
              }))}
            />
          </Card>

          <Card title="状態別のタスク件数">
            <HorizontalBarChart
              labelWidth={110}
              items={[
                { label: '未着手', value: summary.notStartedCount, color: '#9e9e9e', valueText: `${summary.notStartedCount}件` },
                { label: '進行中', value: summary.inProgressCount, color: '#4472c4', valueText: `${summary.inProgressCount}件` },
                { label: '完了', value: summary.doneCount, color: '#548235', valueText: `${summary.doneCount}件` },
                { label: '保留', value: summary.suspendedCount, color: '#a6a600', valueText: `${summary.suspendedCount}件` },
                { label: '中止', value: summary.canceledCount, color: '#7f7f7f', valueText: `${summary.canceledCount}件` },
              ]}
            />
          </Card>
        </div>

        <Card title="対応が必要なタスク（遅延・7日以内が期限）">
          <div className="grid-wrap" style={{ maxHeight: 460 }}>
            <table className="grid">
              <thead>
                <tr>
                  <th>コード</th>
                  <th>件名</th>
                  <th>担当</th>
                  <th>予定終了</th>
                  <th>状況</th>
                </tr>
              </thead>
              <tbody>
                {attentionTasks.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="muted">
                      対応が必要なタスクはありません。
                    </td>
                  </tr>
                ) : null}
                {attentionTasks.map((task) => (
                  <tr key={task.taskId} className="clickable" onClick={() => setOpenTaskId(task.taskId)}>
                    <td className="nowrap">{task.taskCode}</td>
                    <td>{task.title}</td>
                    <td className="nowrap">{task.assigneeName}</td>
                    <td className="nowrap">{formatShort(task.plannedEndDate)}</td>
                    <td className={`nowrap${task.delayDays > 0 ? ' danger-text bold' : ''}`}>
                      {task.delayDays > 0
                        ? `${task.delayDays}日遅延`
                        : `あと${diffDays(task.plannedEndDate ?? today, today)}日`}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>

        <div className="stack">
          <Card title="直近のチャット">
            <div className="chat-feed">
              {recentComments.length === 0 ? <div className="muted">投稿はまだありません。</div> : null}
              {recentComments.map(({ comment, taskCode, taskTitle }) => (
                <div
                  key={comment.commentId}
                  className={`feed-item${comment.isSystem ? ' system' : ''}`}
                  onClick={() => setOpenTaskId(comment.taskId)}
                >
                  <div className="feed-task">
                    {taskCode}　{taskTitle}
                  </div>
                  <div className="feed-body">
                    {comment.userName}： {comment.body.length > 70 ? `${comment.body.slice(0, 70)}…` : comment.body}
                  </div>
                  <div className="feed-time">{formatDateTime(comment.postedAt)}</div>
                </div>
              ))}
            </div>
          </Card>

          <Card title="アプリの稼働状況">
            <HorizontalBarChart
              labelWidth={90}
              items={LIFECYCLE_CODES.map((code) => {
                const count = lifecycle.find((l) => l.lifecycleStatus === code)?.count ?? 0;
                return {
                  label: LIFECYCLE_NAMES[code],
                  value: count,
                  color: LIFECYCLE_COLORS[code],
                  valueText: `${count}件`,
                };
              })}
            />
          </Card>
        </div>
      </div>

      {openTaskId !== null ? (
        <TaskDialog
          taskId={openTaskId}
          onClose={() => setOpenTaskId(null)}
          onSaved={() => {
            void load();
          }}
        />
      ) : null}
    </div>
  );
}
