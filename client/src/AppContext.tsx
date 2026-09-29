import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { MasterBundle, UserAccount } from '@shared/types.js';
import { canEdit, canManageMaster } from '@shared/types.js';
import { ApiError, authApi, masterApi, reportApi } from './api/client';

interface AppContextValue {
  user: UserAccount | null;
  masters: MasterBundle | null;
  organizationName: string;
  chatRefreshSeconds: number;
  /** 起動時の認証確認が終わったか。 */
  ready: boolean;
  statusMessage: string;
  statusIsError: boolean;
  setStatus: (message: string, isError?: boolean) => void;
  login: (loginId: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  reloadMasters: () => Promise<void>;
  canEdit: boolean;
  canManageMaster: boolean;
}

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<UserAccount | null>(null);
  const [masters, setMasters] = useState<MasterBundle | null>(null);
  const [ready, setReady] = useState(false);
  const [statusMessage, setStatusMessage] = useState('準備完了');
  const [statusIsError, setStatusIsError] = useState(false);
  const [organizationName, setOrganizationName] = useState('市民開発推進事務局');
  const [chatRefreshSeconds, setChatRefreshSeconds] = useState(30);

  const setStatus = useCallback((message: string, isError = false) => {
    setStatusMessage(message);
    setStatusIsError(isError);
  }, []);

  const reloadMasters = useCallback(async () => {
    const bundle = await masterApi.bundle();
    setMasters(bundle);
  }, []);

  useEffect(() => {
    let cancelled = false;

    (async () => {
      try {
        const health = await reportApi.health();
        if (!cancelled) {
          setOrganizationName(health.organizationName);
          setChatRefreshSeconds(health.chatRefreshSeconds);
        }
      } catch {
        // 稼働確認の失敗は致命的ではない
      }

      try {
        const me = await authApi.me();
        if (cancelled) return;
        setUser(me.user);
        await reloadMasters();
      } catch (error) {
        if (!(error instanceof ApiError) || error.status !== 401) {
          setStatus(error instanceof Error ? error.message : String(error), true);
        }
      } finally {
        if (!cancelled) setReady(true);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [reloadMasters, setStatus]);

  const login = useCallback(
    async (loginId: string, password: string) => {
      const result = await authApi.login(loginId, password);
      setUser(result.user);
      await reloadMasters();
      setStatus(result.message);
    },
    [reloadMasters, setStatus],
  );

  const logout = useCallback(async () => {
    await authApi.logout();
    setUser(null);
    setMasters(null);
    setStatus('ログアウトしました。');
  }, [setStatus]);

  const value = useMemo<AppContextValue>(
    () => ({
      user,
      masters,
      organizationName,
      chatRefreshSeconds,
      ready,
      statusMessage,
      statusIsError,
      setStatus,
      login,
      logout,
      reloadMasters,
      canEdit: canEdit(user),
      canManageMaster: canManageMaster(user),
    }),
    [user, masters, organizationName, chatRefreshSeconds, ready, statusMessage, statusIsError, setStatus, login, logout, reloadMasters],
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp(): AppContextValue {
  const context = useContext(AppContext);
  if (!context) {
    throw new Error('AppProvider の中で使用してください。');
  }
  return context;
}

/** マスタが読み込まれている前提で使うヘルパー。 */
export function useMasters(): MasterBundle {
  const { masters } = useApp();
  return (
    masters ?? { categories: [], statuses: [], users: [], departments: [], platforms: [] }
  );
}
