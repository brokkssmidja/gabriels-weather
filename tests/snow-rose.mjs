#!/usr/bin/env node
// Storm grouping, cumulative/daily snow totals, and 12/24 h wind-rose windows.
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {extname, join, normalize} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawn} from 'node:child_process';
import {mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';

const ROOT = join(fileURLToPath(new URL('.', import.meta.url)), '..');
const CHROME = process.env.CHROME || '/usr/bin/google-chrome';
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
};

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

function almost(a, b, eps, msg) {
  if (!(Math.abs(a - b) <= eps)) throw new Error(`${msg}: ${a} vs ${b} (eps ${eps})`);
}

async function serve() {
  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://127.0.0.1');
      let rel = decodeURIComponent(url.pathname);
      if (rel === '/') rel = '/index.html';
      const file = normalize(join(ROOT, rel));
      if (!file.startsWith(ROOT)) {
        res.writeHead(403); res.end(); return;
      }
      const body = await readFile(file);
      res.writeHead(200, {'content-type': MIME[extname(file)] || 'application/octet-stream'});
      res.end(body);
    } catch {
      res.writeHead(404); res.end('not found');
    }
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const {port} = server.address();
  return {server, origin: `http://127.0.0.1:${port}`};
}

async function launchChrome() {
  const dir = await mkdtemp(join(tmpdir(), 'gw-snowrose-'));
  const port = 9777 + Math.floor(Math.random() * 200);
  const child = spawn(CHROME, [
    '--headless=new',
    '--disable-gpu',
    '--no-sandbox',
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${dir}`,
    'about:blank',
  ], {stdio: ['ignore', 'pipe', 'pipe']});
  const started = Date.now();
  let wsUrl = null;
  while (Date.now() - started < 15000) {
    try {
      const list = await fetch(`http://127.0.0.1:${port}/json/list`).then(r => r.json());
      const page = list.find(t => t.type === 'page' && t.webSocketDebuggerUrl);
      if (page) { wsUrl = page.webSocketDebuggerUrl; break; }
    } catch {}
    await new Promise(r => setTimeout(r, 100));
  }
  if (!wsUrl) {
    child.kill('SIGKILL');
    throw new Error('Chrome DevTools did not start');
  }
  return {child, dir, wsUrl};
}

class Cdp {
  constructor(ws) {
    this.ws = ws;
    this.id = 0;
    this.pending = new Map();
    this.ws.addEventListener('message', ev => {
      const msg = JSON.parse(ev.data);
      if (msg.id && this.pending.has(msg.id)) {
        const {resolve, reject} = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message));
        else resolve(msg.result);
      }
    });
  }
  send(method, params = {}) {
    const id = ++this.id;
    this.ws.send(JSON.stringify({id, method, params}));
    return new Promise((resolve, reject) => this.pending.set(id, {resolve, reject}));
  }
  async eval(expression) {
    const r = await this.send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (r.exceptionDetails) {
      throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text || 'evaluate failed');
    }
    return r.result.value;
  }
}

async function connect(wsUrl) {
  const ws = new WebSocket(wsUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve);
    ws.addEventListener('error', reject);
  });
  const cdp = new Cdp(ws);
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  return {ws, cdp};
}

async function waitForCharts(cdp) {
  const start = Date.now();
  while (Date.now() - start < 45000) {
    const ready = await cdp.eval(`!!(document.querySelector('#chart svg.axis .nowline') && window.wxSnowStorms && window.wxRoseBinWindow && window.GBFc && window.LPAxis)`);
    if (ready) return;
    await new Promise(r => setTimeout(r, 250));
  }
  throw new Error('charts did not render');
}

const UNIT = `(() => {
  const H = 3600e3;
  // Sunday 27 Dec 2026 18:00 America/New_York = 23:00 UTC
  const sun6p = Date.UTC(2026, 11, 27, 23);
  const fc = {
    qpf: [
      {t0: sun6p, t1: sun6p + 12*H, inches: 0.50},
      {t0: sun6p + 12*H, t1: sun6p + 30*H, inches: 1.10},
      {t0: sun6p + 54*H, t1: sun6p + 60*H, inches: 0.20},
    ],
    snow: [
      {t0: sun6p, t1: sun6p + 12*H, inches: 5.0},
      {t0: sun6p + 12*H, t1: sun6p + 30*H, inches: 11.0},
      {t0: sun6p + 54*H, t1: sun6p + 60*H, inches: 2.0},
    ],
  };
  const now = sun6p - 6*H;
  const end = now + 8*24*H;
  const storms = wxSnowStorms(fc, now, end);
  const closeGap = {
    qpf: [
      {t0: sun6p, t1: sun6p + 6*H, inches: 0.4},
      {t0: sun6p + 17*H, t1: sun6p + 23*H, inches: 0.4},
    ],
    snow: [
      {t0: sun6p, t1: sun6p + 6*H, inches: 4.0},
      {t0: sun6p + 17*H, t1: sun6p + 23*H, inches: 3.0},
    ],
  };
  const joined = wxSnowStorms(closeGap, now, end);
  const splitGap = {
    qpf: [
      {t0: sun6p, t1: sun6p + 6*H, inches: 0.4},
      {t0: sun6p + 18*H, t1: sun6p + 24*H, inches: 0.4},
    ],
    snow: [
      {t0: sun6p, t1: sun6p + 6*H, inches: 4.0},
      {t0: sun6p + 18*H, t1: sun6p + 24*H, inches: 3.0},
    ],
  };
  const split = wxSnowStorms(splitGap, now, end);
  const banner = wxSnowBanner(fc, now);
  const hidden = wxSnowBanner({qpf:[{t0:sun6p,t1:sun6p+6*H,inches:0.05}], snow:[{t0:sun6p,t1:sun6p+6*H,inches:1.2}]}, now);
  const cum = wxSnowCumulative(fc, now, sun6p + 30*H);
  const mid = cum.find(p => p.t === sun6p + 12*H) || cum.filter(p => p.t <= sun6p + 12*H).pop();
  const last = cum[cum.length - 1];
  const days = wxSnowDayTotals(fc, {mode:'week', now, t1: end});
  const half = wxSnowDayTotals(fc, {mode:'48h', now: sun6p, t1: sun6p + 24*H});
  const roseNow = Date.UTC(2026, 11, 26, 16);
  const obs = [];
  for (let i = 0; i < 20; i++) obs.push({t: roseNow - i*20*60e3, mph: 8, dir: 270});
  obs.push({t: roseNow - 13*H, mph: 12, dir: 180});
  obs.push({t: roseNow - 18*H, mph: 12, dir: 180});
  obs.push({t: roseNow - 26*H, mph: 15, dir: 90});
  const b12 = wxRoseBinWindow(obs, 12, roseNow);
  const b24 = wxRoseBinWindow(obs, 24, roseNow);
  const sparse = wxRoseBinWindow(obs.slice(0, 4), 12, roseNow);
  return {
    storms, joined, split, banner, hidden, midSnow: mid && mid.snow, lastSnow: last && last.snow,
    days, half, b12n: b12.n, b24n: b24.n, sparseN: sparse.n, minShort: wxRoseMinShort,
    stormSnow: storms.map(s => s.snow),
  };
})()`;

function checkUnit(u) {
  assert(u.storms.length === 2, `expected 2 storms, got ${u.storms.length} ${JSON.stringify(u.stormSnow)}`);
  almost(u.storms[0].snow, 16.0, 0.05, 'first storm total');
  almost(u.storms[1].snow, 2.0, 0.05, 'second storm total');
  assert(u.joined.length === 1, `11 h gap should stay one storm, got ${u.joined.length}`);
  almost(u.joined[0].snow, 7.0, 0.05, 'joined storm snow');
  assert(u.split.length === 2, `12 h gap should split storms, got ${u.split.length}`);
  assert(u.banner, 'banner model for 16 inch storm');
  almost(u.banner.snow, 16.0, 0.05, 'banner primary snow');
  assert(/Sun night/.test(u.banner.window), `banner window ${u.banner.window}`);
  assert(/\+ 2"/.test(u.banner.extra), `second storm tag ${u.banner.extra}`);
  assert(u.hidden == null, 'banner hidden under 2 inches');
  almost(u.midSnow, 5.0, 0.05, 'cumulative at first block end');
  almost(u.lastSnow, 16.0, 0.05, 'cumulative storm total');
  assert(u.days.some(d => /^Sun /.test(d.label) && d.snow >= 0.5), `daily Sun ${JSON.stringify(u.days)}`);
  assert(u.days.some(d => /^Mon /.test(d.label) && d.snow >= 0.5), `daily Mon ${JSON.stringify(u.days)}`);
  assert(u.days.every(d => d.snow >= 0.5), 'daily totals skip light days');
  assert(u.half.length >= 1, `48h totals ${JSON.stringify(u.half)}`);
  assert(u.b12n === 20, `12 h rose count ${u.b12n}`);
  assert(u.b24n === 22, `24 h rose count ${u.b24n}`);
  assert(u.sparseN === 4, `sparse count ${u.sparseN}`);
  assert(u.minShort === 6, 'short rose minimum');
}

const LIVE = `(() => {
  const btns = [...document.querySelectorAll('#roset button')].map(b => b.dataset.rose);
  const def = document.querySelector('#roset button.on');
  return {
    btns,
    def: def && def.dataset.rose,
    bannerHidden: !document.getElementById('snowban') || document.getElementById('snowban').hidden,
    weekSnow: wxPrecipSplitTotals(GBFc, LPAxis.range().now, LPAxis.range().now + 8*24*3600e3).snow,
  };
})()`;

async function run(cdp, origin) {
  await cdp.send('Emulation.setDeviceMetricsOverride', {width: 390, height: 1600, deviceScaleFactor: 1, mobile: true});
  await cdp.send('Page.navigate', {url: origin + '/index.html'});
  await cdp.eval(`new Promise(r => { if (document.readyState === 'complete') r(); else addEventListener('load', r); })`);
  await waitForCharts(cdp);
  checkUnit(await cdp.eval(UNIT));
  const live = await cdp.eval(LIVE);
  assert(live.btns.join(',') === '12,24,7,30', `rose toggle order ${live.btns}`);
  assert(live.def === '30', `rose default ${live.def}`);
  if (live.weekSnow >= 2) assert(!live.bannerHidden, 'live banner for week snow');
  else assert(live.bannerHidden, 'live banner hidden');

  const roseStart = Date.now();
  while (Date.now() - roseStart < 20000) {
    const n = await cdp.eval(`(() => { try { const c = JSON.parse(localStorage.getItem('gbw-rose2')||'null'); return c && c.d12 ? c.d12.n : 0; } catch { return 0; } })()`);
    if (n) break;
    await new Promise(r => setTimeout(r, 300));
  }
  for (const span of ['12', '24']) {
    await cdp.eval(`document.querySelector('#roset button[data-rose="${span}"]').click()`);
    const painted = await cdp.eval(`(() => {
      const on = document.querySelector('#roset button.on');
      const rose = document.getElementById('rose');
      return {on: on && on.dataset.rose, text: rose && rose.textContent.trim(), svg: !!(rose && rose.querySelector('svg'))};
    })()`);
    assert(painted.on === span, `rose ${span} selected`);
    assert(painted.svg || /Not enough data|No wind|unavailable/.test(painted.text), `rose ${span} painted ${painted.text}`);
  }
}

const {server, origin} = await serve();
const chrome = await launchChrome();
let ws;
try {
  const conn = await connect(chrome.wsUrl);
  ws = conn.ws;
  await run(conn.cdp, origin);
  console.log(JSON.stringify({ok: true, tests: ['storm grouping', 'cumulative totals', 'daily totals', 'rose 12/24 h']}, null, 2));
} finally {
  try { ws && ws.close(); } catch {}
  chrome.child.kill('SIGKILL');
  await new Promise(r => chrome.child.once('exit', r));
  server.close();
  await rm(chrome.dir, {recursive: true, force: true}).catch(() => {});
}
