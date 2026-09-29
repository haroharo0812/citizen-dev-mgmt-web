import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));

/** server/ 直下 */
export const serverRoot = resolve(here, '..');

/** リポジトリのルート */
export const projectRoot = resolve(serverRoot, '..');

const envPath = resolve(serverRoot, '.env');
if (existsSync(envPath)) {
  // Node 20.6 以降の組み込み機能。dotenv パッケージは使わない。
  process.loadEnvFile(envPath);
}

function required(name: string, fallback?: string): string {
  const value = process.env[name] ?? fallback;
  if (value === undefined || value === '') {
    throw new Error(
      `環境変数 ${name} が設定されていません。build\\setup-sql-login.ps1 を実行して server/.env を作成してください。`,
    );
  }
  return value;
}

export const config = {
  port: Number(process.env.PORT ?? 5180),
  clientOrigin: process.env.CLIENT_ORIGIN ?? 'http://localhost:5173',
  sessionSecret: required('SESSION_SECRET', 'citizen-dev-mgmt-development-secret'),
  /** ログイン状態を保持する時間（秒）。 */
  sessionMaxAgeSeconds: Number(process.env.SESSION_MAX_AGE ?? 60 * 60 * 12),
  db: {
    server: process.env.DB_SERVER ?? 'localhost',
    instanceName: process.env.DB_INSTANCE ?? 'SQLEXPRESS',
    database: process.env.DB_NAME ?? 'CitizenDevMgmtDb',
    user: required('DB_USER', 'citizendev_web'),
    password: required('DB_PASSWORD'),
  },
  /** 画面に表示する組織名。 */
  organizationName: process.env.ORGANIZATION_NAME ?? '市民開発推進事務局',
  /** チャットの自動更新間隔（秒）。0以下で自動更新しない。 */
  chatRefreshSeconds: Number(process.env.CHAT_REFRESH_SECONDS ?? 30),
};

export function describeDbTarget(): string {
  return `${config.db.server}\\${config.db.instanceName} / ${config.db.database}`;
}
