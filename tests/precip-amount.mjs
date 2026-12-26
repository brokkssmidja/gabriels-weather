#!/usr/bin/env node
// Rain/snow split, strip totals, empty collapse, and hour readout amounts.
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
  const dir = await mkdtemp(join(tmpdir(), 'gw-precip-'));
  const port = 9555 + Math.floor(Math.random() * 400);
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
    const ready = await cdp.eval(`!!(document.querySelector('#chart svg.axis .nowline') && window.LPAxis && window.wxSplitPrecip && window.GBFc)`);
    if (ready) return;
    await new Promise(r => setTimeout(r, 250));
  }
  throw new Error('charts did not render');
}

const UNIT = `(() => {
  const split = window.wxSplitPrecip;
  const rainOnly = split(0.40, 0);
  const snowOnly = split(0.30, 3.0);
  const mixed = split(0.40, 1.0);
  const drySnow = split(0.20, 3.0);
  const tinySnow = split(0.25, 0.02);
  const H = 3600e3, t0 = Date.UTC(2026, 0, 1, 0);
  const fc = {
    qpf: [
      {t0, t1: t0 + 6*H, inches: 0.40},
      {t0: t0 + 6*H, t1: t0 + 12*H, inches: 0.30},
      {t0: t0 + 12*H, t1: t0 + 18*H, inches: 0.40},
    ],
    snow: [
      {t0, t1: t0 + 6*H, inches: 0},
      {t0: t0 + 6*H, t1: t0 + 12*H, inches: 3.0},
      {t0: t0 + 12*H, t1: t0 + 18*H, inches: 1.0},
    ],
  };
  const tot = wxPrecipSplitTotals(fc, t0, t0 + 18*H);
  const half = wxPrecipSplitTotals(fc, t0, t0 + 6*H);
  const textBoth = wxPrecipTotalsText('Next 24 h', {rain: 0.40, snow: 3.5});
  const textSnow = wxPrecipTotalsText('Next 24 h', {rain: 0, snow: 3.5});
  const textRain = wxPrecipTotalsText('Next 8 days', {rain: 0.40, snow: 0});
  const textNone = wxPrecipTotalsText('Next 24 h', {rain: 0, snow: 0});
  const headSnow = wxSnowStripHead('Next 8 days', {rain: 0, snow: 12.2});
  const headBoth = wxSnowStripHead('Next 24 h', {rain: 0.40, snow: 3.5});
  return {rainOnly, snowOnly, mixed, drySnow, tinySnow, tot, half, textBoth, textSnow, textRain, textNone, headSnow, headBoth};
})()`;

function checkUnit(u) {
  almost(u.rainOnly.rain, 0.40, 1e-9, 'rain-only rain');
  almost(u.rainOnly.snow, 0, 1e-9, 'rain-only snow');
  almost(u.snowOnly.rain, 0, 1e-9, 'snow-only leftover rain');
  almost(u.snowOnly.snow, 3.0, 1e-9, 'snow-only snow');
  almost(u.drySnow.rain, 0, 1e-9, 'dry snow leftover rain');
  assert(u.mixed.snow >= 1.0 - 1e-9, 'mixed keeps snow');
  assert(u.mixed.rain > 0.2, `mixed leftover rain ${u.mixed.rain}`);
  almost(u.tinySnow.rain, 0.25, 1e-9, 'trace snow stays rain');
  almost(u.half.rain, 0.40, 1e-6, 'first-block rain total');
  almost(u.half.snow, 0, 1e-6, 'first-block snow total');
  almost(u.tot.snow, 4.0, 1e-6, 'snow total');
  almost(u.tot.rain, 0.40 + 0 + 0.30, 1e-6, 'split rain total');
  assert(u.textBoth === 'Next 24 h: 0.40" rain · 3.5" snow', `both text ${u.textBoth}`);
  assert(u.textSnow === 'Next 24 h: 3.5" snow', `snow text ${u.textSnow}`);
  assert(u.textRain === 'Next 8 days: 0.40" rain', `rain text ${u.textRain}`);
  assert(u.textNone === '', `none text ${u.textNone}`);
  assert(u.headSnow === 'Snow next 8 days: 12.2"', `snow head ${u.headSnow}`);
  assert(u.headBoth === 'Snow next 24 h: 3.5" · 0.40" rain', `both head ${u.headBoth}`);
}

const LIVE = `(() => {
  const A = LPAxis, rg = A.range();
  const strip = document.querySelector('#chart .amtstrip');
  const svg = document.querySelector('#chart svg.amtaxis');
  const none = document.querySelector('#chart .amtnone');
  const hd = document.querySelector('#chart .amthd');
  const lg = document.querySelector('#chart .amtlg');
  const how = document.querySelector('#chart .amthow');
  const bars = svg ? [...svg.querySelectorAll('rect')].filter(r => {
    const f = r.getAttribute('fill') || '';
    return f === '#2b7bd6' || f === '#e8f4ff';
  }).map(r => r.getAttribute('fill')) : [];
  const win = rg.mode === '48h'
    ? {start: rg.now, end: rg.now + 24*3600e3, label: 'Next 24 h'}
    : {start: rg.now, end: rg.t1, label: 'Next 8 days'};
  const tot = wxPrecipSplitTotals(GBFc, win.start, win.end);
  const weekSnow = wxPrecipSplitTotals(GBFc, rg.now, rg.now + 8*24*3600e3).snow;
  const futHour = LPScrub.hours().find(h => h.kind === 'forecast' && h.t >= rg.now + 2*3600e3);
  if (futHour) LPScrub.show(futHour);
  const read = document.querySelector('#chart .wread');
  const hourAmt = futHour ? wxPrecip(GBFc, futHour.t, LPHour.nextHourStart(futHour.t)) : null;
  const split = hourAmt ? wxSplitPrecip(hourAmt.rain, hourAmt.snow) : null;
  const soFar = futHour ? wxPrecipSplitTotals(GBFc, rg.now, LPHour.nextHourStart(futHour.t)) : null;
  const cum = svg && svg.querySelector('.snowcum');
  const cumLab = svg && svg.querySelector('.snowcumlab');
  const dayLabs = svg ? [...svg.querySelectorAll('.amtday')].map(t => t.textContent.trim()) : [];
  const banner = document.getElementById('snowban');
  return {
    mode: A.mode,
    hasStrip: !!strip,
    hasSvg: !!svg,
    none: none && none.textContent.trim(),
    head: hd && hd.textContent.trim(),
    legend: lg && lg.textContent.trim(),
    how: how && how.textContent.replace(/\\s+/g, ' ').trim(),
    bars,
    tot,
    weekSnow,
    expectHead: wxSnowStripHead(win.label, tot),
    read: read && !read.hidden ? read.textContent.trim() : '',
    split,
    soFar,
    stripH: svg ? svg.getBoundingClientRect().height : 0,
    viewH: svg ? +((svg.getAttribute('viewBox') || '').split(' ')[3] || 0) : 0,
    snowBars: bars.filter(f => f === '#e8f4ff').length,
    rainBars: bars.filter(f => f === '#2b7bd6').length,
    hasCum: !!cum,
    cumLab: cumLab && cumLab.textContent.trim(),
    dayLabs,
    bannerHidden: !banner || banner.hidden,
    banner: banner && !banner.hidden ? banner.textContent.trim() : '',
  };
})()`;

function checkLive(live, span, viewport) {
  assert(live.mode === span, `${viewport} ${span}: mode`);
  assert(live.hasStrip, `${viewport} ${span}: strip missing`);
  if (live.none) {
    assert(/No rain or snow forecast/.test(live.none), `${viewport} ${span}: empty copy`);
    return;
  }
  assert(live.hasSvg, `${viewport} ${span}: strip svg`);
  assert(live.legend === 'Rain, inches of water · Snow, inches of snow', `${viewport} ${span}: legend ${live.legend}`);
  assert(/snow-to-liquid ratio/.test(live.how || ''), `${viewport} ${span}: how this works`);
  if (live.expectHead) assert(live.head === live.expectHead, `${viewport} ${span}: header ${live.head} vs ${live.expectHead}`);
  if (live.tot.rain < 0.01) assert(!/rain/.test(live.head || ''), `${viewport} ${span}: zero rain hidden`);
  if (live.tot.snow < 0.1) assert(!/snow/.test(live.head || ''), `${viewport} ${span}: zero snow hidden`);
  assert(live.bars.length > 0, `${viewport} ${span}: amount bars`);
  if (live.tot.snow >= 0.1) {
    assert(live.hasCum, `${viewport} ${span}: cumulative snow line`);
    assert(live.cumLab && /"/.test(live.cumLab), `${viewport} ${span}: cumulative label ${live.cumLab}`);
  }
  if (live.weekSnow >= 2) {
    assert(!live.bannerHidden, `${viewport} ${span}: snow banner visible`);
    assert(/snow/i.test(live.banner), `${viewport} ${span}: banner text ${live.banner}`);
    assert(live.viewH >= 140, `${viewport} ${span}: storm strip viewBox ${live.viewH}`);
  } else {
    assert(live.bannerHidden, `${viewport} ${span}: snow banner hidden`);
  }
  if (viewport === 'mobile') {
    if (live.weekSnow >= 2) assert(live.stripH >= 110 && live.stripH <= 210, `${viewport} ${span}: storm strip height ${live.stripH}`);
    else assert(live.stripH >= 50 && live.stripH <= 120, `${viewport} ${span}: strip height ${live.stripH}`);
  }
  if (live.split && (live.split.snow >= 0.05 || live.split.rain >= 0.01)) {
    if (live.split.snow >= 0.05) {
      assert(/❄️/.test(live.read), `${viewport} ${span}: readout snow ${live.read}`);
      assert(/so far/.test(live.read), `${viewport} ${span}: readout snow total ${live.read}`);
    }
    if (live.split.rain >= 0.01) {
      assert(/rain/.test(live.read), `${viewport} ${span}: readout rain ${live.read}`);
      assert(/so far/.test(live.read), `${viewport} ${span}: readout rain total ${live.read}`);
    }
  }
}

const EMPTY = `(() => {
  (GBFc.qpf || []).forEach(b => { b.inches = 0; });
  (GBFc.snow || []).forEach(b => { b.inches = 0; });
  (GBFc.ice || []).forEach(b => { b.inches = 0; });
  redrawForecastChart();
  const none = document.querySelector('#chart .amtnone');
  return {
    none: none && none.textContent.trim(),
    svg: !!document.querySelector('#chart svg.amtaxis'),
    head: !!document.querySelector('#chart .amthd'),
  };
})()`;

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
  checkUnit(await cdp.eval(UNIT));

  await cdp.eval(`document.querySelector('#spant button[data-span="48h"]').click()`);
  await waitForCharts(cdp);
  const live48 = await cdp.eval(LIVE);
  checkLive(live48, '48h', name);

  await cdp.eval(`document.querySelector('#spant button[data-span="week"]').click()`);
  await waitForCharts(cdp);
  const liveWeek = await cdp.eval(LIVE);
  checkLive(liveWeek, 'week', name);

  const empty = await cdp.eval(EMPTY);
  assert(empty.none === 'No rain or snow forecast', `${name}: empty collapse ${empty.none}`);
  assert(!empty.svg && !empty.head, `${name}: empty strip still drawn`);
  const bannerGone = await cdp.eval(`!document.getElementById('snowban') || document.getElementById('snowban').hidden`);
  assert(bannerGone, `${name}: banner hidden when snow cleared`);
  return {live48, liveWeek};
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
    desktop48: desktop.live48.head || desktop.live48.none,
    mobile48: mobile.live48.head || mobile.live48.none,
    mobileWeek: mobile.liveWeek.head || mobile.liveWeek.none,
    mobileSnowBars: mobile.live48.snowBars,
    mobileStripH: mobile.live48.stripH,
  }, null, 2));
} finally {
  try { ws && ws.close(); } catch {}
  chrome.child.kill('SIGKILL');
  await new Promise(r => chrome.child.once('exit', r));
  server.close();
  await rm(chrome.dir, {recursive: true, force: true}).catch(() => {});
}
