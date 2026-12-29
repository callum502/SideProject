// Lets a running emulator, or a phone connected by USB, reach the SideProj server and local Supabase on this computer:
// 127.0.0.1 on the device then means this computer for their ports. Android forgets this when the device restarts.
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { loadEnv } from 'vite';

const sdk = [
  process.env.ANDROID_HOME,
  path.join(homedir(), 'Library/Android/sdk'),
  path.join(homedir(), 'AppData/Local/Android/Sdk'),
  path.join(homedir(), 'Android/Sdk'),
].find(folder => folder && existsSync(path.join(folder, 'platform-tools')));
if (!sdk) {
  console.error('Android SDK not found. Open Android Studio once and finish its setup, then try again.');
  process.exit(1);
}
const adb = (...args) => execFileSync(path.join(sdk, 'platform-tools', 'adb'), args, { encoding: 'utf8' });

const devices = adb('devices')
  .split('\n')
  .map(line => line.trim().split('\t'))
  .filter(([, state]) => state === 'device')
  .map(([id]) => id);
if (!devices.length) {
  console.error('No Android device is running. Start one in Android Studio (Device Manager), then try again.');
  process.exit(1);
}
const env = { ...loadEnv('development', process.cwd(), ''), ...process.env };
const ports = [env.PORT || '5173'];
// Photos are uploaded to and shown from Supabase directly, so a local one must be reachable too.
const supabase = env.SUPABASE_URL && new URL(env.SUPABASE_URL);
if (supabase && ['127.0.0.1', 'localhost'].includes(supabase.hostname)) ports.push(supabase.port || '80');
for (const device of devices) for (const port of ports) adb('-s', device, 'reverse', `tcp:${port}`, `tcp:${port}`);
console.log(`Connected ${devices.join(', ')} to this computer's ports ${ports.join(' and ')}.`);
