import { spawn, execFileSync, execSync } from 'node:child_process';
import { mkdirSync, writeFileSync, appendFileSync } from 'node:fs';
import { loadEnv } from 'vite';
import { _android } from 'playwright';
const out = '/tmp/shots';
mkdirSync(out, { recursive: true });
const adb = (...a) => execFileSync('adb', a, { maxBuffer: 5e7 });
let n = 0;
const shot = name => writeFileSync(`${out}/${++n}-${name}.png`, adb('exec-out', 'screencap', '-p'));
const log = m => (console.log(m), console.log(`::notice::${m}`), appendFileSync(out + '/log.txt', m + '\n'));
const assert = (ok, m) => { if (!ok) throw new Error('FAILED: ' + m); log('ok: ' + m); };
const env = loadEnv('development', process.cwd(), '');
const email = 'phone@example.com', password = 'Climb-test-1234';
const admin = { apikey: env.SUPABASE_SECRET_KEY, Authorization: 'Bearer ' + env.SUPABASE_SECRET_KEY, 'Content-Type': 'application/json' };
const made = await fetch(env.SUPABASE_URL + '/auth/v1/admin/users', { method: 'POST', headers: admin, body: JSON.stringify({ email, password, email_confirm: true, user_metadata: { display_name: 'Phone Tester' } }) });
log('user created ' + made.status);
spawn('npm', ['run', 'dev'], { stdio: 'inherit' });
for (let i = 0; i < 60; i++) { try { if ((await fetch('http://127.0.0.1:5173/healthz')).ok) break; } catch {} await new Promise(r => setTimeout(r, 1000)); }
console.log(execSync('npm run android:connect', { encoding: 'utf8' }));
adb('install', '-r', 'android/app/build/outputs/apk/debug/app-debug.apk');
const wait = ms => new Promise(r => setTimeout(r, ms));
const PKG = 'rocks.sideproj.app';
const [device] = await _android.devices();
const open = async () => {
  adb('shell', 'am', 'start', '-n', PKG + '/.MainActivity');
  const page = await (await device.webView({ pkg: PKG })).page();
  page.setDefaultTimeout(30000);
  page.on('console', m => console.log('[console]', m.text()));
  await page.waitForSelector('.brand');
  return page;
};
let page;
try {
  page = await open();
  log('webview ' + (await page.evaluate(() => navigator.userAgent + ' ' + location.href)));
  await wait(3000); shot('start');
  assert(!(await page.getByText('Continue with Google').count()), 'Google button is hidden');
  await page.fill('input[name=email]', email);
  await page.fill('input[name=password]', password);
  await page.click('button.primary.auth-submit');
  await page.waitForFunction(() => location.hash === '#explore' || document.querySelector('[role=alert]'));
  await wait(2500); shot('after-login');
  log('alert: ' + (await page.locator('[role=alert]').allTextContents()).join('|'));
  if (await page.locator('input[name=display_name], input[name=name]').count()) log('profile form shown: ' + (await page.locator('main').innerText()).slice(0, 300));
  if (await page.locator('form').count() && (await page.locator('main').innerText()).match(/profile/i)) {
    const f = page.locator('form input[required]');
    if (await f.count()) await f.first().fill('Phone Tester');
    await page.locator('form button.primary').click(); await wait(3000); shot('profile');
  }
  assert(await page.locator('.user-menu, [class*=user-menu]').count(), 'signed in');
  await page.evaluate(() => (location.hash = '#explore'));
  await page.getByRole('button', { name: /add.*location|new location/i }).first().click();
  await wait(1000); shot('dialog');
  adb('shell', 'input', 'keyevent', '4'); await wait(1500);
  if (await page.locator('dialog[open]').count()) { adb('shell', 'input', 'keyevent', '4'); await wait(1500); }
  assert(!(await page.locator('dialog[open]').count()), 'Back closes a dialog');
  await page.getByRole('button', { name: /add.*location|new location/i }).first().click();
  await page.fill('dialog [name=name]', 'Emulator Crag');
  await page.fill('dialog [name=latitude]', '53.35');
  await page.fill('dialog [name=longitude]', '-1.63');
  await page.fill('dialog [name=approach]', 'Walk up the path');
  await page.locator('dialog button.primary').click();
  await page.waitForFunction(() => location.hash.startsWith('#location='));
  await page.getByText('Approach notes').waitFor();
  assert(true, 'location created');
  await page.locator('input[type=file]').first().setInputFiles('public/favicon.png');
  await wait(1000); shot('name-photo');
  const cap = page.locator('dialog textarea, dialog input[type=text], dialog input:not([type])');
  log('upload inputs ' + (await cap.count()));
  for (let i = 0; i < (await cap.count()); i++) if (!(await cap.nth(i).inputValue())) await cap.nth(i).fill('Parking');
  await page.locator('dialog button.primary').click();
  await page.waitForSelector('.photo-thumb img', { timeout: 30000 });
  await page.waitForFunction(() => document.querySelector('.photo-thumb img').naturalWidth > 0);
  assert(true, 'photo uploaded and shown from ' + (await page.locator('.photo-thumb img').first().getAttribute('src')));
  await page.locator('.photo-thumb img').first().scrollIntoViewIfNeeded(); shot('photo');
  adb('shell', 'input', 'keyevent', '4'); await wait(1500);
  assert((await page.evaluate(() => location.hash)) === '#explore', 'Back returns to Explore');
  await wait(3000); shot('explore');
  adb('shell', 'input', 'keyevent', '4'); await wait(2000);
  assert(!adb('shell', 'dumpsys', 'activity', 'activities').toString().match(/topResumedActivity.*rocks\.sideproj/), 'Back from Explore leaves the app');
  adb('shell', 'am', 'force-stop', PKG); await wait(2000);
  page = await open(); await wait(3000); shot('reopened');
  assert(await page.locator('[class*=user-menu]').count(), 'still signed in after restarting');
  assert((await page.evaluate(() => location.hash)) === '#explore', 'opens on Explore when signed in');
  log('ALL PASSED');
  process.exit(0);
} catch (e) {
  log(String(e.message).replace(/\n/g, ' ').slice(0, 900));
  if (page) log('page: ' + (await page.locator('body').innerText().catch(() => '')).replace(/\n/g, ' ').slice(0, 600));
  try { shot('fail'); writeFileSync(out + '/logcat.txt', adb('logcat', '-d', '-t', '3000')); } catch {}
  process.exit(1);
}
