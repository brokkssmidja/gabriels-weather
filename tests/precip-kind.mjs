#!/usr/bin/env node
// Rain / snow / mix labels for the temperature-chart precip probability.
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
  const dir = await mkdtemp(join(tmpdir(), 'gw-kind-'));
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
    const ready = await cdp.eval(`!!(document.querySelector('#chart svg.axis .nowline') && window.LPAxis && window.wxPrecipKind && window.GBFc && window.LPScrub)`);
    if (ready) return;
    await new Promise(r => setTimeout(r, 250));
  }
  throw new Error('charts did not render');
}

const UNIT = `(() => {
  const k = window.wxPrecipKind;
  return {
    rainWarm: k({temp: 48, shortForecast: 'Rain', snow: 0, rain: 0.12}),
    rainShower: k({temp: 30, shortForecast: 'Chance Rain Showers', snow: 0, rain: 0.04}),
    rainDrizzle: k({temp: 34, shortForecast: 'Drizzle', snow: 0, rain: 0.02}),
    rainCloudyWarm: k({temp: 40, shortForecast: 'Cloudy', snow: 0, rain: 0}),
    snowAmt: k({temp: 27, shortForecast: 'Cloudy', snow: 0.8, rain: 0}),
    snowText: k({temp: 29, shortForecast: 'Snow', snow: 0, rain: 0}),
    flurries: k({temp: 31, shortForecast: 'Chance Snow Flurries', snow: 0, rain: 0}),
    blizzard: k({temp: 18, shortForecast: 'Blizzard', snow: 0, rain: 0}),
    freezingCloudy: k({temp: 27, shortForecast: 'Mostly Cloudy', snow: 0, rain: 0}),
    freezingEdge: k({temp: 32, shortForecast: 'Overcast', snow: 0, rain: 0}),
    snowWarmText: k({temp: 36, shortForecast: 'Chance Snow', snow: 0, rain: 0}),
    mixAmt: k({temp: 33, shortForecast: 'Cloudy', snow: 0.4, rain: 0.08}),
    sleet: k({temp: 31, shortForecast: 'Sleet', snow: 0, rain: 0}),
    freezingRain: k({temp: 30, shortForecast: 'Freezing Rain', snow: 0, rain: 0.05}),
    wintry: k({temp: 29, shortForecast: 'Wintry Mix', snow: 0, rain: 0}),
    rainAndSnow: k({temp: 32, shortForecast: 'Chance Rain And Snow', snow: 0, rain: 0}),
    snowAndRain: k({temp: 33, shortForecast: 'Snow And Rain', snow: 0, rain: 0}),
  };
})()`;

function checkUnit(u) {
  const expect = {
    rainWarm: 'rain',
    rainShower: 'rain',
    rainDrizzle: 'rain',
    rainCloudyWarm: 'rain',
    snowAmt: 'snow',
    snowText: 'snow',
    flurries: 'snow',
    blizzard: 'snow',
    freezingCloudy: 'snow',
    freezingEdge: 'snow',
    snowWarmText: 'snow',
    mixAmt: 'mix',
    sleet: 'mix',
    freezingRain: 'mix',
    wintry: 'mix',
    rainAndSnow: 'mix',
    snowAndRain: 'mix',
  };
  for (const [name, want] of Object.entries(expect)) {
    assert(u[name] === want, `${name}: got ${u[name]}, want ${want}`);
  }
}

const PAGE = `(() => {
  const heading = document.querySelector('#outlook h2');
  const hourly = document.querySelector('.c.chart b');
  const tempLegend = document.querySelector('#chart .lg');
  const n12Legend = document.querySelector('#n12 .lg');
  return {
    heading: heading && heading.textContent.trim(),
    hourly: hourly && hourly.textContent.trim(),
    tempLegend: tempLegend && tempLegend.textContent.replace(/\\s+/g, ' ').trim(),
    n12Legend: n12Legend && n12Legend.textContent.replace(/\\s+/g, ' ').trim(),
  };
})()`;

const READOUT = `(() => {
  const A = LPAxis, rg = A.range();
  const hour = LPScrub.hours().find(h => h.kind === 'forecast' && h.t >= rg.now + 2*3600e3);
  if (!hour) return {error: 'no forecast hour'};
  const period = (GBFc.hourly || []).find(h => Date.parse(h.startTime) === hour.t)
    || (GBFc.hourly || []).find(h => LPHour.localHourStart(Date.parse(h.startTime)) === hour.t);
  if (!period) return {error: 'no period'};
  const end = LPHour.nextHourStart(hour.t);
  const paint = (patch, qpf, snow) => {
    Object.assign(period, patch);
    GBFc.qpf = [{t0: hour.t, t1: end, inches: qpf}];
    GBFc.snow = [{t0: hour.t, t1: end, inches: snow}];
    GBFc.ice = [];
    LPScrub.show(hour);
    const read = document.querySelector('#chart .wread');
    return read && !read.hidden ? read.textContent.trim() : '';
  };
  return {
    snow: paint({temperature: 27, shortForecast: 'Snow', probabilityOfPrecipitation: {value: 96}}, 0.20, 2.0),
    mix: paint({temperature: 33, shortForecast: 'Rain And Snow', probabilityOfPrecipitation: {value: 70}}, 0.30, 0.6),
    rain: paint({temperature: 48, shortForecast: 'Rain', probabilityOfPrecipitation: {value: 40}}, 0.15, 0),
    freezingCloudy: paint({temperature: 27, shortForecast: 'Mostly Cloudy', probabilityOfPrecipitation: {value: 96}}, 0, 0),
  };
})()`;

function checkPage(page) {
  assert(page.heading === 'Temp, precip & cloud', `heading ${page.heading}`);
  assert(/temp, precip, cloud cover/i.test(page.hourly || ''), `hourly subtitle ${page.hourly}`);
  assert(/Precip %/.test(page.tempLegend || ''), `temp legend ${page.tempLegend}`);
  assert(!/Rain %/.test(page.tempLegend || ''), `temp legend still says Rain %: ${page.tempLegend}`);
  assert(/Precip %/.test(page.n12Legend || ''), `next12 legend ${page.n12Legend}`);
  assert(!/Rain %/.test(page.n12Legend || ''), `next12 legend still says Rain %: ${page.n12Legend}`);
}

function checkReadout(r) {
  assert(!r.error, r.error || 'readout');
  assert(/snow 96%/i.test(r.snow), `snow readout ${r.snow}`);
  assert(!/\brain 96%/i.test(r.snow), `snow hour still says rain: ${r.snow}`);
  assert(/27°/.test(r.snow), `snow readout temp ${r.snow}`);
  assert(/mix 70%/i.test(r.mix), `mix readout ${r.mix}`);
  assert(/rain 40%/i.test(r.rain), `rain readout ${r.rain}`);
  assert(/snow 96%/i.test(r.freezingCloudy), `freezing cloudy readout ${r.freezingCloudy}`);
  assert(!/\brain 96%/i.test(r.freezingCloudy), `freezing cloudy still says rain: ${r.freezingCloudy}`);
}

const {server, origin} = await serve();
const chrome = await launchChrome();
let ws;
try {
  const conn = await connect(chrome.wsUrl);
  ws = conn.ws;
  await conn.cdp.send('Page.navigate', {url: origin + '/index.html'});
  await conn.cdp.eval(`new Promise(r => { if (document.readyState === 'complete') r(); else addEventListener('load', r); })`);
  await waitForCharts(conn.cdp);
  checkUnit(await conn.cdp.eval(UNIT));
  checkPage(await conn.cdp.eval(PAGE));
  checkReadout(await conn.cdp.eval(READOUT));
  console.log(JSON.stringify({ok: true, tests: ['rain', 'snow', 'mix', 'legend', 'readout']}, null, 2));
} finally {
  try { ws && ws.close(); } catch {}
  chrome.child.kill('SIGKILL');
  await new Promise(r => chrome.child.once('exit', r));
  server.close();
  await rm(chrome.dir, {recursive: true, force: true}).catch(() => {});
}
