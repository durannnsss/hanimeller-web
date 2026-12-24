// Bağımlılıksız başsız Chrome sürücüsü (kurulum gerekmez, yalnızca Chrome + Node).
// node .claude/red-team/browse.mjs --js '<async sayfa kodu, return ile sonuç>' \
//   [--url dosya|http] [--w 375] [--h 812] [--shot out.png] [--mobile] [--block fonts.g] [--reduced-motion] [--maxload 5000]
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i < 0 ? d : process.argv[i + 1]; };
const has = k => process.argv.includes('--' + k);
const target = arg('url', 'index.html');
const url = /^https?:/.test(target) ? target : pathToFileURL(resolve(target)).href;
const chrome = process.env.CHROME || ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome', '/usr/bin/chromium'].find(existsSync);
if (!chrome) { console.error('Chrome bulunamadı; CHROME=... ile yolunu verin.'); process.exit(2); }

const profile = mkdtempSync(join(tmpdir(), 'redteam-'));
const p = spawn(chrome, ['--headless=new', '--remote-debugging-pipe', '--no-first-run', '--user-data-dir=' + profile],
  { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });
let id = 0, buf = ''; const wait = new Map(), errors = []; let loaded;
const load = new Promise(r => (loaded = r));
p.stdio[4].setEncoding('utf8').on('data', d => {
  buf += d; const parts = buf.split('\0'); buf = parts.pop();
  for (const m of parts.map(x => JSON.parse(x))) {
    if (m.id) { const [ok, no] = wait.get(m.id); m.error ? no(new Error(m.error.message)) : ok(m.result); }
    else if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
    else if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errors.push(m.params.args.map(a => a.value).join(' '));
    else if (m.method === 'Page.loadEventFired') loaded();
  }
});
const send = (method, params = {}, sessionId) => new Promise((ok, no) => {
  wait.set(++id, [ok, no]); p.stdio[3].write(JSON.stringify({ id, method, params, sessionId }) + '\0');
});
const timer = setTimeout(() => { console.error('45 sn zaman aşımı'); p.kill('SIGKILL'); process.exit(3); }, 45000);
try {
  const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
  const { sessionId: s } = await send('Target.attachToTarget', { targetId, flatten: true });
  await send('Page.enable', {}, s); await send('Runtime.enable', {}, s); await send('Network.enable', {}, s);
  await send('Emulation.setDeviceMetricsOverride', { width: +arg('w', 375), height: +arg('h', 812), deviceScaleFactor: 1, mobile: has('mobile') }, s);
  if (has('reduced-motion')) await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] }, s);
  if (arg('block')) await send('Network.setBlockedURLs', { urls: ['*' + arg('block') + '*'] }, s);
  await send('Page.navigate', { url }, s); await Promise.race([load, new Promise(r => setTimeout(r, +arg('maxload', 5000)))]); await new Promise(r => setTimeout(r, 600));
  const r = await send('Runtime.evaluate', { expression: `(async()=>{const sleep=ms=>new Promise(r=>setTimeout(r,ms));${arg('js', 'return document.title')}})()`, awaitPromise: true, returnByValue: true, userGesture: true }, s);
  if (r.exceptionDetails) errors.push('js: ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text));
  if (arg('shot')) writeFileSync(arg('shot'), Buffer.from((await send('Page.captureScreenshot', { format: 'png' }, s)).data, 'base64'));
  console.log(JSON.stringify({ result: r.result?.value, errors }, null, 1));
} finally {
  clearTimeout(timer);
  await Promise.race([new Promise(r => p.once('exit', r)), send('Browser.close').then(() => new Promise(r => setTimeout(r, 3000))).catch(() => {})]);
  p.kill('SIGKILL'); rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
process.exit(0);
