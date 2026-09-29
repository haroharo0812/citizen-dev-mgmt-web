import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import cookieParser from 'cookie-parser';
import express, { type Express, type NextFunction, type Request, type Response } from 'express';
import { config, projectRoot } from './config.js';
import { loadUser } from './middleware/auth.js';
import { api } from './routes/index.js';

/** Express アプリを組み立てる（テストからも利用する）。 */
export function createApp(): Express {
  const app = express();

  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());

  // 開発時は Vite(5173) から呼ばれるため、Cookie を伴うリクエストを許可する
  app.use((req, res, next) => {
    const origin = req.headers.origin;
    if (origin && (origin === config.clientOrigin || /^http:\/\/localhost:\d+$/.test(origin))) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
      res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
    }
    if (req.method === 'OPTIONS') {
      res.sendStatus(204);
      return;
    }
    next();
  });

  app.use('/api', loadUser, api);

  // 本番モード（npm start）ではビルド済みのReactをこのサーバから配信する
  const clientDist = resolve(projectRoot, 'client', 'dist');
  if (existsSync(clientDist)) {
    app.use(express.static(clientDist));
    app.get(/^\/(?!api\/).*/, (_req, res) => {
      res.sendFile(resolve(clientDist, 'index.html'));
    });
  }

  app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const message = error instanceof Error ? error.message : String(error);
    console.error('[api error]', message);
    res.status(500).json({ message: `サーバでエラーが発生しました: ${message}` });
  });

  return app;
}

export function hasClientBuild(): boolean {
  return existsSync(resolve(projectRoot, 'client', 'dist'));
}
