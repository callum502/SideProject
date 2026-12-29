import { spawn, execSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync, cpSync } from 'node:fs';
import { chromium } from 'playwright';
mkdirSync('/tmp/out', { recursive: true });
const d = spawn('npm', ['run', 'test:dashboard'], { stdio: 'inherit', detached: true });
const base = 'http://127.0.0.1:5190';
const wait = ms => new Promise(r => setTimeout(r, ms));
const get = async p => (await fetch(base + p)).json();
const post = async (p, b) => (await fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) })).json();
for (let i = 0; i < 40; i++) { try { await get('/api/state'); break; } catch { await wait(500); } }
const { tests, mobileInstalled } = await get('/api/tests');
const phone = tests.filter(t => t.platform === 'android');
console.log('listed', tests.length, phone.length, mobileInstalled);
async function run(ids) {
  const t0 = Date.now(), r = await post('/api/run', { ids, workers: 2, slowMo: 0, retries: 0 });
  if (r.error) throw new Error(r.error);
  for (;;) { await wait(3000); const x = await get('/api/runs/' + r.id); if (x.endedAt) { report(x, t0); return x; } if (Date.now() - t0 > 15 * 60e3) { writeFileSync('/tmp/out/stuck.log', x.log); console.log(x.log.slice(-6000)); throw new Error('stuck'); } }
}
function report(x, t0) {
  console.log('=== RUN', x.status, Math.round((Date.now() - t0) / 1000) + 's', x.command);
  for (const e of x.errors) console.log('RUN ERROR', e.message);
  for (const t of Object.values(x.tests)) {
    console.log(t.state, t.duration, t.platform, t.title, '|', t.attachments.map(a => a.name + ':' + !!a.file).join(' '), '| actions', t.actions?.length);
    for (const e of t.errors) console.log('   ', (e.message || '').slice(0, 1500), JSON.stringify(e.location));
  }
  console.log('LOG', x.log.slice(-2500));
}
const runs = [];
let failed = false;
const step = async f => { try { runs.push(await f()); } catch (e) { failed = true; console.log('STEP FAILED', e.message); } };
await step(() => run(phone.map(t => t.id)));
const by = s => phone.find(t => t.title.startsWith(s)).id;
const edit = (f, a, b) => { const s = readFileSync(f, 'utf8'); if (!s.includes(a)) throw new Error('no ' + a); writeFileSync(f, s.replace(a, b)); };
edit('src/LoginPage.jsx', "action: 'Log in'", "action: 'Sign in'");
await step(() => run([by('refuses')]));
execSync('git checkout src');
edit('server/routes/guide.mjs', "import ", "/* broken */ import ");
await step(async () => run([by('logs in'), tests.find(t => t.file === 'search-map.spec.ts')?.id].filter(Boolean)));
execSync('git checkout server');
const b = await chromium.launch(), p = await b.newPage({ viewport: { width: 1400, height: 900 } });
p.on('pageerror', e => { failed = true; console.log('PAGE ERROR', e.message); });
await p.goto(base + '/#tests'); await p.click('[data-platform=android]'); await wait(800); await p.screenshot({ path: '/tmp/out/tests.png' });
for (const [i, r] of runs.entries()) for (const tab of ['error', 'video', 'artifacts', 'code']) {
  await p.goto(base + '/#results=' + r.id); await wait(1000);
  const t = p.locator(`[data-dtab=${tab}]`); if (await t.count()) { await t.click(); await wait(2500); await p.screenshot({ path: `/tmp/out/run${i}-${tab}.png` }); }
}
cpSync('test-dashboard/.runs', '/tmp/out/runs', { recursive: true });
execSync(`cd /tmp/out && mkdir -p s && for f in *.png $(find runs -name '*.png'); do node_ff=$(node -p "require('/home/runner/work/SideProject/SideProject/node_modules/ffmpeg-static')"); $node_ff -loglevel error -y -i $f -vf "scale='min(900,iw)':-2" -q:v 6 s/$(basename $f .png).jpg; done; cp $(find runs -name '*.txt' -size -300k) s/ 2>/dev/null; for r in runs/*; do cp $r/run.json s/$(basename $r).json; done; tar czf out.tgz s`, { shell: '/bin/bash' });
writeFileSync('/tmp/out/b64.txt', 'B64START\n' + readFileSync('/tmp/out/out.tgz').toString('base64').replace(/(.{4000})/g, '$1\n') + '\nB64END\n');
process.kill(-d.pid);
process.exit(failed || runs[0]?.status !== 'passed' ? 1 : 0);
