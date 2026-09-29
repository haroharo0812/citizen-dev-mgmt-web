import sql from 'mssql';
import { config, describeDbTarget } from '../config.js';

/**
 * SQL Server への接続プール。
 * SQL は各リポジトリに書き、値は必ず名前付きパラメータで渡す（SQLインジェクション対策）。
 */
let poolPromise: Promise<sql.ConnectionPool> | null = null;

export function getPool(): Promise<sql.ConnectionPool> {
  if (!poolPromise) {
    poolPromise = new sql.ConnectionPool({
      server: config.db.server,
      database: config.db.database,
      user: config.db.user,
      password: config.db.password,
      options: {
        instanceName: config.db.instanceName,
        encrypt: false,
        trustServerCertificate: true,
        enableArithAbort: true,
        // date 型は SQL 側で char(10) へ変換して返すため、ドライバの日付変換には依存しない
      },
      pool: { max: 10, min: 0, idleTimeoutMillis: 30_000 },
      requestTimeout: 30_000,
      connectionTimeout: 15_000,
    })
      .connect()
      .catch((error: unknown) => {
        poolPromise = null;
        throw error;
      });
  }

  return poolPromise;
}

export type QueryParams = Record<string, unknown>;

function applyParameters(request: sql.Request, params: QueryParams): void {
  for (const [name, value] of Object.entries(params)) {
    if (value === undefined) {
      request.input(name, sql.NVarChar, null);
    } else if (value === null) {
      request.input(name, sql.NVarChar, null);
    } else if (typeof value === 'number') {
      request.input(name, Number.isInteger(value) ? sql.Int : sql.Decimal(18, 2), value);
    } else if (typeof value === 'boolean') {
      request.input(name, sql.Bit, value);
    } else if (value instanceof Date) {
      request.input(name, sql.DateTime2, value);
    } else {
      request.input(name, sql.NVarChar, String(value));
    }
  }
}

/** SELECT を実行して行の配列を返す。 */
export async function query<T = Record<string, unknown>>(text: string, params: QueryParams = {}): Promise<T[]> {
  const pool = await getPool();
  const request = pool.request();
  applyParameters(request, params);
  const result = await request.query<T>(text);
  return result.recordset ?? [];
}

/** 1行だけ返す（無ければ null）。 */
export async function queryOne<T = Record<string, unknown>>(text: string, params: QueryParams = {}): Promise<T | null> {
  const rows = await query<T>(text, params);
  return rows.length > 0 ? rows[0] : null;
}

/** 1つの値だけ返す。 */
export async function queryScalar<T>(text: string, params: QueryParams = {}): Promise<T | null> {
  const rows = await query<Record<string, T>>(text, params);
  if (rows.length === 0) return null;
  const first = Object.values(rows[0])[0];
  return (first ?? null) as T | null;
}

/** INSERT / UPDATE / DELETE を実行し、影響行数を返す。 */
export async function execute(text: string, params: QueryParams = {}): Promise<number> {
  const pool = await getPool();
  const request = pool.request();
  applyParameters(request, params);
  const result = await request.query(text);
  return result.rowsAffected.reduce((sum, n) => sum + n, 0);
}

/** 接続確認。 */
export async function testConnection(): Promise<{ ok: boolean; message: string }> {
  try {
    await query('SELECT 1 AS ok');
    return { ok: true, message: `接続成功: ${describeDbTarget()}` };
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : String(error) };
  }
}

export async function closePool(): Promise<void> {
  if (!poolPromise) return;
  const pool = await poolPromise.catch(() => null);
  poolPromise = null;
  await pool?.close();
}

/* ---------------------------------------------------------------- 行の読み取り補助 */

export function num(value: unknown, fallback = 0): number {
  if (value === null || value === undefined) return fallback;
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

export function numOrNull(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

export function str(value: unknown, fallback = ''): string {
  return value === null || value === undefined ? fallback : String(value);
}

export function strOrNull(value: unknown): string | null {
  return value === null || value === undefined ? null : String(value);
}

export function bool(value: unknown): boolean {
  return value === true || value === 1 || value === '1';
}
