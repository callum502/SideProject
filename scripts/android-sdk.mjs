// Finds the Android tools on this computer, shared by `npm run android:connect` and the Android tests.
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';

// The Android SDK folder: ANDROID_HOME, else where Android Studio installs it on macOS, Windows and Linux.
export function findSdk() {
  const sdk = [
    process.env.ANDROID_HOME,
    path.join(homedir(), 'Library/Android/sdk'),
    path.join(homedir(), 'AppData/Local/Android/Sdk'),
    path.join(homedir(), 'Android/Sdk'),
  ].find(folder => folder && existsSync(path.join(folder, 'platform-tools')));
  if (!sdk) throw new Error('Android SDK not found. Open Android Studio once and finish its setup, then try again.');
  return sdk;
}

// The Java that Gradle and Appium need: JAVA_HOME, else the copy inside Android Studio. Undefined leaves it to PATH.
export function findJava() {
  return [
    process.env.JAVA_HOME,
    '/Applications/Android Studio.app/Contents/jbr/Contents/Home',
    path.join(homedir(), 'Applications/Android Studio.app/Contents/jbr/Contents/Home'),
    'C:\\Program Files\\Android\\Android Studio\\jbr',
    '/opt/android-studio/jbr',
  ].find(folder => folder && existsSync(folder));
}

export const adb = (sdk, ...args) =>
  execFileSync(path.join(sdk, 'platform-tools', 'adb'), args, { encoding: 'utf8', maxBuffer: 50 * 1024 * 1024 });

// IDs of the emulators and phones that are connected and ready for commands.
export const connectedDevices = sdk =>
  adb(sdk, 'devices')
    .split('\n')
    .map(line => line.trim().split('\t'))
    .filter(([, state]) => state === 'device')
    .map(([id]) => id);
