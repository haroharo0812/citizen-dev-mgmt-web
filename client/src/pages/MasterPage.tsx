import { useCallback, useEffect, useState } from 'react';
import {
  ROLE_NAMES,
  STATUS_KIND_NAMES,
  type Category,
  type MasterBundle,
  type RoleCode,
  type UserAccount,
} from '@shared/types.js';
import { useApp } from '../AppContext';
import { masterApi } from '../api/client';
import { Card, ErrorBanner, Loading, Modal } from '../components/ui';

type TabKey = 'categories' | 'users' | 'statuses' | 'platforms';

/** マスタ管理（目的別カテゴリ・利用者・状態・プラットフォーム）。 */
export function MasterPage() {
  const { setStatus, canManageMaster, reloadMasters } = useApp();
  const [tab, setTab] = useState<TabKey>('categories');
  const [data, setData] = useState<MasterBundle | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editCategory, setEditCategory] = useState<Category | null>(null);
  const [editUser, setEditUser] = useState<UserAccount | null>(null);

  const load = useCallback(async () => {
    try {
      const result = await masterApi.all();
      setData(result);
      setError(null);
      setStatus('マスタ管理を表示しました。');
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    }
  }, [setStatus]);

  useEffect(() => {
    void load();
  }, [load]);

  const afterSave = async () => {
    setEditCategory(null);
    setEditUser(null);
    await load();
    await reloadMasters();
  };

  return (
    <div>
      <h1 className="view-title">マスタ管理</h1>
      <p className="view-desc">タスクの目的別カテゴリや利用者を保守します。状態・プラットフォームは参照のみです。</p>

      <ErrorBanner message={error} />

      <Card>
        <div className="tabs">
          {(
            [
              ['categories', '目的別カテゴリ'],
              ['users', '利用者'],
              ['statuses', '状態'],
              ['platforms', 'プラットフォーム'],
            ] as [TabKey, string][]
          ).map(([key, label]) => (
            <button key={key} type="button" className={`tab${tab === key ? ' active' : ''}`} onClick={() => setTab(key)}>
              {label}
            </button>
          ))}
        </div>

        {!data ? (
          <Loading />
        ) : (
          <>
            {tab === 'categories' ? (
              <>
                <div className="toolbar">
                  <button
                    type="button"
                    className="btn primary"
                    disabled={!canManageMaster}
                    onClick={() =>
                      setEditCategory({
                        categoryId: 0,
                        categoryCode: '',
                        categoryName: '',
                        purposeNote: '',
                        colorHex: '#4A7EBB',
                        displayOrder: (data.categories.length + 1) * 10,
                        isActive: true,
                      })
                    }
                  >
                    新規登録
                  </button>
                </div>
                <div className="grid-wrap">
                  <table className="grid">
                    <thead>
                      <tr>
                        <th style={{ width: 40 }}>色</th>
                        <th style={{ width: 120 }}>コード</th>
                        <th style={{ width: 180 }}>カテゴリ名</th>
                        <th>目的の説明</th>
                        <th style={{ width: 76 }} className="num">
                          使用件数
                        </th>
                        <th style={{ width: 60 }} className="num">
                          表示順
                        </th>
                        <th style={{ width: 50 }} className="center">
                          有効
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.categories.map((category) => (
                        <tr
                          key={category.categoryId}
                          className="clickable"
                          onDoubleClick={() => canManageMaster && setEditCategory(category)}
                        >
                          <td>
                            <span
                              style={{
                                display: 'inline-block',
                                width: 26,
                                height: 14,
                                borderRadius: 2,
                                background: category.colorHex,
                              }}
                            />
                          </td>
                          <td className="nowrap">{category.categoryCode}</td>
                          <td className="nowrap">{category.categoryName}</td>
                          <td>{category.purposeNote}</td>
                          <td className="num">{category.usageCount ?? 0}件</td>
                          <td className="num">{category.displayOrder}</td>
                          <td className="center">{category.isActive ? '○' : ''}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            ) : null}

            {tab === 'users' ? (
              <>
                <div className="toolbar">
                  <button
                    type="button"
                    className="btn primary"
                    disabled={!canManageMaster}
                    onClick={() =>
                      setEditUser({
                        userId: 0,
                        loginId: '',
                        userName: '',
                        departmentId: null,
                        departmentName: '',
                        email: '',
                        roleCode: 'DEV',
                        isActive: true,
                      })
                    }
                  >
                    新規登録
                  </button>
                </div>
                <div className="grid-wrap">
                  <table className="grid">
                    <thead>
                      <tr>
                        <th style={{ width: 120 }}>ログインID</th>
                        <th style={{ width: 140 }}>氏名</th>
                        <th style={{ width: 160 }}>所属部署</th>
                        <th style={{ width: 130 }}>役割</th>
                        <th>メール</th>
                        <th style={{ width: 50 }} className="center">
                          有効
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.users.map((member) => (
                        <tr key={member.userId} className="clickable" onDoubleClick={() => canManageMaster && setEditUser(member)}>
                          <td className="nowrap">{member.loginId}</td>
                          <td className="nowrap">{member.userName}</td>
                          <td className="nowrap">{member.departmentName}</td>
                          <td className="nowrap">{ROLE_NAMES[member.roleCode]}</td>
                          <td>{member.email}</td>
                          <td className="center">{member.isActive ? '○' : ''}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            ) : null}

            {tab === 'statuses' ? (
              <div className="grid-wrap">
                <table className="grid">
                  <thead>
                    <tr>
                      <th style={{ width: 110 }}>コード</th>
                      <th style={{ width: 160 }}>状態名</th>
                      <th style={{ width: 110 }}>区分</th>
                      <th style={{ width: 70 }} className="num">
                        表示順
                      </th>
                      <th style={{ width: 60 }}>色</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.statuses.map((status) => (
                      <tr key={status.statusId}>
                        <td className="nowrap">{status.statusCode}</td>
                        <td className="nowrap">{status.statusName}</td>
                        <td className="nowrap">{STATUS_KIND_NAMES[status.statusKind]}</td>
                        <td className="num">{status.displayOrder}</td>
                        <td>
                          <span
                            style={{ display: 'inline-block', width: 26, height: 14, borderRadius: 2, background: status.colorHex }}
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}

            {tab === 'platforms' ? (
              <div className="grid-wrap">
                <table className="grid">
                  <thead>
                    <tr>
                      <th style={{ width: 120 }}>コード</th>
                      <th style={{ width: 260 }}>名称</th>
                      <th style={{ width: 140 }}>提供元</th>
                      <th style={{ width: 70 }} className="num">
                        表示順
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.platforms.map((platform) => (
                      <tr key={platform.platformId}>
                        <td className="nowrap">{platform.platformCode}</td>
                        <td className="nowrap">{platform.platformName}</td>
                        <td className="nowrap">{platform.vendorName}</td>
                        <td className="num">{platform.displayOrder}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}
          </>
        )}

        <div className="muted" style={{ marginTop: 8, fontSize: 11 }}>
          {canManageMaster
            ? 'マスタの登録・編集が可能な役割でログインしています（行をダブルクリックで編集）。'
            : '現在の役割ではマスタの編集はできません（参照のみ）。'}
        </div>
      </Card>

      {editCategory ? (
        <CategoryDialog category={editCategory} onClose={() => setEditCategory(null)} onSaved={afterSave} />
      ) : null}
      {editUser ? <UserDialog user={editUser} onClose={() => setEditUser(null)} onSaved={afterSave} /> : null}
    </div>
  );
}

function CategoryDialog({
  category,
  onClose,
  onSaved,
}: {
  category: Category;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [value, setValue] = useState<Category>(category);
  const [message, setMessage] = useState<string | null>(null);

  const save = async () => {
    try {
      const result = await masterApi.saveCategory(value);
      setMessage(result.message);
      onSaved();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : String(error));
    }
  };

  return (
    <Modal
      size="narrow"
      title={category.categoryId === 0 ? '目的別カテゴリの新規登録' : '目的別カテゴリの編集'}
      onClose={onClose}
      footer={
        <>
          <div className="message-line error">{message}</div>
          <span className="spacer" />
          <button type="button" className="btn" onClick={onClose}>
            キャンセル
          </button>
          <button type="button" className="btn primary" onClick={() => void save()}>
            保存
          </button>
        </>
      }
    >
      <div className="form-grid">
        <label className="form-label">カテゴリコード</label>
        <input
          className="full"
          type="text"
          value={value.categoryCode}
          onChange={(event) => setValue({ ...value, categoryCode: event.target.value })}
        />
        <label className="form-label">カテゴリ名</label>
        <input
          className="full"
          type="text"
          value={value.categoryName}
          onChange={(event) => setValue({ ...value, categoryName: event.target.value })}
        />
        <label className="form-label">目的の説明</label>
        <textarea
          className="full"
          rows={3}
          value={value.purposeNote ?? ''}
          onChange={(event) => setValue({ ...value, purposeNote: event.target.value })}
        />
        <label className="form-label">表示色</label>
        <div className="full" style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <input
            type="color"
            value={value.colorHex}
            onChange={(event) => setValue({ ...value, colorHex: event.target.value.toUpperCase() })}
            style={{ width: 52, height: 30, padding: 2 }}
          />
          <input
            type="text"
            value={value.colorHex}
            onChange={(event) => setValue({ ...value, colorHex: event.target.value })}
            style={{ width: 110 }}
          />
        </div>
        <label className="form-label">表示順</label>
        <input
          type="number"
          value={value.displayOrder}
          onChange={(event) => setValue({ ...value, displayOrder: Number(event.target.value) })}
        />
        <label className="form-label">状態</label>
        <label className="checkbox">
          <input
            type="checkbox"
            checked={value.isActive}
            onChange={(event) => setValue({ ...value, isActive: event.target.checked })}
          />
          有効
        </label>
      </div>
    </Modal>
  );
}

function UserDialog({ user, onClose, onSaved }: { user: UserAccount; onClose: () => void; onSaved: () => void }) {
  const { masters } = useApp();
  const [value, setValue] = useState<UserAccount>(user);
  const [message, setMessage] = useState<string | null>(null);

  const save = async () => {
    try {
      const result = await masterApi.saveUser(value);
      setMessage(result.message);
      onSaved();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : String(error));
    }
  };

  return (
    <Modal
      size="narrow"
      title={user.userId === 0 ? '利用者の新規登録' : '利用者の編集'}
      onClose={onClose}
      footer={
        <>
          <div className="message-line error">{message}</div>
          <span className="spacer" />
          <button type="button" className="btn" onClick={onClose}>
            キャンセル
          </button>
          <button type="button" className="btn primary" onClick={() => void save()}>
            保存
          </button>
        </>
      }
    >
      <div className="form-grid">
        <label className="form-label">ログインID</label>
        <input
          className="full"
          type="text"
          value={value.loginId}
          disabled={user.userId !== 0}
          onChange={(event) => setValue({ ...value, loginId: event.target.value })}
        />
        <label className="form-label">氏名</label>
        <input
          className="full"
          type="text"
          value={value.userName}
          onChange={(event) => setValue({ ...value, userName: event.target.value })}
        />
        <label className="form-label">所属部署</label>
        <select
          className="full"
          value={value.departmentId ?? 0}
          onChange={(event) => setValue({ ...value, departmentId: Number(event.target.value) || null })}
        >
          <option value={0}>（未設定）</option>
          {(masters?.departments ?? []).map((department) => (
            <option key={department.departmentId} value={department.departmentId}>
              {department.departmentName}
            </option>
          ))}
        </select>
        <label className="form-label">役割</label>
        <select
          className="full"
          value={value.roleCode}
          onChange={(event) => setValue({ ...value, roleCode: event.target.value as RoleCode })}
        >
          {(Object.keys(ROLE_NAMES) as RoleCode[]).map((code) => (
            <option key={code} value={code}>
              {ROLE_NAMES[code]}
            </option>
          ))}
        </select>
        <label className="form-label">メール</label>
        <input
          className="full"
          type="email"
          value={value.email ?? ''}
          onChange={(event) => setValue({ ...value, email: event.target.value })}
        />
        <label className="form-label">状態</label>
        <label className="checkbox">
          <input
            type="checkbox"
            checked={value.isActive}
            onChange={(event) => setValue({ ...value, isActive: event.target.checked })}
          />
          有効
        </label>
        <div className="row-full muted" style={{ fontSize: 11 }}>
          ※ 新規登録時の初期パスワードは Passw0rd! です。既存利用者のパスワードはこの画面では変更できません。
        </div>
      </div>
    </Modal>
  );
}
