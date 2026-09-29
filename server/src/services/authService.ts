import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import type { UserAccount } from '../../../shared/types.js';
import { config } from '../config.js';
import * as masters from '../repositories/masterRepository.js';

/**
 * ログイン認証。
 * パスワードは SHA-256(ソルト + パスワード) の16進文字列で保持する。
 * SQL Server の HASHBYTES('SHA2_256', nvarchar) と一致させるため UTF-16LE でハッシュ化する
 * （WinForms 版・DBの初期データと同じ方式）。
 */
export function computeHash(salt: string, password: string): string {
  return createHash('sha256').update(Buffer.from(salt + password, 'utf16le')).digest('hex').toUpperCase();
}

export function createSalt(loginId: string): string {
  return `S_${loginId}`;
}

export interface AuthResult {
  success: boolean;
  user: UserAccount | null;
  message: string;
}

export async function authenticate(loginId: string, password: string): Promise<AuthResult> {
  if (!loginId || !loginId.trim()) {
    return { success: false, user: null, message: 'ログインIDを入力してください。' };
  }

  const trimmed = loginId.trim();
  const info = await masters.getPasswordInfo(trimmed);
  if (!info || !info.hash || !info.salt) {
    return { success: false, user: null, message: 'ログインIDまたはパスワードが正しくありません。' };
  }

  if (!info.isActive) {
    return { success: false, user: null, message: 'このアカウントは無効化されています。管理者に連絡してください。' };
  }

  const computed = computeHash(info.salt, password ?? '');
  const expected = Buffer.from(info.hash, 'ascii');
  const actual = Buffer.from(computed, 'ascii');
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) {
    return { success: false, user: null, message: 'ログインIDまたはパスワードが正しくありません。' };
  }

  const user = await masters.getUserByLogin(trimmed);
  return user
    ? { success: true, user, message: `${user.userName} としてログインしました。` }
    : { success: false, user: null, message: '利用者情報を取得できませんでした。' };
}

export async function changePassword(
  user: UserAccount,
  currentPassword: string,
  newPassword: string,
): Promise<AuthResult> {
  const verify = await authenticate(user.loginId, currentPassword);
  if (!verify.success) {
    return { success: false, user: null, message: '現在のパスワードが正しくありません。' };
  }

  if (!newPassword || newPassword.length < 8) {
    return { success: false, user: null, message: '新しいパスワードは8文字以上で入力してください。' };
  }

  const salt = createSalt(user.loginId);
  await masters.updatePassword(user.userId, computeHash(salt, newPassword), salt);
  return { success: true, user, message: 'パスワードを変更しました。' };
}

/* ---------------------------------------------------------------- セッション（署名付きCookie） */

/** userId と有効期限を署名して1つの文字列にする。 */
export function createSessionToken(userId: number): string {
  const expiresAt = Date.now() + config.sessionMaxAgeSeconds * 1000;
  const payload = `${userId}.${expiresAt}`;
  return `${payload}.${sign(payload)}`;
}

/** セッションCookieを検証し、利用者IDを返す（不正・期限切れは null）。 */
export function verifySessionToken(token: string | undefined): number | null {
  if (!token) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;

  const [userIdText, expiresText, signature] = parts;
  const payload = `${userIdText}.${expiresText}`;
  const expected = sign(payload);
  const a = Buffer.from(signature, 'ascii');
  const b = Buffer.from(expected, 'ascii');
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;

  const expiresAt = Number(expiresText);
  if (!Number.isFinite(expiresAt) || expiresAt < Date.now()) return null;

  const userId = Number(userIdText);
  return Number.isInteger(userId) && userId > 0 ? userId : null;
}

function sign(payload: string): string {
  return createHmac('sha256', config.sessionSecret).update(payload).digest('base64url');
}
