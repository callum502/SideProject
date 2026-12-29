/*
 * Gets an Android device, the app and an Appium server ready for the tests.
 *
 * prepareDevice   Use the running emulator or phone, or start the first emulator made in Android Studio.
 * buildApp        Build the debug app, unless nothing has changed since the tests last built it.
 * installApp      Put that build on the device, keeping any data.
 * startAppium     Start an Appium server on a free port.
 * connectServers  Point the app at the test server (or back at `npm run dev`), or cut it off.
 * deviceLog       The app's lines in the Android log since a given time.
 */
import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
import path from 'node:path';
import { adb, connectedDevices, findJava, findSdk } from '../../scripts/android-sdk.mjs';

export const APP_ID = 'rocks.sideproj.app';
const root = path.resolve(import.meta.dirname, '../..');
const apk = path.join(root, 'android/app/build/outputs/apk/debug/app-debug.apk');
const stamp = path.join(root, 'android/app/build/e2e-build.json');
// The app is built for the usual local address, so the tests and Android Studio can share one app. While tests run,
// that port on the device leads to the test server instead.
const APP_PORT = '5173';
const TEST_PORT = '5174';

const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

/** The environment Gradle, the emulator and Appium need, with this computer's Android SDK and Java filled in. */
function toolEnv() {
  const java = findJava();
  return { ...process.env, ANDROID_HOME: findSdk(), ...(java ? { JAVA_HOME: java } : {}) };
}

export type Device = { sdk: string; id: string };

/**
 * Pick the device to test on: ANDROID_SERIAL if set, else a running emulator, else a connected phone. If there is
 * none, start the first emulator made in Android Studio and leave it running for the next run.
 * @throws If there is no device and no emulator to start, or it takes over 4 minutes to start.
 */
export async function prepareDevice(): Promise<Device> {
  const sdk = findSdk();
  const pick = () => {
    const ids = connectedDevices(sdk);
    const wanted = process.env.ANDROID_SERIAL;
    return wanted ? ids.find(id => id === wanted) : ids.find(id => id.startsWith('emulator-')) || ids[0];
  };
  let id = pick();
  if (!id) {
    const emulator = path.join(sdk, 'emulator', 'emulator');
    const list = await run(emulator, ['-list-avds']);
    // The emulator can print INFO lines before the names.
    const avd = list.split(/\r?\n/).find(line => /^[\w.-]+$/.test(line.trim()));
    if (!avd)
      throw new Error('No Android device is running, and there is no emulator to start. Make one in Android Studio.');
    console.log(`Starting the Android emulator ${avd}…`);
    const args = ['-avd', avd.trim(), ...(process.env.ANDROID_EMULATOR_ARGS || '').split(' ').filter(Boolean)];
    spawn(emulator, args, { detached: true, stdio: 'ignore', env: toolEnv() }).unref();
  }
  const deadline = Date.now() + 240_000;
  for (;;) {
    id = pick();
    try {
      if (id && adb(sdk, '-s', id, 'shell', 'getprop', 'sys.boot_completed').trim() === '1') return { sdk, id };
    } catch {
      // The device is still coming up.
    }
    if (Date.now() > deadline) throw new Error('The Android device did not finish starting within 4 minutes.');
    await wait(1000);
  }
}

/** Run a command and return its output. On failure, throw with the last part of what it printed. */
function run(command: string, args: string[], cwd = root): Promise<string> {
  const shell = process.platform === 'win32' && !command.endsWith('.exe');
  return new Promise((resolve, reject) =>
    execFile(command, args, { cwd, env: toolEnv(), shell, maxBuffer: 50 * 1024 * 1024 }, (error, stdout, stderr) =>
      error
        ? reject(new Error(`${path.basename(command)} ${args.join(' ')} failed:\n${(stdout + stderr).slice(-4000)}`))
        : resolve(stdout)
    )
  );
}

/** A fingerprint of everything that goes into the app, from file names, sizes and modified times. */
function sourceFingerprint() {
  const hash = createHash('sha1');
  const skip = new Set(['build', '.gradle', '.idea', '.kotlin', 'assets.generated']);
  const add = (file: string) => {
    const info = statSync(file);
    if (info.isDirectory()) {
      // Capacitor copies the built front end here, so it's output rather than source.
      if (file.endsWith(path.join('src', 'main', 'assets'))) return;
      for (const name of readdirSync(file).sort()) if (!skip.has(name)) add(path.join(file, name));
    } else if (path.basename(file) !== 'local.properties')
      hash.update(`${path.relative(root, file)}|${info.size}|${info.mtimeMs}\n`);
  };
  for (const name of ['src', 'shared', 'public', 'index.html', 'package-lock.json', 'capacitor.config.json', 'android'])
    if (existsSync(path.join(root, name))) add(path.join(root, name));
  return hash.digest('hex');
}

/**
 * Build the debug app from the current source. It's skipped only if the tests built the existing app themselves from
 * the same source: an app built elsewhere may point at another server, such as the live site.
 * @returns The path of the app to install.
 */
export async function buildApp() {
  const built = () => (existsSync(apk) ? statSync(apk).mtimeMs : 0);
  const sources = sourceFingerprint();
  try {
    const last = JSON.parse(readFileSync(stamp, 'utf8'));
    if (last.sources === sources && last.built === built()) return apk;
  } catch {
    // Never built by the tests.
  }
  console.log('Building the Android app. The first build can take a few minutes…');
  // The server address is fixed here, so a SERVER_URL left in the shell can't point the tests at another server.
  process.env.SERVER_URL = `http://127.0.0.1:${APP_PORT}`;
  await run('npm', ['run', 'android:build']);
  const android = path.join(root, 'android');
  await run(path.join(android, process.platform === 'win32' ? 'gradlew.bat' : 'gradlew'), ['assembleDebug'], android);
  // Capacitor's sync can rewrite a few Android files, so take the fingerprint after building.
  writeFileSync(stamp, JSON.stringify({ sources: sourceFingerprint(), built: built() }));
  return apk;
}

/**
 * Install the app over the one on the device. Appium would skip this, as the version number is always the same.
 * @throws If the device's app was signed by another computer; uninstall it from the device first.
 */
export function installApp({ sdk, id }: Device, file: string) {
  adb(sdk, '-s', id, 'install', '-r', '-d', '-t', file);
}

/**
 * Choose what the app's server address leads to. Supabase's port is always forwarded, as photos use it directly.
 * @param to - `tests` for the test server, `dev` for `npm run dev`, `nothing` as if the connection had dropped.
 */
export function connectServers({ sdk, id }: Device, to: 'tests' | 'dev' | 'nothing') {
  const supabasePort = new URL(process.env.E2E_SUPABASE_URL!).port || '80';
  adb(sdk, '-s', id, 'reverse', `tcp:${supabasePort}`, `tcp:${supabasePort}`);
  if (to === 'nothing') adb(sdk, '-s', id, 'reverse', '--remove', `tcp:${APP_PORT}`);
  else adb(sdk, '-s', id, 'reverse', `tcp:${APP_PORT}`, `tcp:${to === 'tests' ? TEST_PORT : APP_PORT}`);
}

/** The device's clock, in the format its log uses. */
export const deviceTime = ({ sdk, id }: Device) => adb(sdk, '-s', id, 'shell', "date '+%m-%d %H:%M:%S.000'").trim();

/**
 * The Android log since a test began: the app's own lines (including its web console) and any crash.
 * Lines that carry the session token are left out.
 */
export function deviceLog({ sdk, id }: Device, since: string) {
  const lines = adb(sdk, '-s', id, 'logcat', '-d', '-v', 'time', '-T', since).split(/\r?\n/);
  return lines
    .filter(line => /Capacitor|chromium|AndroidRuntime|rocks\.sideproj|ANR in/.test(line))
    .filter(line => !/SecureStorage|sessionToken|methodData/i.test(line))
    .slice(-400)
    .join('\n');
}

/** A port nothing is using. */
const freePort = () =>
  new Promise<number>((resolve, reject) => {
    const probe = createServer().once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address() as { port: number };
      probe.close(() => resolve(port));
    });
  });

/**
 * Start Appium on a free port, with leave to download the ChromeDriver that matches the device's web view.
 * @returns Its port, the end of its log, and a function that stops it.
 */
export async function startAppium() {
  const port = await freePort();
  const manifest = createRequire(import.meta.url).resolve('appium/package.json');
  const { bin } = JSON.parse(readFileSync(manifest, 'utf8'));
  const entry = path.join(path.dirname(manifest), typeof bin === 'string' ? bin : bin.appium);
  const args = [entry, 'server', '--address', '127.0.0.1', '--port', String(port), '--log-no-colors'];
  args.push('--allow-insecure', 'uiautomator2:chromedriver_autodownload');
  // Appium finds its Android driver in this folder's package.json.
  const child: ChildProcess = spawn(process.execPath, args, {
    cwd: import.meta.dirname,
    env: { ...toolEnv(), APPIUM_HOME: import.meta.dirname },
  });
  let log = '';
  for (const stream of [child.stdout!, child.stderr!]) stream.on('data', d => (log = (log + d).slice(-200_000)));
  const deadline = Date.now() + 60_000;
  for (;;) {
    if (child.exitCode !== null || Date.now() > deadline) {
      child.kill();
      throw new Error('Appium did not start:\n' + log.slice(-4000));
    }
    const up = await fetch(`http://127.0.0.1:${port}/status`).catch(() => null);
    if (up?.ok) break;
    await wait(300);
  }
  return { port, log: () => log, stop: () => child.kill() };
}
