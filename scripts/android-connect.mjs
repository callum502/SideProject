// Lets a running emulator, or a phone connected by USB, reach the SideProj server and local Supabase on this computer:
// 127.0.0.1 on the device then means this computer for their ports. Android forgets this when the device restarts.
import { loadEnv } from 'vite';
import { adb, connectedDevices, findSdk } from './android-sdk.mjs';

const stop = message => {
  console.error(message);
  process.exit(1);
};
let sdk;
try {
  sdk = findSdk();
} catch (error) {
  stop(error.message);
}
const devices = connectedDevices(sdk);
if (!devices.length)
  stop('No Android device is running. Start one in Android Studio (Device Manager), then try again.');
const env = { ...loadEnv('development', process.cwd(), ''), ...process.env };
const ports = [env.PORT || '5173'];
// Photos are uploaded to and shown from Supabase directly, so a local one must be reachable too.
const supabase = env.SUPABASE_URL && new URL(env.SUPABASE_URL);
if (supabase && ['127.0.0.1', 'localhost'].includes(supabase.hostname)) ports.push(supabase.port || '80');
for (const device of devices) for (const port of ports) adb(sdk, '-s', device, 'reverse', `tcp:${port}`, `tcp:${port}`);
console.log(`Connected ${devices.join(', ')} to this computer's ports ${ports.join(' and ')}.`);
