#!/usr/bin/env node
// Align "now" on the temperature and wind charts. No prior test runner lived in this repo.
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
  const dir = await mkdtemp(join(tmpdir(), 'gw-chrome-'));
  const port = 9222 + Math.floor(Math.random() * 1000);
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
      throw new Error(r.exceptionDetails.text || 'evaluate failed');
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

const SNAPSHOT = `(() => {
  const A = window.LPAxis;
  const tSvg = document.querySelector('#chart svg.axis');
  const aSvg = document.querySelector('#chart svg.amtaxis');
  const wSvg = document.querySelector('#wchart svg.axis');
  const tNow = tSvg && tSvg.querySelector('.nowline');
  const aNow = aSvg && aSvg.querySelector('.nowline');
  const wNow = wSvg && wSvg.querySelector('.nowline');
  const rg = A && A.range();
  const wr = A && A.windRange();
  const labels = (sel) => [...document.querySelectorAll(sel)].map(b => ({
    text: b.textContent.trim(),
    span: b.dataset.span,
    on: b.classList.contains('on'),
    pressed: b.getAttribute('aria-pressed'),
  }));
  const box = el => {
    const r = el.getBoundingClientRect();
    return {x: r.x, y: r.y, w: r.width, h: r.height};
  };
  return {
    mode: A && A.mode,
    range: rg,
    windRange: wr,
    nowX: rg && A.x(rg.now, rg),
    windNowX: wr && A.x(wr.now, wr),
    plotMid: A ? A.L + (A.W - A.L - A.R) / 2 : null,
    W: A && A.W, L: A && A.L, R: A && A.R, padL: A && A.padL, padR: A && A.padR,
    tempLabels: labels('#spant button'),
    windLabels: labels('#wspant button'),
    tempVb: tSvg && tSvg.getAttribute('viewBox'),
    windVb: wSvg && wSvg.getAttribute('viewBox'),
    tempSvg: tSvg && box(tSvg),
    amtSvg: aSvg && box(aSvg),
    windSvg: wSvg && box(wSvg),
    tempNow: tNow && tNow.getBoundingClientRect().x,
    amtNow: aNow && aNow.getBoundingClientRect().x,
    windNow: wNow && wNow.getBoundingClientRect().x,
    tempNowAttr: tNow && tNow.getAttribute('x1'),
    amtNowAttr: aNow && aNow.getAttribute('x1'),
    windNowAttr: wNow && wNow.getAttribute('x1'),
    amtNone: !!document.querySelector('#chart .amtnone'),
    ribbonNow: (() => {
      if (!wSvg) return null;
      const lines = [...wSvg.querySelectorAll('line')].filter(l => l.getAttribute('stroke-dasharray') === '3 2.5');
      return lines.map(l => +l.getAttribute('x1'));
    })(),
  };
})()`;

async function waitForCharts(cdp) {
  const start = Date.now();
  while (Date.now() - start < 45000) {
    const ready = await cdp.eval(`!!(document.querySelector('#chart svg.axis .nowline') && document.querySelector('#wchart svg.axis .nowline') && window.LPAxis)`);
    if (ready) return;
    await new Promise(r => setTimeout(r, 250));
  }
  throw new Error('charts did not render');
}

function checkAligned(snap, span, viewport) {
  assert(snap.range && snap.windRange, `${viewport} ${span}: missing ranges`);
  almost(snap.range.t0, snap.windRange.t0, 0.5, `${viewport} ${span}: t0`);
  almost(snap.range.t1, snap.windRange.t1, 0.5, `${viewport} ${span}: t1`);
  almost(snap.range.now, snap.windRange.now, 0.5, `${viewport} ${span}: now`);
  assert(snap.range.mode === span, `${viewport} ${span}: mode ${snap.range.mode}`);
  assert(snap.windRange.mode === span, `${viewport} ${span}: wind mode ${snap.windRange.mode}`);
  almost(snap.nowX, snap.windNowX, 0.01, `${viewport} ${span}: mapped now x`);
  assert(snap.W === 400, `${viewport}: viewBox width ${snap.W}`);
  assert(snap.L === snap.padL && snap.R === snap.padR, `${viewport}: pad mismatch`);
  assert(String(snap.tempVb).startsWith('0 0 400 '), `${viewport}: temp viewBox ${snap.tempVb}`);
  assert(String(snap.windVb).startsWith('0 0 400 '), `${viewport}: wind viewBox ${snap.windVb}`);
  almost(snap.tempSvg.w, snap.windSvg.w, 0.5, `${viewport} ${span}: svg css width`);
  almost(snap.tempSvg.x, snap.windSvg.x, 0.5, `${viewport} ${span}: svg css left`);
  almost(snap.tempNow, snap.windNow, 1, `${viewport} ${span}: rendered now x`);
  almost(+snap.tempNowAttr, +snap.windNowAttr, 0.05, `${viewport} ${span}: now x1 attr`);
  if (!snap.amtNone) {
    assert(snap.amtSvg, `${viewport} ${span}: missing precip strip`);
    almost(snap.tempSvg.w, snap.amtSvg.w, 0.5, `${viewport} ${span}: strip css width`);
    almost(snap.tempSvg.x, snap.amtSvg.x, 0.5, `${viewport} ${span}: strip css left`);
    almost(snap.tempNow, snap.amtNow, 1, `${viewport} ${span}: strip now x`);
    almost(+snap.tempNowAttr, +snap.amtNowAttr, 0.05, `${viewport} ${span}: strip now x1`);
  }
  if (snap.ribbonNow && snap.ribbonNow.length) {
    snap.ribbonNow.forEach(x => almost(x, +snap.tempNowAttr, 0.05, `${viewport} ${span}: ribbon now`));
  }
  const want = ['48 h', '8 day'];
  assert(snap.tempLabels.map(b => b.text).join('|') === want.join('|'), `${viewport}: temp labels`);
  assert(snap.windLabels.map(b => b.text).join('|') === want.join('|'), `${viewport}: wind labels`);
  const onTemp = snap.tempLabels.find(b => b.on);
  const onWind = snap.windLabels.find(b => b.on);
  assert(onTemp && onWind && onTemp.span === span && onWind.span === span, `${viewport} ${span}: toggles not synced`);
  if (span === '48h') {
    almost(snap.range.t1 - snap.range.t0, 48 * 3600e3, 1, `${viewport}: 48h duration`);
    almost(snap.range.now - snap.range.t0, 24 * 3600e3, 1, `${viewport}: 48h past`);
    almost(snap.range.t1 - snap.range.now, 24 * 3600e3, 1, `${viewport}: 48h future`);
    almost(snap.nowX, snap.plotMid, 0.05, `${viewport}: 48h now at 50%`);
  }
}

async function setViewport(cdp, width, height) {
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width, height, deviceScaleFactor: 1, mobile: width < 500,
  });
}

async function runViewport(cdp, origin, width, height, name) {
  await setViewport(cdp, width, height);
  await cdp.send('Page.navigate', {url: origin + '/index.html'});
  await cdp.eval(`new Promise(r => { if (document.readyState === 'complete') r(); else addEventListener('load', r); })`);
  await waitForCharts(cdp);
  await cdp.eval(`document.querySelector('#spant button[data-span="week"]').click()`);
  await waitForCharts(cdp);
  let snap = await cdp.eval(SNAPSHOT);
  checkAligned(snap, 'week', name);

  await cdp.eval(`document.querySelector('#spant button[data-span="48h"]').click()`);
  await waitForCharts(cdp);
  snap = await cdp.eval(SNAPSHOT);
  checkAligned(snap, '48h', name);

  await cdp.eval(`document.querySelector('#wspant button[data-span="week"]').click()`);
  await waitForCharts(cdp);
  snap = await cdp.eval(SNAPSHOT);
  checkAligned(snap, 'week', name + ' wind-toggle');

  await cdp.eval(`document.querySelector('#wspant button[data-span="48h"]').click()`);
  await waitForCharts(cdp);
  snap = await cdp.eval(SNAPSHOT);
  checkAligned(snap, '48h', name + ' wind-toggle');
  return snap;
}

const {server, origin} = await serve();
const chrome = await launchChrome();
let ws;
try {
  const conn = await connect(chrome.wsUrl);
  ws = conn.ws;
  const desktop = await runViewport(conn.cdp, origin, 1280, 1800, 'desktop');
  const mobile = await runViewport(conn.cdp, origin, 390, 1600, 'mobile');
  console.log(JSON.stringify({
    ok: true,
    desktopNow: {temp: desktop.tempNow, wind: desktop.windNow, dx: Math.abs(desktop.tempNow - desktop.windNow)},
    mobileNow: {temp: mobile.tempNow, wind: mobile.windNow, dx: Math.abs(mobile.tempNow - mobile.windNow)},
  }, null, 2));
} finally {
  try { ws && ws.close(); } catch {}
  chrome.child.kill('SIGKILL');
  server.close();
  await rm(chrome.dir, {recursive: true, force: true});
}
