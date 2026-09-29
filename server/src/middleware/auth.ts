import type { NextFunction, Request, Response } from 'express';
import type { UserAccount } from '../../../shared/types.js';
import { canManageMaster } from '../../../shared/types.js';
import { config } from '../config.js';
import * as masters from '../repositories/masterRepository.js';
import { verifySessionToken } from '../services/authService.js';

declare module 'express-serve-static-core' {
  interface Request {
    /** ログイン中の利用者（requireAuth 通過後は必ず設定される）。 */
    currentUser?: UserAccount;
  }
}

export const SESSION_COOKIE = 'citizendev.sid';

export function setSessionCookie(res: Response, token: string): void {
  res.cookie(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: false, // ローカル実行（http）のため
    maxAge: config.sessionMaxAgeSeconds * 1000,
    path: '/',
  });
}

export function clearSessionCookie(res: Response): void {
  res.clearCookie(SESSION_COOKIE, { path: '/' });
}

/** Cookie のセッションから利用者を読み込む（未ログインでも通す）。 */
export async function loadUser(req: Request, _res: Response, next: NextFunction): Promise<void> {
  const userId = verifySessionToken(req.cookies?.[SESSION_COOKIE]);
  if (userId) {
    const user = await masters.getUser(userId);
    if (user?.isActive) {
      req.currentUser = user;
    }
  }
  next();
}

/** ログイン必須。 */
export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  if (!req.currentUser) {
    res.status(401).json({ message: 'ログインが必要です。' });
    return;
  }
  next();
}

/** マスタ保守権限が必要。 */
export function requireMasterRole(req: Request, res: Response, next: NextFunction): void {
  if (!canManageMaster(req.currentUser)) {
    res.status(403).json({ message: 'この操作を行う権限がありません（管理者・推進事務局のみ）。' });
    return;
  }
  next();
}

export function currentUser(req: Request): UserAccount {
  if (!req.currentUser) {
    throw new Error('ログインしていません。');
  }
  return req.currentUser;
}
