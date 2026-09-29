import { createApp, hasClientBuild } from './app.js';
import { config, describeDbTarget } from './config.js';
import { closePool, testConnection } from './db/pool.js';

async function main(): Promise<void> {
  const connection = await testConnection();
  if (!connection.ok) {
    console.error('---------------------------------------------------------------');
    console.error('データベースに接続できませんでした。');
    console.error(`  接続先: ${describeDbTarget()}`);
    console.error(`  内容  : ${connection.message}`);
    console.error('  build/setup-sql-login.ps1 を実行し、SQL Server サービスを再起動したか確認してください。');
    console.error('---------------------------------------------------------------');
    process.exitCode = 1;
    return;
  }

  const server = createApp().listen(config.port, () => {
    console.log('市民開発アプリ管理システム Web版 サーバ');
    console.log(`  画面     : http://localhost:${config.port}/`);
    console.log(`  API      : http://localhost:${config.port}/api`);
    console.log(`  接続先DB : ${describeDbTarget()}`);
    if (!hasClientBuild()) {
      console.log('  ※ client/dist が無いため、開発時は Vite (http://localhost:5173) を使用してください。');
    }
  });

  const shutdown = async () => {
    server.close();
    await closePool();
    process.exit(0);
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
