import { NavLink, Navigate, Route, Routes } from 'react-router-dom';
import { roleName } from '@shared/types.js';
import { useApp } from './AppContext';
import { AppLedgerPage } from './pages/AppLedgerPage';
import { DashboardPage } from './pages/DashboardPage';
import { GanttPage } from './pages/GanttPage';
import { LoginPage } from './pages/LoginPage';
import { MasterPage } from './pages/MasterPage';
import { MonthlyPage } from './pages/MonthlyPage';
import { TaskListPage } from './pages/TaskListPage';
import { Loading } from './components/ui';

const NAV_ITEMS = [
  { to: '/dashboard', title: 'ダッシュボード', desc: '全体の状況をひと目で確認' },
  { to: '/tasks', title: 'タスク一覧・詳細', desc: '目的別カテゴリで絞り込み' },
  { to: '/gantt', title: 'ガントチャート', desc: '日程と進捗を時系列で確認' },
  { to: '/monthly', title: '月別開発状況', desc: '月ごとの起票・完了・工数' },
  { to: '/apps', title: 'アプリ台帳', desc: '市民開発アプリの管理' },
  { to: '/masters', title: 'マスタ管理', desc: 'カテゴリ・利用者の保守' },
];

export function App() {
  const { user, ready, organizationName, statusMessage, statusIsError, logout } = useApp();

  if (!ready) {
    return <Loading text="起動中…" />;
  }

  if (!user) {
    return <LoginPage />;
  }

  return (
    <div className="app-shell">
      <header className="app-header">
        <h1>市民開発アプリ管理システム</h1>
        <div className="header-right">
          <span>
            {user.userName}（{roleName(user.roleCode)} / {user.departmentName}）
          </span>
          <button type="button" className="btn small" onClick={() => void logout()}>
            ログアウト
          </button>
        </div>
      </header>

      <nav className="app-nav">
        {NAV_ITEMS.map((item) => (
          <NavLink key={item.to} to={item.to} className={({ isActive }) => `nav-item${isActive ? ' active' : ''}`}>
            <span className="nav-title">{item.title}</span>
            <span className="nav-desc">{item.desc}</span>
          </NavLink>
        ))}
        <div className="nav-footer">
          {organizationName}
          <br />
          Web版（React + Express）
        </div>
      </nav>

      <main className="app-content">
        <Routes>
          <Route path="/" element={<Navigate to="/dashboard" replace />} />
          <Route path="/dashboard" element={<DashboardPage />} />
          <Route path="/tasks" element={<TaskListPage />} />
          <Route path="/gantt" element={<GanttPage />} />
          <Route path="/monthly" element={<MonthlyPage />} />
          <Route path="/apps" element={<AppLedgerPage />} />
          <Route path="/masters" element={<MasterPage />} />
          <Route path="*" element={<Navigate to="/dashboard" replace />} />
        </Routes>
      </main>

      <footer className="app-status">
        <span className={statusIsError ? 'error' : undefined}>{statusMessage}</span>
        <span>
          ログイン: {user.userName}　／　DB: SQL Server（WinForms版と同一データベース）
        </span>
      </footer>
    </div>
  );
}
