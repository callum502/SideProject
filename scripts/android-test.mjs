// Runs the Android tests in the terminal: `npm run test:android`, plus any Playwright options after `--`.
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';

if (!existsSync('tests/mobile/node_modules/webdriverio')) {
  console.error('Run npm run test:android:install first.');
  process.exit(1);
}
const args = ['--preserve-symlinks', '--preserve-symlinks-main', 'node_modules/@playwright/test/cli.js', 'test'];
const { status } = spawnSync(process.execPath, [...args, '--project=android', ...process.argv.slice(2)], {
  stdio: 'inherit',
  env: { ...process.env, MOBILE_TESTS: '1' },
});
process.exit(status ?? 1);
