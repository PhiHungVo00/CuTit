import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const target = process.argv[2] ?? 'android';
if (target !== 'android' && target !== 'ios') {
  console.error('Tham số BrowserStack phải là android hoặc ios.');
  process.exit(1);
}

const result = spawnSync(
  'npx --yes browserstack-node-sdk@1.81.13 playwright test --config=./playwright.browserstack.config.ts',
  {
    cwd: fileURLToPath(new URL('../', import.meta.url)),
    shell: true,
    stdio: 'inherit',
    env: {
      ...process.env,
      BROWSERSTACK_CONFIG_FILE: target === 'ios' ? 'browserstack.ios.yml' : 'browserstack.yml',
      BS_TARGET: target
    }
  }
);

if (result.error) console.error(result.error.message);
process.exitCode = result.status ?? 1;
