import { useEffect, useState, type FormEvent } from 'react';
import { roleName, type RoleCode } from '@shared/types.js';
import { useApp } from '../AppContext';
import { authApi } from '../api/client';

export function LoginPage() {
  const { login, organizationName } = useApp();
  const [users, setUsers] = useState<{ loginId: string; userName: string; roleCode: string }[]>([]);
  const [loginId, setLoginId] = useState('');
  const [password, setPassword] = useState('Passw0rd!');
  const [message, setMessage] = useState('※ 検証用データの初期パスワードは Passw0rd! です。');
  const [isError, setIsError] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    authApi
      .users()
      .then((result) => {
        setUsers(result.users);
        setLoginId((previous) => previous || (result.users[0]?.loginId ?? ''));
      })
      .catch((error: unknown) => {
        setIsError(true);
        setMessage(error instanceof Error ? error.message : String(error));
      });
  }, []);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    try {
      await login(loginId, password);
    } catch (error) {
      setIsError(true);
      setMessage(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="login-page">
      <form className="login-card" onSubmit={submit}>
        <div className="login-header">
          <h1>市民開発アプリ管理システム</h1>
          <p>Citizen Development Application Management System　－　{organizationName}</p>
        </div>
        <div className="login-body">
          <div className="field">
            <label htmlFor="loginId">ログインID</label>
            <select id="loginId" value={loginId} onChange={(event) => setLoginId(event.target.value)}>
              {users.length === 0 ? <option value="">（利用者を取得できませんでした）</option> : null}
              {users.map((user) => (
                <option key={user.loginId} value={user.loginId}>
                  {user.loginId}　（{user.userName} / {roleName(user.roleCode as RoleCode)}）
                </option>
              ))}
            </select>
          </div>

          <div className="field">
            <label htmlFor="password">パスワード</label>
            <input
              id="password"
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              autoComplete="current-password"
            />
          </div>

          <div className={isError ? 'message-line error' : 'login-hint'}>{message}</div>

          <button type="submit" className="btn primary" style={{ height: 36 }} disabled={busy || !loginId}>
            {busy ? 'ログイン中…' : 'ログイン'}
          </button>
        </div>
      </form>
    </div>
  );
}
