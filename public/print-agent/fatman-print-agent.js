/* Fatman print agent (14 Dec 2026)

   Runs in the background on the counter PC. The till, open in Chrome on the same PC, hands it each kitchen
   slip; the agent sends the slip straight to the kitchen's network printer (ESC/POS over TCP, port 9100)
   and answers whether the printer took it. When it did not, the till prints that slip at the counter
   instead, so no slip is lost.

   It listens on 127.0.0.1 only, so nothing else on the network can reach it, and it takes jobs only from
   the till's own site. It needs Node.js 18 or newer and nothing else.

   GET  /status                              the agent is running: { ok, agent, version }
   POST /check  { host, port }               can the printer be reached (and has it paper)? nothing prints
   POST /print  { host, port, cols, lines }  print one slip, then cut the paper

   A line is { l, r, a, s, b, i } (left text, right text, align l/c, size n/h/w/x/xx, bold, indent),
   { rule: 1 } for a dashed line, or { feed: n }. Install and update: install.ps1 in this folder. */
'use strict';
const http = require('http');
const net = require('net');
const fs = require('fs');
const path = require('path');

const VERSION = '1.0.0';
const PORT = Number(process.env.FATMAN_AGENT_PORT) || 17321;
const ORIGINS = ['https://fatman-pos.greenwich.edu.pk'].concat(
  String(process.env.FATMAN_AGENT_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean));
const TEST = process.env.FATMAN_AGENT_TEST === '1';   // allows a printer on 127.0.0.1, for testing on one PC
const LOG = path.join(__dirname, 'agent.log');
const CONNECT_MS = 3000, STATUS_MS = 700, JOB_MS = 10000;

function log(msg) {
  const line = new Date().toISOString() + ' ' + msg + '\n';
  try {
    if (fs.existsSync(LOG) && fs.statSync(LOG).size > 1024 * 1024) fs.renameSync(LOG, LOG + '.1');
    fs.appendFileSync(LOG, line);
  } catch (e) { /* a log that cannot be written does not stop the printing */ }
}

/* ---- where a slip may go: a printer's IPv4 address on the shop's network, on a raw printing port ---- */
function okHost(h) {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(String(h || ''));
  if (!m) return false;
  const a = m.slice(1).map(Number);
  if (a.some((n) => n > 255) || a[0] === 0 || a[0] >= 224) return false;
  if (a[0] === 127) return TEST;
  return true;
}
function okPort(p) { return Number.isInteger(p) && p >= 9100 && p <= 9109; }

/* ---- ESC/POS ---- */
const ESC = 0x1b, GS = 0x1d;
const SIZE = { n: [0x00, 1], h: [0x01, 1], w: [0x11, 2], x: [0x22, 3], xx: [0x33, 4] };
/* the printer's own character set has no Urdu and few accents: é becomes e, and anything it cannot show becomes ? */
function ascii(s) {
  return String(s == null ? '' : s).normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .replace(/[×✕]/g, 'x').replace(/[·•]/g, '-').replace(/»/g, '>>').replace(/«/g, '<<')
    .replace(/[–—−]/g, '-').replace(/[‘’]/g, "'").replace(/[“”]/g, '"')
    .replace(/…/g, '...').replace(/\s+/g, ' ').replace(/[^\x20-\x7e]/g, '?');
}
function wrap(text, width) {
  const out = [];
  let line = '';
  text.split(' ').filter(Boolean).forEach((word) => {
    let w = word;
    while (w.length > width) { if (line) { out.push(line); line = ''; } out.push(w.slice(0, width)); w = w.slice(width); }
    if (!w) return;
    if (!line) line = w;
    else if (line.length + 1 + w.length <= width) line += ' ' + w;
    else { out.push(line); line = w; }
  });
  if (line) out.push(line);
  return out.length ? out : [''];
}
function render(job) {
  const cols = job.cols;
  const parts = [Buffer.from([ESC, 0x40, ESC, 0x74, 0x00])];   // reset, PC437
  const put = (bytes) => parts.push(Buffer.from(bytes));
  const text = (s) => parts.push(Buffer.from(s + '\n', 'latin1'));
  job.lines.forEach((ln) => {
    if (ln.rule) { put([ESC, 0x61, 0, GS, 0x21, 0, ESC, 0x45, 0]); text('-'.repeat(cols)); return; }
    if (ln.feed) { put([ESC, 0x64, Math.min(6, ln.feed | 0)]); return; }
    const size = SIZE[ln.s] || SIZE.n, width = Math.max(8, Math.floor(cols / size[1]));
    const ind = ' '.repeat(Math.min(8, Math.max(0, ln.i | 0)));
    const left = ascii(ln.l).trim(), right = ascii(ln.r).trim();
    let rows;
    if (right) {
      const room = Math.max(4, width - ind.length - right.length - 1);
      rows = wrap(left, room).map((p, k) => k ? ind + p : ind + p + ' '.repeat(Math.max(1, width - ind.length - p.length - right.length)) + right);
    } else rows = wrap(left, width - ind.length).map((p) => ind + p);
    put([ESC, 0x61, ln.a === 'c' && !right ? 1 : 0, GS, 0x21, size[0], ESC, 0x45, ln.b ? 1 : 0]);
    rows.forEach(text);
  });
  put([GS, 0x21, 0, ESC, 0x45, 0, ESC, 0x61, 0, ESC, 0x64, 4, GS, 0x56, 0x42, 0x00]);   // feed, then cut
  return Buffer.concat(parts);
}
function badJob(j) {
  if (!j || !Array.isArray(j.lines) || !j.lines.length || j.lines.length > 300) return true;
  if (!Number.isInteger(j.cols) || j.cols < 24 || j.cols > 64) return true;
  return j.lines.some((ln) => !ln || typeof ln !== 'object' || String(ln.l || '').length > 400 || String(ln.r || '').length > 60);
}

/* ---- one connection to the printer: ask how it is (paper, cover), then send the slip if there is one.
   The status questions are DLE EOT 4 (paper roll) and DLE EOT 2 (why it is offline). A printer that does
   not answer them still prints: its status is then unknown. ---- */
function talk(host, port, data) {
  return new Promise((resolve) => {
    let done = false, got = [], sent = false;
    const sock = net.createConnection({ host, port });
    const end = (r) => { if (done) return; done = true; clearTimeout(tAll); clearTimeout(tConn); sock.destroy(); resolve(r); };
    const tConn = setTimeout(() => end({ ok: false, error: 'unreachable' }), CONNECT_MS);
    const tAll = setTimeout(() => end({ ok: false, error: 'timeout' }), JOB_MS);
    sock.on('error', (e) => end({ ok: false, error: e && e.code === 'ECONNREFUSED' ? 'refused' : 'unreachable' }));
    sock.on('data', (b) => { got = got.concat(Array.from(b)); });
    sock.on('connect', () => {
      clearTimeout(tConn);
      sock.write(Buffer.from([0x10, 0x04, 0x04, 0x10, 0x04, 0x02]));
      setTimeout(() => {
        const ok = (b) => b !== undefined && (b & 0x93) === 0x12;
        const roll = got[0], why = got[1];
        let paper = 'unknown';
        if (ok(roll)) paper = (roll & 0x60) === 0x60 ? 'out' : (roll & 0x0c) === 0x0c ? 'near_end' : 'ok';
        if (paper === 'out' || (ok(why) && (why & 0x20))) return end({ ok: false, error: 'paper_out' });
        if (ok(why) && (why & 0x04)) return end({ ok: false, error: 'cover_open' });
        if (!data) return end({ ok: true, paper });
        sent = true;
        sock.end(data, () => end({ ok: true, paper }));
      }, STATUS_MS);
    });
    sock.on('close', () => end(sent ? { ok: true, paper: 'unknown' } : { ok: false, error: 'unreachable' }));
  });
}
/* one job at a time per printer, so two slips never mix */
const queues = new Map();
function inTurn(key, fn) {
  const prev = queues.get(key) || Promise.resolve();
  const next = prev.then(fn, fn);
  queues.set(key, next.catch(() => {}));
  return next;
}

/* ---- the HTTP side, for the till ---- */
function reply(res, code, head, body) { res.writeHead(code, head); res.end(JSON.stringify(body)); }
const server = http.createServer((req, res) => {
  const origin = req.headers.origin || '';
  const head = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' };
  const hostOk = new RegExp('^(127\\.0\\.0\\.1|localhost):' + PORT + '$').test(String(req.headers.host || ''));
  if (!hostOk) return reply(res, 403, head, { ok: false, error: 'host' });
  if (origin) {
    if (!ORIGINS.includes(origin)) return reply(res, 403, head, { ok: false, error: 'origin' });
    head['Access-Control-Allow-Origin'] = origin;
    head.Vary = 'Origin';
  }
  if (req.method === 'OPTIONS') {
    head['Access-Control-Allow-Methods'] = 'GET, POST, OPTIONS';
    head['Access-Control-Allow-Headers'] = 'Content-Type';
    head['Access-Control-Allow-Private-Network'] = 'true';
    head['Access-Control-Max-Age'] = '600';
    res.writeHead(204, head); return res.end();
  }
  const url = String(req.url || '').split('?')[0];
  if (req.method === 'GET' && url === '/status') return reply(res, 200, head, { ok: true, agent: 'fatman-print-agent', version: VERSION });
  if (req.method !== 'POST' || (url !== '/print' && url !== '/check')) return reply(res, 404, head, { ok: false, error: 'not_found' });
  if (!origin) return reply(res, 403, head, { ok: false, error: 'origin' });   // jobs come from the till's page only
  let size = 0, body = '';
  req.on('data', (c) => { size += c.length; if (size > 64 * 1024) { req.destroy(); return; } body += c; });
  req.on('end', () => {
    let j;
    try { j = JSON.parse(body); } catch (e) { return reply(res, 400, head, { ok: false, error: 'bad_job' }); }
    const host = String(j.host || ''), port = Number(j.port) || 9100;
    if (!okHost(host) || !okPort(port)) return reply(res, 400, head, { ok: false, error: 'host' });
    if (url === '/print' && badJob(j)) return reply(res, 400, head, { ok: false, error: 'bad_job' });
    const data = url === '/print' ? render(j) : null;
    inTurn(host + ':' + port, () => talk(host, port, data)).then((r) => {
      if (url === '/print' || !r.ok) log(url.slice(1) + ' ' + host + ':' + port + ' ' + (r.ok ? 'ok' + (data ? ' ' + data.length + ' bytes' : '') + ', paper ' + r.paper : r.error));
      reply(res, 200, head, r);
    });
  });
});
server.on('error', (e) => {
  if (e && e.code === 'EADDRINUSE') { log('another copy is already running on port ' + PORT); process.exit(0); }
  log('stopped: ' + (e && e.message)); process.exit(1);
});
server.listen(PORT, '127.0.0.1', () => log('started v' + VERSION + ' on 127.0.0.1:' + PORT + (TEST ? ' (test mode)' : '')));
