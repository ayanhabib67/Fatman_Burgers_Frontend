/* FATMAN POS — gas on the scale (11 Dec 2026).
   The gas cylinders stand on a scale (ANYLOAD AN204) wired by a USB-RS232 cable to a till's computer.
   Chrome reads the scale itself (Web Serial: Chrome or Edge on a computer, over https or localhost).
   - Every till shows the live weight in its top bar, and whether the gas is burning.
   - The till with the scale sends one row a minute (the minute's median weight) and the live weight
     every 15 seconds. While the internet is down the rows wait on this device (a week of them).
   - The owner's Gas tab: a day's timeline of on and off, gas used each hour, the off breaks during the
     day, cylinders put on or taken off, the last 30 days, and the usual day.
   The scale: 9600 baud, 8N1, continuous output. Toledo continuous frames (STX, 3 status bytes, 6-digit
   weight, 6-digit tare, CR) are read, and so are plain text lines with a weight ("ST,GS,+ 110.7kg"). */
(function () {
'use strict';
var T = window.FATMAN_TILL;
if (!T) return;

var MIN = 60000;
var CHEV_L = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
var CHEV_R = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M9 5l7 7-7 7" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
var Q_KEY = 'fatman_gas_queue_v1';
var Q_MAX = 7 * 24 * 60;
var LB = 0.45359237;
var SERIAL = !!(navigator.serial && window.isSecureContext);
var SERIAL_OPTS = { baudRate: 9600, dataBits: 8, parity: 'none', stopBits: 1, bufferSize: 4096 };

var g = {
  port: null, reader: null, on: false, busy: false, stop: false, err: '',
  live: null,          /* {w, st, at}: this till's own scale */
  remote: null,        /* {w, st, age0, askedAt, by}: the server's live weight, for a till with no scale */
  burning: null,       /* the server's answer: is the gas burning now */
  minute: null, sending: false, lastSend: 0, lastAsk: 0, paintAt: 0,
  rep: null, day: '', loading: false, repAt: 0
};

function r3(v) { return Math.round(v * 1000) / 1000; }
function esc(s) { return T.esc(s); }
function $(id) { return T.$(id); }

/* ---------- the queue of finished minutes ---------- */
function readQ() { try { var q = JSON.parse(localStorage.getItem(Q_KEY) || '[]'); return Array.isArray(q) ? q : []; } catch { return []; } }
function writeQ(q) { try { localStorage.setItem(Q_KEY, JSON.stringify(q.slice(-Q_MAX))); } catch {} }

/* ---------- the scales (18 Dec 2026: more than one on a till) ----------
   Every serial port this till may use is opened and listened to, and what a port sends says which scale it is:
   Toledo frames (the ANYLOAD under the gas cylinders) are the gas scale; '=' frames with the digits in reverse
   order are the stock scale, which the Stock page reads. Nothing is ever sent to a scale. */
var P = [];          /* open ports: {port, reader, kind: '' | 'gas' | 'weigh', stop, buf} */
var opening = 0;
var W = { on: false, err: '', live: null, recent: [], step: 0, paintAt: 0, emptyAt: 0 };   /* the stock scale; emptyAt: when it last read about zero */
function entryOf(port) { for (var i = 0; i < P.length; i++) if (P[i].port === port) return P[i]; return null; }
function entryKind(k) { for (var i = 0; i < P.length; i++) if (P[i].kind === k) return P[i]; return null; }
function flags() {
  var ge = entryKind('gas');
  g.on = !!ge; g.port = ge ? ge.port : null; g.reader = ge ? ge.reader : null; g.busy = opening > 0 && !g.on;
  W.on = !!entryKind('weigh');
}
function connect() {
  if (!SERIAL) { T.toast('Open the till in Chrome on the computer the scale is plugged into', 4000); return; }
  navigator.serial.requestPort().then(function (port) {
    if (entryOf(port)) { T.toast('That scale is connected already'); return; }
    open(port);
  }, function (e) {
    if (e && e.name !== 'NotFoundError') T.toast('Could not open the scale: ' + e.message, 4000);
  });
}
/* scales this till was allowed before open by themselves: at start, and when a cable goes back in */
function auto() {
  if (!SERIAL) return;
  navigator.serial.getPorts().then(function (ports) {
    ports.forEach(function (p) { if (!entryOf(p)) open(p); });
  }, function () {});
}
/* the Connect / Stop buttons follow whether a scale is open */
function refreshViews() {
  flags();
  if (T.role() === 'owner' && T.otab() === 'gas') renderTab();
  if ($('gasModalW')) openModal();
  paint();
  if (T.onWeigh) T.onWeigh();
}
function open(port) {
  var e = { port: port, reader: null, kind: '', stop: false, buf: [] };
  P.push(e); opening++; g.err = ''; W.err = ''; refreshViews();
  port.open(SERIAL_OPTS).then(null, function (err) {
    if (err && err.name === 'InvalidStateError') return;   /* it is open already */
    throw err;
  }).then(function () {
    opening--; refreshViews(); read(e);
  }, function (err) {
    opening--;
    if (P.indexOf(e) >= 0) P.splice(P.indexOf(e), 1);
    g.err = W.err = /open|access|busy/i.test((err && err.message) || '') ? 'The scale is open in another window or program. Close that, then connect here.' : ((err && err.message) || 'Could not open the scale');
    refreshViews();
  });
}
function read(e) {
  var reader;
  try { reader = e.port.readable.getReader(); } catch (err) { lost(e, err); return; }
  e.reader = reader; flags();
  (function pump() {
    reader.read().then(function (r) {
      if (r.done) { lost(e); return; }
      var v = r.value || [], buf = e.buf, i, f;
      for (i = 0; i < v.length; i++) buf.push(v[i]);
      if (buf.length > 4096) buf.splice(0, buf.length - 2048);
      if (e.kind !== 'gas') eqFrames(e);
      if (e.kind !== 'weigh') {
        while ((i = lineEnd(buf)) >= 0) {
          f = buf.splice(0, i + 1); f.pop();
          if (f.length) {
            f = decode(f);
            if (f) { if (e.kind !== 'gas') { e.kind = 'gas'; refreshViews(); } sample(f); }
          }
        }
      }
      pump();
    }, function (err) { lost(e, err); });
  })();
}
function lost(e, err) {
  if (P.indexOf(e) >= 0) P.splice(P.indexOf(e), 1);
  if (e.reader) { try { e.reader.releaseLock(); } catch {} }
  var msg = err && !e.stop ? ((err && err.message) || String(err)) : '';
  if (e.kind === 'gas') { finishMinute(); if (msg) g.err = msg; }
  if (e.kind === 'weigh') { W.live = null; W.recent = []; if (msg) W.err = msg; }
  e.port.close().then(null, function () {}).then(function () { if (e.stop && e.port.forget) return e.port.forget(); }).then(null, function () {});
  refreshViews();
  if (!e.stop) setTimeout(auto, 4000);
}
/* stop reading one scale here, and forget it on this till, so it does not open by itself again */
function stopKind(k) {
  var e = entryKind(k);
  if (!e || !e.reader) return false;
  e.stop = true;
  e.reader.cancel().then(null, function () {});
  return true;
}
function forget() { stopKind('gas'); }
function lineEnd(buf) { for (var i = 0; i < buf.length; i++) if (buf[i] === 13 || buf[i] === 10) return i; return -1; }

function decode(f) {
  var s = f.lastIndexOf(2);
  if (s >= 0 && f.length - s >= 16) {
    /* Toledo continuous: SWA bits 0-2 the decimal point, SWB bit 1 minus, bit 2 over range,
       bit 3 moving, bit 4 kg (else lb) */
    var swa = f[s + 1], swb = f[s + 2];
    var digits = String.fromCharCode.apply(null, f.slice(s + 4, s + 10)).trim();
    var mult = [100, 10, 1, 0.1, 0.01, 0.001, 0.0001][swa & 7];
    if (!/^\d+$/.test(digits) || mult == null || (swb & 4)) return null;
    var w = Number(digits) * mult;
    if (swb & 2) w = -w;
    if (!(swb & 16)) w *= LB;
    return { w: r3(w), st: !(swb & 8) };
  }
  var t = String.fromCharCode.apply(null, f.filter(function (b) { return b >= 32 && b < 127; }));
  var m = /([+-])?\s*(\d+(?:\.\d+)?)\s*(kg|lb|g)\b/i.exec(t) || /([+-])?\s*(\d+\.\d+)/.exec(t);
  if (!m || /\b(OL|OVER)\b/i.test(t)) return null;
  var v = Number(m[2]) * (m[1] === '-' ? -1 : 1), u = (m[3] || 'kg').toLowerCase();
  if (u === 'g') v /= 1000;
  if (u === 'lb') v *= LB;
  return { w: r3(v), st: !/\bUS\b|unstable|motion/i.test(t) };
}

/* ---------- the stock scale ----------
   It sends about ten frames a second with no line end: '=' then 8 characters, the weight's digits in reverse
   order, so '=532.0000' is 0000.235, which is 0.235 kg. A frame counts once the next '=' has arrived. */
function decodeEq(s) {
  var t = String(s).split('').reverse().join(''), neg = t.indexOf('-') >= 0;
  t = t.replace('-', '');
  if (!/^\d*\.\d+$/.test(t) && !/^\d+\.\d*$/.test(t)) return null;
  var v = Number(t);
  return isFinite(v) ? r3(neg ? -v : v) : null;
}
function eqFrames(e) {
  var buf = e.buf, s = '', i, m, w, last = -1, re = /=([0-9.-]{8})(?==)/g;
  for (i = 0; i < buf.length; i++) s += buf[i] >= 32 && buf[i] < 127 ? String.fromCharCode(buf[i]) : '\u0000';
  while ((m = re.exec(s))) {
    last = m.index + 9;
    w = decodeEq(m[1]);
    if (w == null) continue;
    if (e.kind !== 'weigh') { e.kind = 'weigh'; refreshViews(); }
    weighSample(w);
  }
  if (last > 0) buf.splice(0, last);
}
/* steady = the last 1.5 s stay within one step of the scale (it flickers between two neighbours) */
function weighSample(w) {
  var now = Date.now(), R = W.recent, prev = R.length ? R[R.length - 1].w : null;
  if (prev != null && w !== prev) { var d = r3(Math.abs(w - prev)); if (d > 0 && (!W.step || d < W.step)) W.step = d; }
  R.push({ w: w, at: now });
  while (R.length && now - R[0].at > 1500) R.shift();
  var ws = R.map(function (x) { return x.w; }).sort(function (a, b) { return a - b; });
  var st = R.length >= 5 && ws[ws.length - 1] - ws[0] <= Math.max(0.0055, (W.step || 0) * 1.1);
  W.live = { w: st ? ws[(ws.length - 1) >> 1] : w, st: st, at: now };
  if (Math.abs(w) < 0.02) W.emptyAt = now;
  if (now - W.paintAt > 150) { W.paintAt = now; if (T.onWeigh) T.onWeigh(); }
}
function weighState() {
  var fresh = W.live && Date.now() - W.live.at < 3000;
  return { serial: SERIAL, on: W.on, opening: opening > 0, ports: P.length, gasOn: g.on, err: W.err, live: fresh ? W.live : null, emptyAt: W.emptyAt };
}

function sample(s) {
  var now = Date.now(), m = Math.floor(now / MIN) * MIN, b;
  g.live = { w: s.w, st: s.st, at: now };
  if (g.minute && g.minute.t !== m) finishMinute();
  if (!g.minute) g.minute = { t: m, ws: [], n: 0, st: 0, lo: s.w, hi: s.w };
  b = g.minute;
  b.n++; if (s.st) b.st++;
  if (s.w < b.lo) b.lo = s.w;
  if (s.w > b.hi) b.hi = s.w;
  if (b.ws.length < 600) b.ws.push(s.w); else b.ws[(Math.random() * 600) | 0] = s.w;
  if (now - g.paintAt > 400) paintLive();
}
function finishMinute() {
  var b = g.minute; g.minute = null;
  if (!b || !b.n) return;
  var ws = b.ws.slice().sort(function (x, y) { return x - y; }), q = readQ();
  q.push({ t: b.t, w: ws[(ws.length - 1) >> 1], lo: b.lo, hi: b.hi, n: b.n, st: Math.round(b.st / b.n * 100) / 100 });
  writeQ(q);
}

/* ---------- talking to the server ---------- */
function send(tok) {
  var q = readQ(), liveNow = g.on && g.live && Date.now() - g.live.at < 10000, batch = q.slice(0, 500);
  if (!batch.length && !liveNow) return;
  g.sending = true; g.lastSend = Date.now();
  T.api('pos_gas_push', { token: tok, minutes: batch, live: liveNow ? { w: g.live.w, st: g.live.st } : null }, function (err, j) {
    g.sending = false;
    if (err || !j || !j.ok) return;
    var sent = {};
    batch.forEach(function (r) { sent[r.t] = 1; });
    writeQ(readQ().filter(function (r) { return !sent[r.t]; }));
    if (q.length > batch.length) g.lastSend = 0;   /* more waiting from a day offline: keep going */
  });
}
function ask(tok) {
  g.lastAsk = Date.now();
  T.api('pos_gas_live', { token: tok }, function (err, j) {
    if (err || !j || !j.ok) return;
    g.remote = j.live ? { w: j.live.w, st: j.live.st, by: j.live.by || '', age0: Math.max(0, j.now - j.live.at), askedAt: Date.now() } : null;
    g.burning = !!j.burning;
    paint();
  });
}
function load(day) {
  var tok = T.token();
  if (!tok || g.loading) return;
  g.loading = true;
  T.api('pos_gas_report', { token: tok, day: day || '', days: 30 }, function (err, j) {
    g.loading = false;
    if (err || !j || !j.ok) {
      if (j && j.error === 'owner_only') g.repErr = 'Only the owner sees the gas report.';
      else g.repErr = 'Could not load the gas report' + (err ? ': ' + err.message : '') + '. It tries again in a minute.';
      if (T.otab() === 'gas') renderTab();
      return;
    }
    g.repErr = ''; g.rep = j; g.repAt = Date.now(); g.burning = !!j.burning;
    if (!g.on && j.live) g.remote = { w: j.live.w, st: j.live.st, by: j.live.by || '', age0: Math.max(0, j.now - j.live.at), askedAt: Date.now() };
    if (T.otab() === 'gas') renderTab();
  });
}

function tick() {
  var now = Date.now(), tok, r = T.role();
  if (g.minute && now - g.minute.t >= MIN + 3000) finishMinute();
  paint();
  if (!r || r === 'waiter') return;
  tok = T.token();
  if (!tok) return;
  if (!g.sending && now - g.lastSend > 15000) send(tok);
  if (now - g.lastAsk > (g.on ? 60000 : 30000)) ask(tok);
  if (r === 'owner' && T.otab() === 'gas' && !g.loading && now - g.repAt > 60000) load(g.day);
}

/* ---------- what the screen shows ---------- */
function current() {
  var now = Date.now();
  if (g.on && g.live) return { w: g.live.w, st: g.live.st, age: now - g.live.at, here: true };
  if (g.remote) return { w: g.remote.w, st: g.remote.st, age: g.remote.age0 + (now - g.remote.askedAt), here: false, by: g.remote.by };
  return null;
}
function kg(v) { return (Math.round(v * 10) / 10).toFixed(1); }
function ago(ms) {
  var s = Math.round(ms / 1000);
  if (s < 60) return s + ' s ago';
  if (s < 3600) return Math.round(s / 60) + ' min ago';
  if (s < 86400) return Math.round(s / 3600) + ' h ago';
  return Math.round(s / 86400) + ' days ago';
}
function state(c) {
  if (!c) return g.on ? { cls: 'wait', txt: 'Waiting for the scale' } : { cls: 'none', txt: 'No scale yet' };
  if (c.age > 120000) return { cls: 'none', txt: 'Scale not reading' };
  if (g.burning === true) return { cls: 'burn', txt: 'Burning now' };
  if (g.burning === false) return { cls: 'idle', txt: 'Off' };
  return { cls: 'idle', txt: 'On the scale' };
}
function paint() { paintLive(); }
function paintLive() {
  g.paintAt = Date.now();
  var c = current(), s = state(c), r = T.role();
  /* the pill in the top bar: hidden until a scale has been seen, and on waiter tablets */
  var show = (r === 'barista' || r === 'owner') && (g.on || (c && c.age < 24 * 3600000));
  ['gasPillB', 'gasPillO'].forEach(function (id) {
    var el = $(id); if (!el) return;
    el.classList.toggle('hidden', !show);
    if (!show) return;
    el.className = 'gas-pill ' + s.cls;
    el.innerHTML = c && c.age <= 120000
      ? '<i></i><span>' + (s.cls === 'burn' ? 'Gas on' : 'Gas') + '</span><b class="num">' + kg(c.w) + '</b><small>kg</small>'
      : '<i></i><span>' + esc(s.txt) + '</span>';
    el.title = s.txt + (c ? ' · ' + kg(c.w) + ' kg · read ' + ago(c.age) : '');
  });
  var w = $('gasW'), sub = $('gasSub'), st = $('gasState');
  if (w) w.textContent = c ? kg(c.w) : '--.-';
  if (st) { st.className = 'gas-state ' + s.cls; st.textContent = s.txt; }
  if (sub) sub.textContent = liveNote(c);
  var mw = $('gasModalW'), ms = $('gasModalState'), mn = $('gasModalNote');
  if (mw) mw.textContent = c ? kg(c.w) : '--.-';
  if (ms) { ms.className = 'gas-state ' + s.cls; ms.textContent = s.txt; }
  if (mn) mn.textContent = liveNote(c);
}
function liveNote(c) {
  if (g.busy) return 'Opening the scale…';
  if (!c) return g.err ? g.err : (g.on ? 'Connected. Waiting for the first reading.' : 'No till is reading the scale yet.');
  return 'Read ' + ago(c.age) + (c.here ? ' on this till' : (c.by ? ' by ' + c.by : '')) + (c.st ? '' : ' · the scale says it is moving') +
    (g.err && !g.on ? ' · ' + g.err : '');
}
function scaleButtons() {
  if (!SERIAL) return '<p class="hint">The scale is read by the till it is plugged into. Open the till in Chrome on that computer to connect it.</p>';
  if (g.on) return '<div class="btn-row"><button type="button" class="btn secondary" data-gas="forget">Stop reading the scale on this till</button></div>';
  return '<div class="btn-row"><button type="button" class="btn primary" data-gas="connect">' + (g.busy ? 'Opening…' : 'Connect the scale to this till') + '</button></div>' +
    '<p class="hint">Chrome asks which port: pick the USB serial port (for example "USB Serial Port (COM4)"). After that this till opens the scale by itself every time.</p>';
}

/* the cashier's view: tap the pill */
function openModal() {
  var c = current(), s = state(c);
  T.openModal('<h2 id="modalTitle">Gas on the scale</h2>' +
    '<p class="gas-w"><b class="num" id="gasModalW">' + (c ? kg(c.w) : '--.-') + '</b><span>kg</span></p>' +
    '<p><span class="gas-state ' + s.cls + '" id="gasModalState">' + esc(s.txt) + '</span></p>' +
    '<p class="hint" id="gasModalNote">' + esc(liveNote(c)) + '</p>' + scaleButtons() +
    '<div class="modal-actions"><button type="button" class="btn secondary" data-act="close-modal">Close</button></div>');
}

/* ---------- the owner's Gas tab ---------- */
function tab() {
  renderTab();
  if (!g.loading && (!g.rep || Date.now() - g.repAt > 15000)) load(g.day);
}
function hm(ms) {
  if (ms == null) return '—';
  var d = new Date(ms), h = d.getHours(), m = d.getMinutes();
  return ((h % 12) || 12) + ':' + (m < 10 ? '0' : '') + m + (h < 12 ? ' am' : ' pm');
}
function hLbl(h) { return h === 0 ? '12a' : h < 12 ? h + 'a' : h === 12 ? '12p' : (h - 12) + 'p'; }
function dur(min) {
  min = Math.round(min || 0);
  if (min < 60) return min + 'm';
  var m = min % 60;
  return Math.floor(min / 60) + 'h' + (m ? ' ' + (m < 10 ? '0' : '') + m + 'm' : '');
}
function dateLbl(ymd) {
  var p = ymd.split('-').map(Number), d = new Date(p[0], p[1] - 1, p[2]);
  return d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
}
function shiftDay(ymd, n) {
  var p = ymd.split('-').map(Number), d = new Date(Date.UTC(p[0], p[1] - 1, p[2] + n));
  return d.toISOString().slice(0, 10);
}
function afterStart(mins, cutoff) {
  if (mins == null) return '—';
  var d = new Date(); d.setHours(cutoff, 0, 0, 0);
  return hm(d.getTime() + mins * MIN);
}

function renderTab() {
  var el = $('oGas'); if (!el) return;
  var c = current(), s = state(c), R = g.rep, html = '';
  html += '<div class="gas-live">' +
    '<div class="gas-live-top"><span class="gas-live-l">Gas on the scale</span><span id="gasState" class="gas-state ' + s.cls + '">' + esc(s.txt) + '</span></div>' +
    '<p class="gas-w"><b class="num" id="gasW">' + (c ? kg(c.w) : '--.-') + '</b><span>kg</span></p>' +
    '<p class="gas-sub" id="gasSub">' + esc(liveNote(c)) + '</p>' + scaleButtons() + '</div>';
  if (g.repErr) html += '<p class="banner">' + esc(g.repErr) + '</p>';
  if (!R) { el.innerHTML = html + '<p class="hint gas-loading">Loading the gas report…</p>'; return; }
  var D = R.day, isToday = D.date === R.today;
  html += '<div class="gas-day">' +
    '<div class="gas-day-head">' +
      '<button type="button" class="gas-step" data-gas="prev" aria-label="The day before">' + CHEV_L + '</button>' +
      '<div class="gas-day-t"><b>' + (isToday ? 'Today' : esc(dateLbl(D.date))) + '</b><small>' + esc(dateLbl(D.date)) + ' · ' + hLbl(R.cutoffHour) + 'm to ' + hLbl(R.cutoffHour) + 'm</small></div>' +
      '<button type="button" class="gas-step" data-gas="next" aria-label="The day after"' + (isToday ? ' disabled' : '') + '>' + CHEV_R + '</button>' +
      (isToday ? '' : '<button type="button" class="btn quiet gas-today" data-gas="today">Today</button>') +
    '</div>' +
    '<div class="stats gas-stats">' +
      '<div class="stat"><span class="stat-l">Gas used</span><b class="num">' + kg(D.usedKg) + '</b><small class="stat-note">kg' + (D.startW != null && D.endW != null ? ' · ' + kg(D.startW) + ' → ' + kg(D.endW) + ' on the scale' : '') + '</small></div>' +
      '<div class="stat"><span class="stat-l">Burning</span><b class="num">' + dur(D.burnMin) + '</b><small class="stat-note">' + (D.burnMin ? 'about ' + kg(D.usedKg / (D.burnMin / 60)) + ' kg an hour' : 'not on') + '</small></div>' +
      '<div class="stat"><span class="stat-l">First on</span><b class="num">' + hm(D.firstOn) + '</b></div>' +
      '<div class="stat"><span class="stat-l">' + (D.burningNow ? 'Still on' : 'Last off') + '</span><b class="num">' + (D.burningNow ? 'now' : hm(D.lastOff)) + '</b></div>' +
    '</div>' + timeline(D, R) + (D.seenMin ? hours(D) + breaks(D) + events(D) : '<p class="gas-nodata-note">' + (isToday ? 'No readings yet today. They start as soon as the till with the scale is open and connected.' : 'No readings on this day: the till with the scale was not open, or the scale was not connected.') + '</p>') + '</div>';
  html += daysBlock(R) + usualBlock(R);
  /* the bars grow in when a day is first shown, not at every minute's refresh */
  el.classList.toggle('gas-fresh', g.drawn !== D.date);
  g.drawn = D.date;
  el.innerHTML = html;
}
function timeline(D, R) {
  var span = D.to - D.from, segs = '', ticks = '', i, h;
  D.segments.forEach(function (sg) {
    var l = (sg.from - D.from) / span * 100, w = (sg.to - sg.from) / span * 100;
    var what = sg.s === 'on' ? 'Burning' : sg.s === 'off' ? 'Off' : 'No reading';
    segs += '<i class="' + sg.s + '" style="left:' + l.toFixed(3) + '%;width:' + w.toFixed(3) + '%" title="' + what + ' ' + hm(sg.from) + ' – ' + hm(sg.to) + '"></i>';
  });
  /* today: a line at now; the rest of the day has not happened yet */
  if (R.now > D.from && R.now < D.to) segs += '<b class="gas-now" style="left:' + ((R.now - D.from) / span * 100).toFixed(3) + '%" title="Now ' + hm(R.now) + '"></b>';
  for (i = 0; i <= 24; i += 3) {
    h = (R.cutoffHour + i) % 24;
    ticks += '<span style="left:' + (i / 24 * 100).toFixed(2) + '%">' + hLbl(h) + '</span>';
  }
  return '<h2 class="h">On and off</h2><div class="gas-tl"><div class="gas-tl-bar">' + segs + '</div><div class="gas-tl-ticks">' + ticks + '</div></div>' +
    '<div class="gas-legend"><span><i class="on"></i>Burning</span><span><i class="off"></i>Off</span><span><i class="none"></i>No reading (the till with the scale was shut)</span></div>';
}
function hours(D) {
  var max = 0, html = '';
  D.hours.forEach(function (h) { if (h.kg > max) max = h.kg; });
  D.hours.forEach(function (h, i) {
    var pct = max ? Math.max(h.kg > 0 ? 6 : 0, h.kg / max * 100) : 0;
    html += '<div class="gas-hr' + (i % 3 ? '' : ' h3') + '" title="' + hLbl(h.h) + ': ' + h.kg.toFixed(2) + ' kg, burning ' + h.on + ' min">' +
      '<em>' + (h.kg >= 0.05 ? kg(h.kg) : '') + '</em><i style="height:' + pct.toFixed(1) + '%"></i><span>' + hLbl(h.h) + '</span></div>';
  });
  return '<h2 class="h">Gas used each hour <small class="gas-unit">kg</small></h2><div class="gas-hours">' + html + '</div>';
}
function breaks(D) {
  if (!D.breaks.length) return '';
  return '<h2 class="h">Off during the day</h2><div class="rows">' + D.breaks.map(function (b) {
    return '<div class="row"><span>' + hm(b.from) + ' – ' + hm(b.to) + '</span><b>' + dur((b.to - b.from) / MIN) + '</b></div>';
  }).join('') + '</div>';
}
function events(D) {
  if (!D.events.length) return '';
  return '<h2 class="h">On and off the scale</h2><div class="rows">' + D.events.map(function (e) {
    return '<div class="row"><span>' + hm(e.t) + ' · ' + evLabel(e) + '</span><b>' + (e.kind === 'added' ? '+' : '−') + kg(e.kg) + ' kg</b></div>';
  }).join('') + '</div>';
}
/* under 5 kg it is a pot or a bag, not a cylinder */
function evLabel(e) {
  if (e.kg < 5) return e.kind === 'added' ? 'Something put on the scale' : 'Something taken off the scale';
  return e.kind === 'added' ? 'Cylinder put on (or refilled)' : 'Cylinder taken off';
}
function daysBlock(R) {
  var max = 0, html = '';
  R.days.forEach(function (d) { if (d.usedKg > max) max = d.usedKg; });
  R.days.forEach(function (d) {
    var pct = max ? Math.max(d.usedKg > 0 ? 4 : 0, d.usedKg / max * 100) : 0, p = d.date.split('-');
    html += '<button type="button" class="gas-dbar' + (d.date === R.day.date ? ' on' : '') + (d.seenMin ? '' : ' nodata') + '" data-gas="day" data-d="' + d.date + '" title="' + esc(dateLbl(d.date)) + ': ' + kg(d.usedKg) + ' kg, burning ' + dur(d.burnMin) + '">' +
      '<em>' + (d.usedKg >= 0.1 ? kg(d.usedKg) : '') + '</em><i style="height:' + pct.toFixed(1) + '%"></i><span>' + Number(p[2]) + '</span></button>';
  });
  var u = R.usual;
  return '<h2 class="h">Last 30 days</h2>' +
    (u.avgKgDay != null ? '<p class="hint">About <b>' + kg(u.avgKgDay) + ' kg</b> a day' + (u.kgPerBurnHour != null ? ', about <b>' + kg(u.kgPerBurnHour) + ' kg</b> for each hour it burns' : '') + '. Tap a day to see it.</p>' : '<p class="hint">The days fill in as the scale is read. Tap a day to see it.</p>') +
    '<div class="gas-days">' + html + '</div>';
}
function usualBlock(R) {
  var u = R.usual, cells = '';
  if (!u.days) return '<h2 class="h">The usual day</h2><p class="hint">After a few days of readings this shows when the gas usually goes on and off.</p>';
  u.hourOn.forEach(function (h, i) {
    cells += '<div class="gas-u' + (i % 3 ? '' : ' h3') + '" title="' + hLbl(h.h) + ': on ' + Math.round(h.share * 100) + '% of days"><i style="opacity:' + (0.08 + h.share * 0.92).toFixed(2) + '"></i><span>' + hLbl(h.h) + '</span></div>';
  });
  return '<h2 class="h">The usual day</h2>' +
    '<p class="gas-usual-t">Usually on by <b>' + afterStart(u.onAfter, R.cutoffHour) + '</b> and off by <b>' + afterStart(u.offAfter, R.cutoffHour) + '</b> <small>(last ' + u.days + ' days)</small></p>' +
    '<div class="gas-usual">' + cells + '</div><p class="hint">Darker: the gas is on in that hour on more days.</p>';
}

/* ---------- taps ---------- */
document.addEventListener('click', function (ev) {
  var el = ev.target.closest ? ev.target.closest('[data-gas]') : null;
  if (!el) return;
  var a = el.getAttribute('data-gas'), R = g.rep;
  if (a === 'pill') { if (T.role() === 'owner') T.showOTab('gas'); else openModal(); return; }
  if (a === 'connect') { connect(); return; }
  if (a === 'forget') { forget(); T.toast('This till stopped reading the scale'); return; }
  if (!R) return;
  if (a === 'prev') g.day = shiftDay(R.day.date, -1);
  else if (a === 'next') g.day = shiftDay(R.day.date, 1) >= R.today ? '' : shiftDay(R.day.date, 1);
  else if (a === 'today') g.day = '';
  else if (a === 'day') g.day = el.getAttribute('data-d') === R.today ? '' : el.getAttribute('data-d');
  else return;
  load(g.day);
});

if (SERIAL) {
  navigator.serial.addEventListener('connect', function () { setTimeout(auto, 800); });
}
window.addEventListener('beforeunload', finishMinute);
window.FATMAN_GAS = {
  tab: tab, connect: connect, forget: forget,
  weigh: weighState, forgetWeigh: function () { return stopKind('weigh'); },
  _decode: decode, _decodeEq: decodeEq, _open: open, _sample: sample
};
auto();
setInterval(tick, 5000);
setTimeout(tick, 1500);
})();
