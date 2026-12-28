#!/usr/bin/env node
// Shared hour scrubber: lookup by viewBox x, and the same X on both charts.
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
  const dir = await mkdtemp(join(tmpdir(), 'gw-scrub-'));
  const port = 9444 + Math.floor(Math.random() * 400);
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
    const ready = await cdp.eval(`!!(document.querySelector('#chart svg.axis .nowline') && document.querySelector('#wchart svg.axis .nowline') && window.LPAxis && window.LPScrub && window.LPHour)`);
    if (ready) return;
    await new Promise(r => setTimeout(r, 250));
  }
  throw new Error('charts did not render');
}

const PROBE = `(() => {
  const A = window.LPAxis, S = window.LPScrub, H = window.LPHour;
  const rg = A.range();
  const HOUR = 3600e3;
  function parseX(sel) {
    const g = document.querySelector(sel);
    const tr = g && g.getAttribute('transform') || '';
    const m = /translate\\(([-0-9.]+)/.exec(tr);
    return {
      vis: g && g.getAttribute('visibility'),
      x: m ? +m[1] : null,
      screen: g && g.getBoundingClientRect().x,
    };
  }
  function readout(sel) {
    const el = document.querySelector(sel);
    return {hidden: !el || el.hidden, text: el ? el.textContent.trim() : ''};
  }
  const pastT = H.localHourStart(rg.now - 5 * HOUR);
  const futT = H.localHourStart(rg.now + 6 * HOUR);
  const pastHour = S.hourAt(A.x(pastT + 20 * 60e3, rg));
  const futHour = S.hourAt(A.x(futT + 20 * 60e3, rg));
  S.show(futHour);
  const shown = {
    hour: S.current(),
    mappedX: S.xOf(futHour),
    temp: parseX('#chart svg.axis .wcross'),
    amt: parseX('#chart svg.amtaxis .wcross'),
    wind: parseX('#wchart .wcross'),
    tempRead: readout('#chart .wread'),
    windRead: readout('#wchart .wread'),
    amtNone: !!document.querySelector('#chart .amtnone'),
    hint: !!(document.querySelector('#chart .whint') && /Drag sideways or hover for an hour/.test(document.querySelector('#chart .whint').textContent)),
    tempPlot: !!document.querySelector('#chart .wplot'),
    touch: getComputedStyle(document.querySelector('#chart .wplot')).touchAction,
  };
  S.hide();
  const hidden = {
    temp: parseX('#chart svg.axis .wcross'),
    amt: parseX('#chart svg.amtaxis .wcross'),
    wind: parseX('#wchart .wcross'),
    tempRead: readout('#chart .wread'),
    windRead: readout('#wchart .wread'),
  };
  return {
    mode: A.mode,
    now: rg.now,
    pastT, futT,
    pastHour, futHour,
    shown, hidden,
  };
})()`;

function checkProbe(probe, span, viewport) {
  assert(probe.mode === span, `${viewport} ${span}: mode ${probe.mode}`);
  assert(probe.pastHour, `${viewport} ${span}: past hour lookup`);
  assert(probe.futHour, `${viewport} ${span}: forecast hour lookup`);
  assert(probe.pastHour.kind === 'measured', `${viewport} ${span}: past kind ${probe.pastHour.kind}`);
  assert(probe.futHour.kind === 'forecast', `${viewport} ${span}: forecast kind ${probe.futHour.kind}`);
  almost(probe.pastHour.t, probe.pastT, 1, `${viewport} ${span}: past hour start`);
  almost(probe.futHour.t, probe.futT, 1, `${viewport} ${span}: forecast hour start`);
  assert(probe.shown.hour && probe.shown.hour.t === probe.futHour.t, `${viewport} ${span}: current hour`);
  assert(probe.shown.temp.vis === 'visible' && probe.shown.wind.vis === 'visible', `${viewport} ${span}: hour lines visible`);
  almost(probe.shown.temp.x, probe.shown.wind.x, 0.05, `${viewport} ${span}: synced viewBox x`);
  almost(probe.shown.temp.x, probe.shown.mappedX, 0.05, `${viewport} ${span}: temp x matches lookup`);
  almost(probe.shown.temp.screen, probe.shown.wind.screen, 1.5, `${viewport} ${span}: synced screen x`);
  if (!probe.shown.amtNone) {
    assert(probe.shown.amt.vis === 'visible', `${viewport} ${span}: strip hour line visible`);
    almost(probe.shown.temp.x, probe.shown.amt.x, 0.05, `${viewport} ${span}: strip synced viewBox x`);
    almost(probe.shown.temp.screen, probe.shown.amt.screen, 1.5, `${viewport} ${span}: strip synced screen x`);
  }
  assert(!probe.shown.tempRead.hidden && probe.shown.tempRead.text, `${viewport} ${span}: temp readout`);
  assert(!probe.shown.windRead.hidden && probe.shown.windRead.text, `${viewport} ${span}: wind readout`);
  assert(/forecast/i.test(probe.shown.tempRead.text), `${viewport} ${span}: temp readout kind`);
  assert(/°/.test(probe.shown.tempRead.text), `${viewport} ${span}: temp readout degrees`);
  assert(/(rain|snow|mix) \d+%/i.test(probe.shown.tempRead.text), `${viewport} ${span}: temp readout precip % ${probe.shown.tempRead.text}`);
  assert(probe.shown.hint, `${viewport} ${span}: temp hint`);
  assert(probe.shown.tempPlot, `${viewport} ${span}: temp plot wrapper`);
  assert(/pan-y/.test(probe.shown.touch), `${viewport} ${span}: touch-action ${probe.shown.touch}`);
  assert(probe.hidden.temp.vis === 'hidden' && probe.hidden.wind.vis === 'hidden', `${viewport} ${span}: hide clears lines`);
  if (!probe.shown.amtNone) assert(probe.hidden.amt.vis === 'hidden', `${viewport} ${span}: hide clears strip line`);
  assert(probe.hidden.tempRead.hidden && probe.hidden.windRead.hidden, `${viewport} ${span}: hide clears readouts`);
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
  checkProbe(await cdp.eval(PROBE), 'week', name);

  await cdp.eval(`document.querySelector('#spant button[data-span="48h"]').click()`);
  await waitForCharts(cdp);
  checkProbe(await cdp.eval(PROBE), '48h', name);
}

const {server, origin} = await serve();
const chrome = await launchChrome();
let ws;
try {
  const conn = await connect(chrome.wsUrl);
  ws = conn.ws;
  await runViewport(conn.cdp, origin, 1280, 1800, 'desktop');
  await runViewport(conn.cdp, origin, 390, 1600, 'mobile');
  console.log(JSON.stringify({ok: true, tests: ['hour lookup', 'synced X', '48h', '8 day', 'desktop', 'mobile']}, null, 2));
} finally {
  try { ws && ws.close(); } catch {}
  chrome.child.kill('SIGKILL');
  await new Promise(r => chrome.child.once('exit', r));
  server.close();
  await rm(chrome.dir, {recursive: true, force: true}).catch(() => {});
}
