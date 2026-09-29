import { useCallback, useEffect, useState } from 'react';
import { APP_COLUMNS, buildCsv } from '@shared/csv.js';
import { compareDate, formatDisplay, todayString } from '@shared/dateUtil.js';
import {
  LIFECYCLE_CODES,
  LIFECYCLE_NAMES,
  RISK_CODES,
  RISK_NAMES,
  type AppItem,
  type LifecycleStatus,
  type RiskLevel,
} from '@shared/types.js';
import { useApp, useMasters } from '../AppContext';
import { appApi } from '../api/client';
import { TaskDialog } from '../components/TaskDialog';
import { Card, ErrorBanner, Loading, Modal } from '../components/ui';
import { downloadCsv } from '../utils/download';

/** 市民開発アプリの台帳。 */
export function AppLedgerPage() {
  const { setStatus, canEdit } = useApp();
  const masters = useMasters();
  const today = todayString();

  const [keyword, setKeyword] = useState('');
  const [departmentId, setDepartmentId] = useState(0);
  const [categoryId, setCategoryId] = useState(0);
  const [lifecycleStatus, setLifecycleStatus] = useState('');
  const [includeInactive, setIncludeInactive] = useState(false);
  const [apps, setApps] = useState<AppItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [editAppId, setEditAppId] = useState<number | null>(null);
  const [newTaskAppId, setNewTaskAppId] = useState<number | null>(null);

  const load = useCallback(async () => {
    try {
      const result = await appApi.search({
        keyword: keyword.trim() || undefined,
        departmentId: departmentId || null,
        categoryId: categoryId || null,
        lifecycleStatus: lifecycleStatus || null,
        includeInactive,
      });
      setApps(result.apps);
      setError(null);
      setStatus(`アプリ台帳: ${result.apps.length}件を表示しました。`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    }
  }, [keyword, departmentId, categoryId, lifecycleStatus, includeInactive, setStatus]);

  useEffect(() => {
    void load();
  }, [load]);

  const overdue = apps?.filter((a) => a.nextReviewOn && compareDate(a.nextReviewOn, today) < 0).length ?? 0;
  const highRisk = apps?.filter((a) => a.riskLevel === 'HIGH').length ?? 0;

  return (
    <div>
      <h1 className="view-title">アプリ台帳</h1>
      <p className="view-desc">現場で作られた市民開発アプリの一覧です。棚卸期限や高リスクのアプリを把握します。</p>

      <ErrorBanner message={error} />

      <Card>
        <div className="filter-bar">
          <div className="field">
            <label>キーワード</label>
            <input
              type="text"
              value={keyword}
              placeholder="アプリ名・コード・説明"
              onChange={(event) => setKeyword(event.target.value)}
              onKeyDown={(event) => event.key === 'Enter' && void load()}
              style={{ width: 200 }}
            />
          </div>
          <div className="field">
            <label>所管部署</label>
            <select value={departmentId} onChange={(event) => setDepartmentId(Number(event.target.value))}>
              <option value={0}>（すべて）</option>
              {masters.departments.map((department) => (
                <option key={department.departmentId} value={department.departmentId}>
                  {department.departmentName}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label>カテゴリ</label>
            <select value={categoryId} onChange={(event) => setCategoryId(Number(event.target.value))}>
              <option value={0}>（すべて）</option>
              {masters.categories.map((category) => (
                <option key={category.categoryId} value={category.categoryId}>
                  {category.categoryName}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label>稼働状態</label>
            <select value={lifecycleStatus} onChange={(event) => setLifecycleStatus(event.target.value)}>
              <option value="">（すべて）</option>
              {LIFECYCLE_CODES.map((code) => (
                <option key={code} value={code}>
                  {LIFECYCLE_NAMES[code]}
                </option>
              ))}
            </select>
          </div>
          <label className="checkbox">
            <input type="checkbox" checked={includeInactive} onChange={(event) => setIncludeInactive(event.target.checked)} />
            無効なアプリも表示
          </label>
          <button type="button" className="btn primary" onClick={() => void load()}>
            検索
          </button>
        </div>

        <div className="toolbar">
          <button type="button" className="btn primary" onClick={() => setEditAppId(0)} disabled={!canEdit}>
            新規登録
          </button>
          <button type="button" className="btn" onClick={() => selectedId && setEditAppId(selectedId)} disabled={!selectedId}>
            編集
          </button>
          <button
            type="button"
            className="btn"
            onClick={() => selectedId && setNewTaskAppId(selectedId)}
            disabled={!selectedId || !canEdit}
          >
            タスクを追加
          </button>
          <span className="spacer" />
          <span className="count-label">
            該当 {apps?.length ?? 0} 件　／　棚卸期限超過 {overdue} 件　／　高リスク {highRisk} 件
          </span>
          <button
            type="button"
            className="btn"
            onClick={() => {
              if (!apps) return;
              downloadCsv(`アプリ台帳_${today}.csv`, buildCsv(apps, APP_COLUMNS));
              setStatus('CSVを出力しました。');
            }}
            disabled={!apps || apps.length === 0}
          >
            CSV出力
          </button>
        </div>

        {!apps ? (
          <Loading />
        ) : (
          <div className="grid-wrap" style={{ maxHeight: 'calc(100vh - 330px)' }}>
            <table className="grid wide apps">
              <thead>
                <tr>
                  <th style={{ width: 84 }}>コード</th>
                  <th style={{ minWidth: 220 }}>アプリ名</th>
                  <th style={{ width: 120 }}>所管部署</th>
                  <th style={{ width: 180 }}>プラットフォーム</th>
                  <th style={{ width: 140 }}>目的別カテゴリ</th>
                  <th style={{ width: 78 }}>稼働状態</th>
                  <th style={{ width: 56 }} className="center">
                    リスク
                  </th>
                  <th style={{ width: 62 }} className="num">
                    利用者
                  </th>
                  <th style={{ width: 96 }}>業務オーナー</th>
                  <th style={{ width: 96 }}>開発担当</th>
                  <th style={{ width: 70 }} className="num">
                    タスク
                  </th>
                  <th style={{ width: 92 }}>次回棚卸</th>
                </tr>
              </thead>
              <tbody>
                {apps.length === 0 ? (
                  <tr>
                    <td colSpan={12} className="muted">
                      条件に一致するアプリがありません。
                    </td>
                  </tr>
                ) : null}
                {apps.map((app) => {
                  const reviewOverdue = app.nextReviewOn && compareDate(app.nextReviewOn, today) < 0;
                  return (
                    <tr
                      key={app.appId}
                      className={`clickable${app.appId === selectedId ? ' selected' : ''}`}
                      onClick={() => setSelectedId(app.appId)}
                      onDoubleClick={() => setEditAppId(app.appId)}
                      style={app.isActive ? undefined : { color: 'var(--sub-text)' }}
                    >
                      <td className="nowrap">{app.appCode}</td>
                      <td>{app.appName}</td>
                      <td className="nowrap">{app.departmentName}</td>
                      <td className="nowrap">{app.platformName}</td>
                      <td className="nowrap">{app.categoryName}</td>
                      <td className="nowrap">{LIFECYCLE_NAMES[app.lifecycleStatus]}</td>
                      <td className={`center${app.riskLevel === 'HIGH' ? ' danger-text bold' : ''}`}>
                        {RISK_NAMES[app.riskLevel]}
                      </td>
                      <td className="num">{app.userCount || ''}</td>
                      <td className="nowrap">{app.ownerName}</td>
                      <td className="nowrap">{app.developerName}</td>
                      <td className="num nowrap">
                        {app.doneTaskCount}/{app.taskCount}
                      </td>
                      <td className={`nowrap${reviewOverdue ? ' danger-text' : ''}`}>{formatDisplay(app.nextReviewOn, '')}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {editAppId !== null ? (
        <AppDialog
          appId={editAppId}
          onClose={() => setEditAppId(null)}
          onSaved={() => {
            setEditAppId(null);
            void load();
          }}
        />
      ) : null}

      {newTaskAppId !== null ? (
        <TaskDialog
          taskId={0}
          defaultAppId={newTaskAppId}
          onClose={() => setNewTaskAppId(null)}
          onSaved={() => void load()}
        />
      ) : null}
    </div>
  );
}

/** アプリの登録・編集ダイアログ。 */
function AppDialog({ appId, onClose, onSaved }: { appId: number; onClose: () => void; onSaved: () => void }) {
  const masters = useMasters();
  const { canEdit } = useApp();
  const [app, setApp] = useState<Partial<AppItem> | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (appId === 0) {
      appApi
        .newCode()
        .then(({ appCode }) =>
          setApp({
            appId: 0,
            appCode,
            appName: '',
            description: null,
            departmentId: null,
            ownerUserId: null,
            developerUserId: null,
            platformId: null,
            categoryId: null,
            lifecycleStatus: 'PLAN',
            riskLevel: 'LOW',
            userCount: 0,
            releasedOn: null,
            lastReviewOn: null,
            nextReviewOn: null,
            isActive: true,
          }),
        )
        .catch((error: unknown) => setMessage(error instanceof Error ? error.message : String(error)));
      return;
    }

    appApi
      .get(appId)
      .then((result) => setApp(result.app))
      .catch((error: unknown) => setMessage(error instanceof Error ? error.message : String(error)));
  }, [appId]);

  const update = <K extends keyof AppItem>(key: K, value: AppItem[K]) =>
    setApp((previous) => (previous ? { ...previous, [key]: value } : previous));

  const save = async () => {
    if (!app) return;
    setBusy(true);
    try {
      const result = app.appId === 0 ? await appApi.create(app) : await appApi.update(app);
      setMessage(result.message);
      onSaved();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      size="narrow"
      title={appId === 0 ? 'アプリの新規登録' : 'アプリの編集'}
      onClose={onClose}
      footer={
        <>
          <div className="message-line">{message}</div>
          <span className="spacer" />
          <button type="button" className="btn" onClick={onClose}>
            キャンセル
          </button>
          <button type="button" className="btn primary" onClick={() => void save()} disabled={!app || busy || !canEdit}>
            保存
          </button>
        </>
      }
    >
      {!app ? (
        <Loading />
      ) : (
        <div className="form-grid">
          <label className="form-label">アプリコード</label>
          <input type="text" value={app.appCode ?? ''} onChange={(event) => update('appCode', event.target.value)} />
          <label className="form-label">稼働状態</label>
          <select
            value={app.lifecycleStatus ?? 'PLAN'}
            onChange={(event) => update('lifecycleStatus', event.target.value as LifecycleStatus)}
          >
            {LIFECYCLE_CODES.map((code) => (
              <option key={code} value={code}>
                {LIFECYCLE_NAMES[code]}
              </option>
            ))}
          </select>

          <label className="form-label">アプリ名</label>
          <input className="full" type="text" value={app.appName ?? ''} onChange={(event) => update('appName', event.target.value)} />

          <label className="form-label">所管部署</label>
          <select value={app.departmentId ?? 0} onChange={(event) => update('departmentId', Number(event.target.value) || null)}>
            <option value={0}>（未設定）</option>
            {masters.departments.map((department) => (
              <option key={department.departmentId} value={department.departmentId}>
                {department.departmentName}
              </option>
            ))}
          </select>
          <label className="form-label">プラットフォーム</label>
          <select value={app.platformId ?? 0} onChange={(event) => update('platformId', Number(event.target.value) || null)}>
            <option value={0}>（未設定）</option>
            {masters.platforms.map((platform) => (
              <option key={platform.platformId} value={platform.platformId}>
                {platform.platformName}
              </option>
            ))}
          </select>

          <label className="form-label">目的別カテゴリ</label>
          <select value={app.categoryId ?? 0} onChange={(event) => update('categoryId', Number(event.target.value) || null)}>
            <option value={0}>（未設定）</option>
            {masters.categories.map((category) => (
              <option key={category.categoryId} value={category.categoryId}>
                {category.categoryName}
              </option>
            ))}
          </select>
          <label className="form-label">リスク区分</label>
          <select value={app.riskLevel ?? 'LOW'} onChange={(event) => update('riskLevel', event.target.value as RiskLevel)}>
            {RISK_CODES.map((code) => (
              <option key={code} value={code}>
                {RISK_NAMES[code]}
              </option>
            ))}
          </select>

          <label className="form-label">業務オーナー</label>
          <select value={app.ownerUserId ?? 0} onChange={(event) => update('ownerUserId', Number(event.target.value) || null)}>
            <option value={0}>（未設定）</option>
            {masters.users.map((member) => (
              <option key={member.userId} value={member.userId}>
                {member.userName}
              </option>
            ))}
          </select>
          <label className="form-label">開発担当</label>
          <select
            value={app.developerUserId ?? 0}
            onChange={(event) => update('developerUserId', Number(event.target.value) || null)}
          >
            <option value={0}>（未設定）</option>
            {masters.users.map((member) => (
              <option key={member.userId} value={member.userId}>
                {member.userName}
              </option>
            ))}
          </select>

          <label className="form-label">利用者数</label>
          <input
            type="number"
            min={0}
            value={app.userCount ?? 0}
            onChange={(event) => update('userCount', Number(event.target.value))}
          />
          <label className="form-label">リリース日</label>
          <input
            type="date"
            value={app.releasedOn ?? ''}
            onChange={(event) => update('releasedOn', event.target.value || null)}
          />

          <label className="form-label">前回棚卸日</label>
          <input
            type="date"
            value={app.lastReviewOn ?? ''}
            onChange={(event) => update('lastReviewOn', event.target.value || null)}
          />
          <label className="form-label">次回棚卸日</label>
          <input
            type="date"
            value={app.nextReviewOn ?? ''}
            onChange={(event) => update('nextReviewOn', event.target.value || null)}
          />

          <label className="form-label">概要</label>
          <textarea
            className="full"
            rows={4}
            value={app.description ?? ''}
            onChange={(event) => update('description', event.target.value || null)}
          />

          <label className="form-label">状態</label>
          <label className="checkbox full">
            <input
              type="checkbox"
              checked={app.isActive ?? true}
              onChange={(event) => update('isActive', event.target.checked)}
            />
            有効（台帳に表示する）
          </label>
        </div>
      )}
    </Modal>
  );
}
