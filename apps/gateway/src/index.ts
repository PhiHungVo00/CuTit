import { loadConfig } from './config.js';
import { buildApp } from './app.js';
import { closeOnSignal } from './lib/closeOnSignal.js';
import { redactDbError, redactDbErrorText } from './lib/dbErrorRedact.js';
import { createErrorReporter, LISTEN_ERROR_MSG, NO_REPORTER, type ErrorReporter } from './services/monitoring/errorReporter.js';

let reporter: ErrorReporter = NO_REPORTER;

async function start() {
  const config = loadConfig();
  reporter = createErrorReporter(config);
  // Lỗi không ai bắt vẫn làm tiến trình dừng như mặc định của Node (systemd khởi động lại), chỉ thêm bước báo trước khi dừng
  if (reporter.enabled) {
    process.on('uncaughtException', (err) => {
      console.error(redactDbError(err));
      reporter.capture(err, { where: 'uncaughtException' });
      void reporter.flush().finally(() => process.exit(1));
    });
  }
  const app = await buildApp(config, { reporter });
  closeOnSignal(app, { log: app.log });

  try {
    await app.listen({ port: config.PORT, host: config.HOST });
    app.log.info(
      { corsOrigins: config.corsOrigins, authRequired: config.AUTH_REQUIRED },
      `Gateway running on port ${config.PORT}`
    );
  } catch (err) {
    app.log.error({ err }, LISTEN_ERROR_MSG);
    reporter.capture(err, { where: 'listen' });
    await reporter.flush();
    process.exit(1);
  }
}

start().catch(async (err) => {
  console.error(redactDbErrorText(err));
  reporter.capture(err, { where: 'startup' });
  await reporter.flush();
  process.exit(1);
});
