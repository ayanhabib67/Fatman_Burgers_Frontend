/* WHIPPED POS — app logic.
   Settings (menu, PINs, sync link) live in config.js. */
(function () {
'use strict';

var CFG = window.WHIPPED_CONFIG || {};
/* Missing TAX keeps the shared Whipped till's old amounts and screens. */
var TAX = window.TAX || { enabled: false };
function orderPayMethod(o) {
  if (!o) return 'Cash';
  if (o.payment && o.payment !== 'Unpaid') return o.payment;
  if (o.deal) return 'Card';
  if (o.payBy && ['Cash', 'Card', 'Transfer'].indexOf(o.payBy) >= 0) return o.payBy;
  return 'Cash';
}
function applyOrderTax(o) {
  if (!TAX.enabled) return;
  /* Unpaid still carries tax at the planned method (Cash/Card/Transfer on the sell screen),
     so Orders shows the same due amount as Charge / Pay at the end. */
  var method = orderPayMethod(o);
  var t = TAX.compute(o.items, o.discount, method);
  if (!t.rate) {
    delete o.tax;
    o.total = Math.max(0, num(o.sub) - num(o.discount));
    return;
  }
  o.tax = { rate: t.rate, sale: t.sale, tax: t.tax };
  o.total = t.total;
}
/* MENU starts from the last menu the server gave this device, or from config.js on a new one (no costs in it: anyone can
   open that file). loadMenuFromServer() replaces it once someone is signed in. */
var MENU = (CFG.MENU || []).map(function (m) { var x = { c: m.c, n: m.n, p: m.p, k: num(m.k), i: m.i || '' }; if (Array.isArray(m.parts) && m.parts.length) x.parts = cleanDefParts(m.parts); return x; });
var menuFromDb = false;
/* Outlets (10 Oct 2026): one database, more than one shop. The till names its shop on sign-in and
   keeps its own books on the device, so a phone can hold both tills without mixing them up. */
var OUTLET = /^[a-z][a-z0-9_-]{1,19}$/.test(String(CFG.OUTLET || '')) ? CFG.OUTLET : 'whipped';
var SUF = OUTLET === 'whipped' ? '' : '_' + OUTLET;
var MENU_KEY = 'whipped_pos_menu' + SUF;
try { applyDbMenu(JSON.parse(localStorage.getItem(MENU_KEY) || '[]')); } catch (e) {}
menuFromDb = false;   /* kept from last time; not read from the server yet */
var BRAND = Object.assign({
  name: 'Whipped', wordmark: 'WHIPPED', app: 'Whipped POS', tagline: 'CRAFTED WITH CARE. MADE FOR YOU.',
  thing: 'drink', things: 'drinks', start: 'tap a drink to start', statement: 'Whipped Coffee', salePrefix: 'Whipped Sale', filePrefix: 'whipped', staff: 'Barista'
}, CFG.BRAND || {});
/* Where an order came from. A channel with an account goes on that account unless the customer pays now. */
var CHANNELS = Array.isArray(CFG.CHANNELS) && CFG.CHANNELS.length ? CFG.CHANNELS
  : [{ v: 'Counter', l: 'Counter' }, { v: 'FatMan', l: 'FatMan counter', acct: 'Fatman' }, { v: 'Foodpanda', l: 'Foodpanda', acct: 'Foodpanda' }];
/* A kitchen slip prints with every new order: order number, time, the items large. */
var KITCHEN_SLIP = !!CFG.KITCHEN_SLIP;
var EXP_FROM_TILL = CFG.EXPENSES_FROM_TILL !== false;   /* do new expenses come off the drawer? */
/* Shift sign-in (10 Oct 2026): with a STAFF list in config.js, whoever unlocks the till picks their name,
   and every order, void, expense, count and waste carries it. No list, no question. */
var STAFF = (CFG.STAFF || []).map(function (n) { return txt(n, 30); }).filter(Boolean);
var WHO_KEY = 'whipped_pos_who' + SUF;
var who = '';
try { who = STAFF.indexOf(sessionStorage.getItem(WHO_KEY) || '') >= 0 ? sessionStorage.getItem(WHO_KEY) : ''; } catch (e) {}
function whoName() { return who || (role === 'owner' ? 'Owner' : BRAND.staff); }
function setWho(n) {
  if (acct && n) return;   /* signed in by email: the name is the person's own */
  who = STAFF.indexOf(n) >= 0 ? n : '';
  try { if (who) sessionStorage.setItem(WHO_KEY, who); else sessionStorage.removeItem(WHO_KEY); } catch (e) {}
  var b = $('whoBtn'); if (b) { b.textContent = who || 'Who is on?'; b.classList.toggle('hidden', !STAFF.length); }
}
function askWho(force) {
  if (!STAFF.length) return;
  openModal('<h2 id="modalTitle">Who is on the till?</h2><p>Your name goes on every order and count this shift.</p>' +
    '<div class="chips who-chips" role="group" aria-label="Staff">' + STAFF.map(function (n) {
      return '<button type="button" data-act="who-pick" data-v="' + esc(n) + '"' + (n === who ? ' class="on"' : '') + '>' + esc(n) + '</button>';
    }).join('') + '</div>' + (force ? '' : '<button type="button" class="btn quiet" data-act="close-modal">Cancel</button>'));
}
/* Kitchen display (10 Oct 2026): a tablet at the pass shows open orders oldest first; "Served" stamps the
   time, and order-to-pass minutes follow the order into the owner's numbers. KITCHEN_DISPLAY in config.js. */
var KDS = !!CFG.KITCHEN_DISPLAY;
var kdsTimer = null;
function passMinutes(o) { return o.servedAt && o.id ? Math.max(0, (o.servedAt - o.id) / 60000) : null; }
function elapsedMin(o) { return Math.max(0, (nowMs() - o.id) / 60000); }
function renderKitchen() {
  var list = $('kdsList'), done = $('kdsDone'); if (!list) return;
  var open = orders.filter(function (o) { return isToday(o) && !o.servedAt; }).sort(function (a, b) { return a.id - b.id; });
  var h = '';
  open.forEach(function (o) {
    var m = elapsedMin(o), cls = m >= 15 ? ' late' : m >= 8 ? ' slow' : '';
    h += '<div class="kds-card' + cls + '">' +
      '<div class="kds-head"><div class="kds-top"><span class="num kds-no">#' + pad(o.no) + '</span><span class="kds-age">' + Math.floor(m) + ' min</span></div>' +
      '<div class="kds-meta">' + (o.remake ? '<b class="badge Unpaid">REMAKE of #' + pad(o.remake.no) + ', ' + esc(o.remake.why) + '</b> · ' : '') + (o.adj ? '<b class="badge Unpaid">CHANGE to #' + pad(o.adj.no) + ', ' + esc(o.adj.why) + '</b> · ' : '') + (o.edits && nowMs() - o.edits[o.edits.length - 1].at < 15 * 60000 ? '<b class="badge Unpaid">CHANGED ' + esc(o.edits[o.edits.length - 1].d) + '</b> · ' : '') + (o.noteAt && nowMs() - o.noteAt < 15 * 60000 ? '<b class="badge Unpaid">' + (o.note ? 'NEW INSTRUCTIONS' : 'INSTRUCTIONS OFF') + '</b> · ' : '') + (o.svc ? '<b>' + esc(o.svc) + '</b> · ' : '') + esc(shortTime(o)) + (o.channel !== 'Counter' ? ' · ' + esc(channelLabel(o.channel)) : '') + (o.customer && o.customer !== 'Walk-in' ? ' · ' + esc(o.customer) : '') + (o.waiter ? ' · ' + esc(o.waiter) : '') + '</div></div>' +
      '<div class="kds-body"><ul class="kds-items">' + o.items.map(function (it) {
        return '<li><span class="kds-q">' + it.q + '×</span><span class="kds-n">' + (isCancel(it) ? '<span class="kds-cancel">CANCEL</span> ' : '') + esc(label(it)) +
          partsList(it).map(function (t) { return '<span class="kds-part">' + esc(t) + '</span>'; }).join('') +
          (hasMods(it) ? '<span class="kds-note">' + esc(it.mods.map(function (m) { return '+ ' + m.n; }).join(', ')) + '</span>' : '') +
          (it.note ? '<span class="kds-note">' + esc(it.note) + '</span>' : '') + '</span></li>';
      }).join('') + '</ul>' +
      (o.note ? '<div class="kds-order-note">' + esc(o.note) + '</div>' : '') + '</div>' +
      '<div class="kds-foot"><button type="button" class="btn primary" data-act="served" data-id="' + o.id + '">Served</button></div></div>';
  });
  list.innerHTML = h || '<div class="empty"><span class="scribble">all clear</span>Every order of today has gone out.</div>';
  var served = orders.filter(function (o) { return isToday(o) && o.servedAt; }).sort(function (a, b) { return b.servedAt - a.servedAt; }).slice(0, 8);
  done.innerHTML = served.length ? served.map(function (o) {
    var pm = passMinutes(o);
    return '<div class="row"><div class="row-main"><h3><span class="num">#' + pad(o.no) + '</span>' + esc(itemsText(o)) + '</h3><p>Rung ' + esc(shortTime(o)) + ', out in ' + pm.toFixed(1) + ' min' + (o.servedBy ? ' by ' + esc(o.servedBy) : '') + '</p></div>' +
      '<div class="row-side"><button type="button" class="btn sm secondary" data-act="unserve" data-id="' + o.id + '">Undo</button></div></div>';
  }).join('') : none('Nothing served yet today.');
  var open8 = open.filter(function (o) { return elapsedMin(o) >= 8; }).length;
  $('kdsNote').textContent = open.length ? open.length + ' open' + (open8 ? ', ' + open8 + ' waiting over 8 minutes' : '') + '.' : '';
  updateLate();
}
/* ---- Slow-order alert (12 Oct 2026): an open order past LATE_MIN shows on the Kitchen tab with the waiter's face, and the tab badge counts them ---- */
var LATE_MIN = CFG.LATE_MIN > 0 ? CFG.LATE_MIN : 15, lateTold = {};
function lateOrders() { return orders.filter(function (o) { return isToday(o) && !o.servedAt && elapsedMin(o) >= LATE_MIN; }).sort(function (a, b) { return a.id - b.id; }); }
function beep() {
  try { var A = window.AudioContext || window.webkitAudioContext; if (!A) return; var ctx = beep.ctx || (beep.ctx = new A()); var o = ctx.createOscillator(), g = ctx.createGain();
    o.type = 'square'; o.frequency.value = 880; g.gain.value = 0.08; o.connect(g); g.connect(ctx.destination); o.start(); o.stop(ctx.currentTime + 0.18); } catch (e) {}
}
function updateLate() {
  if (role !== 'barista') return;
  var L = lateOrders(); if (isRole('waiter')) L = L.filter(function (o) { return o.waiter === me.name; });
  var fresh = L.filter(function (o) { return !lateTold[o.id]; });
  L.forEach(function (o) { lateTold[o.id] = 1; });
  var b = $('kdsLate'); if (b) { b.textContent = L.length; b.classList.toggle('hidden', !L.length); }
  var bar = $('lateBar');
  if (bar) {
    bar.classList.toggle('hidden', !L.length);
    bar.innerHTML = L.map(function (o) {
      return '<div class="late-row"><span class="num">#' + pad(o.no) + '</span> ' + Math.floor(elapsedMin(o)) + ' min' + (o.customer && o.customer !== 'Walk-in' ? ' · ' + esc(o.customer) : '') +
        (o.waiter ? ' · ' + faceHtml(o.waiter) + esc(o.waiter) : ' · no waiter') + '<span class="late-what">' + esc(itemsText(o)) + '</span></div>';
    }).join('');
  }
  if (fresh.length) { beep(); if (ui.tab !== 'kitchen') toast(fresh.length === 1 ? 'Order #' + pad(fresh[0].no) + ' is past ' + LATE_MIN + ' minutes' : fresh.length + ' orders past ' + LATE_MIN + ' minutes'); }
}
function markServed(id, undo) {
  var o = findOrder(id); if (!o) return;
  if (undo) { if (nowMs() - o.servedAt > 10 * 60000) { toast('Too late to undo'); return; } delete o.servedAt; delete o.servedBy; }
  else { o.servedAt = nowMs(); o.servedBy = whoName(); }
  stamp(o); commit('orders', o.id); renderKitchen(); if (role === 'barista') renderOrdersTab();
}
/* The lines of the monthly P&L an expense can be filed under (same keys the books use). */
var DEFAULT_LINES = [['grocery', 'Grocery purchase'], ['meat', 'Meat purchase'], ['beverages', 'Beverages purchase'], ['disposables', 'Disposable items'],
  ['salaries', 'Salaries'], ['gas', 'Cylinder / gas'], ['packing', 'Packing'], ['srb', 'SRB (sales tax)'], ['posfees', 'Card machine fees'],
  ['foodpanda', 'Food Panda service fee'], ['consignment', 'Consignment payments'], ['repair', 'Repair and maintenance'], ['unrecovered', 'Unrecovered amount'],
  ['marketing', 'Marketing / vlogger'], ['electricity', 'Electricity'], ['misc', 'Miscellaneous']];
/* A preview on your own computer never touches the live books. It only talks to a
   local test server, and only when the address says so (?api=http://localhost:8787). */
var IS_PREVIEW = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
function previewApi() {
  try {
    var m = /[?&]api=([^&#]+)/.exec(location.search);
    if (m) sessionStorage.setItem('whipped_dev_api', decodeURIComponent(m[1]));
    var u = sessionStorage.getItem('whipped_dev_api') || '';
    return /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(u) ? u : '';
  } catch (e) { return ''; }
}
var API_URL = String(IS_PREVIEW ? previewApi() : (CFG.SUPABASE_URL || '')).replace(/\/+$/, '');
var API_KEY = IS_PREVIEW ? 'preview' : (CFG.SUPABASE_KEY || '');
/* BACKEND: orders go to the Supabase database. Without it the till uses the old Google link. */
var BACKEND = !!(CFG.API_RPC_BASE || (API_URL && API_KEY));
var SYNC_URL = IS_PREVIEW ? '' : (CFG.SYNC_URL || '');
var KEEP_DAYS = CFG.KEEP_DAYS || 45;
var AUTH_KEY = 'whipped_pos_auth' + SUF;
var DELIVERY_PKG = CFG.DELIVERY_PKG == null ? 9 : CFG.DELIVERY_PKG;
var DAY_CUTOFF_HOUR = CFG.DAY_CUTOFF_HOUR == null ? 4 : CFG.DAY_CUTOFF_HOUR;
var PIN_DIGITS = CFG.PIN_DIGITS || 4;
/* Bank card deals (11 October): [{bank, pct, cards: [...]}] in config.js. A deal is a discount the customer earns by
   paying with a listed card, so the order carries which card, the receipt names it, the owner's day shows deals apart
   from other discounts, and a deal order can only be closed as Card. Empty list: the Discount sheet is as before. */
/* Kitchen notes and the waiter (11 October 2026). A note on a line ("no onions") or on the whole order ("table by the
   window, birthday") goes on the kitchen slip, the kitchen display, the receipt and the owner's rows. The waiter who took
   the order is chosen per order from WAITERS in config.js plus the names typed on this device; it stays chosen for the
   next order until changed, and is cleared when the till is locked. */
var NOTE_CHIPS = (Array.isArray(CFG.NOTE_CHIPS) ? CFG.NOTE_CHIPS : ['No onions', 'No pickles', 'No jalapeños', 'No sauce', 'Extra cheese', 'Extra sauce', 'Well done', 'Spicy', 'Cut in half', 'Pack separately']).map(function (n) { return txt(n, 30); }).filter(Boolean);
var WAITERS = (CFG.WAITERS || []).map(function (n) { return txt(n, 30); }).filter(Boolean);
var WAITER_KEY = 'pos_waiters_recent';
function recentWaiters() { try { return (JSON.parse(localStorage.getItem(WAITER_KEY) || '[]') || []).map(function (n) { return txt(n, 30); }).filter(Boolean).slice(0, 8); } catch (e) { return []; } }
function rememberWaiter(n) { try { var r = recentWaiters().filter(function (x) { return x !== n; }); r.unshift(n); localStorage.setItem(WAITER_KEY, JSON.stringify(r.slice(0, 8))); } catch (e) {} }
var BANK_DEALS = Array.isArray(CFG.BANK_DEALS) ? CFG.BANK_DEALS.filter(function (d) { return d && d.bank && d.pct > 0 && Array.isArray(d.cards); }) : [];
var KEY = 'whipped_pos_v5' + SUF;
var LOCK_KEY = 'whipped_pos_lock' + SUF;
var OWNER_IDLE_MS = 5 * 60 * 1000;

var orders = [], expenses = [], voided = [], cart = [], seq = 0, customItems = [];
var storageOK = true, paper80 = true, matchaLocal = true, dirty = false;
var role = null, period = 'today', voidAll = false;
/* period is 'today', 'month' (this month) or 'past' (pastMonth, read from the server) */
var pastMonth = '', hist = { month: '', orders: [], expenses: [], voided: [], state: '', err: '' };
var ordPage = 0, expPage = 0, ORD_PAGE = 25, EXP_PAGE = 10;
var syncing = false, syncAgain = false, syncTimer = null, lastId = 0, lastActive = Date.now();
var ui = { cat: 'All', q: '', channel: 'Counter', payment: 'Cash', disc: 0, deal: null, waiter: '', tab: 'sell', otab: 'today', ordersPay: 'Unpaid', ordSvc: 'All', ordQ: '', payNow: false, bExpType: 'stock', oExpType: 'stock' };
/* The owner's books. They sync like orders do: accounts, day closes, cash moves, and stock. */
var EXTRA = ['accounts', 'days', 'moves', 'stock', 'recipes', 'stockmoves', 'vendors', 'vendormoves', 'people', 'outs', 'customers', 'signoffs', 'feed'];
var VENDORS_ON = !!CFG.VENDORS;
var more = {};
EXTRA.forEach(function (k) { more[k] = []; });
var pin = '', loginRole = 'email', fails = 0, lockTimer = null, customWarned = false;   /* loginRole: email, barista (Counter PIN) or waiter (Waiter PIN) */
var ownChecking = false, hrIssued = '';
var HR_TOKEN_KEY = 'fatman_hr_token', HR_URL = CFG.HR_URL || '/hr';
var HR_API = CFG.HR_API_BASE || String(CFG.API_RPC_BASE || '/api/v1/rpc').replace(/\/rpc\/?$/, '') + '/hr';
var cursor = 0, outbox = {}, migrated = false, epoch = '', skew = 0, skewTold = false, shrinking = false;
var auth = null, sessionPin = '', checking = false;

function $(id) { return document.getElementById(id); }
function copy(o) { return JSON.parse(JSON.stringify(o)); }
function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
}
function n0(v) { return Math.round(v || 0).toLocaleString(); }
function money(n) { return n0(n) + ' PKR'; }
function money2(n) { return Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }   /* tax: always two decimals */
function pad(n) { n = Math.max(0, Math.floor(Number(n) || 0)); return String(n).length >= 4 ? String(n) : ('0000' + n).slice(-4); }
/* The time, corrected by what the server says when this device's own clock is wrong. */
function nowMs() { return Date.now() + skew; }
/* A changed record must always carry a later stamp than the copy it replaces, whatever the clocks say. */
function stamp(rec) { rec.u = Math.max(nowMs(), (rec.u || 0) + 1); }
function reducedMotion() { return window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches; }

/* ====== TRADING DAY ======
   Anything rung up before the cutoff hour counts as the previous
   day's trade, so one night stays on one sheet. */
function bizDate(d) {
  var x = new Date(d ? d.getTime() : nowMs());
  if (x.getHours() < DAY_CUTOFF_HOUR) x.setDate(x.getDate() - 1);
  return x;
}
function isoOf(d) { return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }
function isoNow() { return isoOf(bizDate()); }
function localeDay() { return bizDate().toLocaleDateString(); }
function curMonth() { return isoNow().slice(0, 7); }
function timeNow() { return new Date(nowMs()).toLocaleTimeString(); }
function niceDay(d) { return d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' }); }
function bizLabel() {
  var late = new Date(nowMs()).getHours() < DAY_CUTOFF_HOUR;
  return 'Trading day ' + niceDay(bizDate()) + (late ? ' (last night)' : '');
}
/* Older records only carry a device-formatted date, newer ones an ISO date. */
function onDay(iso, legacy) { return iso ? iso === isoNow() : legacy === localeDay(); }
function isToday(x) { return onDay(x.iso, x.date); }
function periodMonth() { return period === 'past' && pastMonth ? pastMonth : curMonth(); }
function monthLabel(ym) { var p = String(ym).split('-'); return new Date(+p[0], +p[1] - 1, 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' }); }
/* 'today', 'this month' or 'November 2026' for labels; periodWord() reads in a sentence */
function periodName() { return period === 'today' ? 'today' : period === 'past' ? monthLabel(pastMonth) : 'this month'; }
function periodWord() { return period === 'past' ? 'in ' + monthLabel(pastMonth) : periodName(); }
function inPeriod(x) { return period === 'today' ? isToday(x) : (x.iso || '').slice(0, 7) === periodMonth(); }
function inPeriodVoid(v) { return period === 'today' ? onDay(v.voidedIso, v.voidedDate) : (v.voidedIso || '').slice(0, 7) === periodMonth(); }
function paidToday(o) {
  if (o.paidIso) return o.paidIso === isoNow();
  if (o.paidDate) return o.paidDate === localeDay();
  return isToday(o);
}
/* Display times come from the order, never an imported platform-reference id.
   Keep this separate from orderMs: stock counts retain their approved timing rules. */
function displayClock(x) {
  var t = /^(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)?$/i.exec(String(x.time || '').trim());
  if (t && +t[2] < 60 && (!t[3] || +t[3] < 60) &&
      (t[4] ? +t[1] >= 1 && +t[1] <= 12 : +t[1] < 24)) {
    return { h: t[4] ? +t[1] % 12 + (t[4].toUpperCase() === 'PM' ? 12 : 0) : +t[1], m: +t[2] };
  }
  var candidates = [x.time, x.iso, x.stamp];
  for (var i = 0; i < candidates.length; i++) {
    var v = candidates[i];
    if (!(typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(v)) &&
        !(i === 2 && typeof v === 'number' && v > 1e12 && v < 1e14)) continue;
    var d = new Date(v);
    if (!isNaN(d.getTime())) return { h: d.getHours(), m: d.getMinutes() };
  }
  if (x.id > 1e12 && x.id < 1e14) {
    var legacy = new Date(x.id);
    if (!isNaN(legacy.getTime())) return { h: legacy.getHours(), m: legacy.getMinutes() };
  }
  return null;
}
function shortTime(x) {
  var t = displayClock(x);
  return t ? ('0' + t.h).slice(-2) + ':' + ('0' + t.m).slice(-2) : x.time || '';
}
function dayText(x) {
  if (isToday(x)) return 'today';
  if (x.iso) { var p = x.iso.split('-'); return new Date(+p[0], +p[1] - 1, +p[2]).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }); }
  return x.date || '';
}

/* ====== NAMES ====== */
function label(it) {
  var c = it.c || '';
  if (c === 'Hot Coffee' || c === 'Matcha Hot') return (/^hot /i.test(it.n) ? '' : 'Hot ') + it.n;
  if (c === 'Iced Coffee' || c === 'Matcha Iced') return (/^iced /i.test(it.n) ? '' : 'Iced ') + it.n;
  return it.n;
}
function itemsText(o) {
  return o.items.map(function (it) { return (isCancel(it) ? 'Cancel ' : '') + label(it) + modsText(it) + (it.q > 1 ? ' ×' + it.q : '') + (hasParts(it) ? ' [' + partsText(it) + ']' : '') + (it.note ? ' (' + it.note + ')' : ''); }).join(', ');
}
function itemCount(o) { var c = 0; o.items.forEach(function (it) { c += it.q; }); return c; }

/* ====== SAVE ON THIS DEVICE ====== */
function addCustomToMenu(ci) {
  for (var i = 0; i < MENU.length; i++) {
    if (MENU[i].c === 'Food' && MENU[i].n.toLowerCase() === String(ci.n).toLowerCase()) {
      if ((ci.u || 0) > (MENU[i].u || 0)) { MENU[i].p = ci.p; MENU[i].k = ci.k; MENU[i].u = ci.u; }
      return false;
    }
  }
  MENU.push({ c: 'Food', n: ci.n, p: ci.p, k: ci.k, custom: true, u: ci.u || 0, i: 'food' });
  return true;
}
function syncCustomList() {
  customItems = MENU.filter(function (m) { return m.custom; }).map(function (m) {
    return { c: 'Food', n: m.n, p: m.p, k: m.k, custom: true, u: m.u || 0 };
  });
}
function num(v) { v = Number(v); return isFinite(v) ? v : 0; }
function txt(v, max) { return v == null ? '' : String(v).slice(0, max); }
/* Records are only taken in, from storage or from the server, if they have the shape the till
   itself produces: numbers where numbers are shown, short text where text is shown. */
function cleanOrder(o) {
  if (!o || typeof o !== 'object' || o.id == null || !isFinite(Number(o.id)) || !Array.isArray(o.items)) return null;
  o.id = Number(o.id); o.no = num(o.no); o.total = num(o.total); o.sub = num(o.sub); o.cogs = num(o.cogs);
  o.discount = num(o.discount); o.discountPct = num(o.discountPct);
  if (o.tax && typeof o.tax === 'object') o.tax = { rate: num(o.tax.rate), sale: num(o.tax.sale), tax: num(o.tax.tax) }; else delete o.tax;
  if (o.deal && typeof o.deal === 'object' && o.deal.bank) o.deal = { bank: txt(o.deal.bank, 20), card: txt(o.deal.card, 60), pct: num(o.deal.pct) }; else delete o.deal;
  if (o.u != null) o.u = num(o.u);
  if (['Cash', 'Card', 'Transfer', 'Unpaid', 'Credit'].indexOf(o.payment) < 0) o.payment = 'Unpaid';
  if (o.credit && typeof o.credit === 'object' && txt(o.credit.name, 40)) {
    var cr = { id: num(o.credit.id), name: txt(o.credit.name, 40) }, cp = o.credit.paid;
    if (cp && typeof cp === 'object' && (cp.by === 'Cash' || cp.by === 'Salary')) cr.paid = { by: cp.by, iso: txt(cp.iso, 10), at: num(cp.at), who: txt(cp.who, 30) };
    o.credit = cr;
  } else delete o.credit;
  if (o.payment === 'Credit' && !o.credit) o.payment = 'Unpaid';
  o.customer = txt(o.customer, 60) || 'Walk-in'; o.channel = txt(o.channel, 30) || 'Counter';
  if (o.phone != null) { o.phone = phoneDigits(o.phone); if (o.phone.length < 7) delete o.phone; }
  if (o.reward != null) { o.reward = txt(o.reward, 40); if (!o.reward) delete o.reward; }
  if (o.svc != null) { o.svc = txt(o.svc, 20); if (!o.svc) delete o.svc; }
  if (o.visit != null) { o.visit = num(o.visit); if (!o.visit) delete o.visit; }
  if (o.remake && typeof o.remake === 'object') o.remake = { of: num(o.remake.of), no: num(o.remake.no), why: txt(o.remake.why, 40) }; else delete o.remake;
  if (o.adj && typeof o.adj === 'object') o.adj = { of: num(o.adj.of), no: num(o.adj.no), why: txt(o.adj.why, 60) }; else delete o.adj;
  if (Array.isArray(o.edits) && o.edits.length) {
    o.edits = o.edits.slice(-20).filter(function (e) { return e && typeof e === 'object' && num(e.at) > 0; }).map(function (e) { var r = { at: num(e.at), by: txt(e.by, 30), why: txt(e.why, 60), was: num(e.was), now: num(e.now), d: txt(e.d, 100) }; if (e.adjNo) r.adjNo = num(e.adjNo); return r; });
    if (!o.edits.length) delete o.edits;
  } else delete o.edits;
  if (o.note != null) { o.note = txt(o.note, 160); if (!o.note) delete o.note; }
  if (o.noteAt != null) { o.noteAt = num(o.noteAt); if (!o.noteAt) delete o.noteAt; }
  if (o.noteBy != null) { o.noteBy = txt(o.noteBy, 30); if (!o.noteBy) delete o.noteBy; }
  if (o.cash && typeof o.cash === 'object' && num(o.cash.got) > 0) o.cash = { got: num(o.cash.got), back: num(o.cash.back) }; else delete o.cash;
  if (o.waiter != null) { o.waiter = txt(o.waiter, 30); if (!o.waiter) delete o.waiter; }
  if (o.table != null) o.table = num(o.table);
  o.items = o.items.filter(function (it) { return it && typeof it === 'object'; }).map(function (it) {
    var r = { n: txt(it.n, 80), c: txt(it.c, 40), p: num(it.p), k: num(it.k), q: Math.max(1, Math.floor(num(it.q))) };
    if (num(it.v)) { r.v = num(it.v); r.vi = num(it.vi); } /* a vendor's shelf item: whose it is */
    if (it.note != null && txt(it.note, 80)) r.note = txt(it.note, 80);
    if (it.free === true) r.free = true;
    if (it.cancel === true) r.cancel = true;
    if (Array.isArray(it.mods) && it.mods.length) {
      r.mods = it.mods.slice(0, 8).filter(function (m) { return m && typeof m === 'object' && txt(m.n, 40); }).map(function (m) { return { n: txt(m.n, 40), p: num(m.p), k: num(m.k) }; });
      if (r.mods.length) { r.bp = num(it.bp); r.bk = num(it.bk); } else delete r.mods;
    }
    if (Array.isArray(it.parts) && it.parts.length) {   /* a menu deal: what one of it holds */
      r.parts = it.parts.slice(0, 8).filter(function (p) { return p && typeof p === 'object' && txt(p.n, 80); }).map(function (p) {
        return { c: txt(p.c, 40), n: txt(p.n, 80), q: Math.max(1, Math.floor(num(p.q)) || 1) };
      });
      if (!r.parts.length) delete r.parts;
    }
    return r;
  });
  return o;
}
function cleanExpense(e) {
  if (!e || typeof e !== 'object' || e.id == null || !isFinite(Number(e.id))) return null;
  e.id = Number(e.id); e.amount = num(e.amount); e.name = txt(e.name, 80);
  if (e.u != null) e.u = num(e.u);
  if (Array.isArray(e.items)) {
    e.items = e.items.slice(0, 40).map(function (x) {
      if (!x || typeof x !== 'object') return null;
      var n = txt(x.n, 40), a = num(x.a);
      if (!n || !(a > 0)) return null;
      return { n: n, a: a };
    }).filter(Boolean);
    if (!e.items.length) delete e.items;
  }
  return e;
}
function cleanItem(c) {
  if (!c || typeof c !== 'object' || typeof c.n !== 'string' || !c.n) return null;
  return { c: 'Food', n: txt(c.n, 60), p: num(c.p), k: num(c.k), custom: true, u: num(c.u) };
}
/* A flat record from the books: numbers, true/false, short text, or a short list of flat rows. */
function cleanPlain(r) {
  if (!r || typeof r !== 'object' || (typeof r.id !== 'number' && typeof r.id !== 'string')) return null;
  function flat(src, maxKeys, maxLen, lists) {
    var out = {};
    Object.keys(src).slice(0, maxKeys).forEach(function (k) {
      var v = src[k];
      if (typeof v === 'number') out[k] = isFinite(v) ? v : 0;
      else if (typeof v === 'string') out[k] = v.slice(0, k === 'pl' ? 30 : k === 'i' ? 80 : maxLen);
      else if (typeof v === 'boolean' || v === null) out[k] = v;
      else if (lists && Array.isArray(v)) out[k] = v.slice(0, 100).filter(function (x) { return x && typeof x === 'object'; }).map(function (x) { return flat(x, 12, 100, false); });
    });
    return out;
  }
  var o = flat(r, 40, 200, true);
  if (o.u != null) o.u = num(o.u);
  return o;
}
function cleanPerson(r) {
  /* people (11 Oct 2026): a waiter with a photo. The photo is a small JPEG data URL, longer than the plain rule allows. */
  if (!r || typeof r !== 'object' || typeof r.id !== 'number' || !txt(r.name, 40)) return null;
  var o = { id: r.id, name: txt(r.name, 40), role: txt(r.role, 20) || 'waiter', u: num(r.u) };
  if (typeof r.photo === 'string' && r.photo.length <= 12000 && r.photo.indexOf('data:image/jpeg;base64,') === 0) o.photo = r.photo;
  if (r.deleted === true) o.deleted = true;
  return o;
}
function cleanFor(k) { return k === 'people' ? cleanPerson : cleanPlain; }
function cleanList(list, fn) { return (Array.isArray(list) ? list : []).map(fn).filter(Boolean); }
function load() {
  try {
    var s = localStorage.getItem(KEY);
    if (s) {
      var d = JSON.parse(s);
      orders = cleanList(d.orders, cleanOrder); expenses = cleanList(d.expenses, cleanExpense); voided = cleanList(d.voided, cleanOrder); seq = num(d.seq);
      if (d.paper80 === false) paper80 = false;
      if (d.matchaLocal === false) matchaLocal = false;
      dirty = !!d.dirty;
      cursor = num(d.cursor); outbox = d.outbox && typeof d.outbox === 'object' ? d.outbox : {}; migrated = !!d.migrated;
      epoch = txt(d.epoch, 64); skew = num(d.skew);
      EXTRA.forEach(function (k) { more[k] = cleanList((d.more || {})[k], cleanFor(k)); });
      var known = Array.isArray(d.kinds) ? d.kinds : [];
      if (cursor > 0 && EXTRA.some(function (k) { return known.indexOf(k) < 0; })) cursor = 0;   /* new kinds since this device last synced: start from the top once */
      cleanList(d.customItems, cleanItem).forEach(addCustomToMenu);
      syncCustomList(); shelfMenu();
      /* very old records carry no trading day: work it out from when they were rung up */
      [orders, expenses, voided].forEach(function (list) {
        list.forEach(function (x) { if (!x.iso && x.id > 1e12) x.iso = isoOf(bizDate(new Date(x.id))); });
      });
    }
    /* No order wipe on load (4 Dec 2026): the live books are never cleared from a till. */
  } catch (e) { storageOK = false; }
}
function stateBlob() {
  return JSON.stringify({
    orders: orders, expenses: expenses, voided: voided, seq: seq,
    paper80: paper80, matchaLocal: matchaLocal, customItems: customItems, dirty: dirty,
    cursor: cursor, outbox: outbox, migrated: migrated, epoch: epoch, skew: skew, more: more, kinds: EXTRA
  });
}
function save() {
  try { localStorage.setItem(KEY, stateBlob()); return; } catch (e) {}
  if (BACKEND && !shrinking) {
    /* this device is out of room: keep fewer days here (the server has them all) and try again */
    shrinking = true;
    KEEP_DAYS = Math.max(7, Math.floor(KEEP_DAYS / 2)); prune();
    try { localStorage.setItem(KEY, stateBlob()); shrinking = false; return; } catch (e2) {}
    shrinking = false;
  }
  storageOK = false; $('storageWarning').classList.remove('hidden');
}
function newId() {
  var t = nowMs();
  if (t <= lastId) t = lastId + 1;
  lastId = t;
  return t;
}
/* Save a change here, and keep it on the upload list until the server confirms it. */
function commit(kind, id) {
  if (kind && BACKEND) outbox[kind + ':' + id] = tagNow();
  dirty = true; save(); queueSync();
}

/* ====== SYNC ====== */
function setSync(state, text) {
  ['syncB', 'syncO'].forEach(function (id) {
    var el = $(id); if (!el) return;
    el.className = 'sync-pill ' + state;
    el.querySelector('span').textContent = text;
  });
}
function waiting() { return Object.keys(outbox).length; }
function waitingMine() { return Object.keys(outbox).filter(sendable).length; }
function token() { var r = authRole(), a = r && auth && (acct ? { token: acct.tokens[r] || '' } : auth.roles[r]); return a ? a.token : ''; }
/* a waiter's tablet runs the Counter screens on the waiter's own sign-in (see WAITER TABLETS) */
function authRole() { return me && me.dev ? 'waiter' : role; }
function idleSyncText() {
  if (IS_PREVIEW && !BACKEND) return setSync('', 'Preview, not syncing');
  if (!BACKEND && !SYNC_URL) return setSync('', 'This device only');
  if (!BACKEND) return setSync(dirty ? 'off' : 'ok', dirty ? 'Waiting to sync' : 'Synced');
  var n = waiting();
  if (!token()) return setSync('off', n ? n + ' waiting, not signed in' : 'Not signed in to the server');
  setSync(n ? 'off' : 'ok', n ? n + ' waiting to upload' : 'Synced');
}
/* When two devices hold the same record, keep the one changed last. */
function pick(a, b) {
  var ua = a.u || 0, ub = b.u || 0;
  if (ub > ua) return b;
  if (ub === ua) {
    if (a.payment === 'Unpaid' && b.payment && b.payment !== 'Unpaid') return b;
    if (b.deleted && !a.deleted) return b;
  }
  return a;
}
function mergeById(a, b) {
  var map = {}, out = [];
  a.forEach(function (x) { map[x.id] = x; });
  b.forEach(function (x) { map[x.id] = map[x.id] ? pick(map[x.id], x) : x; });
  Object.keys(map).forEach(function (k) { out.push(map[k]); });
  out.sort(function (p, q) { return p.id - q.id; });
  return out;
}
function mergeRemote(d) {
  var src = d;
  EXTRA.forEach(function (k) { more[k] = mergeById(more[k], cleanList(src[k], cleanFor(k))); });
  shelfMenu();
  d = { orders: cleanList(d.orders, cleanOrder), voided: cleanList(d.voided, cleanOrder), expenses: cleanList(d.expenses, cleanExpense),
        customItems: cleanList(d.customItems, cleanItem), seq: num(d.seq) };
  voided = mergeById(voided, d.voided || []);
  var gone = {};
  voided.forEach(function (v) { gone[v.id] = 1; });
  /* a voided order must not come back from another device's copy */
  orders = mergeById(orders, d.orders || []).filter(function (o) { return !gone[o.id]; });
  expenses = mergeById(expenses, d.expenses || []);
  seq = Math.max(seq, d.seq || 0);
  var grew = false;
  (d.customItems || []).forEach(function (ci) { if (addCustomToMenu(ci)) grew = true; });
  syncCustomList();
  return grew;
}
function payload() {
  return JSON.stringify({ orders: orders, expenses: expenses, voided: voided, seq: seq, customItems: customItems });
}
function cloudSave(cb) {
  if (!SYNC_URL) { if (cb) cb('No sync URL set'); return; }
  fetch(SYNC_URL, { method: 'POST', mode: 'no-cors', body: payload() })
    .then(function () {
      dirty = false; save();
      setSync('ok', 'Saved ' + new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }));
      if (cb) cb('sent');
    })
    .catch(function (e) {
      dirty = true; save();
      setSync('off', 'Offline, will retry');
      if (cb) cb('FAILED: ' + e.message);
    });
}
function jsonpGet(done, fail) {
  var cbName = '__wc' + Date.now();
  var sc = document.createElement('script');
  var t = setTimeout(function () { cleanup(); fail('timed out'); }, 15000);
  function cleanup() {
    try { delete window[cbName]; } catch (e) { window[cbName] = undefined; }
    if (sc.parentNode) sc.parentNode.removeChild(sc);
    clearTimeout(t);
  }
  window[cbName] = function (d) { cleanup(); done(d); };
  sc.src = SYNC_URL + '?callback=' + cbName + '&t=' + Date.now();
  sc.onerror = function () { cleanup(); fail('could not reach the script'); };
  document.body.appendChild(sc);
}
/* Pull the shared copy, merge it with this device, then push the result. */
function cloudLoad(cb) {
  if (!SYNC_URL) { if (cb) cb(false); return; }
  if (syncing) { syncAgain = true; if (cb) cb(false); return; }
  syncing = true; setSync('busy', 'Syncing');
  jsonpGet(function (d) {
    var grew = mergeRemote(d || {});
    save(); syncing = false;
    if (grew) renderTiles();
    refreshAll();
    cloudSave(function () { if (syncAgain) { syncAgain = false; cloudLoad(); } });
    if (cb) cb(true);
  }, function (err) {
    syncing = false; setSync('off', 'Offline, will retry');
    /* the shared copy could not be read: still send this device's records so they are not stranded here */
    if (dirty && (orders.length || expenses.length || voided.length)) cloudSave();
    if (cb) cb(false, err);
  });
}

/* ---- Supabase backend ---- */
function randomHex() {
  var a = new Uint8Array(16), h = '';
  (window.crypto || window.msCrypto).getRandomValues(a);
  for (var i = 0; i < a.length; i++) h += ('0' + a[i].toString(16)).slice(-2);
  return h;
}
function deviceLabel() {
  var ua = navigator.userAgent;
  var kind = /iPhone/.test(ua) ? 'iPhone' : (/iPad/.test(ua) || (/Mac/.test(ua) && navigator.maxTouchPoints > 1)) ? 'iPad' :
    /Android/.test(ua) ? 'Android' : /Mac/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows PC' : 'Device';
  return kind + ' ' + randomHex().slice(0, 4);
}
function loadAuth() {
  try { auth = JSON.parse(localStorage.getItem(AUTH_KEY) || 'null'); } catch (e) { auth = null; }
  if (!auth || !auth.salt) auth = { salt: randomHex(), device: deviceLabel(), roles: {} };
  if (!auth.roles) auth.roles = {};
  if (!auth.accts) auth.accts = {};   /* people who sign in by email on this device, by email */
  delete auth.roles.owner; delete auth.ownerEmail;   /* the owner's sign-in of 15 Dec 2026, now one of the people */
}
function saveAuth() { try { localStorage.setItem(AUTH_KEY, JSON.stringify(auth)); } catch (e) {} }
/* Lets a device that has signed in before check the PIN with no internet. */
function verifier(r, p) { return sha256(auth.salt + '|' + r + '|' + p); }
function remember(r, p, res) {
  auth.roles[r] = { token: res.token, ver: verifier(r, p), pv: (res.pv || {})[r] || 0 };
  saveAuth();
}
function api(fn, body, cb) {
  var ctl = window.AbortController ? new AbortController() : null, done = false;
  var t = setTimeout(function () { if (ctl) ctl.abort(); }, 20000);
  function finish(err, j) { if (done) return; done = true; clearTimeout(t); cb(err, j); }
  var head = { 'Content-Type': 'application/json', apikey: API_KEY };
  if (/^eyJ/.test(API_KEY)) head.Authorization = 'Bearer ' + API_KEY;
  fetch((CFG.API_RPC_BASE || (API_URL + '/rest/v1/rpc')) + '/' + fn, {
    method: 'POST', headers: head, body: JSON.stringify(body ? { p: body } : {}), signal: ctl ? ctl.signal : undefined
  }).then(function (r) {
    return r.json().then(function (j) { return { status: r.status, j: j }; });
  }).then(function (x) {
    if (x.status >= 400 || !x.j || typeof x.j.ok === 'undefined') finish(new Error((x.j && x.j.message) || ('server said ' + x.status)));
    else finish(null, x.j);
  }, function (e) { finish(e && e.name === 'AbortError' ? new Error('timed out') : e); });
}
function recFor(key) {
  var i = key.indexOf(':'), kind = key.slice(0, i), id = key.slice(i + 1), list, j;
  if (kind === 'customItems') {
    for (j = 0; j < customItems.length; j++) if (customItems[j].n.toLowerCase() === id) return customItems[j];
    return null;
  }
  list = more[kind] || (kind === 'orders' ? orders : kind === 'voided' ? voided : kind === 'expenses' ? expenses : []);
  for (j = 0; j < list.length; j++) if (String(list[j].id) === id) return list[j];
  return null;
}
/* tagged 1, as a PIN's: everything on the device is nobody's in particular, and a person without the right to it must not lose it */
function queueEverything() {
  orders.forEach(function (o) { outbox['orders:' + o.id] = 1; });
  voided.forEach(function (v) { outbox['voided:' + v.id] = 1; });
  expenses.forEach(function (e) { outbox['expenses:' + e.id] = 1; });
  customItems.forEach(function (c) { outbox['customItems:' + c.n.toLowerCase()] = 1; });
  EXTRA.forEach(function (k) { if (k !== 'feed') more[k].forEach(function (r) { outbox[k + ':' + r.id] = 1; }); });   /* the feed is the server's, never sent back */
}
function minDay() { return isoOf(new Date(bizDate().getTime() - KEEP_DAYS * 86400000)); }
/* Full history lives on the server. This device keeps recent days, anything unpaid,
   and anything the server has not confirmed yet. */
function prune() {
  var cut = minDay();
  orders = orders.filter(function (o) {
    var day = o.paidIso && o.paidIso > o.iso ? o.paidIso : o.iso;   /* an old tab paid today still counts in today's drawer */
    return !(day && day < cut && o.payment !== 'Unpaid' && !creditOpen(o) && !outbox['orders:' + o.id]);
  });
  expenses = expenses.filter(function (e) { return !(e.iso && e.iso < cut && !outbox['expenses:' + e.id]); });
  voided = voided.filter(function (v) { var d = v.voidedIso || v.iso; return !(d && d < cut && !outbox['voided:' + v.id]); });
  ['days', 'moves', 'stockmoves'].forEach(function (k) {
    /* stock counts are kept: the latest one is where every stock figure starts from */
    more[k] = more[k].filter(function (x) { return x.kind === 'count' || !(x.iso && x.iso < cut && !outbox[k + ':' + x.id]); });
  });
}
function checkPinVersions(pv) {
  if (!pv) return;
  pinVersions = pv;   /* pv.credit says whether the owner has set a Credit PIN */
  var changed = false;
  Object.keys(auth.roles).forEach(function (r) {
    /* that role's PIN was changed somewhere: this device must confirm the new one online at its next unlock */
    if (pv[r] != null && (auth.roles[r].pv || 0) < pv[r] && auth.roles[r].ver) { auth.roles[r].ver = ''; changed = true; }
  });
  if (changed) saveAuth();
}
/* The till opened on the PIN kept in config.js because the server was out of reach.
   Sign in properly as soon as it answers. */
function serverSignIn(cb) {
  if (!sessionPin || !role || acct) { cb(false); return; }
  var r = role, p = sessionPin;
  api('pos_login', { outlet: OUTLET, role: r, pin: p, device: { label: auth.device } }, function (err, res) {
    if (err) { cb(false); return; }
    if (res.ok) { remember(r, p, res); sessionPin = ''; cb(true); return; }
    if (res.error === 'bad_pin') { sessionPin = ''; if (role === r) logout('That PIN is no longer right. Enter the new one.'); }
    cb(false);
  });
}
/* One round trip: send what the server has not confirmed, take in what other devices did. */
function apiSync(cb, round) {
  if (!token()) {
    serverSignIn(function (ok) { if (ok) apiSync(cb); else { idleSyncText(); if (cb) cb(false, 'not signed in'); } });
    return;
  }
  if (syncing) { syncAgain = true; if (cb) cb(false, 'already syncing'); return; }
  var other = othersTag();
  if (other) { sendAs(other, function () { if (role) apiSync(cb, round); else if (cb) cb(false, 'locked'); }); return; }
  syncing = true; setSync('busy', 'Syncing'); lastSyncAt = Date.now();
  var asRole = authRole(), asWho = acct, asTag = tagNow(), same = function () { return authRole() === asRole && acct === asWho; }, sent = {}, changes = { orders: [], voided: [], expenses: [], customItems: [] };
  Object.keys(outbox).slice(0, 200).forEach(function (k) {
    var rec = recFor(k);
    if (!rec) { delete outbox[k]; return; }
    var kind = k.slice(0, k.indexOf(':'));
    if (!sendable(k)) return;   /* another waiter's order: under this sign-in the server would refuse it */
    (changes[kind] = changes[kind] || []).push(rec); sent[k] = rec.u || 0;
  });
  var asSession = (rolesOn && me && asRole === 'barista') ? me.session : '';   /* whose sign-in this round goes out under */
  api('pos_sync', { token: token(), cursor: cursor, minDay: minDay(), seq: seq, changes: changes, staff: asSession, station: stationOn && role === 'barista' }, function (err, res) {
    syncing = false;
    if (err) {
      setSync('off', waiting() ? waiting() + ' waiting, offline' : 'Offline, will retry');
      serverLost();
      if (cb) cb(false, err.message); return;
    }
    if (!res.ok) {
      if (res.error !== 'auth') serverLost();
      if (res.error === 'auth') {
        if (res.why === 'pins_off') {   /* the admin switched the PINs off; the server has taken in what this till still held */
          auth.pinsOff = true;
          Object.keys(sent).forEach(function (k) { var rec = recFor(k); if (!rec || (rec.u || 0) === sent[k]) delete outbox[k]; });
          save();
        }
        if (asWho) { delete asWho.tokens[asRole]; if (auth.accts[asWho.email]) auth.accts[asWho.email].tokens = asWho.tokens; } else delete auth.roles[asRole];
        saveAuth();
        if (same()) logout(asWho ? 'Your sign-in was ended. Sign in again.' : res.why === 'pins_off' ? 'PINs are switched off now. Sign in with your email and password.'
          : asRole === 'waiter' ? 'Your waiter sign-in was ended. Enter your PIN again.' : 'This device was signed out. Enter the PIN again.', true);
      } else setSync('off', 'Server problem, will retry');
      if (cb) cb(false, res.error); return;
    }
    var nobody = res.roles === true && res.as === 'none' && asRole === 'barista';
    if (typeof res.roles === 'boolean' && res.roles !== rolesOn) { rolesOn = res.roles; loadRoles(function () { applyMe(); if (rolesOn && !me && role === 'barista') askWhoAmI(true); }); }
    if (nobody) {
      /* nothing was written: everything stays queued until the person signs in again */
      /* only if the person on the tablet now is the one this round went out for: an answer to an older round must not sign out whoever signed in since */
      if (me && me.session === asSession) { meOut(false); applyMe(); if (role === 'barista') askWhoAmI(true, 'Your sign-in has ended. Sign in again to save your orders.'); }
      else if (me && role === 'barista') syncAgain = true;
    } else {
      var skippedSet = {};
      (Array.isArray(res.skippedKeys) ? res.skippedKeys : []).forEach(function (k) { skippedSet[k] = 1; });
      var refused = (Array.isArray(res.rejected) ? res.rejected : []).filter(function (k) {
        if (sent[k] == null) return false;
        /* someone else's change that this person may not make: it stays here for them, it is not thrown away */
        if (asWho && !asWho.super && outbox[k] && outbox[k] !== asTag) { held[k] = asTag; return false; }
        return true;
      });
      Object.keys(sent).forEach(function (k) {
        if (skippedSet[k] || held[k] === asTag) return; /* keep retrying invalid/skipped uploads */
        var rec = recFor(k);
        if (!rec || (rec.u || 0) === sent[k]) delete outbox[k];
      });
      if (refused.length) handleRefused(refused);
    }
    var d = { orders: [], voided: [], expenses: [], customItems: [] };
    (res.rows || []).forEach(function (r) { if (Array.isArray(r) && typeof r[0] === 'string') (d[r[0]] = d[r[0]] || []).push(r[1]); });
    var grew = mergeRemote(d);
    serverLostAt = 0;
    if (res.kitchen && typeof res.kitchen === 'object') {
      var kSeen = num(res.kitchen.seen);
      kitchenCfg = { on: res.kitchen.on === true, seen: kSeen, ago: kSeen ? Math.max(0, num(res.now) - kSeen) : Infinity };
    }
    seq = Math.max(seq, num(res.seq));
    if (same()) cursor = num(res.cursor);   /* an answer to a sign-in that has ended says nothing about what the next one has read */
    if (rereadAll) { rereadAll = false; cursor = 0; syncAgain = true; }
    if (res.reset || (res.epoch && epoch && res.epoch !== epoch)) {
      /* the database was restored or replaced: send it everything this device holds, and read it afresh */
      queueEverything(); cursor = 0;
    }
    if (res.epoch) epoch = txt(res.epoch, 64);
    if (res.now) {
      var off = num(res.now) - Date.now();
      skew = Math.abs(off) > 120000 ? off : 0;
      if (Math.abs(off) > 300000 && !skewTold) { skewTold = true; toast("This device's clock is wrong by " + Math.round(Math.abs(off) / 60000) + ' minutes. The till is using the right time.'); }
    }
    checkPinVersions(res.pv);
    if (same()) takeRights(res.account);
    prune(); dirty = waiting() > 0; save();
    if (grew) renderTiles();
    refreshAll();
    if ((res.more || waitingMine() || syncAgain) && (round || 0) < 60) { syncAgain = false; apiSync(cb, (round || 0) + 1); return; }
    var seeded = false;
    if (asRole !== 'waiter' && (!asWho || asWho.super)) {   /* a waiter's tablet does not read the books, so it seeds none */
      if (!more.accounts.length) { seedAccounts(); seeded = true; }
      if (CFG.STOCK && !more.stock.length && !more.recipes.length) { seedStock(); seeded = true; }
    }
    if (seeded && waiting()) { apiSync(cb, (round || 0) + 1); return; }
    if (!menuFromDb && Date.now() - menuAt > 5000) loadMenuFromServer();   /* the one asked for at sign-in did not arrive */
    watchKitchen();
    setSync('ok', 'Saved ' + new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }));
    if (cb) cb(true);
  });
}
/* A menu item's picture: a photo the owner uploaded (deals; kept on Cloudinary by the server)
   or one of the till's own pictures in /img. Uploaded photos get class "own": they are shown
   whole, not zoomed like the cut-out pictures, so a poster keeps its edges. */
function isPhotoUrl(u) { return typeof u === 'string' && /^https:\/\/res\.cloudinary\.com\/[\w-]+\/image\/upload\/[\w\/.,-]+$/.test(u); }
function picSrc(m) { return m && isPhotoUrl(m.img) ? m.img : '/img/' + ((m && m.i) || 'food') + '.jpg'; }
function picImg(m, attrs, cls) {
  var c = ((cls || '') + (m && isPhotoUrl(m.img) ? ' own' : '')).trim();
  return '<img' + (c ? ' class="' + c + '"' : '') + ' src="' + esc(picSrc(m)) + '" alt="" loading="lazy" ' + attrs + '>';
}
function applyDbMenu(items) {
  if (!items || !items.length) return false;
  var keep = MENU.filter(function (m) { return m.custom || m.shelf; });
  MENU = items.map(function (m) {
    var x = {
      c: m.c || m.category || 'Food',
      n: m.n || m.name || '',
      p: Number(m.p != null ? m.p : m.price) || 0,
      k: Number(m.k != null ? m.k : m.cost) || 0,
      i: m.i || m.imageKey || '',
      id: m.id || ''
    };
    if (isPhotoUrl(m.img)) x.img = m.img;
    var parts = cleanDefParts(m.parts);
    if (parts.length) x.parts = parts;
    return x;
  }).filter(function (m) { return m.n; });
  keep.forEach(function (m) { MENU.push(m); });
  menuFromDb = true;
  return true;
}
/* Read at sign-in and again every two minutes (see init), so a deal the owner makes or switches
   off reaches every till without a reload. An unchanged menu is left as it is, tiles and all. */
var menuSig = '', menuAt = 0;
function loadMenuFromServer(cb) {
  var tk = token();
  if (!tk) { if (cb) cb(false); return; }   /* the menu holds the making costs, so the server gives it to a signed-in till only */
  menuAt = Date.now();
  api('pos_menu', { token: tk }, function (err, data) {
    if (err || !data || !data.ok) { if (cb) cb(false); return; }
    var items = data.items || [], sig = JSON.stringify(items);
    if (items.length && sig === menuSig) { if (cb) cb(true); return; }
    if (applyDbMenu(items)) {
      menuSig = sig;
      try { localStorage.setItem(MENU_KEY, sig); } catch (e) {}
      try {
        if (role === 'barista') { renderCats(); renderTiles(); }
      } catch (e) {}
      if (cb) cb(true);
      return;
    }
    if (cb) cb(false);
  });
}
function startSync() {
  loadMenuFromServer();
  if (!BACKEND) { seedAccounts(); seedStock(); cloudLoad(); return; }
  if (!migrated) { queueEverything(); migrated = true; save(); }
  apiSync();
}
function runSync(cb) { if (BACKEND) apiSync(cb); else cloudLoad(cb); }
function queueSync() {
  if (!BACKEND && !SYNC_URL) { idleSyncText(); return; }
  setSync('off', BACKEND ? waiting() + ' waiting to upload' : 'Waiting to sync');
  clearTimeout(syncTimer);
  syncTimer = setTimeout(function () { runSync(); }, BACKEND ? 400 : 1200);
}
function syncNow() {
  if (!BACKEND && !SYNC_URL) { toast(IS_PREVIEW ? 'Preview mode does not sync' : 'No server is set in config.js'); return; }
  runSync(function (ok) { toast(ok ? 'Synced' : 'Could not reach the server'); });
}
function testSync() {
  var out = $('syncDiag');
  out.classList.remove('hidden'); out.innerHTML = 'Testing\u2026';
  if (!BACKEND && !SYNC_URL) { out.innerHTML = '<span class="bad">' + (IS_PREVIEW ? 'Preview mode: sync is switched off on this computer.' : 'No server is set in config.js.') + '</span>'; return; }
  var lines;
  function show() { out.innerHTML = lines.join('<br>'); }
  if (BACKEND) {
    lines = ['This device holds ' + orders.length + ' orders, ' + waiting() + ' waiting to upload'];
    api('pos_ping', null, function (err, res) {
      if (err) { lines.push('<span class="bad">SERVER: not reachable (' + esc(err.message) + ')</span>'); show(); return; }
      lines.push('SERVER: reachable' + (res.ready ? '' : ', but its PINs are not set yet')); show();
      apiSync(function (ok, why) {
        lines.push(ok ? '<span class="good">SYNC: working. Everything on this device is saved on the server.</span>'
                      : '<span class="bad">SYNC: failed' + (why ? ' (' + esc(why) + ')' : '') + '</span>');
        show();
      });
    });
    return;
  }
  lines = ['This device has ' + orders.length + ' orders'];
  jsonpGet(function (d) {
    lines.push('READ: ok, Drive has ' + ((d && d.orders) || []).length + ' orders');
    cloudSave(function (msg) {
      lines.push('WRITE: ' + esc(msg)); show();
      setTimeout(function () {
        jsonpGet(function (d2) {
          var after = ((d2 && d2.orders) || []).length;
          lines.push('VERIFY: Drive now has ' + after + ' orders');
          lines.push(after >= orders.length ? '<span class="good">Sync is working.</span>' : '<span class="bad">The write did not stick. Redeploy the Apps Script as a new version.</span>');
          show();
        }, function (e) { lines.push('VERIFY failed: ' + esc(e)); show(); });
      }, 2500);
    });
  }, function (e) {
    lines.push('<span class="bad">READ FAILED: ' + esc(e) + '</span>');
    lines.push('Check the Apps Script is deployed and the link in config.js is right.');
    show();
  });
}

/* ====== SMALL UI HELPERS ====== */
function toast(m, ms) {
  var t = $('toast'); t.textContent = m; t.classList.add('show'); t.classList.toggle('loud', !!ms);
  clearTimeout(toast._t); toast._t = setTimeout(function () { t.classList.remove('show'); }, ms || 2200);
}
function animateNum(el, to) {
  to = Math.round(to || 0);
  var from = el._v == null ? 0 : el._v;
  el._v = to;
  cancelAnimationFrame(el._raf || 0); clearTimeout(el._end);
  if (reducedMotion() || from === to) { el.textContent = to.toLocaleString(); return; }
  var start = null, dur = 450;
  /* the count-up is decoration: always land on the real figure, even in a background tab */
  el._end = setTimeout(function () { cancelAnimationFrame(el._raf || 0); el.textContent = to.toLocaleString(); }, dur + 150);
  function step(ts) {
    if (start === null) start = ts;
    var k = Math.min(1, (ts - start) / dur); k = 1 - Math.pow(1 - k, 3);
    el.textContent = Math.round(from + (to - from) * k).toLocaleString();
    if (k < 1) el._raf = requestAnimationFrame(step);
  }
  el._raf = requestAnimationFrame(step);
}
function setNum(id, v) { animateNum($(id), v); }
function bump(el, cls) { if (!el) return; el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls); }
function setSeg(id, v) {
  [].forEach.call($(id).querySelectorAll('button'), function (b) {
    var on = (b.getAttribute('data-v') || b.getAttribute('data-role')) === String(v);
    b.classList.toggle('on', on); b.setAttribute('aria-pressed', on ? 'true' : 'false');
  });
}
function measureTop() {
  var bar = document.querySelector('#baristaScreen .top');
  if (bar && bar.offsetHeight) document.documentElement.style.setProperty('--top-h', bar.offsetHeight + 'px');
}
var lastFocus = null;
function openModal(html, cardClass) {
  lastFocus = document.activeElement;
  $('modalCard').classList.remove('chg-wide', 'disc-modal', 'paid-modal', 'remake-modal', 'deal-modal');
  if (cardClass) $('modalCard').classList.add(cardClass);
  $('modalCard').innerHTML = html;
  $('modal').classList.remove('hidden');
  document.body.classList.add('modal-open');
  var f = $('modalCard').querySelector('input,button');
  if (f) f.focus();
}
function closeModal() {
  basketPanel = false;
  if (chg) { chg.pendingCancel = null; chg.cancelPick = ''; }
  paidAsk = null;
  $('modal').classList.add('hidden'); $('modalCard').innerHTML = '';
  $('modalCard').classList.remove('chg-wide', 'disc-modal', 'paid-modal', 'remake-modal', 'deal-modal');
  document.body.classList.remove('modal-open');
  if (lastFocus && lastFocus.focus) lastFocus.focus();
}
function showDone(no, text, holdMs) {
  var d = $('done'), hold = holdMs || 1100;
  $('doneNo').textContent = '#' + pad(no); $('doneT').textContent = text;
  d.classList.remove('hidden', 'out');
  clearTimeout(showDone._a); clearTimeout(showDone._b);
  showDone._a = setTimeout(function () { d.classList.add('out'); }, hold);
  showDone._b = setTimeout(function () { d.classList.add('hidden'); }, hold + 300);
}

/* ====== LOGIN ====== */
function sha256(ascii) {
  function rr(v, a) { return (v >>> a) | (v << (32 - a)); }
  var mp = Math.pow, maxWord = mp(2, 32), i, j, result = '', words = [], bitLen = ascii.length * 8;
  var hash = sha256.h = sha256.h || [], k = sha256.k = sha256.k || [], primes = k.length, comp = {};
  for (var c = 2; primes < 64; c++) {
    if (!comp[c]) {
      for (i = 0; i < 313; i += c) comp[i] = c;
      hash[primes] = (mp(c, .5) * maxWord) | 0;
      k[primes++] = (mp(c, 1 / 3) * maxWord) | 0;
    }
  }
  ascii += '\x80';
  while (ascii.length % 64 - 56) ascii += '\x00';
  for (i = 0; i < ascii.length; i++) {
    j = ascii.charCodeAt(i);
    if (j >> 8) return '';
    words[i >> 2] |= j << ((3 - i) % 4) * 8;
  }
  words[words.length] = ((bitLen / maxWord) | 0);
  words[words.length] = (bitLen);
  for (j = 0; j < words.length;) {
    var w = words.slice(j, j += 16), old = hash;
    hash = hash.slice(0, 8);
    for (i = 0; i < 64; i++) {
      var w15 = w[i - 15], w2 = w[i - 2], a = hash[0], e = hash[4];
      var t1 = hash[7] + (rr(e, 6) ^ rr(e, 11) ^ rr(e, 25)) + ((e & hash[5]) ^ ((~e) & hash[6])) + k[i] +
        (w[i] = (i < 16) ? w[i] : (w[i - 16] + (rr(w15, 7) ^ rr(w15, 18) ^ (w15 >>> 3)) + w[i - 7] + (rr(w2, 17) ^ rr(w2, 19) ^ (w2 >>> 10))) | 0);
      var t2 = (rr(a, 2) ^ rr(a, 13) ^ rr(a, 22)) + ((a & hash[1]) ^ (a & hash[2]) ^ (hash[1] & hash[2]));
      hash = [(t1 + t2) | 0].concat(hash);
      hash[4] = (hash[4] + t1) | 0;
    }
    for (i = 0; i < 8; i++) hash[i] = (hash[i] + old[i]) | 0;
  }
  for (i = 0; i < 8; i++) for (j = 3; j + 1; j--) { var b = (hash[i] >> (j * 8)) & 255; result += ((b < 16) ? 0 : '') + b.toString(16); }
  return result;
}
function pinHash(r, p) { return sha256('whipped-pos|' + r + '|' + p); }
function lockLeft() {
  var until = 0;
  try { until = +localStorage.getItem(LOCK_KEY) || 0; } catch (e) {}
  return Math.max(0, Math.ceil((until - Date.now()) / 1000));
}
function drawDots(bad) {
  var h = '';
  for (var i = 0; i < PIN_DIGITS; i++) h += '<i' + (i < pin.length ? ' class="on"' : '') + '></i>';
  var d = $('pinDots'); d.innerHTML = h;
  d.setAttribute('aria-label', 'PIN, ' + pin.length + ' of ' + PIN_DIGITS + ' digits entered');
  if (bad) bump(d, 'bad');
}
function pinMsg(t, bad) { var m = $('pinMsg'); m.textContent = t; m.classList.toggle('bad', !!bad); }
function tickLock() {
  clearInterval(lockTimer);
  function show() {
    var s = lockLeft();
    if (s > 0) pinMsg('Too many wrong tries. Wait ' + s + ' seconds.', true);
    else { clearInterval(lockTimer); pinMsg('Enter your PIN'); }
  }
  show(); lockTimer = setInterval(show, 1000);
}
function pressKey(k) {
  if (byEmail()) return;
  if (lockLeft() > 0) { bump($('pinDots'), 'bad'); return; }
  if (k === 'back') pin = pin.slice(0, -1);
  else if (pin.length < PIN_DIGITS) pin += k;
  if (pin.length && !$('pinMsg').classList.contains('bad')) pinMsg('Enter your PIN');
  drawDots();
  if (pin.length === PIN_DIGITS) setTimeout(tryLogin, 140);
}
function configPinOk(r, p) {
  var h = r === 'owner' ? CFG.PIN_OWNER_HASH : CFG.PIN_BARISTA_HASH;
  return !!h && pinHash(r, p) === h;
}
function loginWrong() {
  fails++;
  drawDots(true);
  if (fails >= 5) {
    fails = 0;
    try { localStorage.setItem(LOCK_KEY, String(Date.now() + 30000)); } catch (e) {}
    tickLock();
  } else pinMsg(loginRole === 'waiter' ? 'That PIN is not a waiter\'s. Try again.' : 'Wrong PIN for ' + (pinRole() === 'owner' ? 'Owner' : 'the counter') + '. Try again.', true);
}
function loginOk(r) {
  fails = 0; drawDots(); pinMsg('Enter your PIN');
  keepMode(); login(r);
}
function waitText(sec) { sec = num(sec) || 60; return sec < 100 ? Math.ceil(sec) + ' seconds' : Math.ceil(sec / 60) + ' minutes'; }
function tryLogin() {
  if (pin.length !== PIN_DIGITS || checking) return;
  var p = pin, r = pinRole();
  pin = '';
  if (r === 'waiter') { waiterTryLogin(p); return; }
  if (!BACKEND) { if (configPinOk(r, p)) loginOk(r); else loginWrong(); return; }
  var known = auth.roles[r];
  if (known && known.ver && known.ver === verifier(r, p)) { loginOk(r); return; }
  /* first sign-in on this device, a changed PIN, or a wrong PIN: the server decides */
  checking = true; drawDots(); pinMsg('Checking');
  api('pos_login', { outlet: OUTLET, role: r, pin: p, token: known ? known.token : '', device: { label: auth.device } }, function (err, res) {
    checking = false;
    if (err) {
      if (known && known.ver) loginWrong();
      else if (configPinOk(r, p)) {
        sessionPin = p; loginOk(r);
        toast('Server out of reach. Orders stay on this device and upload later.');
      } else { drawDots(true); pinMsg('Could not reach the server. Check the internet and try again.', true); }
      return;
    }
    if (res.ok) { remember(r, p, res); loginOk(r); return; }
    if (res.error === 'locked') { drawDots(true); pinMsg('Too many wrong tries. Try again in ' + waitText(res.wait) + '.', true); return; }
    if (res.error === 'not_set_up') { drawDots(true); pinMsg('PINs are not set on the server yet.', true); return; }
    if (res.error === 'pins_off') { pinsAreOff(); return; }
    loginWrong();
  });
}
function renderLogin() {
  var h = new Date().getHours();
  $('greet').textContent = h < 4 ? 'Still open' : h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
  $('loginDay').textContent = bizLabel();
  $('verLbl').textContent = BRAND.app + ' ' + (CFG.VERSION || '');
  $('verLblO').textContent = BRAND.app + ' ' + (CFG.VERSION || '');
  drawDots();
  if (lockLeft() > 0) tickLock();
  showLoginMode();
  askWays();
}
/* ---- by email and password: everyone has their own (22 Dec 2026) ---- */
function byEmail() { return BACKEND && loginRole === 'email'; }
function pinRole() { return loginRole === 'email' ? 'owner' : loginRole; }   /* with no server there are only the two PINs in config.js */
function keepMode() { try { localStorage.setItem(MODE_KEY, loginRole); } catch (e) {} }
function ownMsg(t, bad) { var m = $('ownMsg'); m.textContent = t || ''; m.classList.toggle('bad', !!bad); }
function showLoginMode() {
  if (BACKEND && auth.pinsOff) loginRole = 'email';
  setSeg('roleSeg', loginRole);
  var em = byEmail();
  $('roleSeg').classList.toggle('hidden', !!(BACKEND && auth.pinsOff));
  $('ownerForm').classList.toggle('hidden', !em);
  $('pinBox').classList.toggle('hidden', em);
  if (!em) return;
  if (!$('ownMsg').classList.contains('bad')) ownMsg('');
  if (!$('loginScreen').classList.contains('hidden') && window.matchMedia && window.matchMedia('(pointer:fine)').matches) {
    setTimeout(function () { ($('ownEmail').value ? $('ownPass') : $('ownEmail')).focus(); }, 30);
  }
}
/* does this till still take the Counter and Waiter PINs? the admin can switch them off */
function askWays() {
  if (!BACKEND) return;
  api('pos_sign_in_ways', { outlet: OUTLET }, function (err, res) {
    if (err || !res || !res.ok || !!auth.pinsOff === !res.pins) return;
    auth.pinsOff = !res.pins; saveAuth();
    if (!$('loginScreen').classList.contains('hidden')) showLoginMode();
  });
}
function pinsAreOff() {
  auth.pinsOff = true; saveAuth(); drawDots(); showLoginMode();
  ownMsg('PINs are switched off now. Sign in with your email and password.', true);
}
function emailTryLogin() {
  if (ownChecking) return;
  var email = $('ownEmail').value.trim().toLowerCase(), pass = $('ownPass').value;
  if (!email || !pass) { ownMsg(email ? 'Enter your password.' : 'Enter your email.', true); bump($('ownerForm'), 'bad'); ($('ownEmail').value ? $('ownPass') : $('ownEmail')).focus(); return; }
  var known = auth.accts[email];
  ownChecking = true; $('ownGo').disabled = true; ownMsg('Checking');
  api('pos_sign_in', { outlet: OUTLET, email: email, password: pass, tokens: (known && known.tokens) || {}, device: { label: auth.device } }, function (err, res) {
    ownChecking = false; $('ownGo').disabled = false;
    if (err) {
      /* a device this person has signed in on before opens without the internet */
      if (known && known.ver && known.ver === acctVer(email, pass)) {
        signedIn(copy(known), null);
        toast('Server out of reach. Orders stay on this device and upload later; HR needs the internet.');
      } else ownMsg('Could not reach the server. Check the internet and try again.', true);
      return;
    }
    if (res.ok) {
      var a = res.account || {};
      signedIn({ id: String(a.id), name: txt(a.name, 60) || email, email: email, role: txt(a.role, 40), super: !!a.super, perms: a.perms || [], tokens: res.tokens || {}, staff: res.staff || null, ver: acctVer(email, pass) }, res.hr);
      return;
    }
    if (known && known.ver && known.ver === acctVer(email, pass)) { known.ver = ''; saveAuth(); }   /* the password was changed, or the person switched off */
    $('ownPass').value = ''; bump($('ownerForm'), 'bad');
    ownMsg(res.error === 'locked' ? 'Too many wrong tries. Try again in ' + waitText(res.wait) + '.'
      : res.error === 'switched_off' ? 'This sign-in is switched off. Ask the super admin.'
      : res.error === 'nothing_on' ? 'Nothing is switched on for you yet. Ask the super admin.'
      : 'Wrong email or password. Try again.', true);
    $('ownPass').focus();
  });
}
/* the person is in: straight to their one side, or to the modules page when they have more than one */
function signedIn(a, hr) {
  acct = a; held = {}; triedAt = {};
  saveAcct(); keepMode();
  $('ownEmail').value = ''; $('ownPass').value = ''; ownMsg('');
  hrIssued = (hr && hr.token) || '';
  try { if (hrIssued) localStorage.setItem(HR_TOKEN_KEY, hrIssued); else localStorage.removeItem(HR_TOKEN_KEY); } catch (e) {}
  lastActive = Date.now();
  if (hasModules()) { openModules(); return; }
  var d = mySides()[0];
  if (d === 'hr') {
    if (hrIssued) openHr(); else { acct = null; ownMsg('HR needs the internet. Try again once the server is back.', true); }
  } else if (!acct.tokens[SIDE_ROLE[d]]) { acct = null; ownMsg(d === 'waiter' ? 'Waiters need the internet to sign in.' : 'Could not open it. Try again.', true); }
  else {
    openSide(d);
    if (d === 'waiter') toast('Hello ' + me.name + '. Your orders go to the kitchen and the till.');
  }
}
function modulesShown() { return !$('modulesScreen').classList.contains('hidden'); }
var modTimer = null;
function openModules() {
  if (role === 'barista' && ui.tab === 'change') closeChangePage();
  if (role) lockCredit(true);
  lastActive = Date.now();
  ['loginScreen', 'ownerScreen', 'baristaScreen'].forEach(function (id) { $(id).classList.add('hidden'); });
  $('modulesScreen').classList.remove('hidden');
  drawModules();
  $('verLblM').textContent = BRAND.app + ' ' + (CFG.VERSION || '');
  modClock();
  if (!modTimer) modTimer = setInterval(function () { if (modulesShown()) modClock(); }, 15000);
  window.scrollTo(0, 0);
}
/* a card for each side the person may open; POS Admin and HR carry today's figures */
var MOD_ICON = {
  counter: '<path d="M4 11h16l1.2 8.2a1.6 1.6 0 0 1-1.6 1.8H4.4a1.6 1.6 0 0 1-1.6-1.8z"/><path d="M7 11V4.5h7V11M17 11V7.5h-3M7.5 15h.01M12 15h.01M16.5 15h.01"/>',
  waiter: '<path d="M3 17h18M5 17a7 7 0 0 1 14 0M12 10V7.5M10.4 7.5h3.2"/><path d="M4.5 20.5h15"/>',
  perms: '<circle cx="8.2" cy="8.2" r="4.4"/><path d="M11.4 11.4L20.5 20.5M16.4 16.4l2.6-2.6M13.7 13.7l2-2"/>'
};
function slimCard(k, name, sub) {
  return '<button type="button" class="mx-slim ' + k + '" data-act="mod-' + k + '">' +
    '<span class="mx-ico" aria-hidden="true"><svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">' + MOD_ICON[k] + '</svg></span>' +
    '<span class="mx-name"><b>' + name + '</b><small>' + sub + '</small></span>' +
    '<span class="mx-arrow" aria-hidden="true"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14M13 6l6 6-6 6"/></svg></span></button>';
}
function drawModules() {
  if (!acct) return;
  var n = String(acct.name || '').trim() || 'Owner', pos = hasSide('pos'), hr = hasSide('hr');
  $('modName').textContent = n; $('modHi').textContent = n;
  $('modAv').textContent = n.charAt(0).toUpperCase();
  $('modRole').textContent = acct.super ? 'Super admin' : acct.role || 'Staff';
  $('mxPos').classList.toggle('hidden', !pos); $('mxPos').classList.toggle('plain', !can('pos.today'));
  $('mxHr').classList.toggle('hidden', !hr); $('mxHr').classList.toggle('plain', !hrFigures());
  $('mxGrid').setAttribute('data-big', (pos ? 1 : 0) + (hr ? 1 : 0));
  $('mxMore').innerHTML = (hasSide('counter') ? slimCard('counter', 'Counter', 'Ring orders and run the drawer') : '') +
    (hasSide('waiter') ? slimCard('waiter', 'Waiter', 'Take orders at the tables') : '') +
    (acct.super ? slimCard('perms', 'Department permissions', 'Who can open and change what') : '');
  $('mxMore').classList.toggle('hidden', !$('mxMore').innerHTML);
  $('modSub').textContent = (pos && can('pos.today')) || (hr && hrFigures()) ? 'Here is today so far. Pick where to go.' : 'Pick where to go.';
  loadModData();
}
function modClock() {
  var d = new Date(), h = d.getHours();
  $('modGreet').textContent = h < 4 ? 'Still open' : h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
  $('modDay').textContent = bizLabel();
  $('mxClock').textContent = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}
function loadModData() { if (hasSide('pos') && can('pos.today')) loadModPos(); if (hasSide('hr') && hrFigures()) loadModHr(); }
/* who is in is counted from everyone's attendance */
function hrFigures() { return can('hr.home') && can('hr.attendance'); }
function clockLabel(slot) { var h = (DAY_CUTOFF_HOUR + slot) % 24; return h === 0 ? '12 AM' : h === 12 ? 'Noon' : (h % 12) + (h < 12 ? ' AM' : ' PM'); }
function stampNote(id, text) { $(id).textContent = text; }
/* POS card: today so far, from the server (pos_today), the same sums as the dashboard's Today tab */
function loadModPos() {
  var tok = acct && acct.tokens.owner;
  if (!BACKEND || !tok) { stampNote('mxPosNote', 'Today\'s figures need the internet.'); return; }
  api('pos_today', { token: tok }, function (err, res) {
    if (err || !res || !res.ok) {
      stampNote('mxPosNote', res && res.error === 'auth' ? 'Sign in again to see today\'s figures.' : 'Could not load today\'s figures just now.');
      return;
    }
    $('mxSales').innerHTML = esc(n0(res.sales)) + '<small>PKR</small>';
    $('mxOrders').textContent = n0(res.orders);
    $('mxAvg').textContent = res.orders ? n0(res.sales / res.orders) : '0';
    $('mxUnpaid').textContent = n0(res.unpaid);
    var vs = $('mxVs');
    if (num(res.prevByNow) > 0) {
      var pct = Math.round((num(res.sales) - num(res.prevByNow)) / num(res.prevByNow) * 100);
      vs.textContent = (pct >= 0 ? '▲ ' : '▼ ') + Math.abs(pct) + '% vs yesterday by this time';
      vs.className = 'mx-vs ' + (pct >= 0 ? 'up' : 'down');
    } else vs.className = 'mx-vs hidden';
    var hours = Array.isArray(res.hours) ? res.hours : [], nowSlot = num(res.nowSlot), first = 8, max = 0, i, h = '';
    for (i = 0; i < 24; i++) { if (num(hours[i]) > 0 && i < first) first = i; if (num(hours[i]) > max) max = num(hours[i]); }
    for (i = first; i < 24; i++) {
      var v = num(hours[i]), cls = i > nowSlot ? 'later' : i === nowSlot ? 'now' : '';
      h += '<i class="' + cls + '" style="--h:' + (max ? Math.max(4, Math.round(v / max * 100)) : 4) + '%" title="' + esc(clockLabel(i) + ': ' + n0(v) + ' PKR') + '"></i>';
    }
    $('mxBars').innerHTML = h;
    var mid = first + Math.round((24 - first) / 2);
    $('mxAxis').innerHTML = '<span>' + esc(clockLabel(first)) + '</span><span>' + esc(clockLabel(mid)) + '</span><span>' + esc(clockLabel(24)) + '</span>';
    stampNote('mxPosNote', 'Updated ' + new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }));
  });
}
/* HR card: who is in right now, late today and leave waiting, from the HR sign-in this device holds */
var FACE_TONES = ['#F5C538', '#A8D5B5', '#F6B4B8', '#BFD7F2', '#E8D3B0', '#D9C8F0'];
function hrGet(path, tok) {
  return fetch(HR_API + path, { headers: { Authorization: 'Bearer ' + tok }, cache: 'no-store' }).then(function (r) {
    if (!r.ok) throw new Error('http ' + r.status);
    return r.json();
  });
}
function loadModHr() {
  var tok = '';
  try { tok = localStorage.getItem(HR_TOKEN_KEY) || ''; } catch (e) {}
  if (!tok || !window.fetch || !window.Promise) { stampNote('mxHrNote', 'HR needs the internet.'); return; }
  /* late counts on the business day (a night shift that began yesterday is still today's until 04:00) */
  var d = new Date(), today = isoOf(d), yday = isoOf(new Date(d.getTime() - 86400000)), bday = isoNow();
  Promise.all([hrGet('/dashboard', tok), hrGet('/attendance?from=' + yday + '&to=' + today + '&limit=500', tok)]).then(function (out) {
    var k = (out[0] && out[0].data && out[0].data.kpis) || {}, rows = (out[1] && out[1].data) || [];
    var seen = {}, inside = [], late = 0, now = Date.now();
    rows.forEach(function (r) {
      var emp = r.employee || {}, id = String(emp._id || r.employee || '');
      if (r.workDate === bday && (r.status === 'Late' || num(r.lateMinutes) > 0)) late++;
      var since = r.timeInAt ? now - Date.parse(r.timeInAt) : -1;   /* same rule as HR's "Inside now" */
      if (r.currentlyInside && since >= 0 && since < 18 * 3600000 && id && !seen[id]) { seen[id] = 1; inside.push(emp); }
    });
    $('mxIn').textContent = inside.length;
    $('mxOf').textContent = k.activeEmployees != null ? '/ ' + num(k.activeEmployees) : '';
    $('mxLate').textContent = late;
    $('mxLeave').textContent = num(k.pendingHr);
    var show = inside.slice(0, 6), more = inside.length - show.length;
    $('mxFaces').innerHTML = show.map(function (emp, i) {
      var nm = String(emp.displayName || '?'), first = nm.split(/\s+/)[0];
      var pic = /^https:\/\//.test(String(emp.photoUrl || '')) ? '<img src="' + esc(emp.photoUrl) + '" alt="">' : esc(nm.charAt(0).toUpperCase());
      return '<span class="mx-face" title="' + esc(nm) + '"><span style="background:' + FACE_TONES[i % FACE_TONES.length] + '">' + pic + '</span><em>' + esc(first) + '</em></span>';
    }).join('') + (more > 0 ? '<span class="mx-face more"><span>+' + more + '</span><em>more</em></span>' : '') +
      (inside.length ? '' : '<span class="mx-note" style="opacity:.7">Nobody is in right now.</span>');
    stampNote('mxHrNote', 'Updated ' + new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }));
  }).catch(function () { stampNote('mxHrNote', 'Could not load HR just now.'); });
}
function login(r) {
  role = r; lastActive = Date.now();
  paintRights();
  if (CAMERAS) { basketLast = 0; setTimeout(function () { pollBaskets(true); }, 0); }
  $('loginScreen').classList.add('hidden');
  if (r === 'barista') {
    $('baristaScreen').classList.remove('hidden');
    showTab('sell');
    renderCats(); renderTiles(); renderCart(); refreshAll();
    measureTop();
    setWho(who); wearName();
    if (me && me.dev) { applyMe(); resetOrderForm(); renderCart(); }   /* a waiter's tablet: their name is on it already */
    else {
      applyMe(); if (rolesOn && !me) askWhoAmI(true);
      loadRoles(function () { applyMe(); if (rolesOn) { if (!me) askWhoAmI(true); else showTab(me.role === 'waiter' ? 'sell' : 'orders'); } else if (STAFF.length && !who && !stationOn) askWho(true); });
    }
    if (stationOn && !(me && me.dev)) showStation();
    renderKitchenState();
  } else {
    $('ownerScreen').classList.remove('hidden');
    document.body.removeAttribute('data-me'); wearName();
    showOTab('today'); refreshAll();
    loadRoles(function () { renderStaff(); if (rolesOn && menuPublished !== txt(CFG.VERSION, 40)) publishMenu(true); });
  }
  idleSyncText();
  window.scrollTo(0, 0);
  startSync();
}
function logout(msg, forced) {
  if (me && me.dev) {
    /* a waiter's orders go out under their own sign-in: send them before the next waiter signs in */
    if (waitingMine() && !forced) {
      toast('Sending your orders first…');
      runSync(function (ok) { if (ok && !waitingMine()) logout(msg); else toast('Your orders have not reached the till yet. Check the internet, then lock again.'); });
      return;
    }
  }
  /* a waiter's sign-in ends with the lock; the counter's and the dashboard's stay on the device, for a day without internet */
  var wt = acct ? acct.tokens.waiter : (me && me.dev ? token() : '');
  if (wt && BACKEND && !forced) api('pos_logout', { token: wt }, function () {});
  if (acct) { delete acct.tokens.waiter; saveAcct(); } else if (me && me.dev) { delete auth.roles.waiter; saveAuth(); }
  closeSide();
  acct = null; paintRights();
  if (CAMERAS) { basketPanel = false; basketData = { open: [], left: [] }; if ($('basketOwnerBack')) $('basketOwnerBack').classList.add('hidden'); renderBaskets(); }
  pin = ''; sessionPin = '';
  $('loginScreen').classList.remove('hidden');
  $('ownEmail').value = ''; $('ownPass').value = ''; ownMsg('');
  /* the HR sign-in goes too, so nobody opens HR from this tablet after the person leaves */
  try { if (hrIssued && localStorage.getItem(HR_TOKEN_KEY) === hrIssued) localStorage.removeItem(HR_TOKEN_KEY); } catch (e) {}
  hrIssued = '';
  renderLogin();
  if (msg) toast(msg);
}

/* ====== SIGN-IN BY EMAIL, AND WHAT EACH PERSON MAY OPEN AND CHANGE (22 Dec 2026) ======
   Everyone has their own email and password. The super admin switches their permissions on or off on HR's
   Department permissions page, and the till shows a person only what is switched on: the sides (Counter, Waiter,
   POS Admin, HR), the tabs and the buttons. The server checks every change again, so hiding is only half of it.
   The Counter and Waiter PINs carry no person, so they keep the rights they always had until the admin
   switches the PINs off. */
var acct = null;   /* the person signed in by email: id, name, email, role, super, perms, tokens per side, staff (their waiter) */
var held = {}, triedAt = {};   /* unsent changes of someone else: refused under this sign-in, and when their own was last tried */
var MODE_KEY = 'whipped_pos_signin' + SUF;
var SIDE_ROLE = { counter: 'barista', waiter: 'waiter', pos: 'owner' }, ROLE_SIDE = { barista: 'counter', waiter: 'waiter', owner: 'pos' };

/* true when the person has any of these permissions; a PIN and the super admin have them all */
function can() {
  if (!acct || acct.super) return true;
  for (var i = 0; i < arguments.length; i++) if (acct.perms.indexOf(arguments[i]) >= 0) return true;
  return false;
}
function hasSide(d) {
  if (!acct) return false;
  if (acct.super) return d !== 'waiter';   /* the super admin is nobody on the waiter list */
  return acct.perms.some(function (k) { return k.indexOf(d + '.') === 0; });
}
function mySides() { return ['counter', 'waiter', 'pos', 'hr'].filter(hasSide); }
function hasModules() { return !!acct && (acct.super || mySides().length > 1); }
function side() { return ROLE_SIDE[authRole()] || ''; }

/* What each permission opens on the till: [permission (any one of them), buttons by data-act (act=V: only with that
   data-v), anything else on the page]. One table hides them and refuses them. */
var RULES = {
  counter: [
    ['counter.sell.charge', 'charge pay-now', '#paySeg,#cashIn'],
    ['counter.sell.later', 'pay-later', ''],
    ['counter.sell.discount', 'discount apply-disc paid-deal paid-disc', ''],
    ['counter.sell.credit', 'credit-pick credit-new pay-method=Credit', '#paySeg [data-v="Credit"]'],
    ['counter.sell.custom', 'custom save-custom', '.tile.custom'],
    ['counter.orders.pay', 'ask-paid paid-by', ''],
    ['counter.orders.change', 'chg-ask run-note run-note-save run-note-clear', ''],
    ['counter.orders.change counter.sell.later', 'table-add chg-apply', ''],
    ['counter.orders.void', 'ask-void confirm-void', ''],
    ['counter.orders.remake', 'remake-ask remake-send', ''],
    ['counter.orders.print', 'reprint reprint-by reslip rekitchen', ''],
    ['counter.kitchen.served', 'served unserve', ''],
    ['counter.till.close', 'close-day', ''],
    ['counter.till.opening counter.till.close', 'set-opening', ''],
    ['counter.till.cash', 'move-add move-del', ''],
    ['counter.till.sign', 'sign-ask sign-now', '#signCardB'],
    ['counter.till.count', 'count-ask count-save vdel-ask', ''],
    ['counter.till.waste', 'waste-ask waste-save', ''],
    ['counter.till.outs', 'outs-ask outs-apply', ''],
    ['counter.till.count counter.till.waste counter.till.outs', '', '#stockCardB'],
    ['counter.till.printer', 'station-on bell-test lan-check lan-test lan-toggle', '#kpCard,#bellCard'],
    ['counter.stock.weigh', 'wgh-pick wgh-clear wgh-connect wgh-forget', '#tabStock .wgh-grid,#wghListH,#wghList'],
    ['counter.stock.expense', '', '#bExpBox'],
    ['counter.credit.settle', 'credit-settle credit-settle-go', '']
  ],
  waiter: [
    ['waiter.orders.change', 'chg-ask run-note run-note-save run-note-clear table-add chg-apply', ''],
    ['waiter.orders.sign', 'sign-ask sign-now', '#tabOrders .waiter-only']
  ],
  pos: [
    ['pos.today', '', '#ownerScreen .owner-main'],
    ['pos.today.pay', 'ask-paid paid-by', ''],
    ['pos.today.change', 'chg-ask run-note run-note-save run-note-clear chg-apply remake-ask remake-send', ''],
    ['pos.today.void', 'ask-void confirm-void', ''],
    ['pos.today.print', 'reprint reprint-by reslip rekitchen', ''],
    ['pos.today.expense', '', '#oExpBox'],
    ['pos.today.expensedel', 'ask-del-exp confirm-del-exp', ''],
    ['pos.accounts.receive', 'acct-receive acct-settle', ''],
    ['pos.accounts.edit', 'acct-remove', '#acctFormH,#acctForm'],
    ['pos.credit.settle pos.credit.salary', 'credit-settle', ''],
    ['pos.credit.settle', 'credit-settle-go=Cash', ''],
    ['pos.credit.salary', 'credit-settle-go=Salary', ''],
    ['pos.credit.names', 'credit-add credit-del', '#crNamesBox'],
    ['pos.credit.pin', 'credit-pin-save', '#crPinBox'],
    ['pos.days.close', 'close-day set-opening', ''],
    ['pos.days.cash', 'move-add move-del', ''],
    ['pos.days.sign', 'sign-ask sign-now', ''],
    ['pos.deals.edit', 'deal-edit deal-save deal-part-add deal-part-del deal-photo-del', ''],
    ['pos.deals.onoff', 'deal-onoff', ''],
    ['pos.stock.count', 'count-ask count-save', ''],
    ['pos.stock.waste', 'waste-ask waste-save', ''],
    ['pos.stock.items', 'stock-edit stock-save stock-del stock-apply vendor-edit vendor-save vendor-del vitem-edit vitem-save vitem-del vdel-ask vret-ask vmove-save vsettle', ''],
    ['pos.stock.recipes', 'rc-ask rc-add rc-del rc-save stock-apply', ''],
    ['pos.stock.outs', 'outs-ask outs-apply', ''],
    ['pos.gas', '', '#gasPillO'],
    ['pos.settings.waiters', 'person-add person-edit person-save person-del wpin-set wpin-save wpin-off', '#waitersCard'],
    ['pos.settings.pins', 'pin-line', '#pinCard'],
    ['pos.settings.printer', 'kitchen-toggle', '#kpOwnerCard'],
    ['pos.settings.export', 'export-csv export-json', '#backupBox']
  ]
};
function ruleOk(r) { return can.apply(null, r[0].split(' ')); }
/* the button's permission is off: say so, and do nothing */
function notAllowed(act, v) {
  if (!acct || !act) return false;
  var no = (RULES[side()] || []).some(function (r) {
    return !ruleOk(r) && r[1].split(' ').some(function (a) { var p = a.split('='); return p[0] === act && (!p[1] || p[1] === v); });
  });
  if (no) toast('That is not switched on for you. Ask the super admin.');
  return no;
}
/* a tab is a page on the permissions list; Change belongs to whoever may change an order or add to one */
function tabOk(t) {
  if (!acct) return true;
  if (t === 'change') return side() === 'waiter' ? can('waiter.orders.change') : can('counter.orders.change', 'counter.sell.later', 'pos.today.change');
  return can(side() + '.' + t);
}
function firstTab(barId, attr) {
  var b = [].filter.call($(barId).querySelectorAll('button[' + attr + ']'), function (x) { return !x.classList.contains('hidden') && tabOk(x.getAttribute(attr)); })[0];
  return b ? b.getAttribute(attr) : '';
}
/* one style sheet for the person and the side they are on: what is switched off is not on the page */
function paintRights() {
  var st = $('rightsStyle'), off = [], s = side();
  if (!st) { st = document.createElement('style'); st.id = 'rightsStyle'; document.head.appendChild(st); }
  if (acct && s) {
    (RULES[s] || []).forEach(function (r) {
      if (ruleOk(r)) return;
      r[1].split(' ').forEach(function (a) { var p = a.split('='); if (p[0]) off.push('[data-act="' + p[0] + '"]' + (p[1] ? '[data-v="' + p[1] + '"]' : '')); });
      if (r[2]) off.push(r[2]);
    });
    [['bTabs', 'data-tab'], ['oTabs', 'data-otab']].forEach(function (x) {
      if ((x[0] === 'oTabs') !== (s === 'pos')) return;
      [].forEach.call($(x[0]).querySelectorAll('button[' + x[1] + ']'), function (b) { var t = b.getAttribute(x[1]); if (!tabOk(t)) off.push('#' + x[0] + ' [' + x[1] + '="' + t + '"]'); });
    });
  }
  st.textContent = off.length ? off.join(',') + '{display:none!important}' : '';
  ['modBack', 'modBackB'].forEach(function (id) { $(id).classList.toggle('hidden', !hasModules()); });
  $('permsCard').classList.toggle('hidden', !(acct && acct.super));
}
/* the admin changed this person's permissions while they are signed in: the answer to the next sync carries them */
function takeRights(a) {
  if (!acct || !a || a.id !== acct.id) return;
  var pick = function (x) { return JSON.stringify([x.name, x.role, !!x.super, x.perms]); };
  if (pick(a) === pick(acct)) return;
  acct.name = a.name; acct.role = a.role; acct.super = !!a.super; acct.perms = a.perms || [];
  saveAcct(); wearName(); paintRights();
  if (role === 'barista' && !tabOk(ui.tab)) showTab('sell'); else if (role === 'owner' && !tabOk(ui.otab)) showOTab('today');
  if (role) refreshAll();
  if (modulesShown()) drawModules();
  toast('Your permissions were changed just now.');
}

/* ---- who is signed in on this device ---- */
function acctVer(email, pass) { return verifier('email', email + '|' + pass); }
function saveAcct() {
  if (!acct) return;
  auth.accts[acct.email] = { id: acct.id, name: acct.name, email: acct.email, role: acct.role, super: !!acct.super, perms: acct.perms, tokens: acct.tokens, staff: acct.staff || null, ver: acct.ver || '', at: Date.now() };
  /* the last 20 people; never one whose changes are still waiting here */
  var list = Object.keys(auth.accts).sort(function (a, b) { return num(auth.accts[b].at) - num(auth.accts[a].at); });
  list.slice(20).forEach(function (e) {
    var id = auth.accts[e].id + '|';
    if (!Object.keys(outbox).some(function (k) { return String(outbox[k]).indexOf(id) === 0; })) delete auth.accts[e];
  });
  saveAuth();
}
function acctById(id) {
  if (acct && acct.id === id) return acct;
  var hit = null;
  Object.keys(auth.accts).forEach(function (e) { if (auth.accts[e].id === id) hit = auth.accts[e]; });
  return hit;
}
/* the person's name goes on what they do; on the dashboard the super admin stays "Owner" */
function myName() { return txt(acct ? acct.name : '', 30); }
function wearName() {
  if (!acct || !role || (me && me.dev)) return;
  who = role === 'owner' && acct.super ? '' : myName();
  var b = $('whoBtn'); if (b && role === 'barista') { b.textContent = myName(); b.classList.remove('hidden'); }
}
function askMe() {
  openModal('<h2 id="modalTitle">' + esc(acct.name) + '</h2>' +
    '<p>' + esc(acct.email) + (acct.super ? ' · Super admin' : acct.role ? ' · ' + esc(acct.role) : '') + '</p>' +
    '<p class="hint">Every order and change is saved under this name. The super admin decides what it can open.</p>' +
    '<div class="modal-actions"><button type="button" class="btn secondary" data-act="close-modal">Close</button>' +
    '<button type="button" class="btn primary" data-act="logout">Lock</button></div>');
}

/* ---- unsent changes go up under the sign-in that made them ----
   The upload list keeps who made each change: a person and the side they were on, or 1 for a PIN. A tablet handed from one
   person to the next sends the first one's changes under the first one's own sign-in, so they are neither refused for the
   second one's permissions nor saved under the wrong name. */
function tagNow() { return acct ? acct.id + '|' + authRole() : 1; }
function tokenOf(tag) {
  if (typeof tag !== 'string') return (auth.roles.barista && auth.roles.barista.token) || '';
  var i = tag.lastIndexOf('|'), a = acctById(tag.slice(0, i));
  return (a && a.tokens && a.tokens[tag.slice(i + 1)]) || '';
}
function dropToken(tag) {
  if (typeof tag !== 'string') delete auth.roles.barista;
  else { var i = tag.lastIndexOf('|'), a = acctById(tag.slice(0, i)); if (a && a.tokens) { delete a.tokens[tag.slice(i + 1)]; if (auth.accts[a.email]) auth.accts[a.email].tokens = a.tokens; } }
  saveAuth();
}
/* may this one go up under the sign-in in use now? */
function sendable(k) {
  var t = outbox[k], now = tagNow();
  if (authRole() === 'waiter') {
    /* on a waiter's tablet only that waiter's orders go up; another waiter's unsent ones wait for them to sign in again */
    if (acct) return t === now;
    if (typeof t === 'string') return false;
    if (k.indexOf('orders:') !== 0) return true;
    var r = recFor(k); return !r || r.waiter === me.name;
  }
  if (t === now) return true;
  if (!acct) return typeof t !== 'string' || !tokenOf(t);
  return held[k] !== now && !tokenOf(t);
}
function othersTag() {
  var now = tagNow(), hit = null;
  Object.keys(outbox).some(function (k) {
    var t = outbox[k];
    if (t === now || (!acct && typeof t !== 'string') || !tokenOf(t) || Date.now() - num(triedAt[t]) < 60000 || !recFor(k)) return false;
    hit = t; return true;
  });
  return hit;
}
function sendAs(tag, done) {
  var sent = {}, changes = { orders: [], voided: [], expenses: [], customItems: [] }, n = 0;
  Object.keys(outbox).forEach(function (k) {
    var rec = outbox[k] === tag && n < 200 ? recFor(k) : null;
    if (!rec) return;
    var kind = k.slice(0, k.indexOf(':'));
    (changes[kind] = changes[kind] || []).push(rec); sent[k] = rec.u || 0; n++;
  });
  var arrived = function (not) { Object.keys(sent).forEach(function (k) { var rec = recFor(k); if (outbox[k] === tag && not.indexOf(k) < 0 && (!rec || (rec.u || 0) === sent[k])) delete outbox[k]; }); };
  syncing = true; setSync('busy', 'Syncing');
  api('pos_sync', { token: tokenOf(tag), cursor: cursor, minDay: minDay(), seq: seq, changes: changes }, function (err, res) {
    syncing = false;
    if (err || (!res.ok && res.error !== 'auth')) { triedAt[tag] = Date.now(); done(); return; }
    if (!res.ok) { if (res.why === 'pins_off') arrived([]); dropToken(tag); save(); done(); return; }
    var skipped = Array.isArray(res.skippedKeys) ? res.skippedKeys : [];
    arrived(skipped);
    if (skipped.length) triedAt[tag] = Date.now();   /* kept, and tried again in a minute */
    if (Array.isArray(res.rejected) && res.rejected.length) handleRefused(res.rejected.filter(function (k) { return sent[k] != null; }));
    seq = Math.max(seq, num(res.seq));
    save(); done();
  });
}

/* ---- from one side to another, and back to the modules page ---- */
/* closes the side that is open; a waiter's orders are sent first */
function closeSide() {
  if (me && me.dev) {
    me = null; who = '';
    cursor = 0; save();   /* the tablet read only the waiters' part of the books: whoever comes next reads it all again */
    document.body.removeAttribute('data-me');
  } else if (rolesOn && me) meOut(true);
  hideStation(); lockCredit(true);
  clearInterval(kdsTimer); kdsTimer = null; chg = null;
  role = null;
  setWho(''); ui.waiter = '';
  closeModal(); closeSheet();
  ['baristaScreen', 'ownerScreen', 'modulesScreen', 'loginScreen'].forEach(function (id) { $(id).classList.add('hidden'); });
}
function openSide(d) {
  var r = SIDE_ROLE[d];
  if (!acct.tokens[r]) { toast(navigator.onLine === false ? 'That needs the internet.' : 'Lock, then sign in again to open it.'); return; }
  if (role && authRole() === r) {   /* it was only behind the modules page */
    $('modulesScreen').classList.add('hidden');
    $(role === 'owner' ? 'ownerScreen' : 'baristaScreen').classList.remove('hidden');
    refreshAll(); measureTop(); window.scrollTo(0, 0); return;
  }
  if (me && me.dev && waitingMine()) {
    toast('Sending your orders first…');
    runSync(function (ok) { if (ok && !waitingMine()) openSide(d); else toast('Your orders have not reached the till yet. Check the internet, then try again.'); });
    return;
  }
  closeSide();
  if (d === 'waiter') { me = { id: String(acct.staff.id), name: txt(acct.staff.name, 40), role: 'waiter', dev: true }; cursor = 0; save(); }
  login(d === 'pos' ? 'owner' : 'barista');
}
function openHr(path) {
  var t = '';
  try { t = localStorage.getItem(HR_TOKEN_KEY) || ''; } catch (e) {}
  /* HR has no sign-in page of its own: without the token from this sign-in it would only come back here */
  if (!t) { toast('HR needs the internet. Lock, then sign in again once the server is back.'); return; }
  window.location.assign(HR_URL + (path || ''));
}

/* ====== WAITER TABLETS AND THE KITCHEN PRINTER (10 Dec 2026) ======
   A waiter signs in on a tablet with their own PIN (the owner sets it under Settings > Waiters) and
   rings orders on the Counter screens with the money hidden. The order goes to the server at once.
   The till hears of it within seconds and rings its bell. Since 18 Dec 2026 it prints the customer's TO PAY slip only
   when the counter taps Print slip in Orders (CFG.WAITER_SLIP_AUTO turns the old print-at-once back on); the payment is
   taken at the till as for any unpaid order.
   The kitchen's slips print on the kitchen printer: a device signed in with the Counter PIN and
   switched to "Kitchen printer", which prints every new order, every change and every void. Until the
   owner turns the kitchen printer on, or while it is offline, the till prints the kitchen slips itself.
   The server keeps one claim per slip, so each slip comes out once, whichever devices are watching. */
var STATION_KEY = 'whipped_pos_station' + SUF, KP_KEY = 'whipped_pos_kp' + SUF;
var stationOn = false;
try { stationOn = localStorage.getItem(STATION_KEY) === '1'; } catch (e) {}
var kitchenCfg = { on: false, seen: 0, ago: 0 };
var lastSyncAt = 0, orderNoBusy = false;
var kpSig = {}, kpQuiet = {}, kpBusy = {};   /* slips this device printed or claimed (key -> contents), claims still to send, claims on their way */
try { var kp0 = JSON.parse(localStorage.getItem(KP_KEY) || 'null'); if (kp0 && kp0.sig) { kpSig = kp0.sig; kpQuiet = kp0.quiet || {}; } } catch (e) {}
var stationLog = [];
var NEW_SLIP_MS = 20 * 60000, WAITER_SLIP_MS = 3 * 3600000, STATION_LATE_MS = 120000;

function saveKp() {
  var cut = Date.now() - 2 * 86400000;
  Object.keys(kpSig).forEach(function (k) { if (num(k.slice(2)) < cut) delete kpSig[k]; });
  try { localStorage.setItem(KP_KEY, JSON.stringify({ sig: kpSig, quiet: kpQuiet })); } catch (e) {}
}
function sigOf(s) {
  var h = 2166136261;
  for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
  return h.toString(36) + '.' + s.length.toString(36);
}
/* what the kitchen makes for an order, line by line, with the order's instructions as a line of its own */
function slipLines(o) {
  var L = effectiveItems(o).filter(function (it) { return it.q > 0; }).map(function (it) {
    var x = partsList(it).join(' / '); if (it.note) x += (x ? ' » ' : '') + it.note;
    return { k: lineKey(it), n: label(it) + modsText(it), q: it.q, x: x };
  });
  if (o.note) L.push({ k: '#note', n: 'NOTE', q: 1, x: txt(o.note, 300) });
  return L;
}
function linesSig(L) { return sigOf(JSON.stringify(L.map(function (l) { return [l.k, l.q, l.x]; }).sort())); }

/* ---- the till's own prints: only while the kitchen has no printer of its own that is online ---- */
function stationLate() { return kitchenCfg.on && (kitchenCfg.ago > STATION_LATE_MS || noServer()); }
/* Internet down (10 Dec 2026): the kitchen printer hears of orders only through the server, so once this
   till has had no answer for SERVER_LOST_MS it prints the kitchen slips itself, starting with the orders
   the server never got. When the internet is back the server learns those were printed here. */
var SERVER_LOST_MS = 20000, serverLostAt = 0;
function noServer() { return !!serverLostAt && Date.now() - serverLostAt > SERVER_LOST_MS; }
function serverLost() {
  if (!serverLostAt) serverLostAt = Date.now();
  if (stationLate()) kitchenCatchUp();   /* each order once: a slip printed here is marked */
  renderKitchenState();
}
function kitchenCatchUp() {
  if (!kitchenHere()) return;
  var now = Date.now();
  orders.forEach(function (o) {
    if (!outbox['orders:' + o.id] || !isToday(o) || o.adj || o.via === 'waiter' || kpSig['k:' + o.id] || orderAge(o, now) > NEW_SLIP_MS) return;
    kitchenSlipHere(o);
  });
}
function kitchenHere() { return KITCHEN_SLIP && !stationOn && !(me && me.dev) && (!kitchenCfg.on || stationLate()); }

/* ---- The kitchen printer on the network (14 Dec 2026): for a kitchen with a LAN printer and no PC. The till hands each
   kitchen slip to the Fatman print agent on this PC (/print-agent/), which sends it straight to that printer; the
   customers' slips still print here through the browser. Should the agent or the printer not take a slip, it prints
   here instead, so none is lost, and the till warns until the printer answers again. Set on this device only. ---- */
var LAN_KEY = 'fatman_kitchen_lan', AGENT_URL = CFG.PRINT_AGENT_URL || 'http://127.0.0.1:17321', LAN_CHECK_MS = 60000;
var lanCfg = { on: false, host: '', port: 9100 }, lanState = { ok: null, why: '', paper: '' }, lanCheckAt = 0;
try { var lc0 = JSON.parse(localStorage.getItem(LAN_KEY) || 'null'); if (lc0 && typeof lc0 === 'object') lanCfg = { on: !!lc0.on, host: txt(lc0.host || '', 15), port: num(lc0.port) || 9100 }; } catch (e) {}
var LAN_WHY = {
  no_agent: 'the print agent is not running on this PC', unreachable: 'the printer does not answer (is it on, and its cable in?)',
  refused: 'the printer refused the connection', paper_out: 'it is out of paper', cover_open: 'its cover is open',
  timeout: 'the printer took too long', bad_job: 'the slip could not be read', origin: 'the agent does not accept this site',
  host: 'that printer address is not allowed'
};
function saveLan() { try { localStorage.setItem(LAN_KEY, JSON.stringify(lanCfg)); } catch (e) {} }
function lanOn() { return !!(lanCfg.on && lanCfg.host && role === 'barista' && !stationOn && !(me && me.dev)); }
function lanWhy(err, res) {
  var k = err ? (/timeout/.test(String(err.message)) ? 'timeout' : 'no_agent') : (res && res.error) || 'unreachable';
  return { k: k, text: LAN_WHY[k] || k };
}
function agentCall(path, body, cb) {
  var ctl = window.AbortController ? new AbortController() : null, done = false;
  var t = setTimeout(function () { if (ctl) ctl.abort(); finish(new Error('timeout')); }, 13000);
  function finish(err, j) { if (done) return; done = true; clearTimeout(t); cb(err, j); }
  var opt = { signal: ctl ? ctl.signal : undefined };
  if (body) { opt.method = 'POST'; opt.headers = { 'Content-Type': 'application/json' }; opt.body = JSON.stringify(body); }
  fetch(AGENT_URL + path, opt).then(function (r) { return r.json(); }).then(function (j) { finish(null, j || {}); }, function (e) { finish(e || new Error('no agent')); });
}
function lanMark(ok, why, paper) {
  var was = lanState.ok;
  lanState = { ok: ok, why: why || '', paper: paper || '' };
  if (ok && was === false && lanOn()) toast('The kitchen printer is back. Kitchen slips print in the kitchen again.', 3600);
  renderKitchenState();
}
/* a slip's HTML, the one the browser would print, read into the agent's lines: one place says what a slip holds */
function slipJob(html) {
  var box = document.createElement('div'); box.innerHTML = html;
  var rc = box.querySelector('.rc'); if (!rc) return null;
  var lines = [];
  [].forEach.call(rc.children, function (el) {
    var st = el.getAttribute('style') || '', t = function (n) { return String(n.textContent || '').replace(/\s+/g, ' ').trim(); };
    if (el.classList.contains('rule')) { lines.push({ rule: 1 }); return; }
    if (el.classList.contains('sub')) { lines.push({ a: 'c', b: 1, l: t(el) }); return; }
    if (/font-size:46px/.test(st)) { lines.push({ a: 'c', b: 1, s: 'xx', l: t(el) }); return; }
    if (/font-size:20px/.test(st)) { lines.push({ a: 'c', b: 1, s: 'w', l: t(el) }); return; }
    var isL = el.classList.contains('l'), ind = /padding-left/.test(st), sp = [].filter.call(el.children, function (c) { return c.tagName === 'SPAN'; });
    var row = { a: 'l', b: isL || /font-weight:\s*[78]00/.test(st) ? 1 : 0, s: isL && el.classList.contains('kl') && !ind ? 'h' : 'n', i: ind ? 2 : 0 };
    if (isL && sp.length >= 2) { row.l = t(sp[0]); row.r = t(sp[sp.length - 1]); } else row.l = t(el);
    if (row.l || row.r) lines.push(row);
  });
  return lines.length ? { cols: paper80 ? 48 : 32, lines: lines } : null;
}
/* every kitchen slip goes through here: to the network printer when this till uses one, else to this till's printer */
function sendToKitchen(html) {
  var job = lanOn() ? slipJob(html) : null;
  if (!job) { sendToPrinter(html); return; }
  agentCall('/print', { host: lanCfg.host, port: lanCfg.port, cols: job.cols, lines: job.lines }, function (err, res) {
    if (!err && res && res.ok) { lanMark(true, '', res.paper); return; }
    var w = lanWhy(err, res);
    lanMark(false, w.k);
    sendToPrinter(html);
    toast('Kitchen printer: ' + w.text + '. The kitchen slip printed here: take it to the kitchen.', ALERT_MS);
  });
}
/* every minute, and on Check: does the printer answer? nothing prints */
function lanCheck(quiet, cb) {
  if (!lanCfg.host) return;
  lanCheckAt = Date.now();
  agentCall('/check', { host: lanCfg.host, port: lanCfg.port }, function (err, res) {
    var ok = !err && !!res && !!res.ok, w = ok ? null : lanWhy(err, res);
    if (!ok && !quiet && lanOn() && lanState.ok !== false) toast('Kitchen printer: ' + w.text + '. Until it is fixed, kitchen slips print here.', ALERT_MS);
    lanMark(ok, ok ? '' : w.k, ok ? res.paper : '');
    if (cb) cb(ok, w, res);
  });
}
function lanReadIp() {
  var v = String(($('kpLanIp') && $('kpLanIp').value) || '').trim();
  var good = /^\d{1,3}(\.\d{1,3}){3}$/.test(v) && v.split('.').every(function (n) { return +n <= 255; });
  if (!good) { toast('Type the kitchen printer\'s IP address, like 192.168.1.100'); return ''; }
  if (v !== lanCfg.host) { lanCfg.host = v; lanState = { ok: null, why: '', paper: '' }; saveLan(); }
  return v;
}
function lanCheckNow() {
  if (!lanReadIp()) return;
  $('kpLanState').textContent = 'Checking ' + lanCfg.host + '…';
  lanCheck(true, function (ok, w, res) {
    toast(ok ? 'The kitchen printer answers' + (res.paper === 'near_end' ? '. Its paper is running low.' : '.') : 'Kitchen printer: ' + w.text, 4200);
  });
}
function testSlipHtml(what) {
  return slipHead({ no: 0, channel: 'Counter', svc: '', table: 0 }, 'TEST SLIP') + '<div class="rule"></div><div class="l kl"><span>' + what + '</span><span>x1</span></div><div class="rule"></div></div>';
}
function lanTest() {
  if (!lanReadIp()) return;
  var job = slipJob(testSlipHtml('KITCHEN PRINTER OK'));
  agentCall('/print', { host: lanCfg.host, port: lanCfg.port, cols: job.cols, lines: job.lines }, function (err, res) {
    var ok = !err && res && res.ok;
    lanMark(!!ok, ok ? '' : lanWhy(err, res).k, ok ? res.paper : '');
    toast(ok ? 'Test slip sent to the kitchen printer' : 'Kitchen printer: ' + lanWhy(err, res).text, 4200);
  });
}
function lanToggle() {
  if (lanCfg.on) {
    if (!confirm('Stop sending kitchen slips to the network printer? They print on this till\'s printer again.')) return;
    lanCfg.on = false;
  } else {
    if (!lanReadIp()) return;
    lanCfg.on = true;
  }
  saveLan(); renderKitchenState();
  if (lanCfg.on) lanCheck(false, function (ok) { if (ok) toast('Kitchen slips now print on the kitchen printer', 3600); });
  else toast('Kitchen slips print on this till\'s printer again', 3200);
}
function renderLan() {
  var st = $('kpLanState'), ip = $('kpLanIp'), b = $('kpLanToggle'); if (!st || !ip || !b) return;
  if (document.activeElement !== ip && !ip.value) ip.value = lanCfg.host;
  b.textContent = lanCfg.on ? 'Stop sending kitchen slips there' : 'Send kitchen slips there';
  b.className = 'btn ' + (lanCfg.on ? 'quiet' : 'primary');
  var why = LAN_WHY[lanState.why] || lanState.why, low = lanState.paper === 'near_end' ? ' Its paper is running low.' : '';
  st.className = 'hint kp-lan-state' + (lanState.ok === false ? ' bad' : lanState.ok && lanCfg.on ? ' good' : '');
  st.textContent = !lanCfg.on
    ? (lanState.ok ? 'The printer at ' + lanCfg.host + ' answers.' + low + ' Tap Send kitchen slips there to use it.' : lanState.ok === false ? 'Not reachable: ' + why + '.' : 'Off: this till prints the kitchen slips on its own printer.')
    : lanState.ok === false ? 'On, but ' + why + '. Until it is fixed, kitchen slips print here.'
    : lanState.ok ? 'On: kitchen slips go to the printer at ' + lanCfg.host + '.' + low
    : 'On: kitchen slips go to the printer at ' + lanCfg.host + '. Checking it…';
}
function markKitchenPrinted(o) { var L = slipLines(o); claimQuiet('k:' + o.id, L, linesSig(L)); }
function markSlipPrinted(o) { if (o.via === 'waiter') claimQuiet('s:' + o.id, [], slipSig(o)); }
function slipSig(o) { return linesSig(slipLines(o)) + '.' + num(o.total); }
function claimQuiet(key, lines, sig) {
  if (!BACKEND || (me && me.dev)) return;
  kpSig[key] = sig; kpQuiet[key] = { lines: lines, sig: sig }; saveKp();
  sendQuiet(key);
}
function sendQuiet(key) {
  var q = kpQuiet[key];
  if (!q || kpBusy[key] || !token()) return;
  kpBusy[key] = 1;
  api('pos_kitchen_claim', { token: token(), key: key, sig: q.sig, lines: q.lines }, function (err, res) {
    delete kpBusy[key];
    if (!err && res && (res.ok || res.error === 'bad_request') && kpQuiet[key] === q) { delete kpQuiet[key]; saveKp(); }
  });
}
/* ask the server whether this device prints a slip: done(print, previous lines); print is null when the server did not answer */
function claimSlip(key, lines, sig, voided, done) {
  if (kpBusy[key] || !token()) return;
  kpBusy[key] = 1;
  api('pos_kitchen_claim', { token: token(), key: key, sig: sig, lines: lines, voided: !!voided }, function (err, res) {
    delete kpBusy[key];
    if (err || !res || !res.ok) { done(null, []); return; }
    kpSig[key] = voided ? 'void' : sig; saveKp();
    done(res.print || '', Array.isArray(res.prev) ? res.prev : []);
  });
}

/* after every sync: the kitchen printer prints what is new; the till announces the waiters' orders */
function watchKitchen() {
  if (role === 'owner' && ui.otab === 'settings') loadWaiterPins();   /* a waiter added a moment ago is on the server now */
  if (role !== 'barista' || (me && me.dev) || !BACKEND || !token()) { renderKitchenState(); return; }
  Object.keys(kpQuiet).forEach(sendQuiet);
  var now = Date.now();
  if (stationOn) {
    if (kitchenCfg.on) {
      orders.forEach(function (o) { if (isToday(o) && !o.adj) watchKitchenSlip(o, now, true); });
      voided.forEach(function (v) { if (isToday(v) && !v.adj) watchVoid(v, now); });
    }
  } else {
    orders.forEach(function (o) {
      if (o.via !== 'waiter' || !isToday(o)) return;
      if (o.payment === 'Unpaid') watchCustomerSlip(o, now);
      if (kitchenHere()) watchKitchenSlip(o, now, false);
    });
    /* printing for the kitchen on its network printer, this till also tells it of voids, as the kitchen printer device does */
    if (lanOn() && kitchenHere()) voided.forEach(function (v) { if (isToday(v) && !v.adj) watchVoid(v, now); });
    watchSignoffs();
  }
  renderKitchenState();
}
function orderAge(o, now) { return now - num(o.id); }
function watchKitchenSlip(o, now, station) {
  var key = 'k:' + o.id, L = slipLines(o), sig = linesSig(L);
  if (kpSig[key] === sig || kpSig[key] === 'void' || kpBusy[key] || !L.length) return;
  claimSlip(key, L, sig, false, function (print, prev) {
    if (print === 'new') {
      var age = orderAge(o, now);
      if (age < NEW_SLIP_MS || (o.via === 'waiter' && !o.servedAt && age < WAITER_SLIP_MS)) { sendToKitchen(kitchenHtml(kitchenView(o))); noteStation(o, 'New order'); }
    } else if (print === 'change') {
      var html = linesChangeHtml(o, prev, L);
      if (html) { sendToKitchen(html); noteStation(o, 'Change'); }
    }
  });
}
/* the kitchen slip shows the order as it stands, changes at the till included */
function kitchenView(o) { var x = copy(o); x.items = effectiveItems(o); return x; }
function watchVoid(v, now) {
  var key = 'k:' + v.id;
  if (kpSig[key] === 'void' || kpBusy[key]) return;
  claimSlip(key, [], '', true, function (print, prev) {
    if (print === 'void' && now - num(v.u || v.id) < WAITER_SLIP_MS) { sendToKitchen(voidSlipHtml(v, prev)); noteStation(v, 'Void'); }
  });
}
/* one claim per order, so only one till rings for it; the slip itself prints when the counter asks (Print slip in Orders) */
function watchCustomerSlip(o, now) {
  var key = 's:' + o.id, sig = slipSig(o), auto = !!CFG.WAITER_SLIP_AUTO;
  if (kpSig[key] === sig || kpBusy[key]) return;
  claimSlip(key, [], sig, false, function (print) {
    var no = ' #' + pad(o.no), tb = o.table ? ', table ' + o.table : '';
    if (print === 'new' && orderAge(o, now) < WAITER_SLIP_MS) {
      if (auto) sendToPrinter(slipHtml(o));
      ring('order');
      toast('New order' + no + ' from ' + (o.waiter || 'a waiter') + tb + '.' + (auto ? ' Slip printed.' : ' Print its slip from Orders if you need it.'), ALERT_MS);
    } else if (print === 'change') {
      if (auto) sendToPrinter(slipHtml(o));
      ring('change');
      toast((o.waiter || 'A waiter') + ' changed' + no + tb + '.' + (auto ? ' New slip printed.' : ' Print a new slip from Orders if you need it.'), ALERT_MS);
    }
  });
}
/* ---- The waiter bell (10 Dec 2026): the till rings loud for everything a waiter does, a different
   bell for each, so the counter knows what happened without looking:
     order   new order from a waiter      ding-DING, twice
     change  a waiter changed an order    high-low, high-low, twice
     sign    a waiter signed off a shift  four notes going up
   A browser plays sound only after the page has been touched once, so the first tap anywhere
   switches it on, and the Till tab says when it is still off. ---- */
var ALERT_MS = 9000;
var BELLS = {
  order: { notes: [[0, 1568], [0.2, 2093]], times: 2, gap: 0.75 },
  change: { notes: [[0, 1319], [0.24, 988], [0.48, 1319], [0.72, 988]], times: 2, gap: 1.15 },
  sign: { notes: [[0, 784], [0.15, 988], [0.3, 1175], [0.45, 1568]], times: 1, gap: 0 }
};
function soundCtx() {
  try {
    var A = window.AudioContext || window.webkitAudioContext; if (!A) return null;
    var ctx = beep.ctx || (beep.ctx = new A());
    if (ctx.state === 'suspended' && ctx.resume) ctx.resume();
    return ctx;
  } catch (e) { return null; }
}
function soundOn() { return !!(beep.ctx && beep.ctx.state === 'running'); }
function unlockSound() {
  var ctx = soundCtx(); if (!ctx) return;
  var done = function () {
    if (ctx.state !== 'running') return;
    document.removeEventListener('pointerdown', unlockSound, true); document.removeEventListener('keydown', unlockSound, true);
    renderKitchenState();
  };
  if (ctx.resume) ctx.resume().then(done, function () {}); else done();
}
document.addEventListener('pointerdown', unlockSound, true);
document.addEventListener('keydown', unlockSound, true);
/* one strike of a bell: a bright tone with the overtones of a real bell, dying away */
function bellNote(ctx, out, at, f) {
  [[1, 0.55, 1.1], [2, 0.22, 0.7], [3, 0.12, 0.45], [4.2, 0.07, 0.3]].forEach(function (p) {
    var o = ctx.createOscillator(), g = ctx.createGain();
    o.type = 'sine'; o.frequency.value = f * p[0];
    g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(p[1], at + 0.006); g.gain.exponentialRampToValueAtTime(0.0001, at + p[2]);
    o.connect(g); g.connect(out); o.start(at); o.stop(at + p[2] + 0.05);
  });
}
function ring(kind) {
  var b = BELLS[kind] || BELLS.order, ctx = soundCtx(); if (!ctx) return;
  try {
    var comp = ctx.createDynamicsCompressor(), vol = ctx.createGain(), t0 = ctx.currentTime + 0.03;
    comp.threshold.value = -12; comp.knee.value = 6; comp.ratio.value = 8; comp.attack.value = 0.002; comp.release.value = 0.2;
    vol.gain.value = 1; comp.connect(vol); vol.connect(ctx.destination);
    for (var r = 0; r < b.times; r++) b.notes.forEach(function (n) { bellNote(ctx, comp, t0 + r * b.gap + n[0], n[1]); });
  } catch (e) {}
}
/* the Till tab's test: each bell in turn, named as it rings */
function bellTest() {
  ring('order'); toast('New order from a waiter', 2600);
  setTimeout(function () { ring('change'); toast('A waiter changed an order', 3000); }, 2800);
  setTimeout(function () { ring('sign'); toast('A waiter signed off', 2200); }, 6200);
}
/* a waiter's sign-off reaching the till; what was here when the till started is not news */
var signHeard = null;
function watchSignoffs() {
  var iso = isoNow(), fresh = [];
  if (!signHeard) { signHeard = {}; more.signoffs.forEach(function (x) { signHeard[x.id] = 1; }); return; }
  more.signoffs.forEach(function (x) {
    if (signHeard[x.id]) return;
    signHeard[x.id] = 1;
    if (x.iso === iso && !x.deleted) fresh.push(x);
  });
  if (!fresh.length) return;
  ring('sign');
  var n = fresh.reduce(function (a, x) { return a + num(x.orders); }, 0);
  toast(fresh.map(function (x) { return x.name; }).join(', ') + ' signed off for today (' + n + (n === 1 ? ' order' : ' orders') + ').', ALERT_MS);
  if (typeof renderSignoffs === 'function') renderSignoffs();
}
var SLIP_FONT = 'font-family:-apple-system,BlinkMacSystemFont,sans-serif;';
function slipHead(o, title) {
  return '<div class="rc kitchen' + (paper80 ? '' : ' narrow') + '"><div class="sub">' + title + '</div>' +
    '<div style="text-align:center;' + SLIP_FONT + 'font-size:46px;font-weight:700;line-height:1.1">' + pad(o.no) + '</div>' +
    '<div class="l"><span>' + esc(timeNow()) + '</span><span>' + esc(String(channelLabel(o.channel)).toUpperCase()) + '</span></div>' +
    (o.svc ? '<div style="text-align:center;' + SLIP_FONT + 'font-size:20px;font-weight:800;letter-spacing:2px;margin:4px 0">' + esc(String(o.svc).toUpperCase()) + (o.table ? ' &middot; TABLE ' + num(o.table) : '') + '</div>' : '') +
    (o.waiter ? '<div class="l"><span>WAITER</span><span>' + esc(o.waiter) + '</span></div>' : '');
}
function slipLineHtml(word, l, q) {
  if (l.k === '#note') return '<div class="l kl" style="font-weight:700">' + (word === 'CANCEL' ? 'NOTE REMOVED' : 'NOTE: ' + esc(l.x)) + '</div>';
  return '<div class="l kl"><span>' + word + ' ' + esc(l.n) + '</span><span>x' + q + '</span></div>' +
    (l.x ? '<div class="l kl" style="padding-left:10px;font-weight:700">&raquo; ' + esc(l.x) + '</div>' : '');
}
/* a change slip worked out from what the kitchen was last given and what the order is now */
function linesChangeHtml(o, prev, cur) {
  var before = {}, after = {}, rows = '';
  (prev || []).forEach(function (l) { before[l.k] = l; });
  cur.forEach(function (l) { after[l.k] = l; });
  Object.keys(after).forEach(function (k) {
    var a = after[k], b = before[k];
    if (k === '#note') { if (!b || b.x !== a.x) rows += slipLineHtml('ADD', a, 1); }
    else if (!b) rows += slipLineHtml('ADD', a, a.q);
    else if (a.q > b.q) rows += slipLineHtml('ADD', a, a.q - b.q);
  });
  Object.keys(before).forEach(function (k) {
    var b = before[k], a = after[k];
    if (k === '#note') { if (!a) rows += slipLineHtml('CANCEL', b, 1); }
    else if (!a) rows += slipLineHtml('CANCEL', b, b.q);
    else if (b.q > a.q) rows += slipLineHtml('CANCEL', b, b.q - a.q);
  });
  if (!rows) return '';
  var last = (o.edits || [])[(o.edits || []).length - 1], why = last && nowMs() - num(last.at) < 15 * 60000 ? last.why : '';
  return slipHead(o, 'CHANGE TO #' + pad(o.no)) + '<div class="rule"></div>' + rows +
    (why ? '<div class="rule"></div><div class="l kl" style="font-weight:700">WHY: ' + esc(why) + '</div>' : '') + '<div class="rule"></div></div>';
}
function voidSlipHtml(v, prev) {
  return slipHead(v, 'VOID &middot; DO NOT MAKE') + '<div class="rule"></div>' +
    (prev || []).map(function (l) { return slipLineHtml('CANCEL', l, l.q); }).join('') +
    (v.reason ? '<div class="rule"></div><div class="l kl" style="font-weight:700">WHY: ' + esc(v.reason) + '</div>' : '') + '<div class="rule"></div></div>';
}

/* ---- the order number: handed out by the server, so the tablets and the till never print the same one ---- */
function takeOrderNo(cb) {
  if (navigator.onLine === false) { cb(0); return; }
  var done = false, t = setTimeout(function () { if (!done) { done = true; cb(0); } }, 5000);
  api('pos_order_no', { token: token(), seq: seq }, function (err, res) {
    if (done) return; done = true; clearTimeout(t);
    cb(!err && res && res.ok && num(res.no) > 0 ? num(res.no) : 0);
  });
}

/* ---- a waiter signs in with their own PIN; the tablet then runs the Counter screens in their name ---- */
function waiterTryLogin(p) {
  if (!BACKEND) { drawDots(true); pinMsg('Waiters sign in through the server, and this till has none.', true); return; }
  checking = true; drawDots(); pinMsg('Checking');
  api('pos_login', { outlet: OUTLET, role: 'waiter', pin: p, device: { label: auth.device } }, function (err, res) {
    checking = false;
    if (err) { drawDots(true); pinMsg('Could not reach the server. Waiters need the internet to sign in.', true); return; }
    if (res.ok && res.token && res.staff) {
      var old = auth.roles.waiter && auth.roles.waiter.token;
      if (old && old !== res.token) api('pos_logout', { token: old }, function () {});
      auth.roles.waiter = { token: res.token }; saveAuth();
      me = { id: String(res.staff.id), name: txt(res.staff.name, 40), role: 'waiter', dev: true };
      cursor = 0; save();
      fails = 0; drawDots(); pinMsg('Enter your PIN'); keepMode();
      login('barista');
      toast('Hello ' + me.name + '. Your orders go to the kitchen and the till.');
      return;
    }
    if (res.error === 'locked') { drawDots(true); pinMsg('Too many wrong tries. Try again in ' + waitText(res.wait) + '.', true); return; }
    if (res.error === 'not_set_up') { drawDots(true); pinMsg('PINs are not set on the server yet.', true); return; }
    if (res.error === 'pins_off') { pinsAreOff(); return; }
    loginWrong();
  });
}

/* ---- fast sync: the till every 8 seconds, a waiter's tablet every 10, the kitchen printer every 4 ---- */
function syncEvery() {
  if (role === 'owner') return acct && !acct.super ? 15000 : 0;   /* what the super admin switches on or off reaches them in seconds */
  if (role !== 'barista') return 0;
  if (me && me.dev) return 10000;
  return stationOn ? 4000 : 8000;
}
function fastSyncTick() {
  if (lanOn() && Date.now() - lanCheckAt > (lanState.ok === false ? 15000 : LAN_CHECK_MS)) lanCheck(false);   /* sooner while it is down */
  if (!BACKEND || !role || syncing || !token()) return;
  if (document.hidden && !stationOn && !lanOn()) return;   /* the kitchen's printing runs through this till: keep hearing the waiters */
  var every = syncEvery();
  if (every && Date.now() - lastSyncAt >= every) runSync();
}

/* ---- the kitchen printer: a device in the kitchen (or a window on the till's PC) signed in with the Counter PIN ---- */
function saveStation() { try { if (stationOn) localStorage.setItem(STATION_KEY, '1'); else localStorage.removeItem(STATION_KEY); } catch (e) {} }
function stationStart() {
  if (!BACKEND) { toast('The kitchen printer needs the server'); return; }
  if (!confirm('Make this device the kitchen printer? It then prints every kitchen slip and nothing else. Leave it signed in, on this screen.')) return;
  stationOn = true; saveStation(); showStation(); runSync();
}
function stationStop() {
  if (!confirm('Stop printing kitchen slips on this device?')) return;
  stationOn = false; saveStation(); hideStation(); toast('This device is the till again');
}
function showStation() { var s = $('stationScreen'); if (!s) return; s.classList.remove('hidden'); document.body.classList.add('station-on'); renderStation(); }
function hideStation() { var s = $('stationScreen'); if (s) s.classList.add('hidden'); document.body.classList.remove('station-on'); }
function noteStation(o, what) {
  if (!stationOn) return;
  stationLog.unshift({ no: o.no, what: what, at: timeNow(), table: o.table || 0, waiter: o.waiter || '' });
  stationLog = stationLog.slice(0, 12);
  renderStation();
}
function renderStation() {
  if (!stationOn || !$('stationScreen')) return;
  var on = kitchenCfg.on;
  $('stationHead').textContent = on ? 'Printing kitchen slips as orders come in' : 'Waiting for the owner';
  $('stationNote').textContent = on
    ? 'New orders, changes and voids print here within seconds. Keep this screen open and the device awake.'
    : 'The owner has not turned the kitchen printer on yet (Owner > Settings > Kitchen printer). Until then the till prints the kitchen slips.';
  $('stationLog').innerHTML = stationLog.length ? stationLog.map(function (x) {
    return '<div class="station-row"><b class="num">#' + pad(x.no) + '</b><span>' + esc(x.what) + (x.table ? ' · table ' + x.table : '') + (x.waiter ? ' · ' + esc(x.waiter) : '') + '</span><small>' + esc(x.at) + '</small></div>';
  }).join('') : '<p class="hint">Nothing printed yet on this screen.</p>';
}
function stationTest() {
  sendToPrinter(testSlipHtml('KITCHEN PRINTER OK'));
}
/* the till's warning when the kitchen printer has gone quiet: the till prints the kitchen slips meanwhile */
function renderKitchenState() {
  var w = $('kpWarn');
  var lanBad = lanOn() && lanState.ok === false;
  if (w) {
    w.classList.toggle('hidden', !(role === 'barista' && !stationOn && !(me && me.dev) && (stationLate() || lanBad)));
    w.textContent = lanBad ? 'Kitchen printer offline · kitchen slips print here' : noServer() ? 'No internet · kitchen slips print here' : 'Kitchen printer offline';
  }
  renderLan();
  if (stationOn) renderStation();
  var kb = $('kpCard'); if (kb) kb.classList.toggle('hidden', !BACKEND || !!(me && me.dev));
  var bc = $('bellCard'); if (bc) bc.classList.toggle('hidden', !BACKEND || !!(me && me.dev) || stationOn);
  var sw = $('sndWarn'); if (sw) sw.classList.toggle('hidden', !(BACKEND && role === 'barista' && !stationOn && !(me && me.dev) && !soundOn()));
  renderKitchenOwner();
  var kt = $('kpTillNote');
  if (kt) kt.textContent = lanOn() ? (kitchenCfg.on && !stationLate()
      ? 'The owner\'s kitchen printer device is on and online, so it prints the kitchen slips, not the network printer below. To use the network printer, the owner turns that off under Owner > Settings.'
      : 'This till sends the kitchen slips to the kitchen\'s network printer below.')
    : !kitchenCfg.on ? 'The owner has not turned the kitchen printer on, so this till prints the kitchen slips.'
    : stationLate() ? 'The kitchen printer has not been seen for ' + Math.round(kitchenCfg.ago / 60000) + ' minutes, so this till prints the kitchen slips until it is back.'
    : 'The kitchen printer is on and online. This till prints only the customers\' slips.';
}

/* ====== SELL: MENU ====== */
function categories() {
  var seen = {}, out = [];
  MENU.forEach(function (m) { if (!seen[m.c]) { seen[m.c] = 1; out.push(m.c); } });
  return out;
}
function renderCats() {
  var h = '<button type="button" data-cat="All"' + (ui.cat === 'All' ? ' class="on"' : '') + '>All</button>';
  categories().forEach(function (c) {
    h += '<button type="button" data-cat="' + esc(c) + '"' + (ui.cat === c ? ' class="on"' : '') + '>' + esc(c) + '</button>';
  });
  $('cats').innerHTML = h;
}
/* ---- 86 list (11 Oct 2026): 'outs' records mark a menu item out for one trading day ---- */
function outKey(m) { return m.c + '|' + m.n; }
function outsToday() { var iso = isoNow(); return more.outs.filter(function (x) { return !x.deleted && x.iso === iso; }); }
function outOwn(m) { var k = outKey(m), L = outsToday(); for (var i = 0; i < L.length; i++) if (L[i].key === k) return true; return false; }
/* a deal is out when it is marked out itself, or when one of its parts has run out with nothing to swap it for */
function isOut(m) { return outOwn(m) || (hasParts(m) && m.parts.some(partGone)); }
function setOut(m, on) {
  var k = outKey(m), iso = isoNow(), cur = null;
  more.outs.forEach(function (x) { if (x.key === k && x.iso === iso && !x.deleted) cur = x; });
  if (on && !cur) { cur = { id: newId(), key: k, iso: iso, by: whoName(), u: 0 }; more.outs.push(cur); stamp(cur); commit('outs', cur.id); }
  if (!on && cur) { cur.deleted = true; stamp(cur); commit('outs', cur.id); }
}
function askOuts() {
  var cats = [], byCat = {};
  MENU.forEach(function (m) { if (!byCat[m.c]) { byCat[m.c] = []; cats.push(m.c); } byCat[m.c].push(m); });
  openModal('<h2 id="modalTitle">Out of stock today</h2><p class="deal-note">Tap what has run out. It greys out on every till now and comes back tomorrow on its own.</p>' +
    cats.map(function (c) {
      return '<p class="deal-tier"><b>' + esc(c) + '</b></p><div class="chips tight outs-pick">' + byCat[c].map(function (m) {
        return '<button type="button" data-chip="' + esc(outKey(m)) + '"' + (outOwn(m) ? ' class="on"' : '') + '>' + esc(m.n) + '</button>';
      }).join('') + '</div>';
    }).join('') +
    '<div class="modal-actions"><button type="button" class="btn secondary" data-act="close-modal">Cancel</button>' +
    '<button type="button" class="btn primary" data-act="outs-apply">Save</button></div>');
}
function applyOuts() {
  var on = {}; [].forEach.call(document.querySelectorAll('.outs-pick button.on'), function (b) { on[b.getAttribute('data-chip')] = 1; });
  MENU.forEach(function (m) { setOut(m, !!on[outKey(m)]); });
  closeModal(); renderOuts(); renderTiles(); toast(Object.keys(on).length ? Object.keys(on).length + ' out today' : 'Nothing out today');
}
function renderOuts() {
  var L = outsToday(), names = L.map(function (x) { return x.key.split('|')[1]; }).sort();
  var text = names.length ? 'Out today: ' + names.join(', ') + '.' : 'Nothing is out today.';
  ['outsNoteB', 'outsNoteO'].forEach(function (id) { if ($(id)) $(id).textContent = text; });
}
function cartQty(m) {
  var n = 0;   /* every line of it: a noted line, or a deal with other fries, is a line of its own */
  for (var i = 0; i < cart.length; i++) if (cart[i].n === m.n && cart[i].c === m.c) n += cart[i].q;
  return n;
}
function renderTiles() {
  var q = ui.q.trim().toLowerCase(), h = '', shown = 0;
  MENU.forEach(function (m, i) {
    if (q ? (m.n.toLowerCase().indexOf(q) < 0 && m.c.toLowerCase().indexOf(q) < 0) : (ui.cat !== 'All' && m.c !== ui.cat)) return;
    shown++;
    var n = cartQty(m);
    var out = isOut(m);
    h += '<button type="button" class="tile' + (out ? ' out' : '') + '" data-act="add" data-i="' + i + '" aria-label="' + (out ? 'Out today: ' : 'Add ') + esc(label(m)) + ', ' + m.p + ' rupees">' +
      '<span class="tile-ph">' + picImg(m, 'width="320" height="320"') + (out ? '<i class="out-tag">Out today</i>' : '') +
      '<b class="qty' + (n ? '' : ' hidden') + '">' + n + '</b></span>' +
      '<span class="tile-name">' + esc(m.n) + '</span>' +
      '<span class="tile-meta"><span class="tile-cat">' + esc(m.c) + '</span><span class="tile-price">' + n0(m.p) + '</span></span></button>';
  });
  if (!shown && q) h += '<div class="empty"><span class="scribble">nothing called that</span>Check the spelling, or add it as something not on the menu.</div>';
  h += '<button type="button" class="tile custom" data-act="custom">' +
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9.5"/><path d="M12 7.5v9M7.5 12h9"/></svg>' +
    'Something not on the menu</button>';
  $('tiles').innerHTML = h;
}
function updateBadges() {
  [].forEach.call($('tiles').querySelectorAll('.tile[data-i]'), function (t) {
    var n = cartQty(MENU[+t.getAttribute('data-i')]), b = t.querySelector('.qty');
    b.textContent = n; b.classList.toggle('hidden', !n);
  });
}

/* ====== SELL: ORDER ====== */
function addToCart(i, tile) {
  var m = MENU[i]; if (!m) return;
  if (isOut(m)) { toast(outOwn(m) ? m.n + ' is out today' : m.n + ': something in it is out today'); return; }
  var line = newLine(m), sig = partsSig(line), found = null;
  cart.forEach(function (c) { if (c.n === m.n && c.c === m.c && !c.note && !hasMods(c) && !c.free && partsSig(c) === sig) found = c; });   /* a noted, added-to or swapped line is its own line */
  if (found) found.q++; else cart.push(line);
  renderCart(true);
  bump(tile, 'bump'); bump($('cartBar'), 'bump');
}
function cartTotals(payment) {
  var sub = 0, count = 0;
  cart.forEach(function (c) { sub += c.p * c.q; count += c.q; });
  var pct = Math.min(100, Math.max(0, parseFloat(ui.disc) || 0));
  var disc = Math.round(sub * pct / 100);
  var paying = payment ? payment !== 'Unpaid' : (ui.channel === 'Counter' || ui.payNow) && !isRole('waiter');
  var tax = TAX.enabled && paying ? TAX.compute(cart, disc, payment || ui.payment) : null;
  return { sub: sub, pct: pct, disc: disc, total: tax ? tax.total : Math.max(0, sub - disc), count: count, tax: tax };
}
function renderCart(tick) {
  var h = '';
  cart.forEach(function (c, i) {
    h += '<div class="line"><span class="line-sn num" aria-hidden="true">' + (i + 1) + '</span><div class="line-info"><div class="line-name">' + esc(label(c)) + (c.cameraCheck ? ' <button type="button" class="btn sm secondary" data-act="basket-check" data-i="' + i + '">check</button>' : '') + '</div>' +
      (c.q > 1 ? '<div class="line-each">' + c.q + ' at ' + n0(c.p) + '</div>' : '') +
      (hasParts(c) ? '<div class="line-parts">' + esc(partsText(c)) + '</div>' : '') +
      (hasMods(c) ? c.mods.map(function (m) { return '<div class="line-mod">+ ' + esc(m.n) + ' <span>' + n0(m.p) + '</span></div>'; }).join('') : '') +
      (c.note ? '<div class="line-note">' + esc(c.note) + '</div>' : '') +
      '<button type="button" class="line-note-btn" data-act="line-note" data-i="' + i + '">' + (c.note || hasMods(c) ? 'Change' : choiceParts(c).length ? choiceParts(c).map(function (p) { return p.c; }).join(', ') + ' or a note' : addonsFor(c).length ? 'Add-ons or a note' : 'Add a note') + '</button></div>' +
      '<div class="stepper"><button type="button" data-act="dec" data-i="' + i + '" aria-label="One less ' + esc(label(c)) + '">\u2212</button>' +
      '<b>' + c.q + '</b><button type="button" data-act="inc" data-i="' + i + '" aria-label="One more ' + esc(label(c)) + '">+</button></div>' +
      '<div class="line-total">' + n0(c.p * c.q) + '</div></div>';
  });
  $('cartList').innerHTML = h || '<div class="cart-empty">' +
    (CFG.EMPTY_ART ? '<img class="empty-art" src="' + esc(CFG.EMPTY_ART) + '" alt="" width="160" height="160">' :
    '<svg viewBox="0 0 44 60" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="M9 18h26l-1 4H10z"/><path d="M11 22h22l-4 33a2 2 0 0 1-2 1.8h-9a2 2 0 0 1-2-1.8z"/><path d="M27 18L33 4"/></svg>') +
    '<div class="scribble">' + esc(BRAND.start) + '</div></div>';
  var t = cartTotals();
  $('cartSub').textContent = n0(t.sub);
  $('subRow').classList.toggle('hidden', !t.disc && !(t.tax && TAX.showLine));
  $('discRow').classList.toggle('hidden', !t.disc);
  $('discLbl').textContent = (ui.deal ? ui.deal.bank + ' card deal ' : 'Discount ') + t.pct + '%';
  $('cartDisc').textContent = '−' + n0(t.disc);
  if ($('taxRow')) {
    $('taxRow').classList.toggle('hidden', !(t.tax && TAX.showLine));
    $('taxLbl').textContent = 'Tax ' + (t.tax ? t.tax.rate : 0) + '%';
    $('cartTax').textContent = Number(t.tax ? t.tax.tax : 0).toFixed(2);
  }
  $('cartTotal').textContent = n0(t.total);
  if (tick) bump($('cartTotal'), 'tick');
  var ca = channelAccount();
  var onCredit = !ca && ui.payment === 'Credit';
  $('chargeLbl').textContent = ca ? 'Put on the ' + ca.name + ' account' : onCredit ? 'Put on credit · ' + money(t.total) : 'Charge ' + money(t.total);
  $('chargeBtn').querySelector('small').textContent = ca ? money(t.total) + ', prints an order slip' : onCredit ? 'pick whose credit, settled at month end' : 'prints the receipt';
  $('paySeg').classList.toggle('hidden', !!ca);
  renderCashIn(t.total);
  $('payNowBtn').classList.toggle('hidden', !ca);
  if ($('laterBtn')) { $('laterBtn').classList.toggle('hidden', !!ca); $('laterBtn').disabled = !cart.length; }
  $('chargeBtn').disabled = !cart.length;
  $('clearCart').classList.toggle('hidden', !cart.length);
  $('orderNoLbl').textContent = '#' + pad(seq + 1);
  $('cartBar').classList.toggle('hidden', !cart.length);
  $('cartBarCount').textContent = t.count + (t.count === 1 ? ' item' : ' items');
  $('cartBarTotal').textContent = money(t.total);
  updateBadges();
}
function setDiscount(v) {
  ui.disc = Math.min(100, Math.max(0, parseFloat(v) || 0));
  var b = $('discBtn');
  b.textContent = ui.deal ? ui.deal.bank + ' ' + ui.disc + '% off' : (ui.disc ? ui.disc + '% off' : 'Discount');
  b.classList.toggle('active', ui.disc > 0);
  renderCart();
}
/* ---- Menu deals (3 Dec 2026): a menu item with parts, e.g. Meal Deal = 2 Oklahoma Smash Single + 1 fries + 2 soft drinks.
   It sells at its own price. The line carries what is inside, so the kitchen, the receipt and stock see the real items;
   its cost is the parts' cost. A part with alt can be swapped on the line (Masala Fries for Salted) at the same deal price.
   Not the bank card deals (o.deal, BANK_DEALS above): those are a discount on the whole order. ---- */
function cleanDefParts(list) {
  return (Array.isArray(list) ? list : []).slice(0, 8).filter(function (p) { return p && typeof p === 'object' && txt(p.n, 80) && txt(p.c, 40); }).map(function (p) {
    var r = { c: txt(p.c, 40), n: txt(p.n, 80), q: Math.max(1, Math.floor(num(p.q)) || 1) };
    if (Array.isArray(p.alt)) { r.alt = p.alt.map(function (a) { return txt(a, 80); }).filter(Boolean).slice(0, 8); if (!r.alt.length) delete r.alt; }
    return r;
  });
}
function hasParts(c) { return !!(c && c.parts && c.parts.length); }
function menuItem(c, n) { for (var i = 0; i < MENU.length; i++) if (MENU[i].c === c && MENU[i].n === n) return MENU[i]; return null; }
function dealDef(c) { var m = c && menuItem(c.c, c.n); return m && hasParts(m) ? m : null; }
function partsSig(it) { return hasParts(it) ? it.parts.map(function (p) { return p.q + '*' + p.n; }).join('+') : ''; }
function partChoices(p) { return [p.n].concat(p.alt || []); }
function partGone(p) { return partChoices(p).every(function (n) { var mi = menuItem(p.c, n); return !!mi && outOwn(mi); }); }
function choiceParts(c) { var d = dealDef(c); return d ? d.parts.filter(function (p) { return p.alt && p.alt.length; }) : []; }
function partsCost(parts, fallback) {
  var k = 0;
  for (var i = 0; i < parts.length; i++) { var mi = menuItem(parts[i].c, parts[i].n); if (!mi) return fallback; k += num(mi.k) * parts[i].q; }
  return k;
}
/* a fresh order line for a menu item; a deal gets its parts, each the first choice not out today */
function newLine(m) {
  var kk = (!matchaLocal && m.kPrem) ? m.kPrem : m.k;
  var line = m.v ? { n: m.n, c: m.c, p: m.p, k: kk, q: 1, v: m.v, vi: m.vi } : { n: m.n, c: m.c, p: m.p, k: kk, q: 1 };
  if (hasParts(m)) {
    line.parts = m.parts.map(function (p) {
      var ch = partChoices(p), pickN = p.n;
      for (var j = 0; j < ch.length; j++) { var mi = menuItem(p.c, ch[j]); if (!mi || !outOwn(mi)) { pickN = ch[j]; break; } }
      return { c: p.c, n: pickN, q: p.q };
    });
    line.k = partsCost(line.parts, kk);
  }
  return line;
}
/* what a line holds, all of its deals together: ["4× Oklahoma Smash Single", "2× Salted Fries", "4× Soft Drink"] */
function partsList(it) { return hasParts(it) ? it.parts.map(function (p) { var q = p.q * (it.q || 1); return (q > 1 ? q + '× ' : '') + p.n; }) : []; }
function partsText(it) { return partsList(it).join(', '); }
function setLineParts(i, picks, list) {
  var c = (list || cart)[i], d = c && dealDef(c); if (!c || !d || !hasParts(c)) return;
  c.parts = c.parts.map(function (p, j) {
    var dp = d.parts[j];
    if (!dp || dp.c !== p.c || picks[j] == null || partChoices(dp).indexOf(picks[j]) < 0) return p;
    return { c: p.c, n: picks[j], q: p.q };
  });
  c.k = partsCost(c.parts, c.k);
}
function partsFromModal() {
  var picks = {};
  [].forEach.call(document.querySelectorAll('.combo-pick'), function (g) { var b = g.querySelector('button.on'); if (b) picks[+g.getAttribute('data-part')] = b.getAttribute('data-chip'); });
  return picks;
}
/* ---- Priced add-ons on a line (11 Oct 2026): the menu's own add-on items, offered on the categories in CFG.ADDON_FOR ---- */
function hasMods(c) { return !!(c.mods && c.mods.length); }
function addonsFor(c) {
  if ((CFG.ADDON_FOR || []).indexOf(c.c) < 0) return [];
  return MENU.filter(function (m) { return m.c === (CFG.ADDON_CAT || 'Add-ons'); });
}
function setLineMods(i, names, list) {
  var c = (list || cart)[i]; if (!c) return;
  if (c.bp == null) { c.bp = c.p; c.bk = c.k; }   /* the plain price and cost, kept so add-ons can change */
  var mods = [];
  addonsFor(c).forEach(function (m) { if (names.indexOf(m.n) >= 0 && !isOut(m)) mods.push({ n: m.n, p: m.p, k: m.k }); });
  var p = c.bp, k = c.bk; mods.forEach(function (m) { p += m.p; k += m.k; });
  c.p = p; c.k = k;
  if (mods.length) c.mods = mods; else { delete c.mods; delete c.bp; delete c.bk; }
}
function modsText(it) { return hasMods(it) ? it.mods.map(function (m) { return ' + ' + m.n; }).join('') : ''; }
function modsFromModal() { return [].map.call(document.querySelectorAll('#addonChips button.on'), function (b) { return b.getAttribute('data-chip'); }); }
function setLineNote(i, text, list) {
  var c = (list || cart)[i]; if (!c) return;
  text = txt(text, 80).trim();
  if (text) c.note = text; else delete c.note;
  if (!list) renderCart();
}
/* list and w: the Change page passes its own line (w 'chg'); who: whom the note is for, when not the whole line */
function openLineNote(i, list, w, who) {
  var c = (list || cart)[i]; if (!c) return;
  var wa = w ? ' data-w="' + w + '"' : '';
  var have = (c.note || '').split(', ').filter(Boolean), adds = addonsFor(c), on = (c.mods || []).map(function (m) { return m.n; });
  var d = dealDef(c), picks = '';
  if (d && hasParts(c)) d.parts.forEach(function (dp, j) {
    if (!dp.alt || !dp.alt.length) return;
    var cur = c.parts[j] ? c.parts[j].n : dp.n;
    picks += '<p class="deal-tier"><b>' + esc(dp.c) + '</b>, same deal price</p><div class="chips tight combo-pick" data-part="' + j + '">' + partChoices(dp).map(function (n) {
      var mi = menuItem(dp.c, n), gone = !!mi && outOwn(mi);
      return '<button type="button" data-chip="' + esc(n) + '"' + (gone && n !== cur ? ' disabled' : n === cur ? ' class="on"' : '') + '>' + esc(n) + (gone ? ' <small>out today</small>' : '') + '</button>';
    }).join('') + '</div>';
  });
  openModal('<h2 id="modalTitle">' + (adds.length ? 'Add-ons and note' : picks ? 'Choices and note' : 'Note for the kitchen') + '</h2><p class="deal-tier"><b>' + esc(label(c)) + '</b>' + (who ? ', ' + esc(who) : c.q > 1 ? ', all ' + c.q : '') + '</p>' +
    (hasParts(c) ? '<p class="deal-note">Each one holds ' + esc(partsText({ parts: c.parts, q: 1 })) + '.</p>' : '') +
    (picks ? picks + (adds.length ? '' : '<p class="deal-tier"><b>Note</b>, free</p>') : '') +
    (adds.length ? '<p class="deal-tier"><b>Add-ons</b>, priced</p><div class="chips tight addons" id="addonChips">' + adds.map(function (m) {
      var gone = isOut(m);
      return '<button type="button" data-chip="' + esc(m.n) + '"' + (gone ? ' disabled' : on.indexOf(m.n) >= 0 ? ' class="on"' : '') + '>' + esc(m.n) + ' <small>' + (gone ? 'out today' : '+' + n0(m.p)) + '</small></button>';
    }).join('') + '</div><p class="deal-tier"><b>Note</b>, free</p>' : '') +
    '<div class="chips tight" id="noteChips">' + NOTE_CHIPS.map(function (n) {
      return '<button type="button" data-chip="' + esc(n) + '"' + (have.indexOf(n) >= 0 ? ' class="on"' : '') + '>' + esc(n) + '</button>';
    }).join('') + '</div>' +
    '<label for="noteText">Or type it</label>' +
    '<div class="split"><input type="text" id="noteText" maxlength="80" placeholder="e.g. no onions, sauce on the side" value="' + esc(have.filter(function (n) { return NOTE_CHIPS.indexOf(n) < 0; }).join(', ')) + '">' +
    '<button type="button" class="btn primary" data-act="apply-note" data-i="' + i + '"' + wa + '>Apply</button></div>' +
    '<p class="deal-note">' + (adds.length ? 'Add-ons go on the price and the receipt; the note is free. Both print on the kitchen slip. ' : picks ? 'The choice and the note print on the kitchen slip and show on the kitchen screen. ' : 'The note prints on the kitchen slip and shows on the kitchen screen. ') + 'Add the item again for a plain one.</p>' +
    '<button type="button" class="btn quiet" data-act="clear-note" data-i="' + i + '"' + wa + '>' + (adds.length ? 'Plain, no add-ons or note' : 'No note') + '</button>');
}
function noteFromModal() {
  var picked = [].map.call(document.querySelectorAll('#noteChips button.on'), function (b) { return b.getAttribute('data-chip'); });
  var typed = ($('noteText') ? $('noteText').value : '').trim();
  if (typed) picked.push(typed);
  return picked.join(', ');
}
function livePeople(roleWord) { return more.people.filter(function (x) { return !x.deleted && (!roleWord || x.role === roleWord); }).sort(function (a, b) { return a.name.localeCompare(b.name); }); }
function personByName(n) { for (var i = 0; i < more.people.length; i++) if (!more.people[i].deleted && more.people[i].name === n) return more.people[i]; return null; }
function personById(id) { for (var i = 0; i < more.people.length; i++) if (more.people[i].id === id && !more.people[i].deleted) return more.people[i]; return null; }
function initials(n) { return String(n || '').split(/\s+/).filter(Boolean).slice(0, 2).map(function (w) { return w.charAt(0).toUpperCase(); }).join('') || '?'; }
function faceHtml(n, big) {
  var p = personByName(n), cls = 'face' + (big ? ' big' : '');
  return p && p.photo ? '<img class="' + cls + '" src="' + p.photo + '" alt="">' : '<span class="' + cls + ' ini">' + esc(initials(n)) + '</span>';
}
function setWaiter(n) {
  ui.waiter = txt(n, 30).trim();
  if (ui.waiter) rememberWaiter(ui.waiter);
  var b = $('waiterBtn'); if (b) { b.innerHTML = ui.waiter ? faceHtml(ui.waiter) + esc(ui.waiter) : 'Waiter'; b.classList.toggle('active', !!ui.waiter); }
}
function openWaiter() {
  var names = livePeople('waiter').map(function (p) { return p.name; });
  WAITERS.concat(recentWaiters()).forEach(function (n) { if (names.indexOf(n) < 0) names.push(n); });
  openModal('<h2 id="modalTitle">Who took this order?</h2>' +
    (names.length ? '<div class="chips faces" role="group" aria-labelledby="modalTitle">' + names.map(function (n) {
      return '<button type="button" data-waiter="' + esc(n) + '"' + (ui.waiter === n ? ' class="on"' : '') + '>' + faceHtml(n) + esc(n) + '</button>';
    }).join('') + '</div>' : '<p class="deal-note">No names yet. Type the first one; it is remembered on this device. The owner can add waiters with photos under Settings.</p>') +
    '<label for="waiterText">Or type a name</label>' +
    '<div class="split"><input type="text" id="waiterText" maxlength="30" placeholder="Waiter\'s name" autocomplete="off">' +
    '<button type="button" class="btn primary" data-act="apply-waiter">Apply</button></div>' +
    '<p class="deal-note">The name goes on the order, the kitchen slip and the owner\'s day. It stays chosen for the next order until changed.</p>' +
    '<button type="button" class="btn quiet" data-act="clear-waiter">No waiter</button>');
}
/* ---- Waiters with photos (11 Oct 2026): kept in the books as the 'people' kind, edited under Owner > Settings ---- */
function renderPeople() {
  var box = $('peopleList'); if (!box) return;
  var ws = livePeople('waiter');
  box.innerHTML = (ws.length ? ws.map(function (p) {
    return '<div class="row person"><div class="row-main"><h3>' + faceHtml(p.name) + esc(p.name) + '</h3><p>' + (p.photo ? 'Photo on file' : 'No photo yet') + '</p>' + waiterPinLine(p) + '</div>' +
      '<div class="row-side">' + waiterPinBtns(p) + '<button type="button" class="btn sm secondary" data-act="person-edit" data-id="' + p.id + '">' + (p.photo ? 'Change' : 'Add photo') + '</button>' +
      '<button type="button" class="btn sm quiet" data-act="person-del" data-id="' + p.id + '">Remove</button></div></div>';
  }).join('') : '<p class="hint">No waiters yet. Add one with a photo and it shows as a face to tap on every order.</p>');
}
/* ---- waiter tablets (10 Dec 2026): the owner gives each waiter a PIN of their own ---- */
var waiterPins = null;   /* from the server: person id -> { pin: true/false, seen: last time on a tablet } */
function loadWaiterPins() {
  if (!BACKEND || role !== 'owner' || !token()) return;
  api('pos_waiters', { token: token() }, function (err, res) {
    if (err || !res || !res.ok) return;
    waiterPins = {}; (res.waiters || []).forEach(function (w) { waiterPins[String(w.id)] = w; });
    renderPeople();
  });
}
function agoText(ms) { var m = Math.round(ms / 60000); return m < 1 ? 'just now' : m < 60 ? m + ' min ago' : m < 1440 ? Math.round(m / 60) + ' h ago' : Math.round(m / 1440) + ' days ago'; }
function waiterPinLine(p) {
  if (!BACKEND || role !== 'owner') return '';
  if (!waiterPins) return '<p class="hint">Checking the tablet PIN…</p>';
  var w = waiterPins[String(p.id)];
  if (!w) return '<p class="hint">Not on the server yet. It goes up with the next sync.</p>';
  if (!w.pin) return '<p class="hint">No tablet PIN yet: cannot sign in on a waiter tablet.</p>';
  return '<p class="wpin-on">Tablet PIN set' + (w.seen ? ' · last on a tablet ' + agoText(Date.now() - w.seen) : ' · not used yet') + '</p>';
}
function waiterPinBtns(p) {
  if (!BACKEND || role !== 'owner') return '';
  var w = waiterPins && waiterPins[String(p.id)];
  return '<button type="button" class="btn sm ' + (w && w.pin ? 'secondary' : 'primary') + '" data-act="wpin-set" data-id="' + p.id + '">' + (w && w.pin ? 'Change PIN' : 'Set PIN') + '</button>' +
    (w && w.pin ? '<button type="button" class="btn sm quiet" data-act="wpin-off" data-id="' + p.id + '">Remove PIN</button>' : '');
}
var WPIN_ERR = { pin: 'Use exactly 4 digits', pin_in_use: 'That PIN is taken (another waiter, the Counter or the Owner). Choose another.', not_found: 'This waiter has not reached the server yet. Wait for Saved, then try again.', owner_only: 'Only the owner sets waiter PINs', auth: 'Sign in again as the owner', not_set_up: 'PINs are not set on the server yet' };
function askWaiterPin(id) {
  var p = personById(id); if (!p) return;
  openModal('<h2 id="modalTitle">Tablet PIN for ' + esc(p.name) + '</h2>' +
    '<p class="deal-note">' + esc(p.name) + ' signs in on a waiter tablet with this PIN: tap Waiter on the sign-in screen, then the PIN. It must be 4 digits and not the Counter PIN, the Owner PIN or another waiter\'s. Saving a new PIN signs ' + esc(p.name) + ' out of every tablet.</p>' +
    '<label for="wpIn">New 4-digit PIN</label><input type="password" id="wpIn" inputmode="numeric" maxlength="4" autocomplete="new-password" placeholder="4 digits">' +
    '<div class="split"><button type="button" class="btn quiet" data-act="close-modal">Cancel</button>' +
    '<button type="button" class="btn primary" data-act="wpin-save" data-id="' + p.id + '" id="wpGo">Save PIN</button></div>');
  setTimeout(function () { if ($('wpIn')) $('wpIn').focus(); }, 60);
}
function saveWaiterPin(id) {
  var v = ($('wpIn') ? $('wpIn').value : '').trim(), b = $('wpGo'), p = personById(id);
  if (!/^[0-9]{4}$/.test(v)) { toast('Use exactly 4 digits'); return; }
  function busy(on) { if (b) { b.disabled = on; b.textContent = on ? 'Saving…' : 'Save PIN'; } }
  function send() {
    api('pos_waiter_pin', { token: token(), id: String(id), pin: v }, function (err, res) {
      busy(false);
      if (err) { toast('Could not reach the server'); return; }
      if (!res.ok) { toast(WPIN_ERR[res.error] || 'Not saved: ' + res.error); return; }
      closeModal(); toast('PIN saved. ' + (p ? p.name : 'The waiter') + ' can sign in on a waiter tablet.'); loadWaiterPins();
    });
  }
  busy(true);
  /* a waiter added a moment ago must reach the server before a PIN can be set */
  if (outbox['people:' + id]) runSync(function (ok) { if (ok && !outbox['people:' + id]) send(); else { busy(false); toast('Could not send the new waiter to the server. Check the internet.'); } });
  else send();
}
function dropWaiterPin(id) {
  var p = personById(id); if (!p) return;
  if (!confirm('Remove ' + p.name + '\'s tablet PIN? They are signed out of every tablet and cannot sign in again until you set a new PIN.')) return;
  api('pos_waiter_pin', { token: token(), id: String(id), off: true }, function (err, res) {
    if (err || !res || !res.ok) { toast(err ? 'Could not reach the server' : WPIN_ERR[res.error] || 'Not removed'); return; }
    toast(p.name + ' can no longer sign in on a tablet'); loadWaiterPins();
  });
}
/* ---- the kitchen printer switch (owner) ---- */
function setKitchenPrinter() {
  var on = !kitchenCfg.on;
  if (on && !confirm('Turn the kitchen printer on? The tills then stop printing kitchen slips and the kitchen printer prints them. Set the kitchen device up first (sign in there with the Counter PIN, Till tab, Make this the kitchen printer).')) return;
  api('pos_kitchen_set', { token: token(), on: on }, function (err, res) {
    if (err || !res || !res.ok) { toast(err ? 'Could not reach the server' : 'Not changed: ' + (res && res.error)); return; }
    kitchenCfg.on = !!(res.kitchen && res.kitchen.on);
    renderKitchenOwner(); runSync();
    toast(kitchenCfg.on ? 'Kitchen printer on' : 'Kitchen printer off: the tills print the kitchen slips');
  });
}
function renderKitchenOwner() {
  var b = $('kpToggle'), s = $('kpOwnerNote'); if (!b || !s) return;
  $('kpOwnerCard').classList.toggle('hidden', !BACKEND);
  b.textContent = kitchenCfg.on ? 'Turn the kitchen printer off' : 'Turn the kitchen printer on';
  s.textContent = !kitchenCfg.on ? 'Off. Each till prints the kitchen slips of its own orders and of the waiters\' orders.'
    : !kitchenCfg.seen ? 'On, but no kitchen printer has checked in yet. Until one does, the till prints the kitchen slips.'
    : stationLate() ? 'On, but the kitchen printer was last seen ' + agoText(kitchenCfg.ago) + '. The till prints the kitchen slips until it is back.'
    : 'On and online. Kitchen slips print in the kitchen; the till prints only the customers\' slips.';
}
var personPhoto = '';   /* the squared photo waiting in the open sheet */
function askPerson(id) {
  var p = personById(id) || { id: 0, name: '', photo: '' }; personPhoto = '';
  openModal('<h2 id="modalTitle">' + (p.id ? 'Edit ' + esc(p.name) : 'Add a waiter') + '</h2>' +
    '<label for="peName">Name</label><input type="text" id="peName" maxlength="40" value="' + esc(p.name) + '" placeholder="As the team says it" autocomplete="off">' +
    '<span class="field-l">Photo</span><div class="photo-pick"><span id="pePreview">' + faceHtml(p.name, true) + '</span>' +
    '<label class="btn secondary" for="peFile">Take or choose a photo<input type="file" id="peFile" accept="image/*" capture="user" class="hidden"></label></div>' +
    '<p class="hint">Face in the middle, good light. It is squared to 96 pixels and kept in the books behind the sign-in, not on the public site.</p>' +
    '<div class="split"><button type="button" class="btn quiet" data-act="close-modal">Cancel</button>' +
    '<button type="button" class="btn primary" data-act="person-save" data-id="' + p.id + '">Save</button></div>');
  var f = $('peFile'); if (f) f.onchange = function () { if (f.files && f.files[0]) shrinkPhoto(f.files[0], function (url) { personPhoto = url; $('pePreview').innerHTML = '<img class="face big" src="' + url + '" alt="">'; }); };
}
function shrinkPhoto(file, done) {
  /* a square 96 px JPEG under 12,000 characters as a data URL, so it fits one record in the books */
  var img = new Image(), url = URL.createObjectURL(file);
  img.onload = function () {
    URL.revokeObjectURL(url);
    var side = Math.min(img.naturalWidth, img.naturalHeight), sx = (img.naturalWidth - side) / 2, sy = (img.naturalHeight - side) / 2;
    var c = document.createElement('canvas'); c.width = 96; c.height = 96; c.getContext('2d').drawImage(img, sx, sy, side, side, 0, 0, 96, 96);
    var q = 0.8, out = c.toDataURL('image/jpeg', q);
    while (out.length > 12000 && q > 0.3) { q -= 0.1; out = c.toDataURL('image/jpeg', q); }
    if (out.length <= 12000) done(out); else toast('That picture is too busy to shrink; try a plainer one');
  };
  img.onerror = function () { URL.revokeObjectURL(url); toast('That picture could not be read'); };
  img.src = url;
}
function savePerson(id) {
  var name = txt($('peName').value, 40).trim(); if (!name) { toast('Give the waiter a name'); return; }
  var dup = personByName(name); if (dup && dup.id !== id) { toast(name + ' is already on the list'); return; }
  var p = personById(id);
  if (!p) { p = { id: newId(), role: 'waiter', u: 0 }; more.people.push(p); }
  p.name = name; if (personPhoto) p.photo = personPhoto;
  stamp(p); commit('people', p.id); closeModal(); renderPeople(); toast(name + ' saved');
}
function removePerson(id) {
  var p = personById(id); if (!p) return;
  p.deleted = true; delete p.photo; stamp(p); commit('people', p.id); renderPeople(); toast(p.name + ' removed');
}

/* ---- Card pictures for the bank deals (11 Oct 2026): drawn here from the card's name; no bank artwork is copied ---- */
function cardSvg(name) {
  var n = String(name), elite = /World Elite/i.test(n), plat = /Platinum/i.test(n), islamic = /Islamic/i.test(n), biz = /Business/i.test(n);
  var bg = elite ? '#15161a' : islamic ? '#1f6b3a' : biz ? '#1d3b6e' : plat ? '#b9bcc4' : '#3b5f8a', fg = plat && !elite ? '#1e1e1e' : '#ffffff';
  var kind = /Credit/i.test(n) ? 'CREDIT' : 'DEBIT', short = n.replace(/,?\s*HBL Pay$/i, '').replace(/^MasterCard |^VISA /i, '').slice(0, 24);
  var mark = /MasterCard/i.test(n) ? '<circle cx="64" cy="40" r="6" fill="#eb001b"/><circle cx="72" cy="40" r="6" fill="#f79e1b" opacity=".92"/>'
    : /Visa/i.test(n) ? '<text x="78" y="44" font-size="9" font-style="italic" font-weight="800" fill="' + fg + '" text-anchor="end" font-family="sans-serif">VISA</text>' : '';
  var pay = /HBL Pay/i.test(n) ? '<rect x="66" y="6" width="9" height="15" rx="2" fill="none" stroke="' + fg + '" stroke-width="1.4"/><circle cx="70.5" cy="18" r="1" fill="' + fg + '"/>' : '';
  return '<svg class="cardpic" viewBox="0 0 84 52" aria-hidden="true"><rect x="1" y="1" width="82" height="50" rx="6" fill="' + bg + '"/>' +
    '<rect x="8" y="17" width="14" height="11" rx="2" fill="#d9b25c"/><path d="M8 22.5h14M15 17v11" stroke="' + bg + '" stroke-width="1"/>' +
    '<text x="8" y="12" font-size="6.5" font-weight="800" fill="' + fg + '" font-family="sans-serif">HBL</text>' + pay +
    '<text x="8" y="40" font-size="5" fill="' + fg + '" opacity=".85" font-family="sans-serif" letter-spacing=".6">' + kind + '</text>' +
    '<text x="8" y="47" font-size="4.6" fill="' + fg + '" opacity=".75" font-family="sans-serif">' + esc(short) + '</text>' + mark + '</svg>';
}
function cardLabel(c) {
  var s = String(c), pay = /HBL Pay/i.test(s);
  s = s.replace(/,?\s*HBL Pay$/i, '').replace(/^MasterCard\s+/i, 'MC ').replace(/^VISA\s+/i, 'Visa ');
  return s + (pay ? ' · Pay' : '');
}
function dealHtml() {
  if (!BANK_DEALS.length) return '';
  return '<div class="deal-sheet">' + BANK_DEALS.map(function (d, di) {
    return '<section class="deal-band">' +
      '<div class="deal-band-h"><span class="deal-pct num">' + d.pct + '%</span><span class="deal-band-t"><b>' + esc(d.bank) + '</b> off when paid with</span></div>' +
      '<div class="chips cards" role="group" aria-label="' + esc(d.bank) + ' ' + d.pct + '% cards">' + d.cards.map(function (c, ci) {
        var on = ui.deal && ui.deal.bank === d.bank && ui.deal.card === c;
        return '<button type="button" data-deal="' + di + ':' + ci + '"' + (on ? ' class="on"' : '') + ' title="' + esc(c) + '">' + cardSvg(c) + '<span>' + esc(cardLabel(c)) + '</span></button>';
      }).join('') + '</div></section>';
  }).join('') +
    '<p class="deal-note">Pick the card they pay with. This order can only close as Card.</p></div>' +
    '<p class="deal-tier disc-other"><b>Other discount</b></p>';
}
function setDeal(key) {
  var k = String(key).split(':'), d = BANK_DEALS[+k[0]], c = d && d.cards[+k[1]];
  if (!d || c == null) return;
  ui.deal = { bank: d.bank, card: c, pct: d.pct };
  ui.payment = 'Card'; setSeg('paySeg', 'Card');
  setDiscount(d.pct);
}
function dealText(o) { return o.deal ? o.deal.bank + ' card deal, ' + o.deal.card : ''; }
function openDiscount() {
  var std = [0, 5, 10, 15, 20, 50];
  openModal('<h2 id="modalTitle">Discount on this order</h2>' + dealHtml() +
    '<div class="disc-foot">' +
    '<div class="chips disc-pct" role="group" aria-label="Other percentage">' + std.map(function (d) {
      return '<button type="button" data-d="' + d + '"' + (!ui.deal && ui.disc === d ? ' class="on"' : '') + '>' + (d ? d + '%' : 'None') + '</button>';
    }).join('') + '</div>' +
    '<label for="discountPct">Or type another %</label>' +
    '<div class="split disc-apply"><input type="number" id="discountPct" inputmode="numeric" min="0" max="100" placeholder="0–100"' + (!ui.deal && std.indexOf(ui.disc) < 0 ? ' value="' + ui.disc + '"' : '') + '>' +
    '<button type="button" class="btn primary" data-act="apply-disc">Apply</button></div>' +
    '<button type="button" class="btn quiet" data-act="close-modal">Cancel</button></div>', 'disc-modal');
}
/* ---- Customers by phone (11 Oct 2026): 'customers' records, id = the phone's digits ---- */
function phoneDigits(v) { v = String(v || '').replace(/\D/g, ''); if (v.indexOf('92') === 0 && v.length > 11) v = '0' + v.slice(2); return v.slice(0, 15); }
function customerByPhone(d) { var id = Number(d); if (!d || d.length < 7 || !isFinite(id)) return null; for (var i = 0; i < more.customers.length; i++) if (more.customers[i].id === id && !more.customers[i].deleted) return more.customers[i]; return null; }
function phoneTyped() {
  var box = $('custPhone'), hint = $('custHint'); if (!box || !hint) return;
  var d = phoneDigits(box.value), c = customerByPhone(d);
  if (c) {
    if (!$('custName').value.trim() && c.name) $('custName').value = c.name;
    var st = loyalState(c), extra = '';
    if (st && st.earned) extra = freeInCart() ? ' Free ' + esc(LOYALTY.item) + ' is in the order.' : ' <b>Free ' + esc(LOYALTY.item) + ' this visit.</b> <button type="button" class="link" data-act="loyal-add">Add it</button>';
    else if (st) extra = ' ' + st.left + (st.left === 1 ? ' more visit' : ' more visits') + ' to a free ' + esc(LOYALTY.item) + '.';
    hint.innerHTML = esc(c.name || 'This number') + ': ' + ordinal(c.visits + 1) + ' visit, last ' + (c.last ? esc(dayWord(c.last)) : 'before') + ', ' + money(c.spent) + ' so far.' + extra;
    hint.classList.remove('hidden');
  } else if (d.length >= 10) { hint.textContent = 'New number. The name will be remembered against it.'; hint.classList.remove('hidden'); }
  else hint.classList.add('hidden');
}
/* ---- Loyalty (11 Oct 2026): every CFG.LOYALTY.every visits, the named item is free. Visits come from the customer record. ---- */
var LOYALTY = CFG.LOYALTY && CFG.LOYALTY.every > 1 && CFG.LOYALTY.item ? CFG.LOYALTY : null;
function loyalItem() { if (!LOYALTY) return null; for (var i = 0; i < MENU.length; i++) if (MENU[i].n === LOYALTY.item) return MENU[i]; return null; }
function loyalState(c) {
  /* for the visit about to be rung: earned now, or how many more visits */
  if (!LOYALTY || !c) return null;
  var next = num(c.visits) + 1, left = LOYALTY.every - (next % LOYALTY.every);
  return { earned: next % LOYALTY.every === 0, left: left === LOYALTY.every ? 0 : left, visit: next };
}
function freeInCart() { for (var i = 0; i < cart.length; i++) if (cart[i].free) return cart[i]; return null; }
function addFreeItem() {
  var m = loyalItem(), c = customerByPhone(phoneDigits($('custPhone') ? $('custPhone').value : '')), st = loyalState(c);
  if (!m || !st || !st.earned) { toast('No free ' + (LOYALTY ? LOYALTY.item : 'item') + ' on this visit'); return; }
  if (freeInCart()) { toast('The free ' + m.n + ' is already in the order'); return; }
  cart.push({ n: m.n, c: m.c, p: 0, k: m.k, q: 1, free: true, note: 'Loyalty, visit ' + st.visit });
  renderCart(true); phoneTyped();
}
function dayWord(iso) { var p = String(iso).split('-'); if (p.length < 3) return iso; var d = new Date(+p[0], +p[1] - 1, +p[2]); return d.getDate() + ' ' + d.toLocaleDateString('en-US', { month: 'short' }); }
function rememberCustomer(o) {
  if (!o.phone || o.phone.length < 7) return;
  var id = Number(o.phone), c = customerByPhone(o.phone);
  if (!c) { c = { id: id, phone: o.phone, name: '', visits: 0, spent: 0, last: '', u: 0 }; more.customers.push(c); }
  if (o.customer && o.customer !== 'Walk-in') c.name = txt(o.customer, 40);
  c.visits = num(c.visits) + 1; c.spent = num(c.spent) + num(o.total); c.last = o.iso;
  if (o.reward) c.rewards = num(c.rewards) + 1;
  stamp(c); commit('customers', c.id);
}
/* ====== PEOPLE, ROLES AND APPROVALS (12 Oct 2026) ======
   The device signs in with the outlet PIN as before. When the owner has turned personal logins on, a person then signs in
   on it with their own PIN. Waiter: takes orders, sends them to the kitchen, never takes money. Till manager: bills, the
   drawer, stock counts. Manager: approves. Owner: everything. The kitchen has no login; it works from the printed slips.
   The server enforces all of it (pos.refuse); the screens below only show each role what it can do. */
var ME_KEY = 'pos_me' + SUF, ROLES_KEY = 'pos_roles' + SUF, LASTME_KEY = 'pos_lastme' + SUF;
var rolesOn = false, staffList = [], policy = { disc_cap: 10 }, menuPublished = '', me = null, refusedNote = [], rereadAll = false;
try { var rc0 = JSON.parse(localStorage.getItem(ROLES_KEY) || 'null'); if (rc0) { rolesOn = !!rc0.on; staffList = rc0.staff || []; policy = rc0.policy || policy; } } catch (e) {}
try { var me0 = JSON.parse(localStorage.getItem(ME_KEY) || 'null'); if (me0 && me0.session && me0.until > Date.now() && !me0.dev) me = me0; } catch (e) {}
var ROLE_WORD = { waiter: 'Waiter', till: 'Till manager', manager: 'Manager' };
function saveMe() { try { if (me) { localStorage.setItem(ME_KEY, JSON.stringify(me)); localStorage.setItem(LASTME_KEY, String(me.id)); } else localStorage.removeItem(ME_KEY); } catch (e) {} }
function isRole(r) { return !!(me && me.role === r && (rolesOn || me.dev)); }
function loadRoles(cb) {
  if (!BACKEND || !token()) { if (cb) cb(); return; }
  api('pos_staff_list', { token: token() }, function (err, res) {
    if (!err && res.ok) {
      rolesOn = !!res.roles; staffList = res.staff || []; policy = res.policy || policy; menuPublished = res.menu || '';
      try { localStorage.setItem(ROLES_KEY, JSON.stringify({ on: rolesOn, staff: staffList, policy: policy })); } catch (e) {}
    }
    if (cb) cb();
  });
}
function applyMe() {
  if (role !== 'barista') { document.body.removeAttribute('data-me'); return; }
  var personal = rolesOn || !!(me && me.dev);
  document.body.setAttribute('data-me', personal ? (me ? me.role : 'none') : '');
  var b = $('whoBtn'), ob = $('bTabs').querySelector('[data-tab="orders"]'), kt = $('kdsTab'), lb = $('laterBtn');
  if (!personal) {   /* a waiter had this device before: the counter's own words come back */
    if (ob && ob.firstChild) ob.firstChild.nodeValue = 'Orders ';
    if (kt) { kt.classList.toggle('hidden', !KDS); if (kt.firstChild) kt.firstChild.nodeValue = 'Kitchen '; }
    if (lb) { lb.innerHTML = 'Pay at the end <small>kitchen now, mark paid on Orders</small>'; lb.className = 'btn secondary'; }
    return;
  }
  if (kt) { kt.classList.toggle('hidden', !(KDS && me && me.role === 'manager')); if (kt.firstChild) kt.firstChild.nodeValue = 'Pass '; }
  if (!me) { if (b) { b.textContent = 'Sign in'; b.classList.remove('hidden'); } return; }
  who = me.name;
  if (b) { b.innerHTML = faceHtml(me.name) + esc(me.name) + ' · ' + ROLE_WORD[me.role]; b.classList.remove('hidden'); }
  if (ob && ob.firstChild) ob.firstChild.nodeValue = me.role === 'waiter' ? 'My orders ' : 'Bills ';
  if (me.role === 'waiter') {
    ui.waiter = me.name; ui.channel = 'Counter';
    if (lb) { lb.innerHTML = 'Send to the kitchen <small>the till takes the payment</small>'; lb.className = 'btn primary big'; }
  } else if (lb) { lb.innerHTML = 'Pay at the end <small>kitchen now, mark paid on Bills</small>'; lb.className = 'btn secondary'; }
  showTableField();
}
function askWhoAmI(force, msg) {
  var live = staffList.filter(function (x) { return x.active && x.pin; });
  openModal('<h2 id="modalTitle">Who are you?</h2><p class="deal-note">' + esc(msg || 'Tap your name, then enter your own PIN. Everything you ring carries your name.') + '</p>' +
    (live.length ? '<div class="chips faces" role="group" aria-labelledby="modalTitle">' + live.map(function (x) {
      return '<button type="button" data-act="me-pick" data-id="' + num(x.id) + '"' + (me && me.id === x.id ? ' class="on"' : '') + '>' + faceHtml(x.name) + esc(x.name) + ' <small>' + ROLE_WORD[x.role] + '</small></button>';
    }).join('') + '</div>' : '<p class="deal-note">No staff are set up. The owner adds them under Settings.</p>') +
    (force ? '<button type="button" class="btn quiet" data-act="logout">Lock this tablet</button>' : '<button type="button" class="btn quiet" data-act="close-modal">Cancel</button>'));
}
function staffById(id) { for (var i = 0; i < staffList.length; i++) if (staffList[i].id === id) return staffList[i]; return null; }
function askMyPin(id) {
  var x = staffById(id); if (!x) return;
  var last = 0; try { last = num(localStorage.getItem(LASTME_KEY)); } catch (e) {}
  var lp = staffById(last);
  if (waiting() && last && last !== id && lp && lp.active && x.role !== 'manager') { toast('Unsent orders from ' + lp.name + ' are still on this tablet. Connect it and wait for Saved, or ask a manager to sign in on it.'); return; }
  openModal('<h2 id="modalTitle">' + faceHtml(x.name, true) + '</h2><p class="deal-tier"><b>' + esc(x.name) + '</b>, ' + ROLE_WORD[x.role] + '</p>' +
    '<label for="mePin">Your PIN</label><input type="password" id="mePin" inputmode="numeric" pattern="[0-9]*" maxlength="6" autocomplete="off">' +
    '<div class="modal-actions"><button type="button" class="btn secondary" data-act="me-back">Back</button>' +
    '<button type="button" class="btn primary" data-act="me-go" data-id="' + num(id) + '">Sign in</button></div>');
  setTimeout(function () { var f = $('mePin'); if (f) f.focus(); }, 60);
}
function meLogin(id) {
  var pinv = $('mePin') ? $('mePin').value.trim() : '';
  if (!/^\d{4,6}$/.test(pinv)) { toast('Enter your PIN'); return; }
  api('pos_staff_login', { token: token(), staff: String(id), pin: pinv }, function (err, res) {
    if (err) { toast('No internet: signing in needs the server'); return; }
    if (!res.ok) { toast(res.error === 'locked' ? 'This tablet is locked for ' + waitText(res.wait) + ' after wrong PINs' : 'That PIN is not right'); if ($('mePin')) $('mePin').value = ''; return; }
    me = { id: num(res.id), name: txt(res.name, 40), role: res.role, session: res.session, until: num(res.until) }; saveMe();
    closeModal(); applyMe(); resetOrderForm(); renderCart(); showTab(me.role === 'waiter' ? 'sell' : 'orders'); refreshAll(); runSync();
    toast(me.name + ' signed in');
  });
}
function meOut(tellServer) {
  if (me && tellServer && BACKEND && !waiting()) api('pos_staff_logout', { staff: me.session }, function () {});
  me = null; saveMe(); document.body.removeAttribute('data-me');
}
/* what the signed-in person must ask someone else for */
function needsOk(action) {
  if (!rolesOn || !me || role !== 'barista') return false;
  if (me.role === 'waiter') return action === 'reduce' || action === 'remake';
  if (me.role === 'till') return ['void', 'discount', 'refund', 'cashout', 'expense', 'reclose', 'reduce', 'remake'].indexOf(action) >= 0;
  return false;
}
var apAsk = null;
function approve(action, ref, amount, text, cb) {
  var who2 = staffList.filter(function (x) { return x.active && x.pin && x.id !== me.id && (x.role === 'manager' || (x.role === 'till' && (action === 'reduce' || action === 'remake'))); });
  apAsk = { action: action, ref: String(ref), amount: Math.round(Math.abs(num(amount))), text: txt(text, 80), cb: cb, by: who2.length ? String(who2[0].id) : 'owner' };
  openModal('<h2 id="modalTitle">This needs approval</h2><p class="deal-tier"><b>' + esc(text) + '</b></p>' +
    '<p class="deal-note">Hand the tablet to ' + (action === 'reduce' || action === 'remake' ? 'the till manager or a manager' : 'a manager') + '. They tap their name and enter their own PIN. It is kept with their name, yours and the time.</p>' +
    '<div class="chips tight" id="apWho">' + who2.map(function (x, i) { return '<button type="button" data-act="ap-who" data-v="' + num(x.id) + '"' + (i === 0 ? ' class="on"' : '') + '>' + faceHtml(x.name) + esc(x.name) + '</button>'; }).join('') +
    '<button type="button" data-act="ap-who" data-v="owner"' + (who2.length ? '' : ' class="on"') + '>Owner</button></div>' +
    '<label for="apPin">Their PIN</label><input type="password" id="apPin" inputmode="numeric" pattern="[0-9]*" maxlength="6" autocomplete="off">' +
    '<div class="modal-actions"><button type="button" class="btn secondary" data-act="close-modal">Cancel</button>' +
    '<button type="button" class="btn primary" data-act="ap-go">Approve</button></div>');
}
function approveGo() {
  if (!apAsk) return;
  var pinv = $('apPin') ? $('apPin').value.trim() : '', a = apAsk;
  if (!/^\d{4,6}$/.test(pinv)) { toast('Enter the PIN'); return; }
  api('pos_approve', { token: token(), by: a.by, pin: pinv, action: a.action, ref: a.ref, amount: a.amount, why: a.text, staff: me ? me.session : '' }, function (err, res) {
    if (err) { toast('No internet: an approval needs the server'); return; }
    if (!res.ok) { toast(res.error === 'locked' ? 'Locked for ' + waitText(res.wait) + ' after wrong PINs' : res.error === 'self' ? 'You cannot approve your own request' : res.error === 'role' ? 'That person cannot approve this' : 'That PIN is not right'); if ($('apPin')) $('apPin').value = ''; return; }
    apAsk = null; closeModal(); toast('Approved by ' + res.by); a.cb(res.id);
  });
}
/* a change the server turned away: take this device's copy out and read the books afresh, so the screen shows the truth */
function dropLocal(kind, id) {
  var keep = function (x) { return String(x.id) !== id; };
  if (kind === 'orders') orders = orders.filter(keep); else if (kind === 'voided') voided = voided.filter(keep);
  else if (kind === 'expenses') expenses = expenses.filter(keep); else if (more[kind]) more[kind] = more[kind].filter(keep);
}
function handleRefused(keys) {
  var words = [];
  keys.forEach(function (k) {
    var i = k.indexOf(':'), kind = k.slice(0, i), id = k.slice(i + 1), rec = recFor(k);
    words.push(kind === 'orders' && rec ? 'order #' + pad(rec.no) : kind === 'voided' && rec ? 'the void of #' + pad(rec.no) : kind);
    delete outbox[k]; dropLocal(kind, id);
  });
  rereadAll = true;
  refusedNote = words.slice(0, 6);
  toast('Not saved: ' + (acct ? 'your sign-in may not change ' : 'the server refused ') + words.slice(0, 3).join(', ') + '. ' + (acct ? 'Ask the super admin.' : 'Tell the till manager.'));
}
/* ---- the owner's side: staff, the switch, the cap, the menu the server checks prices against, the log ---- */
function renderStaff() {
  var box = $('staffList'); if (!box) return;
  if ($('staffCard')) $('staffCard').classList.toggle('hidden', !BACKEND);
  box.innerHTML = staffList.length ? staffList.map(function (x) {
    return '<div class="row person"><div class="row-main"><h3>' + faceHtml(x.name) + esc(x.name) + (x.active ? '' : ' <span class="badge Unpaid">switched off</span>') + '</h3><p>' + ROLE_WORD[x.role] + (x.pin ? '' : ', no PIN yet') + '</p></div>' +
      '<div class="row-side"><button type="button" class="btn sm secondary" data-act="staff-edit" data-id="' + num(x.id) + '">Change</button></div></div>';
  }).join('') : '<p class="hint">Nobody yet. Add each waiter, the till manager and the manager with their own PIN.</p>';
  if ($('rolesNote')) $('rolesNote').textContent = rolesOn ? 'Personal logins are ON. A tablet opened with the Counter PIN does nothing until a person signs in on it with their own PIN.'
    : 'Personal logins are OFF: anyone with the Counter PIN can ring. Add the staff, then turn this on.';
  if ($('rolesBtn')) $('rolesBtn').textContent = rolesOn ? 'Turn personal logins off' : 'Turn personal logins on';
  if ($('capIn') && document.activeElement !== $('capIn')) $('capIn').value = num(policy.disc_cap);
}
function askStaff(id) {
  var x = staffById(id) || { id: 0, name: '', role: 'waiter', active: true };
  openModal('<h2 id="modalTitle">' + (x.id ? 'Change ' + esc(x.name) : 'Add a person') + '</h2>' +
    '<label for="stName">Name</label><input type="text" id="stName" maxlength="40" value="' + esc(x.name) + '" autocomplete="off">' +
    '<label for="stRole">Role</label><select id="stRole">' + ['waiter', 'till', 'manager'].map(function (r) { return '<option value="' + r + '"' + (x.role === r ? ' selected' : '') + '>' + ROLE_WORD[r] + '</option>'; }).join('') + '</select>' +
    '<label for="stPin">' + (x.id ? 'New PIN (leave empty to keep the old one)' : 'PIN, 4 to 6 digits') + '</label><input type="password" id="stPin" inputmode="numeric" pattern="[0-9]*" maxlength="6" autocomplete="off">' +
    '<label class="check"><input type="checkbox" id="stOn"' + (x.active ? ' checked' : '') + '> Works here now (untick when they leave: their sign-in stops at once)</label>' +
    '<div class="modal-actions"><button type="button" class="btn secondary" data-act="close-modal">Cancel</button>' +
    '<button type="button" class="btn primary" data-act="staff-save" data-id="' + num(x.id) + '">Save</button></div>');
}
function saveStaff(id) {
  var body = { token: token(), name: $('stName').value.trim(), role: $('stRole').value, pin: $('stPin').value.trim(), active: $('stOn').checked };
  if (id) body.id = String(id);
  api('pos_staff_set', body, function (err, res) {
    if (err) { toast('No internet'); return; }
    if (!res.ok) { toast(res.error === 'pin' ? 'The PIN must be 4 to 6 digits' : res.error === 'name_taken' ? 'That name is already on the list' : res.error === 'shape' ? 'Give a name and a role' : 'Not saved'); return; }
    closeModal(); loadRoles(function () { renderStaff(); toast('Saved'); });
  });
}
function toggleRoles() {
  api('pos_roles', { token: token(), on: !rolesOn }, function (err, res) {
    if (err) { toast('No internet'); return; }
    if (!res.ok) { toast(res.error === 'no_staff' ? 'Add a till manager or a manager with a PIN first' : 'Not changed'); return; }
    loadRoles(function () { renderStaff(); if (rolesOn) publishMenu(true); toast(rolesOn ? 'Personal logins are on' : 'Personal logins are off'); });
  });
}
function saveCap() {
  api('pos_roles', { token: token(), disc_cap: num($('capIn').value) }, function (err, res) {
    if (err || !res.ok) { toast('Not saved'); return; }
    policy = res.policy || policy; renderStaff(); toast('The till may give up to ' + num(policy.disc_cap) + '% alone');
  });
}
function publishMenu(quiet) {
  var prices = {}, mods = {};
  MENU.forEach(function (m) { if (m.custom) return; prices[m.c + '|' + m.n] = m.p; if (m.c === (CFG.ADDON_CAT || 'Add-ons')) mods[m.n] = m.p; });
  api('pos_menu_set', { token: token(), prices: prices, mods: mods, version: txt(CFG.VERSION, 40), loyalty: LOYALTY ? { every: LOYALTY.every, item: LOYALTY.item } : null,
    deals: BANK_DEALS.map(function (d) { return { bank: d.bank, pct: d.pct, cards: d.cards }; }) }, function (err, res) {
    if (err || !res.ok) { if (!quiet) toast('The menu was not published'); return; }
    menuPublished = txt(CFG.VERSION, 40); if (!quiet) toast(res.items + ' prices published. The server refuses any other price.');
  });
}
function loadLog() {
  var box = $('apLog'); if (!box) return;
  api('pos_approvals', { token: token() }, function (err, res) {
    if (err || !res.ok) { box.innerHTML = '<p class="hint">Could not read the log.</p>'; return; }
    var AW = { void: 'Void', discount: 'Discount', refund: 'Refund', remake: 'Remake', reduce: 'Items taken off', cashout: 'Cash taken out', expense: 'Expense from the drawer', reclose: 'Day counted again' };
    var hm = function (ms) { var d = new Date(ms); return ('0' + d.getDate()).slice(-2) + '/' + ('0' + (d.getMonth() + 1)).slice(-2) + ' ' + ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2); };
    box.innerHTML = (res.approvals.length ? res.approvals.map(function (a) {
      return '<div class="row"><div class="row-main"><h3>' + esc(AW[a.action] || a.action) + (a.self ? ' <span class="badge Unpaid">manager, own PIN</span>' : '') + '</h3><p>' + esc(hm(a.at)) + ', approved by ' + esc(a.by_name) +
        (a.asked_by && a.asked_by !== a.by_name ? ', asked by ' + esc(a.asked_by) : '') + (a.why ? ', ' + esc(a.why) : '') + '</p></div><div class="row-side"><span class="row-amt">' + n0(a.amount) + '</span></div></div>';
    }).join('') : '<p class="hint">No approvals yet.</p>') +
      (res.refused.length ? '<p class="deal-tier"><b>Refused by the server</b></p>' + res.refused.slice(0, 40).map(function (x) {
        return '<div class="row"><div class="row-main"><h3>' + esc(x.name || 'Nobody signed in') + (x.role ? ', ' + esc(ROLE_WORD[x.role] || x.role) : '') + '</h3><p>' + esc(hm(x.at)) + ', ' + esc(x.device) + ': ' + esc(x.why) + '</p></div></div>';
      }).join('') : '');
  });
}
/* ---- the pass board on the owner's tablet: the kitchen works from paper, so the ages are watched here ---- */
function renderPass() {
  var box = $('oPassList'); if (!box) return;
  var open = orders.filter(function (o) { return isToday(o) && !o.servedAt && !o.adj; }).sort(function (a, b) { return a.id - b.id; }), late = 0;
  box.innerHTML = open.map(function (o) {
    var mn = elapsedMin(o), cls = mn >= LATE_MIN ? ' late' : mn >= 8 ? ' slow' : ''; if (mn >= LATE_MIN) late++;
    return '<div class="kds-card' + cls + '"><div class="kds-head"><div class="kds-top"><span class="num kds-no">#' + pad(o.no) + '</span><span class="kds-age">' + Math.floor(mn) + ' min</span></div>' +
      '<div class="kds-meta">' + (o.remake ? '<b class="badge Unpaid">REMAKE</b> · ' : '') + (o.svc ? '<b>' + esc(o.svc) + (o.table ? ', table ' + num(o.table) : '') + '</b> · ' : '') + esc(o.time) +
      (o.customer && o.customer !== 'Walk-in' ? ' · ' + esc(o.customer) : '') + '</div>' +
      '<div class="kds-meta">' + (o.waiter ? faceHtml(o.waiter) + esc(o.waiter) : 'no waiter') + ' · ' + badge(o.payment) + '</div></div>' +
      '<div class="kds-body"><ul class="kds-items">' + o.items.map(function (it) {
        return '<li><span class="kds-q">' + it.q + '×</span><span class="kds-n">' + esc(label(it)) + modsText(it) +
          (it.note ? '<span class="kds-note">' + esc(it.note) + '</span>' : '') + '</span></li>';
      }).join('') + '</ul></div></div>';
  }).join('') || '<div class="empty"><span class="scribble">all clear</span>Every order of today has gone out.</div>';
  if ($('oPassNote')) $('oPassNote').textContent = open.length ? open.length + ' open' + (late ? ', ' + late + ' past ' + LATE_MIN + ' minutes' : '') : '';
  if ($('oTabLate')) { $('oTabLate').textContent = late; $('oTabLate').classList.toggle('hidden', !late); }
}
function billPlease(id) {
  var o = findOrder(id); if (!o || o.payment !== 'Unpaid') return;
  o.bill = nowMs(); stamp(o); commit('orders', o.id); refreshAll(); toast('The till has been asked for the bill of #' + pad(o.no));
}
var WAITER_NO = ['credit-pick', 'credit-new', 'credit-settle', 'credit-settle-go', 'credit-add', 'credit-del', 'ask-void', 'confirm-void', 'ask-paid', 'paid-by', 'pay-method', 'paid-deal', 'paid-disc', 'paid-disc-apply', 'discount', 'apply-disc', 'charge', 'reprint', 'reprint-by', 'reslip', 'rekitchen', 'custom', 'move-add', 'move-del',
  'close-day', 'set-opening', 'loyal-add', 'count-ask', 'waste-ask', 'outs-ask', 'pay-now', 'vdel-ask'];
function blockedForMe(act, v) {
  if (notAllowed(act, v)) return true;
  if ((!rolesOn && !(me && me.dev)) || role !== 'barista') return false;
  if (!me) { if (['me-pick', 'me-go', 'me-back', 'logout', 'sync', 'close-modal'].indexOf(act) >= 0) return false; askWhoAmI(true); return true; }
  /* a waiter taps their own name to hand the tablet on */
  if (me.dev && act === 'who') { if (confirm('Lock this tablet for the next waiter?')) logout(); return true; }
  if (me.dev && ['station-on', 'remake-ask', 'remake-send', 'served'].indexOf(act) >= 0) { toast('That is done at the till'); return true; }
  if (me.role === 'waiter' && WAITER_NO.indexOf(act) >= 0) { toast('That is done at the till'); return true; }
  return false;
}

var SERVICE = Array.isArray(CFG.SERVICE) && CFG.SERVICE.length ? CFG.SERVICE : null;   /* e.g. ['Dine in', 'Takeaway'] */
function svcDefault() {
  if (!SERVICE) return '';
  var h = new Date(nowMs()).getHours(), from = CFG.SERVICE_EVENING_FROM == null ? 19 : CFG.SERVICE_EVENING_FROM;
  return (h >= from || h < DAY_CUTOFF_HOUR) && SERVICE.length > 1 ? SERVICE[0] : SERVICE[SERVICE.length - 1];   /* seating opens in the evening: dine in after that, takeaway before */
}
function setService(v) {
  if (!SERVICE) return;
  ui.svc = SERVICE.indexOf(v) >= 0 ? v : svcDefault();
  if ($('svcSeg')) setSeg('svcSeg', ui.svc);
  showTableField();
}
function showTableField() {
  var on = !!(CFG.TABLE_NO && ui.svc === 'Dine in');
  if ($('tableField')) $('tableField').classList.toggle('hidden', !on);
  else if ($('tableNo')) $('tableNo').classList.toggle('hidden', !on);
  syncOrderTableLbl();
}
/* ---- A table is taken while its dine-in order is unpaid (22 Dec 2026): no other dine-in order goes on it until that
   one is paid or voided. More food for the same table is added to its order. ---- */
function tableTakenBy(n) {
  if (!CFG.TABLE_LOCK || !n) return null;
  return unpaidAll().filter(function (o) { return num(o.table) === n && (!o.svc || o.svc === 'Dine in'); }).sort(function (a, b) { return b.id - a.id; })[0] || null;
}
function askTableTaken(o) {
  var mine = !isRole('waiter') || o.via === 'waiter' && o.waiter === me.name;
  var plain = ui.deal || freeInCart();   /* a card deal or a free item belongs to its own order, so those are not carried over */
  openModal('<h2 id="modalTitle">Table ' + num(o.table) + ' is taken</h2>' +
    '<p>Order <b>#' + pad(o.no) + '</b> is still unpaid on it: ' + esc(o.customer) + ', ' + money(o.total) + (o.waiter ? ', waiter ' + esc(o.waiter) : '') + ', rung ' + esc(dayText(o)) + ' at ' + esc(shortTime(o)) + '.</p>' +
    '<p class="hint">Once it is paid the table is free for a new order.' + (mine ? '' : ' To add to that order, ask ' + esc(o.waiter || 'the till') + (o.waiter ? ' or the till' : '') + '.') + '</p>' +
    '<div class="modal-actions"><button type="button" class="btn secondary" data-act="close-modal">Another table</button>' +
    (mine ? '<button type="button" class="btn primary" data-act="' + (plain ? 'chg-ask' : 'table-add') + '" data-id="' + o.id + '">' + (plain ? 'Open' : 'Add these items to') + ' #' + pad(o.no) + '</button>' : '') + '</div>');
}
/* same guests, more food: what is in the cart goes on the order they already have, through Change */
function addCartToOrder(id) {
  var o = findOrder(id); closeModal();
  if (!o || o.payment !== 'Unpaid') { toast('That order is paid now. The table is free.'); syncOrderTableLbl(); return; }
  closeSheet(); askChange(id); if (!chg) return;
  cart.forEach(function (c) { chg.items.push(copy(c)); });
  chg.fromCart = true;
  chgMerge(); renderChange();
}
function syncOrderTableLbl() {
  var el = $('orderTableLbl'); if (!el) return;
  var n = ($('tableNo') && CFG.TABLE_NO && ui.svc === 'Dine in') ? num($('tableNo').value) : 0, held = tableTakenBy(n);
  if ($('tableTaken')) { $('tableTaken').textContent = held ? 'Table ' + n + ' is taken: order #' + pad(held.no) + ' is not paid yet.' : ''; $('tableTaken').classList.toggle('hidden', !held); }
  if ($('tableField')) $('tableField').classList.toggle('taken', !!held);
  el.textContent = n ? 'Table ' + n : '';
  el.classList.toggle('hidden', !n);
}
function renderServiceSeg() {
  var el = $('svcSeg'); if (!el || !SERVICE) return;
  el.innerHTML = SERVICE.map(function (v) { return '<button type="button" data-v="' + esc(v) + '">' + esc(v) + '</button>'; }).join('');
  el.classList.remove('hidden'); setService(svcDefault());
}
/* ---- Cash received and change (4 Dec 2026). On a cash sale the till can type what the customer handed over, or tap a
   round note, and the till shows the change to give back. It is kept on the order (o.cash = {got, back}) and printed on
   the receipt. Left empty, the sale rings exactly as before. The same box is on Orders, Mark paid, when paid in cash. ---- */
function cashDue(total) { return Math.round(num(total)); }   /* cash changes hands in whole rupees, the bill as shown */
function cashDigits(v) { return Math.max(0, Math.floor(num(String(v == null ? '' : v).replace(/[^\d]/g, '')))); }
function cashNotes(due) {
  var out = [];
  due = cashDue(due);
  [500, 1000, 5000, 10000].forEach(function (step) { var v = Math.ceil(Math.max(1, due) / step) * step; if (v > due && out.indexOf(v) < 0) out.push(v); });
  return out.slice(0, 3);
}
function cashChipsHtml(due, got, act) {
  return cashNotes(due).map(function (v) {
    return '<button type="button" data-act="' + act + '" data-v="' + v + '"' + (got === v ? ' class="on"' : '') + '>' + n0(v) + '</button>';
  }).join('');
}
function paintCashBack(id, got, due) {
  var el = $(id); if (!el) return;
  el.classList.toggle('hidden', !got);
  if (!got) { el.innerHTML = ''; return; }
  var back = got - cashDue(due), short = back < 0;
  el.classList.toggle('short', short);
  el.innerHTML = '<span class="cash-back-l">' + (short ? 'Short by' : 'Change to give back') + '</span>' +
    '<b class="cash-back-amt num">' + n0(Math.abs(back)) + ' PKR</b>';
}
function cashGot() { return $('cashGot') ? cashDigits($('cashGot').value) : 0; }
function renderCashIn(due) {
  var box = $('cashIn'); if (!box) return;
  var show = !!cart.length && ui.payment === 'Cash' && !channelAccount() && !isRole('waiter');
  box.classList.toggle('hidden', !show);
  if (!show) return;
  var got = cashGot();
  $('cashQuick').innerHTML = cashChipsHtml(due, got, 'cash-note');
  paintCashBack('cashBack', got, due);
}
function cashTyped() {
  var box = $('cashGot'); if (!box) return;
  var clean = box.value.replace(/[^\d]/g, '');
  if (clean !== box.value) box.value = clean;
  renderCashIn(cartTotals().total);
}
function resetOrderForm() {
  cart = []; ui.channel = 'Counter'; ui.payment = 'Cash'; ui.payNow = false; ui.deal = null;
  if ($('cashGot')) $('cashGot').value = '';
  setSeg('chanSeg', 'Counter'); setSeg('paySeg', 'Cash');
  setService(svcDefault());
  if ($('tableNo')) $('tableNo').value = '';
  syncOrderTableLbl();
  if (isRole('waiter')) ui.waiter = me.name;
  $('custName').value = '';
  if ($('custPhone')) { $('custPhone').value = ''; $('custHint').classList.add('hidden'); }
  if ($('orderNote')) $('orderNote').value = '';
  setDiscount(0);
}
function confirmOrder(payment, acctWho, preId, okId, noGot) {
  if (!cart.length) { toast('Order is empty'); return; }
  if (orderNoBusy) return;
  if (isRole('waiter') && payment !== 'Unpaid') { toast('Send it to the kitchen. The till takes the payment.'); return; }
  var tableV = $('tableNo') && CFG.TABLE_NO && ui.svc === 'Dine in' ? num($('tableNo').value) : 0;
  if (CFG.TABLE_NO && ui.svc === 'Dine in' && ui.channel !== 'Foodpanda' && !tableV) { toast('Which table?'); if ($('tableNo')) $('tableNo').focus(); return; }
  var taken = tableV && ui.channel !== 'Foodpanda' ? tableTakenBy(tableV) : null;
  if (taken) { askTableTaken(taken); return; }
  if (ui.deal && payment !== 'Card' && payment !== 'Unpaid') { toast(ui.deal.bank + ' card deal: this order must be paid by card'); return; }
  /* Pay at the end: price with the Cash/Card/Transfer chip they already picked, not zero tax. */
  var priceAs = payment === 'Unpaid' ? (ui.payment || 'Cash') : payment;
  var t = cartTotals(priceAs), cogs = 0, chan = ui.channel;
  var got = payment === 'Cash' ? cashGot() : 0;
  if (got && got < cashDue(t.total)) { toast('Cash received ' + n0(got) + ' is less than the bill ' + n0(t.total)); if ($('cashGot')) $('cashGot').focus(); return; }
  if (needsOk('discount') && !ui.deal && t.pct > num(policy.disc_cap) && !okId) {
    var nid = newId();
    approve('discount', nid, t.disc, t.pct + '% off, ' + money(t.disc) + ' on ' + money(t.sub), function (k) { confirmOrder(payment, acctWho, nid, k); });
    return;
  }
  /* the number comes from the server, once, so two tablets and the till never print the same one;
     with no answer the till numbers it alone as before, and a waiter's tablet waits for the internet */
  if (noGot == null && BACKEND && token()) {
    var cartNow = cart;
    orderNoBusy = true;
    takeOrderNo(function (no) {
      orderNoBusy = false;
      if (cart !== cartNow || !cart.length) return;
      if (!no && isRole('waiter')) { toast('No internet: the order has not gone to the kitchen. Try again.'); return; }
      confirmOrder(payment, acctWho, preId, okId, no);
    });
    return;
  }
  cart.forEach(function (c) { cogs += (c.k + (chan === 'Foodpanda' ? DELIVERY_PKG : 0)) * c.q; });
  if (noGot) seq = Math.max(seq, noGot); else seq++;
  var o = {
    no: noGot || seq, id: preId || newId(), date: localeDay(), iso: isoNow(), time: timeNow(),
    items: copy(cart), sub: t.sub, discount: t.disc, discountPct: t.pct, total: t.total, cogs: cogs,
    channel: chan, payment: payment, customer: (acctWho && acctWho.name) || $('custName').value.trim() || 'Walk-in', u: nowMs()
  };
  if (payment === 'Unpaid') o.payBy = priceAs;
  applyOrderTax(o);
  if (got && got >= cashDue(o.total)) o.cash = { got: got, back: got - cashDue(o.total) };
  if (acctWho && acctWho.acct) o.acct = acctWho.acct;
  if (payment === 'Credit') {
    if (!acctWho || !acctWho.credit) { toast('Whose credit is it?'); seq--; return; }
    o.credit = copy(acctWho.credit); o.paidAt = o.time; o.paidDate = o.date; o.paidIso = o.iso;
  }
  if (ui.deal) o.deal = copy(ui.deal);
  var onote = $('orderNote') ? txt($('orderNote').value, 160).trim() : '';
  if (onote) o.note = onote;
  if (ui.waiter) o.waiter = ui.waiter;
  if (SERVICE) o.svc = chan === 'Foodpanda' ? 'Delivery' : (ui.svc || svcDefault());
  if (tableV) o.table = tableV;
  if (okId) o.ok = okId;
  if (who) o.by = who;
  if (!CFG.TABLE_NO && /^\d{1,3}$/.test(o.customer)) o.table = Number(o.customer); /* pay-at-the-end venues ring by table number */
  var ph = $('custPhone') ? phoneDigits($('custPhone').value) : '';
  if (ph.length >= 7) o.phone = ph;
  var fr = freeInCart();
  if (fr) { if (!o.phone || !loyalState(customerByPhone(o.phone)) || !loyalState(customerByPhone(o.phone)).earned) { toast('The free ' + fr.n + ' needs the customer\'s phone number on its 10th visit'); seq--; return; } o.reward = fr.n; }
  if (o.phone) { var cst = loyalState(customerByPhone(o.phone) || { visits: 0 }); o.visit = cst.visit; }
  if (isRole('waiter')) { o.via = 'waiter'; o.waiter = me.name; o.by = me.name; }
  orders.push(o);
  commit('orders', o.id);
  if (isRole('waiter')) {
    /* the tablet prints nothing: the kitchen gets its own slip, and the till rings and prints the customer's slip when asked */
    resetOrderForm(); closeSheet(); refreshAll();
    showDone(o.no, 'Sent to the kitchen' + (o.table ? ' · table ' + o.table : ''));
    return;
  }
  rememberCustomer(o);
  if (payment === 'Unpaid') printSlip(o, true); else printReceipt(o, true);
  resetOrderForm(); closeSheet(); refreshAll();
  if (o.cash) showDone(o.no, 'Paid by cash · give back ' + n0(o.cash.back) + ' PKR', 2600);
  else showDone(o.no, payment === 'Unpaid' ? 'On account: ' + o.customer : payment === 'Credit' ? 'On credit: ' + o.credit.name : 'Paid by ' + payment.toLowerCase());
}
/* ====== ACCOUNTS: who owes what ====== */
function liveAccounts() {
  /* in the order they were set up, which is the order the day-end report has always used */
  return more.accounts.filter(function (a) { return !a.deleted; }).sort(function (a, b) { return a.id - b.id; });
}
function accountById(id) {
  for (var i = 0; i < more.accounts.length; i++) if (more.accounts[i].id === id && !more.accounts[i].deleted) return more.accounts[i];
  return null;
}
function accountNamed(n) {
  n = String(n || '').trim().toLowerCase();
  return liveAccounts().filter(function (a) { return String(a.name).toLowerCase() === n; })[0] || null;
}
/* The usual accounts, from config.js. Fixed ids, so two devices starting at once do not make doubles. */
function seedAccounts() {
  if (more.accounts.length) return;
  (CFG.ACCOUNTS || []).forEach(function (n, i) {
    more.accounts.push({ id: i + 1, name: txt(n, 40), u: 1 });
    if (BACKEND) outbox['accounts:' + (i + 1)] = tagNow();
  });
  save();
}
function accountOf(o) { return (o.acct && accountById(o.acct)) || accountNamed(o.customer); }
/* Foodpanda and FatMan orders are settled later, so they go on that account unless the customer pays now. */
function channelDef(v) { for (var i = 0; i < CHANNELS.length; i++) if (CHANNELS[i].v === v) return CHANNELS[i]; return null; }
function channelLabel(v) { var c = channelDef(v); return c ? (c.l || c.v) : (v === 'FatMan' ? 'FatMan counter' : v); }
function renderChannels() {
  var el = $('chanSeg'); if (!el) return;
  el.innerHTML = CHANNELS.map(function (c, i) {
    return '<button type="button" data-v="' + esc(c.v) + '"' + (i === 0 ? ' class="on" aria-pressed="true"' : ' aria-pressed="false"') + '>' + esc(c.l || c.v) + '</button>';
  }).join('');
}
function channelAccount() {
  if (ui.payNow || ui.channel === 'Counter') return null;
  var c = channelDef(ui.channel);
  return accountNamed(c && c.acct ? c.acct : (ui.channel === 'FatMan' ? 'Fatman' : ui.channel));
}
/* Every unpaid order, grouped by who owes it. */
function owed() {
  var groups = {}, list = [];
  unpaidAll().forEach(function (o) {
    var a = accountOf(o), key = a ? 'a' + a.id : 'n' + String(o.customer).toLowerCase();
    if (!groups[key]) { groups[key] = { key: key, acct: a, name: a ? a.name : o.customer, total: 0, orders: [] }; list.push(groups[key]); }
    groups[key].total += o.total; groups[key].orders.push(o);
  });
  list.forEach(function (g) { g.orders.sort(function (x, y) { return x.id - y.id; }); });
  list.sort(function (x, y) { return y.total - x.total; });
  return list;
}
function owedGroup(key) { return owed().filter(function (g) { return g.key === key; })[0] || null; }
function askAccount() {
  if (!cart.length) { toast('Order is empty'); return; }
  openModal('<h2 id="modalTitle">Put this order on an account</h2>' +
    '<p>' + money(cartTotals('Unpaid').total) + '. An order slip prints, and the amount is added to what they owe.</p>' +
    '<div class="chips" role="group" aria-labelledby="modalTitle">' + liveAccounts().map(function (a) {
      return '<button type="button" data-act="acct-pick" data-id="' + num(a.id) + '">' + esc(a.name) + '</button>';
    }).join('') + '</div>' +
    '<label for="acctOther">Someone else</label>' +
    '<div class="split"><input type="text" id="acctOther" maxlength="40" placeholder="Their name" value="' + esc($('custName').value.trim()) + '">' +
    '<button type="button" class="btn primary" data-act="acct-other">Use this name</button></div>' +
    '<button type="button" class="btn quiet" data-act="close-modal">Cancel</button>');
}
function askReceive(key) {
  var g = owedGroup(key); if (!g) return;
  openModal('<h2 id="modalTitle">Payment from ' + esc(g.name) + '</h2><p>Untick any order that is not being paid now.</p>' +
    '<div class="pick" id="rcvList">' + g.orders.map(function (o) {
      return '<label><input type="checkbox" checked data-id="' + o.id + '" data-amt="' + o.total + '"><span>#' + pad(o.no) + ', ' + esc(dayText(o)) + '</span><b class="num">' + n0(o.total) + '</b></label>';
    }).join('') + '</div>' +
    '<div class="close-line sum"><span>Being paid now' + (TAX.enabled ? ' (before tax)' : '') + '</span><b id="rcvTotal">' + n0(g.total) + '</b></div>' +
    '<div class="pay-pick">' + ['Cash', 'Card', 'Transfer'].map(function (m) {
      return '<button type="button" class="btn secondary" data-act="acct-settle" data-v="' + m + '">' + m + '</button>';
    }).join('') + '</div>' +
    '<button type="button" class="btn quiet" data-act="close-modal">Not now</button>');
  if (TAX.enabled) updateReceiveTotals();
}
function updateReceiveTotals() {
  var sums = { Cash: 0, Card: 0, Transfer: 0 }, base = 0;
  [].forEach.call($('rcvList').querySelectorAll('input:checked'), function (box) {
    base += num(box.getAttribute('data-amt'));
    if (!TAX.enabled) return;
    var o = findOrder(+box.getAttribute('data-id')); if (!o || o.payment !== 'Unpaid') return;
    Object.keys(sums).forEach(function (m) { if (!o.deal || m === 'Card') sums[m] += TAX.compute(o.items, o.discount, m).total; });
  });
  $('rcvTotal').textContent = n0(base);
  if (TAX.enabled) [].forEach.call($('modalCard').querySelectorAll('[data-act="acct-settle"]'), function (b) {
    var m = b.getAttribute('data-v'); b.textContent = m + ' · ' + money(sums[m]);
  });
}
function settle(method) {
  var n = 0, sum = 0, held = 0;
  [].forEach.call($('rcvList').querySelectorAll('input:checked'), function (box) {
    var o = findOrder(+box.getAttribute('data-id'));
    if (!o || o.payment !== 'Unpaid') return;
    if (o.deal && method !== 'Card') { held++; return; }   /* a card deal is only ever closed as Card */
    o.payment = method; applyOrderTax(o); o.paidAt = timeNow(); o.paidDate = localeDay(); o.paidIso = isoNow(); stamp(o);
    if (BACKEND) outbox['orders:' + o.id] = tagNow();
    n++; sum += o.total;
  });
  closeModal();
  if (held) toast(held + (held === 1 ? ' order has' : ' orders have') + ' a bank card deal and can only be paid by card');
  if (!n) { if (!held) toast('Nothing was ticked'); return; }
  commit(); refreshAll();
  toast(n + (n === 1 ? ' order' : ' orders') + ' paid by ' + method.toLowerCase() + ', ' + money(sum));
}
function statementText(g) {
  var L = [BRAND.statement, 'Statement for ' + g.name + ', ' + niceDay(bizDate()), ''];
  g.orders.forEach(function (o) { L.push(dayText(o) + '  #' + pad(o.no) + '  ' + itemsText(o) + '  ' + n0(o.total)); });
  L.push('', 'Total owed: ' + money(g.total));
  return L.join('\n');
}
function copyText(t, okMsg) {
  function byHand() {
    openModal('<h2 id="modalTitle">Copy this</h2><p>Press and hold the text, choose Select all, then Copy.</p>' +
      '<textarea class="copybox" readonly>' + esc(t) + '</textarea><button type="button" class="btn secondary" data-act="close-modal">Done</button>');
  }
  if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(t).then(function () { toast(okMsg); }, byHand);
  else byHand();
}
function addAccount(name) {
  name = String(name || '').trim();
  if (!name) { toast('Type a name for the account'); return false; }
  if (accountNamed(name)) { toast('There is already an account called ' + name); return false; }
  var a = { id: newId(), name: txt(name, 40), u: nowMs() };
  more.accounts.push(a); commit('accounts', a.id);
  return true;
}
function renderAccounts() {
  var list = owed(), total = 0, h = '', has = {};
  list.forEach(function (g) {
    total += g.total; if (g.acct) has[g.acct.id] = 1;
    h += '<div class="row"><div class="row-main"><h3>' + esc(g.name) + (g.acct ? '' : ' <span class="badge Unpaid">no account</span>') + '</h3>' +
      '<p>' + g.orders.length + (g.orders.length === 1 ? ' unpaid order' : ' unpaid orders') + ', oldest from ' + esc(dayText(g.orders[0])) + '</p></div>' +
      '<div class="row-side"><span class="row-amt">' + n0(g.total) + '</span>' +
      '<button type="button" class="btn sm secondary" data-act="acct-statement" data-key="' + esc(g.key) + '">Copy statement</button>' +
      '<button type="button" class="btn sm primary" data-act="acct-receive" data-key="' + esc(g.key) + '">Receive payment</button></div></div>';
  });
  liveAccounts().forEach(function (a) {
    if (has[a.id]) return;
    h += '<div class="row"><div class="row-main"><h3>' + esc(a.name) + '</h3><p>Owes nothing</p></div>' +
      '<div class="row-side"><button type="button" class="btn sm danger" data-act="acct-remove" data-id="' + num(a.id) + '">Remove</button></div></div>';
  });
  setNum('acctTotal', total);
  $('acctNote').textContent = list.length ? 'Across ' + list.length + (list.length === 1 ? ' name.' : ' names.') + ' Tap Receive payment when one of them settles.' : 'Nobody owes anything.';
  $('acctList').innerHTML = h || none('No accounts yet. Add one below.');
  $('oTabOwed').textContent = list.length; $('oTabOwed').classList.toggle('hidden', !list.length);
}

/* ====== CREDIT (14 Dec 2026): staff eat now and settle at month end ======
   A Credit order is rung like any other and goes to the kitchen, but one of the staff owes its money:
   o.credit = {id, name}. It counts in sales at the menu price (no tax) and never in the drawer.
   At month end the owner settles it: cash handed over (recorded as cash put in that day, so the drawer
   stays right) or cut from salary (no cash moves). A settled order keeps o.credit.paid = {by, iso, at, who}.
   Who can eat on credit: every waiter, plus anyone the owner adds here (people with role 'staff'). */
var creditCb = null, creditMonth = '', creditShow = {}, creditHist = { month: '', orders: [], state: '' };
function creditOpen(o) { return !!(o && o.payment === 'Credit' && o.credit && !o.credit.paid); }
function creditPeople() {
  return livePeople('waiter').concat(livePeople('staff')).sort(function (a, b) { return a.name.localeCompare(b.name); });
}
/* The counter types the name. Someone who has been on credit before comes up below as they type
   ("Wa" shows Wahab); a name nobody has used yet opens a new credit and is offered from then on. */
function creditKey(s) { return String(s || '').trim().replace(/\s+/g, ' ').toLowerCase(); }
function creditOpenBy() {
  var by = {};
  orders.forEach(function (o) { if (creditOpen(o)) { var k = o.credit.id || creditKey(o.credit.name); by[k] = (by[k] || 0) + o.total; } });
  return by;
}
function creditMatches(q) {
  var k = creditKey(q), used = {};
  orders.forEach(function (o) { if (o.payment === 'Credit' && o.credit) { var n = creditKey(o.credit.name); used[n] = (used[n] || 0) + 1; } });
  return creditPeople().filter(function (p) { return !k || creditKey(p.name).indexOf(k) >= 0; }).sort(function (a, b) {
    var ka = creditKey(a.name), kb = creditKey(b.name);
    var sa = k && ka.indexOf(k) === 0 ? 0 : 1, sb = k && kb.indexOf(k) === 0 ? 0 : 1;   /* "Wa" puts Wahab before Rizwan */
    return sa - sb || (used[kb] || 0) - (used[ka] || 0) || a.name.localeCompare(b.name);
  }).slice(0, 8);
}
function askCredit(cb) {
  if (isRole('waiter')) { toast('Credit is put on at the till'); return; }
  creditCb = cb;
  openModal('<h2 id="modalTitle">Whose credit?</h2>' +
    '<p>Type the name. Anyone already on credit comes up below as you type.</p>' +
    '<input type="text" id="creditWho" class="credit-who" maxlength="40" placeholder="Name, for example Wahab" autocomplete="off" autocapitalize="words" aria-controls="creditSug">' +
    '<div class="credit-sug" id="creditSug" role="listbox" aria-label="Names on credit"></div>' +
    '<button type="button" class="btn primary" data-act="credit-new" id="creditNew" disabled>Type a name</button>' +
    '<button type="button" class="btn quiet" data-act="close-modal">Cancel</button>');
  var inp = $('creditWho');
  inp.addEventListener('input', renderCreditSug);
  inp.addEventListener('keydown', function (e) {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    var first = $('creditSug').querySelector('button');
    if (first && creditKey(inp.value)) first.click(); else takeTypedCredit();
  });
  renderCreditSug();
  setTimeout(function () { if ($('creditWho')) $('creditWho').focus(); }, 60);
}
function renderCreditSug() {
  if (!$('creditWho')) return;
  var q = $('creditWho').value, k = creditKey(q), list = creditMatches(q), open = creditOpenBy();
  var exact = list.filter(function (p) { return creditKey(p.name) === k; })[0];
  $('creditSug').innerHTML = list.map(function (p) {
    var n = p.name, at = k ? creditKey(n).indexOf(k) : -1, owes = open[p.id] || open[creditKey(n)] || 0;
    var shown = at >= 0 ? esc(n.slice(0, at)) + '<b>' + esc(n.slice(at, at + k.length)) + '</b>' + esc(n.slice(at + k.length)) : esc(n);
    return '<button type="button" role="option" data-act="credit-pick" data-id="' + num(p.id) + '"><span>' + shown + '</span>' +
      '<small>' + (p.role === 'waiter' ? 'Waiter' : 'Staff') + (owes ? ' · ' + n0(owes) + ' on credit' : '') + '</small></button>';
  }).join('') || (k ? '' : '<p class="hint">Nobody is on credit yet. Type a name to open one.</p>');
  var btn = $('creditNew'), quiet = !!k && !exact && list.length > 0;   /* a near name is listed: opening a new credit is the second choice */
  btn.disabled = !k;
  btn.className = 'btn ' + (quiet ? 'secondary' : 'primary');
  btn.textContent = !k ? 'Type a name' : exact ? 'Put on ' + exact.name + '\'s credit' : (quiet ? '+ Someone new: ' : 'New credit: ') + q.trim().replace(/\s+/g, ' ');
}
/* Use what was typed: the person of that name, or a new one (a removed one of that name comes back, with their history). */
function takeTypedCredit() {
  if (!$('creditWho')) return;
  var name = txt($('creditWho').value, 40).trim().replace(/\s+/g, ' '), k = creditKey(name);
  if (!k) { toast('Type a name'); return; }
  var p = creditPeople().filter(function (x) { return creditKey(x.name) === k; })[0];
  if (!p) {
    p = more.people.filter(function (x) { return x.deleted && x.role === 'staff' && creditKey(x.name) === k; })[0] || null;
    if (p) delete p.deleted;
    else { p = { id: newId(), name: name, role: 'staff', u: 0 }; more.people.push(p); }
    stamp(p); commit('people', p.id);
  }
  pickCredit(p.id);
}
function pickCredit(id) {
  var p = personById(id), cb = creditCb;
  creditCb = null; closeModal();
  if (p && cb) cb({ id: p.id, name: p.name });
}
/* Pay at the end, then it turns out to be a staff meal: put the open order on their credit. */
function markCredit(id, p) {
  var o = findOrder(id);
  if (!o) { toast('Order not found'); return; }
  if (o.payment !== 'Unpaid') { toast('Order #' + pad(o.no) + ' is already paid'); return; }
  if (o.deal) { toast(o.deal.bank + ' card deal: order #' + pad(o.no) + ' can only be paid by card'); return; }
  o.payment = 'Credit'; o.credit = { id: p.id, name: p.name }; delete o.payBy; delete o.cash;
  applyOrderTax(o); o.paidAt = timeNow(); o.paidDate = localeDay(); o.paidIso = isoNow();
  stamp(o); commit('orders', o.id); refreshAll(); printReceipt(o);
  toast('Order #' + pad(o.no) + ' put on ' + p.name + '\'s credit, ' + money(o.total));
}
function shiftMonth(m, d) { var p = m.split('-'), x = new Date(+p[0], +p[1] - 1 + d, 1); return x.getFullYear() + '-' + ('0' + (x.getMonth() + 1)).slice(-2); }
function creditMonthNow() { return creditMonth || curMonth(); }
/* This month is on the device. An earlier month comes from the server, with this device's newer copies on top. */
function loadCreditMonth(m) {
  creditMonth = m; creditShow = {};
  if (m === curMonth()) { creditHist = { month: '', orders: [], state: '' }; renderCredit(); return; }
  creditHist = { month: m, orders: [], state: 'loading' }; renderCredit();
  if (!BACKEND || !token()) { creditHist.state = 'local'; renderCredit(); return; }
  /* only the Credit orders of that month; the counter shows the pass its Credit PIN gave it */
  api('pos_credit_month', { token: token(), month: m, pass: role === 'owner' ? '' : creditPass }, function (err, res) {
    if (creditHist.month !== m) return;
    if (res && res.error === 'credit_locked') { lockCredit(true); toast('Staff credit locked again. Enter the Credit PIN.'); return; }
    if (err || !res || !res.ok) creditHist.state = 'error';
    else {
      var gone = {}; (res.voided || []).forEach(function (v) { if (v && v.id != null) gone[Number(v.id)] = 1; });
      creditHist.orders = cleanList(copy(res.orders || []), cleanOrder).filter(function (o) { return !gone[o.id]; });
      creditHist.state = res.truncated ? 'truncated' : 'ok';
    }
    if ((role === 'owner' && ui.otab === 'credit') || (role === 'barista' && ui.tab === 'credit' && creditUnlocked())) renderCredit();
  });
}
/* ---- the counter's Credit tab (14 Dec 2026) ----
   Locked until the Credit PIN (or the Owner PIN) is entered; the server checks it and gives this device a
   pass. It locks again on leaving the tab, on Lock, and after 10 minutes. The counter sees every month and
   may settle in cash (that is cash put in the drawer); names, the PIN and cutting from salary stay with the owner. */
var creditPass = '', creditPassUntil = 0, creditLockTimer = null, pinVersions = null;
var CREDIT_OPEN_MS = 10 * 60000;
function creditUnlocked() { return role === 'owner' || (role === 'barista' && !!creditPass && Date.now() < creditPassUntil); }
function placeCreditView(counter) {
  var v = $('creditView'), box = counter ? $('crHere') : $('oCredit');
  if (v && box && v.parentNode !== box) box.appendChild(v);
  if (v) v.classList.toggle('counter', !!counter);
}
function renderCounterCredit() {
  if (role !== 'barista' || !$('crLock')) return;
  var open = creditUnlocked();
  if (!open && creditPass) { lockCredit(true); return; }   /* the 10 minutes ran out: lockCredit draws the lock */
  $('crLock').classList.toggle('hidden', open);
  $('crHere').classList.toggle('hidden', !open);
  if (open) { placeCreditView(true); renderCredit(); return; }
  $('crPin').value = '';
  setTimeout(function () { if (ui.tab === 'credit' && $('crPin') && !creditUnlocked()) $('crPin').focus(); }, 60);
}
function unlockCredit() {
  if (role !== 'barista') return;
  var pinv = $('crPin').value.trim();
  if (!/^\d{4}$/.test(pinv)) { toast('Enter the 4-digit Credit PIN'); return; }
  if (!BACKEND || !token()) { toast('Staff credit opens only when the till is connected to the server'); return; }
  $('crOpen').disabled = true;
  api('pos_credit_unlock', { token: token(), pin: pinv }, function (err, res) {
    $('crOpen').disabled = false; $('crPin').value = '';
    if (err || !res) { toast('No internet: the Credit PIN is checked by the server'); return; }
    if (!res.ok) {
      toast(res.error === 'locked' ? 'Locked for ' + waitText(res.wait) + ' after wrong PINs' : res.error === 'not_set_up' ? 'The owner has not set a Credit PIN yet' : 'That PIN is not right');
      if ($('crPin')) $('crPin').focus();
      return;
    }
    creditPass = String(res.pass || '');
    creditPassUntil = Date.now() + Math.min(CREDIT_OPEN_MS, num(res.mins) * 60000 || CREDIT_OPEN_MS);
    clearTimeout(creditLockTimer);
    creditLockTimer = setTimeout(function () { if (creditPass && !creditUnlocked()) { lockCredit(true); toast('Staff credit locked after 10 minutes'); } }, CREDIT_OPEN_MS + 500);
    creditMonth = ''; creditShow = {}; creditHist = { month: '', orders: [], state: '' };
    if (ui.tab === 'credit') renderCounterCredit();
  });
}
function lockCredit(quiet) {
  var was = !!creditPass;
  creditPass = ''; creditPassUntil = 0; clearTimeout(creditLockTimer); creditLockTimer = null;
  creditShow = {}; creditMonth = ''; creditHist = { month: '', orders: [], state: '' };
  if (creditSettling && role !== 'owner') { creditSettling = null; closeModal(); }
  if (role === 'barista' && ui.tab === 'credit') renderCounterCredit();
  if (was && !quiet) toast('Staff credit locked');
}
/* the owner sets the counter's Credit PIN; the server keeps only its hash */
function saveCreditPin() {
  if (role !== 'owner') return;
  var pinv = $('creditPinNew').value.trim();
  if (!/^\d{4}$/.test(pinv)) { toast('The Credit PIN must be 4 digits'); return; }
  if (!BACKEND || !token()) { toast('No internet: the PIN is kept on the server'); return; }
  api('pos_set_pin', { token: token(), role: 'credit', pin: pinv }, function (err, res) {
    if (err || !res) { toast('No internet: the PIN was not saved'); return; }
    if (!res.ok) { toast('The Credit PIN was not saved'); return; }
    $('creditPinNew').value = ''; pinVersions = res.pv || pinVersions; renderCredit();
    toast('Credit PIN saved. The counter uses it from now on.');
  });
}
function creditOrders(m) {
  var byId = {};
  if (creditHist.month === m) creditHist.orders.forEach(function (o) { byId[o.id] = o; });
  orders.forEach(function (o) { if ((o.iso || '').slice(0, 7) === m) byId[o.id] = o; });
  return Object.keys(byId).map(function (k) { return byId[k]; }).filter(function (o) { return o.payment === 'Credit' && o.credit && !o.adj; });
}
function creditGroups(m) {
  var g = {}, list = [];
  creditOrders(m).forEach(function (o) {
    var key = o.credit.id ? 'p' + o.credit.id : 'n' + o.credit.name.toLowerCase();
    if (!g[key]) { g[key] = { key: key, id: o.credit.id, name: o.credit.name, total: 0, open: 0, cash: 0, salary: 0, orders: [] }; list.push(g[key]); }
    var x = g[key]; x.total += o.total; x.orders.push(o);
    if (!o.credit.paid) x.open += o.total; else if (o.credit.paid.by === 'Cash') x.cash += o.total; else x.salary += o.total;
  });
  list.forEach(function (x) { x.orders.sort(function (a, b) { return a.id - b.id; }); });
  list.sort(function (a, b) { return b.total - a.total; });
  return list;
}
function creditGroup(key) { return creditGroups(creditMonthNow()).filter(function (x) { return x.key === key; })[0] || null; }
function creditDay(o) {
  if (!o.iso) return o.date || '';
  var p = o.iso.split('-');
  return new Date(+p[0], +p[1] - 1, +p[2]).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
}
function creditState(o) {
  if (!o.credit.paid) return '<span class="badge Credit">To settle</span>';
  return '<span class="badge Settled">' + (o.credit.paid.by === 'Cash' ? 'Paid cash' : 'From salary') + '</span>';
}
function creditStateText(o) { return !o.credit.paid ? 'to settle' : o.credit.paid.by === 'Cash' ? 'paid cash ' + o.credit.paid.iso : 'cut from salary ' + o.credit.paid.iso; }
/* The page, top to bottom: the month, one summary (what is still to settle), a card per person that opens
   to show what they ate and the Settle button, and the names list folded away at the bottom. */
function renderCredit() {
  if (!$('creditList')) return;
  if (role === 'owner') placeCreditView(false);
  var m = creditMonthNow(), list = creditGroups(m), tot = 0, open = 0, cash = 0, sal = 0, n = 0, h = '';
  list.forEach(function (x) { tot += x.total; open += x.open; cash += x.cash; sal += x.salary; n += x.orders.length; });
  var openPeople = {}, other = 0, otherMonth = '', otherMonths = {};
  orders.forEach(function (o) {
    if (!creditOpen(o)) return;
    openPeople[o.credit.id || o.credit.name] = 1;
    var om = (o.iso || '').slice(0, 7);
    if (om && om !== m) { other += o.total; otherMonths[om] = 1; if (!otherMonth || om < otherMonth) otherMonth = om; }
  });
  var otherOne = Object.keys(otherMonths).length === 1;
  var mon = monthLabel(m), monShort = mon.split(' ')[0];
  $('creditMonthLbl').textContent = mon;
  $('creditNext').disabled = m >= curMonth();
  var st = creditHist.month === m ? creditHist.state : '', note = '';
  if (st === 'loading') note = 'Loading ' + mon + ' from the server…';
  else if (st === 'error') note = 'Could not load ' + mon + ' from the server. This shows only what this device holds.';
  else if (st === 'local') note = 'This shows only what this device holds.';
  else if (st === 'truncated') note = 'The server sent only part of ' + mon + '.';
  $('creditNote').textContent = note; $('creditNote').classList.toggle('hidden', !note);
  /* the summary */
  var otherLine = other ? '<button type="button" class="cr-other" data-act="credit-goto" data-m="' + esc(otherMonth) + '">' +
    (otherOne ? 'Still to settle from ' + esc(monthLabel(otherMonth)) : 'Still to settle from other months') + ': <b class="num">' + n0(other) + '</b> PKR' +
    '<span class="cr-go">' + (otherOne ? 'Open' : 'Open the oldest') + '</span><i class="cr-arrow" aria-hidden="true"></i></button>' : '';
  if (!list.length) {
    $('creditSum').innerHTML = otherLine;
  } else {
    var who = list.map(function (x) { return x.name; });
    var whoTxt = who.length <= 3 ? who.join(', ') : who.slice(0, 2).join(', ') + ' and ' + (who.length - 2) + ' more';
    var done = !open;
    $('creditSum').innerHTML =
      '<div class="cr-sum-card' + (done ? ' clear' : '') + '">' +
        '<div class="cr-sum-main">' +
          '<span class="cr-k">' + (done ? 'All settled' : 'Still to settle') + '</span>' +
          '<p class="cr-big"><b class="num">' + n0(done ? tot : open) + '</b> PKR</p>' +
          '<p class="cr-sub">' + esc(whoTxt) + ' · ' + n + (n === 1 ? ' order' : ' orders') + ' in ' + esc(monShort) + '</p>' +
        '</div>' +
        '<div class="cr-sum-side">' +
          '<div class="cr-kv"><span>Eaten in ' + esc(monShort) + '</span><b class="num">' + n0(tot) + '</b></div>' +
          '<div class="cr-kv"><span>Paid in cash</span><b class="num">' + n0(cash) + '</b></div>' +
          '<div class="cr-kv"><span>Cut from salary</span><b class="num">' + n0(sal) + '</b></div>' +
          '<div class="cr-kv due"><span>Still to settle</span><b class="num">' + n0(open) + '</b></div>' +
        '</div>' +
      '</div>' + otherLine;
  }
  /* a card per person */
  list.forEach(function (x) {
    var on = !!creditShow[x.key], last = x.orders[x.orders.length - 1];
    var state = !x.open ? '<small class="cr-st ok">Settled</small>'
      : x.open < x.total ? '<small class="cr-st due">' + n0(x.open) + ' to settle</small>'
      : '<small class="cr-st due">To settle</small>';
    h += '<div class="cr-card' + (on ? ' open' : '') + (x.open ? '' : ' settled') + '">' +
      '<button type="button" class="cr-top" data-act="credit-view" data-key="' + esc(x.key) + '" aria-expanded="' + on + '">' +
        '<span class="cr-av" aria-hidden="true">' + esc((x.name.trim()[0] || '?').toUpperCase()) + '</span>' +
        '<span class="cr-who"><b>' + esc(x.name) + '</b><small>' + x.orders.length + (x.orders.length === 1 ? ' order' : ' orders') +
          (last ? ' · last on ' + esc(creditDay(last)) : '') + '</small></span>' +
        '<span class="cr-amt"><b class="num">' + n0(x.total) + '</b>' + state + '</span>' +
        '<i class="cr-arrow down" aria-hidden="true"></i>' +
      '</button>';
    if (on) {
      h += '<div class="cr-body">' + x.orders.map(function (o) {
        return '<div class="cr-line">' +
          '<span class="cr-d"><b>' + esc(creditDay(o)) + '</b><small>' + esc(shortTime(o)) + ' · #' + pad(o.no) + '</small></span>' +
          '<span class="cr-items">' + esc(itemsText(o)) + '</span>' +
          '<b class="num cr-la">' + n0(o.total) + '</b>' + creditState(o) + '</div>';
      }).join('') +
        '<div class="cr-foot"><span class="cr-tot">Total for ' + esc(mon) + ' <b class="num">' + n0(x.total) + '</b> PKR</span>' +
        '<span class="cr-acts"><button type="button" class="btn sm secondary" data-act="credit-copy" data-key="' + esc(x.key) + '">Copy list</button>' +
        (x.open ? '<button type="button" class="btn sm primary" data-act="credit-settle" data-key="' + esc(x.key) + '">Settle ' + n0(x.open) + '</button>' : '') +
        '</span></div></div>';
    }
    h += '</div>';
  });
  $('creditList').innerHTML = h || emptyLane('Nothing on credit', 'Nobody ate on credit in ' + mon + '. At the counter, pick Credit as the payment and type the name.', 'idle');
  $('creditAll').classList.toggle('hidden', !list.length);
  $('creditTip').classList.toggle('hidden', !list.length);
  /* the names list */
  var ppl = '', cnt = 0;
  livePeople('staff').forEach(function (p) {
    cnt++;
    ppl += '<span class="cr-chip">' + esc(p.name) +
      '<button type="button" data-act="credit-del" data-id="' + num(p.id) + '" aria-label="Remove ' + esc(p.name) + '" title="Remove">&times;</button></span>';
  });
  livePeople('waiter').forEach(function (p) { cnt++; ppl += '<span class="cr-chip waiter">' + esc(p.name) + ' <small>Waiter</small></span>'; });
  $('creditPeople').innerHTML = ppl || '<p class="hint">No names yet.</p>';
  $('creditNamesN').textContent = '(' + cnt + ')';
  $('creditPinState').textContent = pinVersions && num(pinVersions.credit) > 0 ? '(set)' : pinVersions ? '(not set yet: only your Owner PIN opens it)' : '';
  var k = Object.keys(openPeople).length;
  $('oTabCredit').textContent = k; $('oTabCredit').classList.toggle('hidden', !k);
}
function creditText(x, m) {
  var L = ['Staff credit: ' + x.name + ', ' + monthLabel(m), ''];
  x.orders.forEach(function (o) { L.push(creditDay(o) + ' ' + shortTime(o) + '  #' + pad(o.no) + '  ' + itemsText(o) + '  ' + n0(o.total) + '  (' + creditStateText(o) + ')'); });
  L.push('', 'Total: ' + money(x.total));
  if (x.open) L.push('Still to settle: ' + money(x.open));
  return L.join('\n');
}
function creditMonthText(m) {
  var list = creditGroups(m), tot = 0, open = 0, L = [BRAND.name + ' staff credit, ' + monthLabel(m), ''];
  list.forEach(function (x, i) {
    tot += x.total; open += x.open;
    L.push((i + 1) + '. ' + x.name + ': ' + money(x.total) + (x.open ? ' (' + n0(x.open) + ' to settle)' : ''));
    x.orders.forEach(function (o) { L.push('    ' + creditDay(o) + ' ' + shortTime(o) + '  #' + pad(o.no) + '  ' + itemsText(o) + '  ' + n0(o.total)); });
  });
  L.push('', 'Total: ' + money(tot), 'Still to settle: ' + money(open));
  return L.join('\n');
}
function creditCsv(m) {
  var rows = [['Person', 'Date', 'Time', 'Order', 'Items', 'Amount', 'Status', 'Settled on', 'Settled by']];
  creditGroups(m).forEach(function (x) {
    x.orders.forEach(function (o) {
      var pd = o.credit.paid;
      rows.push([x.name, o.iso || o.date, shortTime(o), o.no, itemsText(o), o.total, !pd ? 'To settle' : pd.by === 'Cash' ? 'Paid cash' : 'Cut from salary', pd ? pd.iso : '', pd ? pd.who : '']);
    });
  });
  download(BRAND.filePrefix + '-staff-credit-' + m + '.csv', rows.map(function (r) { return r.map(csvCell).join(','); }).join('\r\n'), 'text/csv');
}
var creditSettling = null;
function askCreditSettle(key) {
  if (!creditUnlocked()) { lockCredit(true); return; }
  var x = creditGroup(key); if (!x) return;
  var mine = role === 'owner';   /* the counter settles in cash only */
  var open = x.orders.map(function (o) { return findOrder(o.id); }).filter(creditOpen);
  if (!open.length) { toast('Nothing of ' + x.name + '\'s is waiting to be settled on this device'); return; }
  creditSettling = { key: key, name: x.name };
  var sum = sumOf(open, function (o) { return o.total; });
  openModal('<h2 id="modalTitle">Settle ' + esc(x.name) + '\'s credit</h2><p>' + esc(monthLabel(creditMonthNow())) + '. Untick any order that is not being settled now.</p>' +
    '<div class="pick" id="crList">' + open.map(function (o) {
      return '<label><input type="checkbox" checked data-id="' + o.id + '" data-amt="' + o.total + '"><span>#' + pad(o.no) + ', ' + esc(creditDay(o)) + ' ' + esc(shortTime(o)) + '</span><b class="num">' + n0(o.total) + '</b></label>';
    }).join('') + '</div>' +
    '<div class="close-line sum"><span>Being settled</span><b id="crTotal">' + n0(sum) + '</b></div>' +
    '<div class="pay-pick cr-pay' + (mine ? '' : ' one') + '"><button type="button" class="btn secondary" data-act="credit-settle-go" data-v="Cash">Cash received</button>' +
    (mine ? '<button type="button" class="btn secondary" data-act="credit-settle-go" data-v="Salary">Cut from salary</button>' : '') + '</div>' +
    '<p class="hint">' + (mine ? 'Cash received goes into today\'s drawer as cash put in. Cut from salary does not touch the drawer.'
      : 'Take the cash first: it goes into this drawer as cash put in. If it is to be cut from salary, leave it for the owner.') + '</p>' +
    '<button type="button" class="btn quiet" data-act="close-modal">Not now</button>');
  $('crList').addEventListener('change', function () {
    $('crTotal').textContent = n0(sumOf([].slice.call($('crList').querySelectorAll('input:checked')), function (b) { return num(b.getAttribute('data-amt')); }));
  });
}
function settleCredit(by) {
  if (!creditSettling || !$('crList')) return;
  if (role !== 'owner' && !(role === 'barista' && by === 'Cash' && creditUnlocked())) { toast('Only the owner can cut it from salary'); return; }
  var n = 0, sum = 0, name = creditSettling.name;
  [].forEach.call($('crList').querySelectorAll('input:checked'), function (box) {
    var o = findOrder(+box.getAttribute('data-id'));
    if (!creditOpen(o)) return;
    o.credit.paid = { by: by, iso: isoNow(), at: nowMs(), who: txt(whoName(), 30) }; stamp(o);
    if (BACKEND) outbox['orders:' + o.id] = tagNow();
    n++; sum += o.total;
  });
  creditSettling = null; closeModal();
  if (!n) { toast('Nothing was ticked'); return; }
  if (by === 'Cash') {
    var mv = { id: newId(), iso: isoNow(), amount: sum, reason: txt('Staff credit settled: ' + name, 60), by: whoName(), time: timeNow(), u: nowMs() };
    more.moves.push(mv); if (BACKEND) outbox['moves:' + mv.id] = tagNow();
  }
  commit(); refreshAll();
  toast(name + ': ' + n + (n === 1 ? ' order' : ' orders') + ', ' + money(sum) + (by === 'Cash' ? ' paid in cash, put in the drawer' : ' cut from salary'));
}
function addCreditPerson() {
  if (role !== 'owner') return;
  var name = txt($('creditName').value, 40).trim();
  if (!name) { toast('Type a name'); return; }
  var dup = personByName(name);
  if (dup) { toast(name + ' is already on the list'); return; }
  var p = { id: newId(), name: name, role: 'staff', u: 0 };
  more.people.push(p); stamp(p); commit('people', p.id);
  $('creditName').value = ''; renderCredit(); toast(name + ' can now eat on credit');
}
function removeCreditPerson(id) {
  if (role !== 'owner') return;
  var p = personById(id); if (!p || p.role !== 'staff') return;
  p.deleted = true; stamp(p); commit('people', p.id); renderCredit();
  toast(p.name + ' removed. What they already owe stays on the list.');
}

/* ====== CLOSING THE DAY ====== */
function sumOf(list, fn) { var t = 0; list.forEach(function (x) { t += fn(x) || 0; }); return t; }
function dayId(iso) { return Number(String(iso).replace(/-/g, '')); }
function dayRec(iso) {
  for (var i = 0; i < more.days.length; i++) if (more.days[i].iso === iso && !more.days[i].deleted) return more.days[i];
  return null;
}
function prevClose(iso) {
  var best = null;
  more.days.forEach(function (d) { if (!d.deleted && d.iso < iso && d.counted != null && (!best || d.iso > best.iso)) best = d; });
  return best;
}
/* Everything the day-end report needs for one trading day. */
function dayFigures(iso) {
  var f = { iso: iso, count: 0, sales: 0, by: { Cash: 0, Card: 0, Transfer: 0, Unpaid: 0, Credit: 0 }, food: 0, cashIn: 0, late: 0, cardIn: 0, transferIn: 0 };
  orders.forEach(function (o) {
    if (o.iso === iso) {
      if (!o.adj) f.count++; f.sales += o.total;
      if (f.by[o.payment] != null) f.by[o.payment] += o.total;
      var list = sumOf(o.items, function (it) { return it.p * it.q; });
      o.items.forEach(function (it) { if (it.c === 'Food' && list) f.food += it.p * it.q * o.total / list; });
    }
    /* cash counts on the day it is handed over, so an old tab paid today is today's cash */
    if (o.payment === 'Cash' && (o.paidIso || o.iso) === iso) { f.cashIn += o.total; if (o.iso !== iso) f.late += o.total; }
    /* card and transfer money, too, counts on the day it was taken: it is what the machine's batch and the bank should show */
    if (o.payment === 'Card' && (o.paidIso || o.iso) === iso) f.cardIn += o.total;
    if (o.payment === 'Transfer' && (o.paidIso || o.iso) === iso) f.transferIn += o.total;
  });
  f.expenses = liveExpenses().filter(function (e) { return e.iso === iso; });
  f.exTill = sumOf(f.expenses, function (e) { return e.till !== false ? e.amount : 0; });
  f.moves = more.moves.filter(function (m) { return !m.deleted && m.iso === iso; });
  f.out = sumOf(f.moves, function (m) { return m.amount < 0 ? -m.amount : 0; });
  f.put = sumOf(f.moves, function (m) { return m.amount > 0 ? m.amount : 0; });
  f.rec = dayRec(iso); f.prev = prevClose(iso);
  f.opening = f.rec && f.rec.opening != null ? num(f.rec.opening) : (f.prev ? num(f.prev.counted) : 0);
  f.expected = f.opening + f.cashIn - f.exTill - f.out + f.put;
  return f;
}
function saveDay(iso, patch) {
  var rec = dayRec(iso);
  if (!rec) { rec = { id: dayId(iso), iso: iso, u: 0 }; more.days.push(rec); }
  Object.keys(patch).forEach(function (k) { rec[k] = patch[k]; });
  stamp(rec); commit('days', rec.id);
  return rec;
}
function ordinal(n) { var s = ['th', 'st', 'nd', 'rd'], v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); }
function rs(n) { n = Math.round(n || 0); return (n === 0 ? '00' : n.toLocaleString('en-US')) + 'rs'; }
/* The day-end message, laid out the way the cafe already sends it. */
function dayReport(iso) {
  var f = dayFigures(iso), p = iso.split('-'), d = new Date(+p[0], +p[1] - 1, +p[2]);
  var L = [BRAND.salePrefix + ' ' + ordinal(d.getDate()) + ' ' + d.toLocaleDateString('en-US', { month: 'short' }) + '-' + String(d.getFullYear()).slice(2),
    'Total Sale ' + rs(f.sales), 'Unpaid ' + rs(f.by.Unpaid), 'Staff Credit ' + rs(f.by.Credit), 'Credit Card ' + rs(f.by.Card), 'Cash Sale ' + rs(f.by.Cash),
    'Online Transfer ' + rs(f.by.Transfer), 'Expense ' + rs(EXP_FROM_TILL ? f.exTill : sumOf(f.expenses, function (e) { return e.amount; })), 'Cookies Sale ' + rs(f.food),
    'Cash In Hand ' + rs(Math.max(0, f.by.Cash - f.exTill)), 'Yesterday Cash ' + rs(f.opening)];
  if (f.late) L.push('Old Unpaid Received ' + rs(f.late));
  if (f.out) L.push('Cash Taken Out ' + rs(f.out));
  if (f.put) L.push('Cash Put In ' + rs(f.put));
  L.push('Total Cash In Hand ' + rs(f.expected));
  if (f.rec && f.rec.counted != null) {
    var diff = num(f.rec.counted) - f.expected;
    L.push('Cash Counted ' + rs(f.rec.counted));
    if (diff) L.push((diff > 0 ? 'Over ' : 'Short ') + rs(Math.abs(diff)));
  }
  L.push('', 'Expense Report');
  f.expenses.forEach(function (e) { L.push(e.name + ' ' + rs(e.amount) + (expTillNote(e) ? ' (' + expTillNote(e).replace('the till', 'till') + ')' : '')); });
  if (!f.expenses.length) L.push('00rs');
  L.push('', 'Unpaids Report');
  var per = {}, others = {}, i = 0;
  orders.forEach(function (o) {
    if (o.iso !== iso || o.payment !== 'Unpaid') return;
    var a = accountOf(o);
    if (a) per[a.id] = (per[a.id] || 0) + o.total; else others[o.customer] = (others[o.customer] || 0) + o.total;
  });
  liveAccounts().forEach(function (a) { i++; L.push(i + '. ' + a.name + ' ' + rs(per[a.id])); });
  Object.keys(others).forEach(function (n) { i++; L.push(i + '. ' + n + ' ' + rs(others[n])); });
  L.push('Total Unpaid: ' + rs(f.by.Unpaid));
  return L.join('\n');
}
function closeLine(label, v, sign, sum) {
  return '<div class="close-line' + (sum ? ' sum' : '') + '"><span>' + label + '</span><b>' + (sign || '') + n0(v) + '</b></div>';
}
/* The bank's own texts, posted by the server as a 'feed' row (kind bank, one per trading day): transfers received, as the bank says. */
function bankFeed(iso) { for (var i = 0; i < more.feed.length; i++) if (more.feed[i].kind === 'bank' && more.feed[i].day === iso) return more.feed[i]; return null; }
/* The card machine's own record (13 Oct 2026): the server posts a 'feed' row (kind card, one per trading day) from the merchant
   portal: charges approved, their total, the last one's time. When it is there, nobody types the batch total at close. */
function cardFeed(iso) { for (var i = 0; i < more.feed.length; i++) if (more.feed[i].kind === 'card' && more.feed[i].day === iso) return more.feed[i]; return null; }

/* ---- Day close draft (opening / card confirm / transfer evidence) ---- */
var closeDraft = null;
function xferSum(list) {
  return sumOf(list || [], function (x) { return num(x.amount); });
}
function lockStampHtml(label, when) {
  return '<div class="close-lock"><span>' + esc(label) + '</span><b>' + esc(when || '—') + '</b></div>';
}
function dayStampNow() {
  return bizLabel().replace(/^Trading day\s+/i, '') + ' · ' + timeNow();
}
function dayPayOrders(iso, pay) {
  return orders.filter(function (o) {
    return !o.adj && o.payment === pay && (o.paidIso || o.iso) === iso;
  }).sort(function (a, b) { return a.no - b.no; });
}
function mergePayNotes(list, savedList) {
  var saved = {};
  (list || []).forEach(function (t) { saved[String(t.id)] = t; });
  (savedList || []).forEach(function (t) {
    if (!saved[String(t.id)]) saved[String(t.id)] = copy(t);
    else saved[String(t.id)] = Object.assign({}, saved[String(t.id)], t, {
      note: saved[String(t.id)].note || t.note || '',
      url: saved[String(t.id)].url || t.url || '',
      publicId: saved[String(t.id)].publicId || t.publicId || '',
      at: saved[String(t.id)].at || t.at || ''
    });
  });
  return saved;
}
function syncCardDraft(iso) {
  var d = ensureCloseDraft();
  var rec = dayRec(iso);
  var saved = mergePayNotes(d.cards, rec && rec.cards);
  d.cards = dayPayOrders(iso, 'Card').map(function (o) {
    var prev = saved[String(o.id)] || {};
    return {
      id: o.id,
      no: o.no,
      amount: o.total,
      customer: o.customer || '',
      note: prev.note || ''
    };
  });
  return d.cards;
}
function syncTransferDraft(iso) {
  var d = ensureCloseDraft();
  var rec = dayRec(iso);
  var saved = mergePayNotes(d.transfers, rec && rec.transfers);
  d.transfers = dayPayOrders(iso, 'Transfer').map(function (o) {
    var prev = saved[String(o.id)] || {};
    return {
      id: o.id,
      no: o.no,
      amount: o.total,
      customer: o.customer || '',
      url: prev.url || '',
      publicId: prev.publicId || '',
      at: prev.at || '',
      note: prev.note || ''
    };
  });
  return d.transfers;
}
function ensureCloseDraft() {
  var iso = isoNow(), rec = dayRec(iso);
  if (!closeDraft || closeDraft.iso !== iso) {
    closeDraft = {
      iso: iso,
      opening: rec && rec.opening != null ? String(num(rec.opening)) : '',
      openingAt: (rec && rec.openingAt) || '',
      cardMeezan: rec && rec.cardMeezanCounted != null ? String(num(rec.cardMeezanCounted)) : '',
      cardFaysal: rec && rec.cardFaysalCounted != null ? String(num(rec.cardFaysalCounted)) : '',
      card: rec && rec.cardCounted != null ? String(num(rec.cardCounted)) : '',
      cardAt: (rec && rec.cardAt) || '',
      cardNote: (rec && rec.cardNote) || '',
      cards: rec && Array.isArray(rec.cards) ? copy(rec.cards) : [],
      transfers: rec && Array.isArray(rec.transfers) ? copy(rec.transfers) : [],
      transfer: rec && rec.transferCounted != null ? String(num(rec.transferCounted)) : '',
      transferAt: (rec && rec.transferAt) || '',
      transferNote: (rec && rec.transferNote) || '',
      counted: rec && rec.counted != null ? String(num(rec.counted)) : '',
      uploading: null
    };
  }
  return closeDraft;
}
function syncDraftFromDom(card) {
  if (!card || !closeDraft) return;
  var o = card.querySelector('.open-in'); if (o && document.activeElement !== o) closeDraft.opening = o.value;
  var n = card.querySelector('.count-in'); if (n && document.activeElement !== n) closeDraft.counted = n.value;
  var cm = card.querySelector('.card-meezan-in'); if (cm && document.activeElement !== cm) closeDraft.cardMeezan = cm.value;
  var cf = card.querySelector('.card-faysal-in'); if (cf && document.activeElement !== cf) closeDraft.cardFaysal = cf.value;
  var ci = card.querySelector('.card-in'); if (ci && document.activeElement !== ci) closeDraft.card = ci.value;
  var tr = card.querySelector('.transfer-in'); if (tr && document.activeElement !== tr) closeDraft.transfer = tr.value;
  var cn = card.querySelector('.card-note'); if (cn && document.activeElement !== cn) closeDraft.cardNote = cn.value;
  var tn = card.querySelector('.xfer-block-note'); if (tn && document.activeElement !== tn) closeDraft.transferNote = tn.value;
  [].forEach.call(card.querySelectorAll('.card-pay-note'), function (inp) {
    var id = inp.getAttribute('data-cid');
    if (document.activeElement === inp) return;
    closeDraft.cards.forEach(function (t) {
      if (String(t.id) === String(id)) t.note = inp.value;
    });
  });
  [].forEach.call(card.querySelectorAll('.xfer-note'), function (inp) {
    var id = inp.getAttribute('data-xid');
    if (document.activeElement === inp) return;
    closeDraft.transfers.forEach(function (t) {
      if (String(t.id) === String(id)) t.note = inp.value;
    });
  });
}
function persistCloseDraft(extra) {
  var d = ensureCloseDraft();
  var meezanV = d.cardMeezan === '' ? undefined : num(d.cardMeezan);
  var faysalV = d.cardFaysal === '' ? undefined : num(d.cardFaysal);
  var cardTotal = (meezanV != null || faysalV != null)
    ? num(meezanV) + num(faysalV)
    : (d.card === '' ? undefined : num(d.card));
  var patch = {
    opening: d.opening === '' ? undefined : num(d.opening),
    openingAt: d.openingAt || undefined,
    cardMeezanCounted: meezanV,
    cardFaysalCounted: faysalV,
    cardCounted: cardTotal,
    cardAt: d.cardAt || undefined,
    cardNote: txt(d.cardNote || '', 200) || undefined,
    cards: (d.cards || []).map(function (t) {
      return { id: t.id, no: t.no, amount: num(t.amount), customer: t.customer || '', note: txt(t.note || '', 200) };
    }),
    transfers: (d.transfers || []).map(function (t) {
      return { id: t.id, no: t.no, amount: num(t.amount), customer: t.customer || '', note: txt(t.note || '', 200) };
    }),
    transferCounted: d.transfer === '' ? undefined : num(d.transfer),
    transferAt: d.transferAt || undefined,
    transferNote: txt(d.transferNote || '', 200) || undefined
  };
  if (extra) Object.keys(extra).forEach(function (k) { patch[k] = extra[k]; });
  Object.keys(patch).forEach(function (k) { if (patch[k] === undefined) delete patch[k]; });
  saveDay(isoNow(), patch);
}
function closeStatsHtml(f, rec) {
  var sales = Math.max(0, num(f.sales));
  var open = rec && rec.opening != null ? num(rec.opening) : num(f.opening);
  var card = rec && rec.cardCounted != null ? num(rec.cardCounted) : 0;
  var trans = rec && rec.transferCounted != null ? num(rec.transferCounted) : xferSum(rec && rec.transfers);
  var cash = rec && rec.counted != null ? num(rec.counted) : 0;
  var pct = function (v) { return sales ? ((v / sales) * 100).toFixed(1) + '%' : '—'; };
  var slips = (rec && rec.transfers && rec.transfers.length) || 0;
  return '<div class="close-stats">' +
    '<div class="close-stats-h">Day stats</div>' +
    '<div class="close-stats-grid">' +
      '<div><span>Opening</span><b class="num">' + n0(open) + '</b></div>' +
      '<div><span>Cash in till</span><b class="num">' + n0(cash) + '</b><small>' + pct(cash) + ' of sales</small></div>' +
      '<div><span>Card</span><b class="num">' + n0(card) + '</b><small>' + pct(card) + ' of sales' + (rec && rec.cardAt ? ' · ' + esc(rec.cardAt) : '') + '</small></div>' +
      '<div><span>Transfer</span><b class="num">' + n0(trans) + '</b><small>' + pct(trans) + ' of sales' + (slips ? ' · ' + slips + ' slip' + (slips === 1 ? '' : 's') : '') + '</small></div>' +
    '</div></div>';
}
/* opt.max: the longest side in pixels (1280 for transfer slips, smaller for menu photos);
   opt.pick: what to say when the file is not an image */
function resizeImageFile(file, done, opt) {
  opt = opt || {};
  if (!file || !/^image\//.test(file.type || '')) { done(null, opt.pick || 'Pick a photo of the transfer'); return; }
  var reader = new FileReader();
  reader.onerror = function () { done(null, 'Could not read that photo'); };
  reader.onload = function () {
    var img = new Image();
    img.onerror = function () { done(null, 'That file is not a usable image'); };
    img.onload = function () {
      var max = opt.max || 1280, w = img.width, h = img.height;
      if (w > max || h > max) { var s = Math.min(max / w, max / h); w = Math.round(w * s); h = Math.round(h * s); }
      var canvas = document.createElement('canvas');
      canvas.width = w; canvas.height = h;
      var ctx = canvas.getContext('2d');
      /* a see-through PNG would turn black as a JPEG */
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h);
      ctx.drawImage(img, 0, 0, w, h);
      try { done(canvas.toDataURL('image/jpeg', 0.82)); } catch (e) { done(null, 'Could not prepare the photo'); }
    };
    img.src = reader.result;
  };
  reader.readAsDataURL(file);
}
function uploadCloseImage(dataUrl, done) {
  fetch('/api/v1/upload/image', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ image: dataUrl, folder: 'fatman/transfers', token: token() })
  }).then(function (r) { return r.json().then(function (j) { return { ok: r.ok, j: j }; }); })
    .then(function (x) {
      if (!x.ok || !x.j || !x.j.url) throw new Error((x.j && (x.j.message || x.j.error)) || 'Upload failed');
      done(null, x.j.url, x.j.publicId || '');
    })
    .catch(function (e) { done(e.message || 'Upload failed'); });
}
function deleteCloseImage(publicIdOrUrl, done) {
  if (!publicIdOrUrl) { done(null); return; }
  fetch('/api/v1/upload/delete', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ publicId: publicIdOrUrl, url: publicIdOrUrl, token: token() })
  }).then(function (r) { return r.json().then(function (j) { return { ok: r.ok, j: j }; }); })
    .then(function (x) {
      if (!x.ok) throw new Error((x.j && (x.j.message || x.j.error)) || 'Delete failed');
      done(null);
    })
    .catch(function (e) { done(e.message || 'Delete failed'); });
}
function renderCloseCard(elId) {
  var el = $(elId); if (!el) return;
  var at = document.activeElement;
  if (at && el.contains(at) && (at.tagName === 'INPUT' || at.tagName === 'TEXTAREA') && !at.classList.contains('xfer-file')) return;
  var f = dayFigures(isoNow()), rec = f.rec, closed = rec && rec.counted != null;
  var d = ensureCloseDraft();
  if (rec && rec.opening != null && d.opening === '') d.opening = String(num(rec.opening));
  if (rec && rec.openingAt && !d.openingAt) d.openingAt = rec.openingAt;
  if (rec && rec.cardMeezanCounted != null && d.cardMeezan === '') d.cardMeezan = String(num(rec.cardMeezanCounted));
  if (rec && rec.cardFaysalCounted != null && d.cardFaysal === '') d.cardFaysal = String(num(rec.cardFaysalCounted));
  if (rec && rec.cardCounted != null && d.card === '') d.card = String(num(rec.cardCounted));
  if (rec && rec.cardAt && !d.cardAt) d.cardAt = rec.cardAt;
  if (rec && rec.cardNote && !d.cardNote) d.cardNote = rec.cardNote;
  if (rec && rec.transferAt && !d.transferAt) d.transferAt = rec.transferAt;
  if (rec && rec.transferNote && !d.transferNote) d.transferNote = rec.transferNote;
  if (rec && rec.transferCounted != null && d.transfer === '') d.transfer = String(num(rec.transferCounted));
  var cf = cardFeed(isoNow()), bf = bankFeed(isoNow());
  var own = role === 'owner', mayClose = can(own ? 'pos.days.close' : 'counter.till.close'), mayOpen = mayClose || (!own && can('counter.till.opening')), mayCash = can(own ? 'pos.days.cash' : 'counter.till.cash');
  var h = '<h2 class="h flush">' + (mayClose ? 'Close the day' : 'The drawer today') + '</h2>';
  var blind = isRole('till') && !closed;
  if (mayOpen && !f.prev && !(rec && rec.opening != null)) {
    h += '<label>Cash in the drawer when today began (asked once, then carried forward every day)</label>' +
      '<div class="close-count"><input type="number" class="open-in" inputmode="numeric" min="0" placeholder="0" aria-label="Opening cash" value="' + esc(d.opening) + '">' +
      '<button type="button" class="btn secondary" data-act="set-opening">Set opening cash</button></div>';
  }
  if (blind) h += '<p class="hint">Count the drawer and type the total. The till shows what it expected once the day is closed.</p>';
  else h += closeLine('Opening cash' + (f.prev && !(rec && rec.opening != null) ? ', counted ' + esc(dayText(f.prev)) : ''), f.opening) +
    closeLine('Cash taken in today', f.cashIn, '+') + (EXP_FROM_TILL || f.exTill ? closeLine('Expenses paid from the till', f.exTill, '\u2212') : '') +
    (f.out ? closeLine('Cash taken out', f.out, '\u2212') : '') + (f.put ? closeLine('Cash put in', f.put, '+') : '') +
    closeLine('Should be in the drawer', f.expected, '', true);

  if (CFG.CARD_AT_CLOSE && mayClose) {
    h += (cf
      ? '<p class="hint">Card machine: taken from the terminal\'s own record' + (isRole('till') && !closed ? '' : ', ' + n0(cf.total) + ' in ' + num(cf.n) + ' charges' + (cf.last ? ', last at ' + esc(cf.last) : '')) + '. Nothing to type.</p>'
      : '<label>Meezan card: tonight\'s settlement slip (0 if none)</label>' +
        '<div class="close-count"><input type="number" class="card-meezan-in" inputmode="numeric" min="0" placeholder="Meezan machine total" aria-label="Meezan card batch total" value="' + (closed && rec.cardMeezanCounted != null ? num(rec.cardMeezanCounted) : esc(d.cardMeezan)) + '"></div>' +
        '<label>Faysal card: tonight\'s settlement slip (0 if none)</label>' +
        '<div class="close-count"><input type="number" class="card-faysal-in" inputmode="numeric" min="0" placeholder="Faysal machine total" aria-label="Faysal card batch total" value="' + (closed && rec.cardFaysalCounted != null ? num(rec.cardFaysalCounted) : esc(d.cardFaysal)) + '"></div>') +
      (bf
        ? '<p class="hint">Bank transfers: taken from the bank\'s own texts' + (isRole('till') && !closed ? '' : ', ' + n0(bf.total) + ' in ' + num(bf.n) + ' so far') + '. Nothing to type.</p>'
        : '<label>Bank transfers received today, from the bank app (0 if none)</label>' +
          '<div class="close-count"><input type="number" class="transfer-in" inputmode="numeric" min="0" placeholder="From the bank, not from the till" aria-label="Bank transfers received" value="' + (closed && rec.transferCounted != null ? num(rec.transferCounted) : esc(d.transfer)) + '"></div>');
  }

  if (mayClose) h += '<label>Cash counted in the drawer</label><div class="close-count">' +
    '<input type="number" class="count-in" inputmode="numeric" min="0" placeholder="Count it, then type the total" aria-label="Cash counted" value="' + esc(d.counted) + '">' +
    '<button type="button" class="btn primary" data-act="close-day">' + (closed ? 'Close again' : 'Close the day') + '</button></div>';

  if (closed && CFG.CARD_AT_CLOSE && rec.cardCounted != null) {
    if (rec.cardMeezanCounted != null || rec.cardFaysalCounted != null) {
      h += '<p class="hint">Card machines: Meezan ' + n0(rec.cardMeezanCounted) + ' + Faysal ' + n0(rec.cardFaysalCounted) + ' = ' + n0(rec.cardCounted) + '</p>';
    }
    [['Card', rec.cardCounted, rec.cardExpected, 'the machines settled'], ['Transfer', rec.transferCounted, rec.transferExpected, /^bank/.test(rec.transferFrom || '') ? 'the bank\'s texts (' + esc(String(rec.transferFrom).replace('bank texts, ', 'up ')) + ') show' : 'the bank shows']].forEach(function (x) {
      var gap = num(x[2]) - num(x[1]);
      h += '<div class="overshort ' + (gap === 0 ? 'ok' : 'off') + '">' + x[0] + ': the till rang ' + n0(x[2]) + ', ' + x[3] + ' ' + n0(x[1]) + '. ' +
        (gap === 0 ? 'They match.' : gap > 0 ? money(gap) + ' was rung as ' + x[0].toLowerCase() + ' but did not arrive.' : money(-gap) + ' arrived that the till did not ring.') + '</div>';
    });
  }
  if (closed) {
    var diff = num(rec.counted) - f.expected;
    h += '<div class="overshort ' + (diff === 0 ? 'ok' : 'off') + '">' + (diff === 0 ? 'Closed. The drawer matches exactly.'
      : 'Closed. The drawer is ' + (diff > 0 ? 'over' : 'short') + ' by ' + money(Math.abs(diff)) + '.') + '</div>';
  }
  h += '<button type="button" class="btn secondary" data-act="copy-report" data-iso="' + esc(f.iso) + '">Copy the day-end report</button>';
  if (!mayCash && !f.moves.length) { el.innerHTML = h; return; }
  h += '<details' + (f.moves.length ? ' open' : '') + '><summary>Cash taken out or put in</summary>' + (!mayCash ? '' : '<div class="move-form">' +
    '<input type="number" class="move-amt" inputmode="numeric" min="0" placeholder="Amount" aria-label="Amount">' +
    '<input type="text" class="move-why" maxlength="60" placeholder="Why, for example owner took cash" aria-label="Reason">' +
    '<div class="btn-row"><button type="button" class="btn sm secondary" data-act="move-add" data-dir="-1">Taken out</button>' +
    '<button type="button" class="btn sm secondary" data-act="move-add" data-dir="1">Put in</button></div></div>');
  f.moves.forEach(function (m) {
    h += '<div class="row"><div class="row-main"><h3>' + esc(m.reason || (m.amount < 0 ? 'Cash taken out' : 'Cash put in')) + '</h3><p>' + esc(m.by || '') + ' at ' + esc(shortTime(m)) + '</p></div>' +
      '<div class="row-side"><span class="row-amt">' + (m.amount < 0 ? '\u2212' : '+') + n0(Math.abs(m.amount)) + '</span>' +
      '<button type="button" class="btn sm danger" data-act="move-del" data-id="' + num(m.id) + '">Remove</button></div></div>';
  });
  el.innerHTML = h + '</details>';
}
function renderDays() {
  renderCloseCard('closeO');
  var list = more.days.filter(function (d) { return !d.deleted && d.counted != null; }).sort(function (a, b) { return a.iso < b.iso ? 1 : -1; }), h = '';
  list.forEach(function (d) {
    var p = String(d.iso).split('-'), diff = num(d.counted) - num(d.expected);
    h += '<div class="row"><div class="row-main"><h3>' + esc(niceDay(new Date(+p[0], +p[1] - 1, +p[2]))) +
      ' <span class="badge ' + (diff === 0 ? 'Cash' : 'Unpaid') + '">' + (diff === 0 ? 'matched' : (diff > 0 ? 'over ' : 'short ') + n0(Math.abs(diff))) + '</span></h3>' +
      '<p>Should have been ' + n0(d.expected) + ', counted ' + n0(d.counted) + (d.by ? ', closed by ' + esc(d.by) : '') + '</p>' +
      (d.cardCounted != null ? '<p>Card: rung ' + n0(d.cardExpected) + ', machines ' + n0(d.cardCounted) +
        (d.cardMeezanCounted != null || d.cardFaysalCounted != null ? ' (Meezan ' + n0(d.cardMeezanCounted) + ' + Faysal ' + n0(d.cardFaysalCounted) + ')' : '') +
        (num(d.cardExpected) !== num(d.cardCounted) ? ' <span class="badge Unpaid">differs by ' + n0(Math.abs(num(d.cardExpected) - num(d.cardCounted))) + '</span>' : '') +
        '. Transfer: rung ' + n0(d.transferExpected) + ', bank ' + n0(d.transferCounted) + (num(d.transferExpected) !== num(d.transferCounted) ? ' <span class="badge Unpaid">differs by ' + n0(Math.abs(num(d.transferExpected) - num(d.transferCounted))) + '</span>' : '') + '</p>' : '') + '</div>' +
      '<div class="row-side"><button type="button" class="btn sm secondary" data-act="copy-report" data-iso="' + esc(d.iso) + '">Copy report</button></div></div>';
  });
  $('dayList').innerHTML = h || none('No day has been closed on the till yet.');
}
/* ====== STOCK: what the recipes say should be on the shelf ====== */
var rcEdit = null;
function liveStock() { return more.stock.filter(function (x) { return !x.deleted; }).sort(function (a, b) { return a.id - b.id; }); }
function stockById(id) {
  for (var i = 0; i < more.stock.length; i++) if (more.stock[i].id === id && !more.stock[i].deleted) return more.stock[i];
  return null;
}
function unitCost(it) { return num(it.pack) > 0 ? num(it.cost) / num(it.pack) : 0; }
function qty(v, unit) {
  v = num(v);
  var neg = v < 0 ? '−' : '', big = unit === 'g' ? 'kg' : unit === 'ml' ? 'L' : '';
  v = Math.abs(v);
  if (big && v >= 1000) return neg + String(Math.round(v / 10) / 100) + ' ' + big;
  return neg + (Math.round(v * 10) / 10).toLocaleString() + (unit === 'pcs' ? '' : ' ' + unit);
}
/* Owner's 15 Oct count units; stock and recipes retain their stored units. */
function countMode(sid) { return (CFG.COUNT_AS || {})[sid]; }
function countText(sid, v) {
  var mode = countMode(sid), it = stockById(sid);
  if (!mode) return qty(v, it ? it.unit : '');
  v = num(v);
  if (mode.kind === 'decimal') return String(Math.round(v * 1000000) / 1000000) + ' ' + mode.label;
  var sign = v < 0 ? '−' : '', a = Math.abs(v), packs = Math.floor(a / mode.per), loose = Math.round((a - packs * mode.per) * 1000000) / 1000000;
  return sign + packs + (mode.kind === 'packs' ? (packs === 1 ? ' packet' : ' packets') : (packs === 1 ? ' pack' : ' packs')) + (loose ? ' + ' + loose + (mode.kind === 'packs' ? (loose === 1 ? ' bun' : ' buns') : (loose === 1 ? ' slice' : ' slices')) : '');
}
function countInputs(it, id, attrs) {
  var mode = countMode(it.id);
  if (!mode) return '<input type="number" inputmode="decimal" min="0" ' + (id ? 'id="' + id + '" ' : '') + attrs + ' placeholder="' + esc(it.unit) + '" aria-label="' + esc(it.name) + ' counted">';
  function input(label, loose) {
    return '<label>' + esc(label) + '<input type="number" min="0" step="' + (mode.kind === 'decimal' ? '0.01' : '1') + '" inputmode="' + (mode.kind === 'decimal' ? 'decimal' : 'numeric') + '" ' + (loose ? 'data-loose="1" max="' + (mode.per - 1) + '" ' : attrs + ' ') + (id ? 'id="' + id + (loose ? 'Loose' : '') + '" ' : '') + 'aria-label="' + esc(label) + '"></label>';
  }
  return input(mode.kind === 'decimal' ? it.name + ', ' + mode.label : mode.packs, false) + (mode.kind === 'packs+loose' ? input(mode.loose, true) : '');
}
function readCountQuantity(it, box, looseBox) {
  var mode = countMode(it.id), raw = box.value, loose = looseBox ? looseBox.value : '';
  if (raw === '' && loose === '') return { skip: true };
  var v = Number(raw), l = Number(loose);
  if (!isFinite(v) || v < 0 || !isFinite(l) || l < 0 || (mode && mode.kind !== 'decimal' && (!Number.isInteger(v) || !Number.isInteger(l)))) {
    toast('Type a non-negative ' + (mode && mode.kind !== 'decimal' ? 'whole number' : 'quantity')); return null;
  }
  if (mode && mode.kind === 'packs+loose' && l >= mode.per) {
    toast('An open pack has at most ' + (mode.per - 1) + ' slices; count full packs as sealed'); return null;
  }
  return { q: mode && mode.kind !== 'decimal' ? v * mode.per + l : v };
}
function quantityValue(it, id) {
  return readCountQuantity(it, $(id), countMode(it.id) && countMode(it.id).kind === 'packs+loose' ? $(id + 'Loose') : null);
}
function configureQuantity(it, id) {
  var box = $(id), wrapper = $(id + 'Units');
  if (wrapper) wrapper.remove();
  box.classList.toggle('hidden', !it || !!countMode(it.id));
  if (!it) return;
  if (countMode(it.id)) box.insertAdjacentHTML('afterend', '<div id="' + id + 'Units">' + countInputs(it, id + 'Entry', '') + '</div>');
  else box.placeholder = 'How much arrived, in ' + it.unit;
}
function enteredQuantity(it, id) { return quantityValue(it, countMode(it.id) ? id + 'Entry' : id); }
function recipeOf(c, n) {
  var key = c + '|' + n;
  for (var i = 0; i < more.recipes.length; i++) if (more.recipes[i].id === key && !more.recipes[i].deleted) return more.recipes[i];
  return null;
}
function recipeCost(r) {
  return sumOf(r.lines || [], function (l) { var it = stockById(num(l.s)); return it ? unitCost(it) * num(l.q) : 0; });
}
/* The stock list and recipes from the costing sheet, for a shop whose config.js holds them (FatMan's does not: anyone can
   open that file). Fixed ids, so devices do not make doubles. */
function seedStock() {
  if (more.stock.length || more.recipes.length) return;
  (CFG.STOCK || []).forEach(function (it) {
    more.stock.push({ id: num(it.id), name: txt(it.name, 40), unit: txt(it.unit, 10), pack: it.pack == null ? null : num(it.pack), cost: it.cost == null ? null : num(it.cost), low: 0, u: 1 });
    if (BACKEND) outbox['stock:' + num(it.id)] = tagNow();
  });
  Object.keys(CFG.RECIPES || {}).forEach(function (key) {
    var r = CFG.RECIPES[key];
    more.recipes.push({ id: key, sure: !!r.sure, lines: (r.lines || []).map(function (l) { return { s: num(l[0]), q: num(l[1]) }; }), u: 1 });
    if (BACKEND) outbox['recipes:' + key] = tagNow();
  });
  save();
}
/* 15 Oct 2026: the owner's revised list, applied once through the stock editor's synced books. */
var STOCK_REV_KEY = '__stock_rev__', stockApplying = false;
function mayApplyStock() { return role === 'owner' || (role === 'barista' && isRole('manager')); }
function stockRevision() {
  var found = null;
  more.recipes.forEach(function (r) { if (r.id === STOCK_REV_KEY) found = r; });
  return found;
}
function stockRecipe(r) {
  return { sure: !!r.sure, lines: (r.lines || []).map(function (l) { return { s: num(l[0]), q: num(l[1]) }; }) };
}
function stockDetailsDiffer(a, b) {
  return ['i', 'pl', 'w'].some(function (k) { return a[k] !== b[k]; });
}
function stockPhoto(it) {
  var i = stockImg(it);
  return i ? '<img class="stock-thumb" src="/img/' + esc(i) + '.jpg" loading="lazy" alt="">' : '';
}
function stockPackLabel(it) {
  return it.pl ? '<small class="muted" style="display:block">' + esc(it.pl) + '</small>' : '';
}
function stockRevisionDiff() {
  var rev = stockRevision(), d = { prices: 0, added: 0, recipes: 0, details: 0, warnings: [] };
  if (!mayApplyStock() || !CFG.STOCK_REV || !more.stock.length || (rev && rev.rev >= CFG.STOCK_REV)) return null;
  (CFG.STOCK || []).forEach(function (it) {
    var old = null;
    more.stock.forEach(function (r) { if (r.id === it.id) old = r; });
    if (!old) { d.added++; return; }
    if (old.pack !== it.pack || old.cost !== it.cost) d.prices++;
    if (old.name === it.name && old.unit === it.unit && old.pack === it.pack && old.cost === it.cost && stockDetailsDiffer(old, it)) d.details++;
    if (lastCount(it.id)) {
      if (old.unit !== it.unit) d.warnings.push(it.name + ': old counts stay unchanged and will be read in ' + it.unit + ' instead of ' + old.unit + '; count it again.');
      else if (old.pack !== it.pack) d.warnings.push(it.name + ': pack size changes from ' + old.pack + ' to ' + it.pack + ' ' + it.unit + '. Old counts remain in ' + it.unit + ', not packs.');
    }
  });
  Object.keys(CFG.RECIPES || {}).forEach(function (key) {
    var old = recipeOf.apply(null, key.split('|')), r = stockRecipe(CFG.RECIPES[key]);
    if (!old || !!old.sure !== r.sure || JSON.stringify(old.lines || []) !== JSON.stringify(r.lines)) d.recipes++;
  });
  return d;
}
function stockRevisionBanner() {
  var d = stockRevisionDiff(); if (!d) return '';
  var date = new Date(CFG.STOCK_REV + 'T12:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
  return '<div class="deal-note"><p>New stock list from ' + esc(date) + ': ' + d.prices + ' prices changed, ' + d.added + ' new items, ' + d.recipes + ' recipes updated' + (d.details ? ', ' + d.details + ' details updated' : '') + '.</p>' +
    (d.warnings.length ? '<p>' + esc(d.warnings.join(' ')) + '</p>' : '') +
    '<button type="button" class="btn primary" data-act="stock-apply"' + (stockApplying ? ' disabled' : '') + '>Apply</button></div>';
}
function applyStockRevision() {
  if (!stockRevisionDiff() || stockApplying) return;
  stockApplying = true;
  function apply(ok) {
    stockApplying = false;
    if (!ok) { toast('Connect and finish syncing before applying the stock list'); return; }
    if (!stockRevisionDiff()) { refreshAll(); return; }
    (CFG.STOCK || []).forEach(function (src) {
      var it = null;
      more.stock.forEach(function (r) { if (r.id === src.id) it = r; });
      if (!it) { it = { id: src.id, low: 0, u: 0 }; more.stock.push(it); }
      if (it.name === src.name && it.unit === src.unit && it.pack === src.pack && it.cost === src.cost && !stockDetailsDiffer(it, src)) return;
      it.name = txt(src.name, 40); it.unit = txt(src.unit, 10); it.pack = src.pack; it.cost = src.cost;
      ['i', 'pl', 'w'].forEach(function (k) { if (src[k] == null) delete it[k]; else it[k] = src[k]; });
      stamp(it); commit('stock', it.id);
    });
    Object.keys(CFG.RECIPES || {}).forEach(function (key) {
      var r = null, src = stockRecipe(CFG.RECIPES[key]);
      more.recipes.forEach(function (it) { if (it.id === key) r = it; });
      if (!r) { r = { id: key, u: 0 }; more.recipes.push(r); }
      if (!r.deleted && !!r.sure === src.sure && JSON.stringify(r.lines || []) === JSON.stringify(src.lines)) return;
      r.sure = src.sure; r.lines = src.lines; r.deleted = false;
      stamp(r); commit('recipes', r.id);
    });
    var rev = stockRevision();
    if (!rev) { rev = { id: STOCK_REV_KEY, lines: [], sure: false, u: 0 }; more.recipes.push(rev); }
    rev.rev = CFG.STOCK_REV; stamp(rev); commit('recipes', rev.id);
    refreshAll(); toast('Stock list applied');
  }
  if (BACKEND) runSync(apply); else apply(true);
}

function lastCount(sid) {
  var best = null;
  more.stockmoves.forEach(function (m) { if (!m.deleted && m.kind === 'count' && m.s === sid && (!best || m.id > best.id)) best = m; });
  return best;
}
var IMPORT_ORDER_ID_MIN = 1e14;   /* pos.import_id hashes platform references into 15-digit ids. */
/* When an order drew its stock, in ms. A till-rung order's id is the moment it was rung (its u moves with every later
   change). An imported order's id is not a time and its u is when the server imported it, so read its trading day
   and HH:MM instead; with no time, the start of that trading day. */
function orderMs(o) {
  if (o.id < IMPORT_ORDER_ID_MIN) return o.id;
  var day = /^(\d{4})-(\d{2})-(\d{2})$/.exec(o.iso || '');
  if (!day) return num(o.u);
  var y = +day[1], m = +day[2], d = +day[3], date = new Date(y, m - 1, d);
  if (date.getFullYear() !== y || date.getMonth() !== m - 1 || date.getDate() !== d) return num(o.u);
  var time = /^(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)?$/i.exec(String(o.time || '').trim());
  var h = DAY_CUTOFF_HOUR, min = 0;
  if (time && +time[2] < 60 && (!time[3] || +time[3] < 60) &&
      (time[4] ? +time[1] >= 1 && +time[1] <= 12 : +time[1] < 24)) {
    h = +time[1]; min = +time[2];
    if (time[4]) h = h % 12 + (time[4].toUpperCase() === 'PM' ? 12 : 0);
  }
  return new Date(y, m - 1, d + (h < DAY_CUTOFF_HOUR ? 1 : 0), h, min).getTime();
}
/* For each stock item: the last count, what arrived since, what was wasted, and what the recipes say was used. */
function stockState() {
  var by = {}, weekAgo = isoOf(new Date(bizDate().getTime() - 7 * 86400000));
  var items = liveStock();
  items.forEach(function (it) {
    var c = lastCount(it.id);
    by[it.id] = { item: it, count: c, since: c ? c.id : Infinity, inn: 0, waste: 0, used: 0, week: 0 };
  });
  liveExpenses().forEach(function (e) { var b = by[num(e.s)]; if (b && e.id > b.since) b.inn += num(e.q); });
  more.stockmoves.forEach(function (m) {
    var b = by[m.s];
    if (b && !m.deleted && m.kind === 'waste' && m.id > b.since) b.waste += Math.abs(num(m.q));
  });
  orders.forEach(function (o) {
    var ms = orderMs(o);
    o.items.forEach(function (line) {
      if (isCancel(line)) return;   /* a cancelled line on an adjustment: the original order already drew the stock */
      var rs = [[recipeOf(line.c, line.n), 1]];   /* [recipe, how many per line unit] */
      if (hasParts(line)) line.parts.forEach(function (p) { rs.push([recipeOf(p.c, p.n), p.q]); });   /* a deal draws what is in it */
      if (hasMods(line)) line.mods.forEach(function (m) { rs.push([recipeOf(CFG.ADDON_CAT || 'Add-ons', m.n), 1]); });
      rs.forEach(function (x) {
        var r = x[0], per = x[1] * line.q;
        if (!r) return;
        (r.lines || []).forEach(function (l) {
          var b = by[num(l.s)];
          if (!b) return;
          if (ms > b.since) b.used += num(l.q) * per;
          if (o.iso >= weekAgo) b.week += num(l.q) * per;
        });
      });
    });
  });
  return items.map(function (it) {
    var b = by[it.id];
    b.onHand = b.count ? num(b.count.q) + b.inn - b.waste - b.used : null;
    b.daysLeft = b.onHand != null && b.week > 0 ? b.onHand / (b.week / 7) : null;
    b.stale = !!(b.count && b.count.iso < minDay());
    b.low = b.onHand != null && ((num(it.low) > 0 && b.onHand <= num(it.low)) || (b.daysLeft != null && b.daysLeft < 2));
    return b;
  });
}
function renderStock() {
  var st = stockState(), h = '', value = 0, low = 0, uncounted = 0, i;
  st.forEach(function (b) {
    var it = b.item;
    if (b.onHand == null) uncounted++; else value += Math.max(0, b.onHand) * unitCost(it);
    if (b.low) low++;
    h += '<div class="row' + (b.low ? ' unpaid' : '') + '">' + stockPhoto(it) + '<div class="row-main"><h3>' + esc(it.name) +
      (b.onHand == null ? ' <span class="badge Unpaid">not counted yet</span>' : b.stale ? ' <span class="badge Unpaid">count again</span>' : b.low ? ' <span class="badge Unpaid">running low</span>' : '') + '</h3>' + stockPackLabel(it) + '<p>' +
      (b.onHand == null ? 'Count it once and the till keeps track from there. A pack is ' + countText(it.id, it.pack) + ' for ' + n0(it.cost) + '.'
        : 'Counted ' + countText(it.id, b.count.q) + ' ' + esc(dayText(b.count)) + (b.inn ? ', ' + countText(it.id, b.inn) + ' arrived' : '') + ', recipes used ' + countText(it.id, b.used) +
          (b.waste ? ', ' + countText(it.id, b.waste) + ' wasted' : '') +
          (b.daysLeft != null ? '. About ' + (b.daysLeft < 1 ? 'less than a day' : Math.floor(b.daysLeft) + (Math.floor(b.daysLeft) === 1 ? ' day' : ' days')) + ' left at this week\'s pace.' : '.')) + '</p></div>' +
      '<div class="row-side"><span class="row-amt">' + (b.onHand == null ? '—' : countText(it.id, b.onHand)) + '</span>' +
      '<button type="button" class="btn sm secondary" data-act="stock-edit" data-id="' + num(it.id) + '">Edit</button></div></div>';
  });
  $('stockList').innerHTML = stockRevisionBanner() + (h || none('No stock items yet. Add one above.'));
  setNum('stockValue', value);
  $('stockNote').textContent = !st.length ? '' : uncounted === st.length ? 'Nothing is counted yet. Tap Count the stock to start.'
    : (low ? low + (low === 1 ? ' item is' : ' items are') + ' running low. ' : 'Nothing is running low. ') + (uncounted ? uncounted + ' not counted yet.' : '');
  $('oTabLow').textContent = low; $('oTabLow').classList.toggle('hidden', !low);

  var checks = more.stockmoves.filter(function (m) { return !m.deleted && m.kind === 'count' && m.exp != null; }).sort(function (a, b) { return b.id - a.id; }).slice(0, 30);
  h = '';
  checks.forEach(function (m) {
    var it = stockById(m.s); if (!it) return;
    var gap = num(m.q) - num(m.exp), worth = Math.abs(gap) * unitCost(it), small = Math.abs(gap) <= Math.max(num(m.exp) * 0.03, 0.5);
    h += '<div class="row' + (small ? '' : ' void') + '"><div class="row-main"><h3>' + esc(it.name) + ' <span class="badge ' + (small ? 'ok' : 'Unpaid') + '">' +
      (gap === 0 ? 'matches' : (gap < 0 ? 'short ' : 'over ') + countText(it.id, Math.abs(gap))) + '</span></h3>' +
      '<p>Should have been ' + countText(it.id, m.exp) + ', counted ' + countText(it.id, m.q) + ' ' + esc(dayText(m)) + (m.by ? ' by ' + esc(m.by) : '') +
      (small && gap !== 0 ? '. Within 3%, which is normal for weighing.' : '') + '</p></div>' +
      '<div class="row-side"><span class="row-amt">' + (gap === 0 ? '' : (gap < 0 ? '\u2212' : '+') + n0(worth)) + '</span></div></div>';
  });
  $('stockChecks').innerHTML = h || none('No checks yet. The first count sets the starting point; the second count is the first check.');

  var have = 0, off = 0, menu = 0;
  h = '';
  for (i = 0; i < MENU.length; i++) {
    var m = MENU[i];
    if (m.custom) continue;
    menu++;
    var r = recipeOf(m.c, m.n), key = esc(m.c + '|' + m.n);
    if (!r && hasParts(m)) {   /* a deal needs no recipe of its own: its parts' recipes move the stock */
      have++;
      h += '<div class="row"><div class="row-main"><h3>' + esc(label(m)) + ' <span class="badge Cash">deal</span></h3><p>Stock moves through what is in it: ' + esc(partsText({ parts: m.parts, q: 1 })) + '.</p></div>' +
        '<div class="row-side"><span class="row-amt">' + n0(partsCost(m.parts, m.k)) + '<small>sells for ' + n0(m.p) + '</small></span></div></div>';
      continue;
    }
    if (!r) {
      h += '<div class="row"><div class="row-main"><h3>' + esc(label(m)) + ' <span class="badge Unpaid">no recipe yet</span></h3><p>Sales of this ' + esc(BRAND.thing) + ' do not move stock until it has one. The till uses ' + n0(m.k) + ' as its cost.</p></div>' +
        '<div class="row-side"><button type="button" class="btn sm secondary" data-act="rc-ask" data-key="' + key + '">Add recipe</button></div></div>';
      continue;
    }
    have++;
    var cost = recipeCost(r), differs = m.k > 0 && Math.abs(cost - m.k) / m.k > 0.1;
    if (differs) off++;
    h += '<div class="row"><div class="row-main"><h3>' + esc(label(m)) + (r.sure ? '' : ' <span class="badge Unpaid">check this recipe</span>') + '</h3><p>' +
      esc((r.lines || []).map(function (l) { var it = stockById(num(l.s)); return it ? countText(it.id, l.q) + ' ' + it.name.toLowerCase() : ''; }).filter(Boolean).join(', ')) + '</p>' +
      (differs ? '<p class="neg-note">The till uses ' + n0(m.k) + ' as this ' + esc(BRAND.thing) + '\'s cost. The recipe comes to ' + n0(cost) + '.</p>' : '') + '</div>' +
      '<div class="row-side"><span class="row-amt">' + n0(cost) + '<small>sells for ' + n0(m.p) + '</small></span>' +
      '<button type="button" class="btn sm secondary" data-act="rc-ask" data-key="' + key + '">Edit</button></div></div>';
  }
  $('recipeList').innerHTML = h;
  $('recipeNote').textContent = have + ' of ' + menu + ' ' + BRAND.things + ' have a recipe.' + (off ? ' For ' + off + ' of them the recipe cost is more than 10% away from the cost the till uses for profit.' : '');
}
function askCount() {
  var st = stockState();
  if (!st.length) { toast('Add a stock item first'); return; }
  openModal('<h2 id="modalTitle">Count the stock</h2><p>Weigh or count what is on the shelf now. Leave a box empty to skip that item.</p>' +
    '<div class="count-list" id="countList">' + st.map(function (b) {
      var it = b.item;
      if (!countMode(it.id)) return '<label><span>' + stockPhoto(it) + esc(it.name) + stockPackLabel(it) + '<small>in ' + esc(it.unit) + (b.onHand != null ? ', should be about ' + qty(b.onHand, it.unit) : ', first count') + '</small></span>' +
        countInputs(it, '', 'data-id="' + num(it.id) + '" data-exp="' + (b.onHand == null ? '' : Math.round(b.onHand * 10) / 10) + '"') + '</label>';
      return '<div><span>' + stockPhoto(it) + esc(it.name) + stockPackLabel(it) + '<small>' + (b.onHand != null ? 'should be about ' + countText(it.id, b.onHand) : 'first count') + '</small></span>' +
        countInputs(it, '', 'data-id="' + num(it.id) + '" data-exp="' + (b.onHand == null ? '' : b.onHand) + '"') + '</div>';
    }).join('') + '</div>' +
    '<div class="modal-actions"><button type="button" class="btn secondary" data-act="close-modal">Cancel</button>' +
    '<button type="button" class="btn primary" data-act="count-save">Save the count</button></div>');
}
function saveCount() {
  var n = 0, worst = null;
  var entries = [], invalid = false;
  [].forEach.call($('countList').querySelectorAll('input[data-id]'), function (box) {
    var it = stockById(+box.getAttribute('data-id'));
    if (!it) return;
    var result = readCountQuantity(it, box, countMode(it.id) && countMode(it.id).kind === 'packs+loose' ? box.parentNode.parentNode.querySelector('[data-loose]') : null);
    if (!result) invalid = true;
    else if (!result.skip) entries.push({ box: box, it: it, q: result.q });
  });
  if (invalid) return;
  entries.forEach(function (entry) {
    var box = entry.box, it = entry.it, v = entry.q;
    var m = { id: newId(), iso: isoNow(), s: it.id, q: v, kind: 'count', by: whoName(), time: timeNow(), u: nowMs() };
    if (box.getAttribute('data-exp') !== '') {
      m.exp = num(box.getAttribute('data-exp'));
      var worth = Math.abs(v - m.exp) * unitCost(it);
      if (!worst || worth > worst.worth) worst = { worth: worth, it: it, gap: v - m.exp };
    }
    more.stockmoves.push(m);
    if (BACKEND) outbox['stockmoves:' + m.id] = tagNow();
    n++;
  });
  closeModal();
  if (!n) { toast('Nothing was typed in'); return; }
  commit(); refreshAll();
  toast(n + (n === 1 ? ' item' : ' items') + ' counted.' + (worst && worst.worth >= 1 ? ' Biggest gap: ' + worst.it.name + ' ' + (worst.gap < 0 ? 'short ' : 'over ') + countText(worst.it.id, Math.abs(worst.gap)) + '.' : ''));
}
function stockOptions(sel) {
  return liveStock().map(function (it) { return '<option value="' + num(it.id) + '"' + (it.id === sel ? ' selected' : '') + '>' + esc(it.name) + ' (' + esc(it.unit) + ')</option>'; }).join('');
}
function askWaste() {
  if (!liveStock().length) { toast('Add a stock item first'); return; }
  openModal('<h2 id="modalTitle">Record waste</h2><p>Spilled, expired, or made wrong and thrown away.</p>' +
    '<label for="wsItem">What</label><select id="wsItem">' + stockOptions(0) + '</select>' +
    '<label for="wsQty">How much, in its unit</label><input type="number" id="wsQty" inputmode="decimal" min="0" placeholder="0">' +
    '<label for="wsWhy">Why</label><input type="text" id="wsWhy" maxlength="60" placeholder="Dropped a carton, past its date">' +
    '<div class="modal-actions"><button type="button" class="btn secondary" data-act="close-modal">Cancel</button>' +
    '<button type="button" class="btn primary" data-act="waste-save">Record waste</button></div>');
  var select = $('wsItem');
  select.addEventListener('change', function () { configureQuantity(stockById(num(select.value)), 'wsQty'); });
  configureQuantity(stockById(num(select.value)), 'wsQty');
}
function askStockItem(id) {
  var it = stockById(id) || { id: 0, name: '', unit: 'g', pack: '', cost: '', low: '' };
  openModal('<h2 id="modalTitle">' + (it.id ? 'Edit ' + esc(it.name) : 'Add a stock item') + '</h2>' +
    '<label for="siName">Name</label><input type="text" id="siName" maxlength="40" value="' + esc(it.name) + '" placeholder="Matcha powder">' +
    '<label for="siUnit">Measured in</label><select id="siUnit">' + [['g', 'grams'], ['kg', 'kilograms'], ['ml', 'millilitres'], ['pcs', 'pieces'], ['bottle', 'bottles']].map(function (u) {
      return '<option value="' + u[0] + '"' + (it.unit === u[0] ? ' selected' : '') + '>' + u[1] + '</option>'; }).join('') + '</select>' +
    '<div class="split"><div><label for="siPack">Pack size</label><input type="number" id="siPack" inputmode="decimal" min="0" value="' + esc(it.pack) + '" placeholder="1000"></div>' +
    '<div><label for="siCost">A pack costs, PKR</label><input type="number" id="siCost" inputmode="decimal" min="0" value="' + esc(it.cost) + '" placeholder="0"></div></div>' +
    '<label for="siPL">Pack label</label><input type="text" id="siPL" maxlength="30" value="' + esc(it.pl || '') + '">' +
    '<label for="siW">One piece weighs, grams</label><input type="number" id="siW" min="0" step="any" inputmode="decimal" value="' + (num(it.w) || '') + '">' +
    '<label for="siLow">Warn me when it falls to (optional)</label><input type="number" id="siLow" inputmode="decimal" min="0" value="' + (num(it.low) || '') + '" placeholder="0">' +
    '<div class="modal-actions">' + (it.id ? '<button type="button" class="btn danger" data-act="stock-del" data-id="' + num(it.id) + '">Remove</button>' : '<button type="button" class="btn secondary" data-act="close-modal">Cancel</button>') +
    '<button type="button" class="btn primary" data-act="stock-save" data-id="' + num(it.id) + '">Save</button></div>');
}
function saveStockItem(id) {
  var name = $('siName').value.trim(), pack = parseFloat($('siPack').value), cost = parseFloat($('siCost').value);
  if (!name || !(pack > 0) || isNaN(cost) || cost < 0) { toast('Fill in the name, the pack size and what a pack costs'); return; }
  var weight = $('siW').value.trim();
  if (weight && (!isFinite(Number(weight)) || !(Number(weight) > 0))) { toast('Enter a positive piece weight or leave it blank'); return; }
  var it = stockById(id);
  if (!it) { it = { id: newId(), u: 0 }; more.stock.push(it); }
  it.name = txt(name, 40); it.unit = $('siUnit').value; it.pack = pack; it.cost = cost; it.low = num($('siLow').value);
  it.pl = txt($('siPL').value, 30);
  if (weight) it.w = Number(weight); else delete it.w;
  stamp(it); commit('stock', it.id); closeModal(); refreshAll(); toast(it.name + ' saved');
}
function drawRecipe() {
  openModal('<h2 id="modalTitle">Recipe: ' + esc(rcEdit.key.split('|').reverse().join(', ')) + '</h2><p>What goes into one glass.</p><div id="rcLines">' +
    rcEdit.lines.map(function (l, i) {
      return '<div class="rc-line"><select aria-label="Ingredient">' + stockOptions(num(l.s)) + '</select>' +
        '<input type="number" inputmode="decimal" min="0" value="' + (num(l.q) || '') + '" placeholder="amount" aria-label="Amount in one glass">' +
        '<button type="button" class="btn sm danger" data-act="rc-del" data-i="' + i + '">Remove</button></div>';
    }).join('') + '</div><button type="button" class="btn secondary" data-act="rc-add">Add an ingredient</button>' +
    '<div class="modal-actions"><button type="button" class="btn secondary" data-act="close-modal">Cancel</button>' +
    '<button type="button" class="btn primary" data-act="rc-save">Save recipe</button></div>');
}
function readRecipe() {
  rcEdit.lines = [].map.call($('rcLines').querySelectorAll('.rc-line'), function (row) {
    return { s: num(row.querySelector('select').value), q: num(row.querySelector('input').value) };
  });
}
function askRecipe(key) {
  if (!liveStock().length) { toast('Add a stock item first'); return; }
  var r = null;
  more.recipes.forEach(function (x) { if (x.id === key && !x.deleted) r = x; });
  rcEdit = { key: key, lines: r ? copy(r.lines || []) : [{ s: liveStock()[0].id, q: 0 }] };
  drawRecipe();
}
function saveRecipe() {
  readRecipe();
  var lines = rcEdit.lines.filter(function (l) { return l.q > 0 && stockById(l.s); }), r = null;
  more.recipes.forEach(function (x) { if (x.id === rcEdit.key) r = x; });
  if (!r) { r = { id: rcEdit.key, u: 0 }; more.recipes.push(r); }
  r.lines = lines; r.sure = true; r.deleted = !lines.length;
  stamp(r); commit('recipes', r.id); closeModal(); refreshAll();
  toast(lines.length ? 'Recipe saved' : 'Recipe removed');
}

function showOTab(t) {
  if (!tabOk(t)) t = firstTab('oTabs', 'data-otab') || t;
  ui.otab = t;
  $('ownerScreen').setAttribute('data-otab', t);
  [].forEach.call($('oTabs').querySelectorAll('button'), function (b) { b.classList.toggle('on', b.getAttribute('data-otab') === t); });
  if (t === 'pass') renderPass(); if (t === 'settings') { renderStaff(); loadLog(); loadWaiterPins(); renderKitchenOwner(); } if (t === 'deals') loadDeals(); if (t === 'gas' && window.FATMAN_GAS) window.FATMAN_GAS.tab(); if (t === 'reviews' && window.FATMAN_REVIEWS) window.FATMAN_REVIEWS.tab();
  if (t === 'credit') { placeCreditView(false); if (creditMonth && creditMonth !== curMonth() && creditHist.month !== creditMonth) loadCreditMonth(creditMonth); else renderCredit(); }
  ['today', 'pass', 'accounts', 'credit', 'days', 'deals', 'stock', 'shelf', 'settings', 'gas', 'reviews'].forEach(function (k) {
    var el = $('o' + k.charAt(0).toUpperCase() + k.slice(1)); if (el) el.classList.toggle('hidden', k !== t);
  });
  window.scrollTo(0, 0);
}

function openSheet() { $('orderPanel').classList.add('open'); document.body.style.overflow = 'hidden'; }
function closeSheet() {
  $('orderPanel').classList.remove('open');
  if ($('chgPanel')) $('chgPanel').classList.remove('open');
  document.body.style.overflow = '';
}

function openCustom() {
  customWarned = false;
  openModal('<h2 id="modalTitle">Something not on the menu</h2>' +
    '<p>Saved for next time once used, so you only type it in once.</p>' +
    '<label for="cusName">Item name</label><input type="text" id="cusName" placeholder="Cookie, brownie" maxlength="40" autocomplete="off">' +
    '<div class="split"><div><label for="cusPrice">Selling price</label><input type="number" id="cusPrice" inputmode="numeric" min="0" placeholder="0"></div>' +
    '<div><label for="cusCost">Cost price</label><input type="number" id="cusCost" inputmode="numeric" min="0" placeholder="0"></div></div>' +
    '<div id="cusWarn" class="banner hidden"></div>' +
    '<div class="modal-actions"><button type="button" class="btn secondary" data-act="close-modal">Cancel</button>' +
    '<button type="button" class="btn primary" data-act="save-custom">Add to order</button></div>');
}
function addCustom() {
  var n = $('cusName').value.trim(), pr = parseFloat($('cusPrice').value), ct = parseFloat($('cusCost').value), w = $('cusWarn');
  function warn(t) { w.textContent = t; w.classList.remove('hidden'); }
  if (!n) return warn('Give the item a name.');
  if (isNaN(pr) || pr < 0) return warn('Enter a selling price.');
  if (isNaN(ct) || ct < 0) return warn('Enter a cost price.');
  if (ct > pr && !customWarned) { customWarned = true; return warn('The cost is higher than the selling price. Tap Add to order again to add it anyway.'); }
  var m = null;
  MENU.forEach(function (x) { if (x.c === 'Food' && x.n.toLowerCase() === n.toLowerCase()) m = x; });
  if (m) { m.p = pr; m.k = ct; stamp(m); }
  else { m = { c: 'Food', n: n, p: pr, k: ct, custom: true, u: nowMs(), i: 'food' }; MENU.push(m); }
  syncCustomList();
  var found = null;
  cart.forEach(function (c) { if (c.c === 'Food' && c.n === m.n) found = c; });
  if (found) { found.q++; found.p = pr; found.k = ct; } else cart.push({ n: m.n, c: 'Food', p: pr, k: ct, q: 1 });
  commit('customItems', m.n.toLowerCase());
  closeModal(); renderCats(); renderTiles(); renderCart(true);
  toast(m.n + ' added');
}

/* ====== RECEIPTS ====== */
/* the end of the customer's paper: a greeting by name when one was typed, thanks, and the feedback QR code.
   A table number in the name field is not a name. */
function hiName(o) {
  var n = String(o.customer || '').trim();
  if (!n || n === 'Walk-in' || n === o.channel || /^(t|table)?\s*#?\d+$/i.test(n)) return '';
  return '<div class="hi">Hi ' + esc(n.replace(/(^|\s)\S/g, function (c) { return c.toUpperCase(); })) + '!</div>';
}
function thanksHtml(o) {
  var link = '', qr;
  if (CFG.FEEDBACK_URL) { link = new URL(CFG.FEEDBACK_URL, location.href); link.searchParams.set('o', num(o.id).toString(36)); }
  qr = link && window.fmQr ? window.fmQr(link.href) : '';
  return '<div class="thanks">' + hiName(o) + '<div>Thank you for your order.</div>' +
    (qr ? '<div>Please scan the code<br>for your valuable feedback.</div>' + qr + '<div class="ty">Thank You</div>' : '') +
    (CFG.HANDLE ? '<div class="handle">' + esc(CFG.HANDLE) + '</div>' : '') + '</div>';
}
var printQueue = [];
var printing = false;
function sendToPrinter(html) {
  printQueue.push(html);
  if (!printing) runPrintQueue();
}
function runPrintQueue() {
  if (!printQueue.length) { printing = false; return; }
  printing = true;
  $('receipt').innerHTML = printQueue.shift();
  var finished = false;
  function done() {
    if (finished) return;
    finished = true;
    window.removeEventListener('afterprint', done);
    clearTimeout(fallback);
    setTimeout(runPrintQueue, 250);
  }
  window.addEventListener('afterprint', done);
  var fallback = setTimeout(done, 12000);
  setTimeout(function () { window.print(); }, 150);
}
/* The kitchen's copy: what to make, nothing about money. Prints as its own job after the customer slip. */
function kitchenHtml(o) {
  var lines = '';
  o.items.forEach(function (it) {
    lines += '<div class="l kl"><span>' + (isCancel(it) ? 'CANCEL ' : '') + esc(label(it)) + '</span><span>x' + it.q + '</span></div>';
    partsList(it).forEach(function (t) { lines += '<div class="l kl" style="padding-left:10px">&middot; ' + esc(t.toUpperCase()) + '</div>'; });
    if (hasMods(it)) it.mods.forEach(function (m) { lines += '<div class="l kl" style="padding-left:10px;font-weight:700">+ ' + esc(m.n).toUpperCase() + '</div>'; });
    if (it.note) lines += '<div class="l kl" style="padding-left:10px;font-weight:700">&raquo; ' + esc(it.note) + '</div>';
  });
  if (o.note) lines += '<div class="rule"></div><div class="l kl" style="font-weight:700">NOTE: ' + esc(o.note) + '</div>';
  return '<div class="rc kitchen' + (paper80 ? '' : ' narrow') + '">' +
    '<div class="sub">' + (o.remake ? 'REMAKE OF #' + pad(o.remake.no) + ' &middot; ' + esc(String(o.remake.why).toUpperCase()) : o.adj ? 'CHANGE TO #' + pad(o.adj.no) + ' &middot; ' + esc(String(o.adj.why).toUpperCase()) : 'KITCHEN') + '</div>' +
    '<div style="text-align:center;font-family:-apple-system,BlinkMacSystemFont,sans-serif;font-size:46px;font-weight:700;line-height:1.1">' + pad(o.no) + '</div>' +
    '<div class="l"><span>' + esc(o.time) + '</span><span>' + esc(String(channelLabel(o.channel)).toUpperCase()) + '</span></div>' +
    (o.svc ? '<div style="text-align:center;font-family:-apple-system,BlinkMacSystemFont,sans-serif;font-size:20px;font-weight:800;letter-spacing:2px;margin:4px 0">' + esc(String(o.svc).toUpperCase()) + (o.table ? ' &middot; TABLE ' + num(o.table) : '') + '</div>' : '') +
    (o.customer && o.customer !== 'Walk-in' ? '<div class="l"><span>FOR</span><span>' + esc(o.customer) + '</span></div>' : '') +
    (o.waiter ? '<div class="l"><span>WAITER</span><span>' + esc(o.waiter) + '</span></div>' : '') +
    '<div class="rule"></div>' + lines + '<div class="rule"></div>' +
    '<div class="l"><span>ITEMS</span><span>' + itemCount(o) + '</span></div>' +
    '</div>';
}
function printSlip(o, withKitchen) {
  sendToPrinter(slipHtml(o));
  if (withKitchen) kitchenSlipHere(o);
}
/* this till prints the kitchen's copy only while the kitchen has no printer of its own; either way
   the server hears of it, so no other device prints it again */
function kitchenSlipHere(o) {
  if (kitchenHere()) { sendToKitchen(kitchenHtml(o)); markKitchenPrinted(o); }
}
/* what was ordered, on the customer's paper: quantity, item, amount. Under a line: the price of one when there are more,
   what a deal holds, the add-ons with their own amount, the note, and the tax on that line (the user wants it on every item).
   priced false: the order slip, no amounts. */
function itemRows(o, priced, taxRate) {
  function lineTax(amt) {
    var t = Math.round((Math.abs(amt) * taxRate / 100 + 0.00000001) * 100) / 100;
    return money2(amt < 0 ? -t : t);
  }
  function row(cls, q, name, amt) {
    return '<div class="it' + cls + '"><span>' + q + '</span><span>' + name + '</span><span>' + (priced ? amt : '') + '</span></div>';
  }
  return row(' head', 'Qty', 'Item', 'Amount') + o.items.map(function (it) {
    var base = hasMods(it) ? it.bp : it.p;
    return row('', it.q, esc(label(it)), n0(base * it.q)) +
      (priced && it.q > 1 ? row(' sub-it', '', n0(base) + ' each', '') : '') +
      partsList(it).map(function (t) { return row(' sub-it', '', esc(t), ''); }).join('') +
      (hasMods(it) ? it.mods.map(function (m) { return row(' sub-it', '', '+ ' + (it.q > 1 ? it.q + '× ' : '') + esc(m.n), n0(m.p * it.q)); }).join('') : '') +
      (it.note ? row(' sub-it', '', esc(it.note), '') : '') +
      (taxRate ? row(' sub-it tax', '', 'Tax ' + esc(taxRate) + '%', lineTax(it.p * it.q)) : '');
  }).join('') + (o.note ? '<div class="it-note">Note: ' + esc(o.note) + '</div>' : '');
}
function slipHtml(o) {
  return ('<div class="rc bill' + (paper80 ? '' : ' narrow') + '">' +
    '<div class="brand">' + esc(BRAND.wordmark) + '</div>' +
    '<div class="sub">ORDER SLIP &middot; NOT A RECEIPT</div>' +
    '<div class="rule"></div>' +
    '<div style="text-align:center;margin:6px 0 2px;font-family:-apple-system,BlinkMacSystemFont,sans-serif;font-size:11px;letter-spacing:2px">ORDER NUMBER</div>' +
    '<div style="text-align:center;font-family:-apple-system,BlinkMacSystemFont,sans-serif;font-size:46px;font-weight:700;line-height:1.1">' + pad(o.no) + '</div>' +
    '<div class="rule"></div>' + itemRows(o) + '<div class="rule"></div>' +
    '<div class="tot"><span>TO PAY</span><span>' + n0(o.total) + ' PKR</span></div>' +
    '<div class="l" style="margin-top:5px"><span>TIME</span><span>' + esc(o.time) + '</span></div>' +
    (o.customer && o.customer !== 'Walk-in' ? '<div class="l"><span>NAME</span><span>' + esc(o.customer) + '</span></div>' : '') +
    (o.svc ? '<div class="l"><span>SERVICE</span><span>' + esc(String(o.svc).toUpperCase()) + (o.table ? ' &middot; TABLE ' + num(o.table) : '') + '</span></div>' : '') +
    (o.waiter ? '<div class="l"><span>WAITER</span><span>' + esc(o.waiter) + '</span></div>' : '') +
    '<div class="rule"></div>' +
    '<div style="text-align:center;font-family:-apple-system,BlinkMacSystemFont,sans-serif;font-size:12px;font-weight:600;letter-spacing:1px;margin:8px 0 4px">PAYMENT PENDING</div>' +
    '<div style="text-align:center;font-size:10px">Please settle at the counter.<br>A full receipt follows on payment.</div>' +
    '<div class="thanks">' + hiName(o) + '<div>Thank you for your order.</div></div>' +
    '</div>');
}
function printReceipt(o, withKitchen) {
  sendToPrinter(receiptHtml(o));
  if (withKitchen) kitchenSlipHere(o);
}
function printCustomerBill(o, method) {
  sendToPrinter(customerBillHtml(o, method || o.payment));
}
function customerBillHtml(o, method) {
  var unpaid = o.payment === 'Unpaid';
  var pay = method || (unpaid ? 'Cash' : o.payment);
  var disc = num(o.discount);
  if (unpaid && num(o.discountPct)) {
    var sale0 = 0; o.items.forEach(function (it) { sale0 += it.p * it.q; });
    disc = Math.round(sale0 * Math.min(100, Math.max(0, num(o.discountPct))) / 100);
  }
  var taxInfo = null, total = num(o.total), sub = num(o.sub);
  if (TAX.enabled) {
    if (unpaid) {
      taxInfo = TAX.compute(o.items, disc, pay);
      total = taxInfo.total; sub = taxInfo.sale;
    } else if (o.tax) {
      taxInfo = { rate: o.tax.rate, tax: o.tax.tax, sale: o.tax.sale != null ? o.tax.sale : sub };
    }
  }
  var lines = '';
  if (TAX.enabled) lines += '<div class="l"><span>SUBTOTAL</span><span>' + n0(sub) + '</span></div>';
  if (disc > 0 || (TAX.enabled && disc < 0)) lines += '<div class="l"><span>' + (TAX.enabled ? 'DISCOUNT' + (o.deal ? ' · ' + esc(dealText(o)) : '') : (o.deal ? esc(dealText(o)) : 'Discount')) + (o.discountPct ? ' (' + o.discountPct + '%)' : '') + '</span><span>' + (disc < 0 ? '+' : '-') + n0(Math.abs(disc)) + '</span></div>';
  if (TAX.enabled && TAX.showLine && taxInfo) lines += '<div class="l"><span>TAX ' + esc(taxInfo.rate) + '%</span><span>' + money2(taxInfo.tax) + '</span></div>';
  return ('<div class="rc bill' + (paper80 ? '' : ' narrow') + '">' +
    '<div class="brand">' + esc(BRAND.wordmark) + '</div><div class="sub">' + esc(BRAND.tagline) + '</div>' +
    '<div class="rule"></div>' +
    '<div class="l"><span>ORDER</span><span>#' + pad(o.no) + '</span></div>' +
    '<div class="l"><span>DATE</span><span>' + esc(o.date) + '</span></div>' +
    '<div class="l"><span>TIME</span><span>' + esc(o.time) + '</span></div>' +
    (o.channel !== 'Counter' ? '<div class="l"><span>CHANNEL</span><span>' + esc(String(o.channel).toUpperCase()) + '</span></div>' : '') +
    (o.svc ? '<div class="l"><span>SERVICE</span><span>' + esc(String(o.svc).toUpperCase()) + (o.table ? ' &middot; TABLE ' + num(o.table) : '') + '</span></div>' : '') +
    (o.table ? '<div class="l"><span>TABLE</span><span>' + num(o.table) + '</span></div>' : '') +
    (o.customer && o.customer !== 'Walk-in' ? '<div class="l"><span>NAME</span><span>' + esc(o.customer) + '</span></div>' : '') +
    '<div class="rule"></div>' + itemRows(o, true, TAX.showLine && taxInfo ? Number(taxInfo.rate) : 0) + '<div class="rule"></div>' + (lines ? lines + '<div class="rule"></div>' : '') +
    '<div class="tot"><span>' + (unpaid ? 'TO PAY' : 'TOTAL') + '</span><span>' + n0(total) + ' PKR</span></div>' +
    (unpaid
      ? '<div class="l" style="margin-top:5px"><span>PAY BY</span><span>' + esc(String(pay).toUpperCase()) + '</span></div>' +
        '<div style="text-align:center;font-family:-apple-system,BlinkMacSystemFont,sans-serif;font-size:12px;font-weight:600;letter-spacing:1px;margin:8px 0 4px">PAYMENT PENDING</div>' +
        '<div style="text-align:center;font-size:10px">Please settle at the counter.</div>'
      : o.payment === 'Credit' && o.credit
        ? '<div class="l" style="margin-top:5px;font-weight:700"><span>ON CREDIT</span><span>' + esc(String(o.credit.name).toUpperCase()) + '</span></div>' +
          '<div style="text-align:center;font-size:10px;margin-top:4px">Added to ' + esc(o.credit.name) + '\'s credit. Settled at month end.</div>'
        : '<div class="l" style="margin-top:5px"><span>PAID BY</span><span>' + esc(String(o.payment).toUpperCase()) + '</span></div>' +
        (o.payment === 'Cash' && o.cash && o.cash.got ? '<div class="l"><span>CASH RECEIVED</span><span>' + n0(o.cash.got) + '</span></div>' +
          '<div class="l" style="font-weight:700"><span>CHANGE</span><span>' + n0(o.cash.back) + '</span></div>' : '')) +
    (o.visit && LOYALTY ? '<div class="l" style="font-size:10px"><span>VISIT ' + o.visit + '</span><span>' + (o.reward ? 'free ' + esc(o.reward) + ' today' : (LOYALTY.every - o.visit % LOYALTY.every) + ' more to a free ' + esc(LOYALTY.item)) + '</span></div>' : '') +
    (o.waiter ? '<div class="l"><span>SERVED BY</span><span>' + esc(o.waiter) + '</span></div>' : '') +
    '<div class="rule"></div>' + thanksHtml(o) + '</div>');
}
function receiptHtml(o) {
  return customerBillHtml(o, o.payment);
}
function findOrder(id) {
  id = Number(id);
  for (var i = 0; i < orders.length; i++) if (Number(orders[i].id) === id) return orders[i];
  return null;
}
function reprint(id) { var o = findOrder(id); if (o) printReceipt(o); }
function payMethodDue(o) {
  if (!o) return 0;
  if (o.payment !== 'Unpaid') return num(o.total);
  var sale = 0; o.items.forEach(function (it) { sale += it.p * it.q; });
  var disc = num(o.discount);
  if (num(o.discountPct)) disc = Math.round(sale * Math.min(100, Math.max(0, num(o.discountPct))) / 100);
  return TAX.enabled ? TAX.compute(o.items, disc, orderPayMethod(o)).total : Math.max(0, sale - disc);
}
function askPayMethod(id, mode) {
  var o = findOrder(id); if (!o) return;
  var unpaid = o.payment === 'Unpaid';
  if (mode !== 'bill' && mode !== 'pay' && mode !== 'reprint') mode = unpaid ? 'pay' : 'reprint';
  if (mode === 'pay') paidAsk = { id: id, pct: Math.min(100, Math.max(0, num(o.discountPct))) };
  var due = payMethodDue(o);
  var who = (o.customer && o.customer !== 'Walk-in') ? esc(o.customer) : 'Walk-in';
  var kick = mode === 'pay' ? 'Mark as paid' : 'Customer bill';
  var head = mode === 'pay' ? 'How was this paid?' : 'Print customer bill as';
  var hint = mode === 'pay'
    ? 'Tap a method, then choose any discount before the receipt prints'
    : (unpaid
      ? 'Tap a method, then choose any discount. Order stays unpaid until you mark paid.'
      : 'Tap a method, then choose any discount before the bill prints');
  openModal(
    '<div class="paid-sheet">' +
      '<div class="paid-hero">' +
        '<p class="paid-kicker">' + kick + '</p>' +
        '<h2 id="modalTitle" class="paid-title">Order <span class="num">#' + pad(o.no) + '</span></h2>' +
        '<p class="paid-meta">' + who + (o.table ? ' · Table ' + num(o.table) : '') + (o.svc ? ' · ' + esc(o.svc) : '') + '</p>' +
        '<div class="paid-sub"><span>Amount</span><b class="num">' + n0(due) + '</b></div>' +
      '</div>' +
      '<div class="paid-block">' +
        '<div class="paid-block-h">' + head + '</div>' +
        '<p class="paid-hint">' + hint + '</p>' +
        '<div class="pay-pick">' + ['Cash', 'Card', 'Transfer'].concat(mode === 'pay' && !o.deal ? ['Credit'] : []).map(function (m) {
          return '<button type="button" class="pay-opt pay-opt-solo' + (mode === 'reprint' && o.payment === m ? ' on' : '') + '" data-act="pay-method" data-mode="' + mode + '" data-v="' + m + '" data-id="' + o.id + '">' +
            '<span class="pay-opt-m">' + m + '</span></button>';
        }).join('') + '</div>' +
      '</div>' +
      '<button type="button" class="btn quiet paid-cancel" data-act="close-modal">Cancel</button>' +
    '</div>',
  'paid-modal');
}
function askReprint(id) {
  var o = findOrder(id);
  askPayMethod(id, o && o.payment === 'Unpaid' ? 'bill' : 'reprint');
}
function payMethodBy(id, method, mode) {
  if (method === 'Credit' && mode === 'pay') { askCredit(function (p) { markCredit(id, p); }); return; }
  var o = findOrder(id); if (!o || ['Cash', 'Card', 'Transfer'].indexOf(method) < 0) return;
  if (mode !== 'pay' && mode !== 'bill' && mode !== 'reprint') {
    mode = o.payment === 'Unpaid' ? 'bill' : 'reprint';
  }
  /* Paid / Reprint: method → discount → print (unpaid reprint never marks paid) */
  if (mode === 'pay' || mode === 'bill' || mode === 'reprint') {
    if (o.deal && method !== 'Card') { toast(o.deal.bank + ' card deal: order #' + pad(o.no) + ' can only be paid by card'); return; }
    if (!paidAsk || paidAsk.id !== id) paidAsk = { id: id, pct: Math.min(100, Math.max(0, num(o.discountPct))) };
    paidAsk.mode = mode;
    paidAsk.method = method;
    if (o.deal) { paidAsk.deal = copy(o.deal); paidAsk.pct = num(o.deal.pct); }
    else paidAsk.deal = null;
    openPaidDiscount();
    return;
  }
}
function reprintBy(id, method) { payMethodBy(id, method, 'reprint'); }
function reslip(id) { var o = findOrder(id); if (o) printSlip(o); }
/* ---- Changing an order after it is punched (12 Oct 2026). Every change needs a reason and is kept with who and when.
   An unpaid order is changed in place (edits[] on the order). A paid order is never rewritten: the change becomes a linked
   adjustment order (adj {of, no, why}) with the added lines at their price and the removed lines at a negative price, so the
   money, the refund or the extra charge, and the kitchen all see exactly what moved. The server's till watcher clips the
   counter camera at the moment of each change and lists it on the exceptions page. ---- */
var chg = null;
var CHANGE_WHY = ['Customer changed mind', 'Wrong item punched', 'Item not available', 'Added later', 'Other'];
var CANCEL_WHY = ['Customer changed mind', 'Wrong item punched', 'Item not available', 'Other'];
function lineKey(it) { var k = [it.n, it.c, (it.mods || []).map(function (m) { return m.n; }).join('+'), it.note || '', it.free ? 'free' : ''].join('|'); return hasParts(it) ? k + '|' + partsSig(it) : k; }
function isCancel(it) { return !!(it.cancel || it.p < 0); }
function liveAdjustments(o) { return orders.filter(function (x) { return x.adj && x.adj.of === o.id; }).sort(function (a, b) { return a.id - b.id; }); }
function effectiveItems(o) {
  /* what the customer has after every change so far: the original lines plus the adjustments' added lines, minus their cancels */
  var items = copy(o.items);
  liveAdjustments(o).forEach(function (a) {
    a.items.forEach(function (it) {
      var k = lineKey(it), cur = null; items.forEach(function (c) { if (lineKey(c) === k) cur = c; });
      if (isCancel(it)) { if (cur) { cur.q -= it.q; if (cur.q <= 0) items.splice(items.indexOf(cur), 1); } }
      else if (cur) cur.q += it.q; else { var x = copy(it); delete x.cancel; items.push(x); }
    });
  });
  return items;
}
function askChange(id) {
  var o = findOrder(id); if (!o || o.remake || o.adj) return;
  chg = { id: id, items: effectiveItems(o), pay: '', cat: 'All', cancels: {}, pendingCancel: null, cancelPick: '' };
  showTab('change');
  renderChange();
}
function closeChangePage() {
  chg = null;
  if ($('chgPanel')) $('chgPanel').classList.remove('open');
  document.body.style.overflow = '';
  showTab('orders');
}
function chgQty(m) {
  var n = 0;
  chg.items.forEach(function (c) { if (c.n === m.n && c.c === m.c) n += c.q; });
  return n;
}
function chgCancelWhyText(c) {
  if (!c) return '';
  return c.why === 'Other' ? txt(c.other || '', 60).trim() || 'Other' : c.why;
}
function chgWhySummary(d) {
  var parts = [];
  d.removed.forEach(function (it) {
    var w = chgCancelWhyText(chg.cancels[lineKey(it)]);
    parts.push(label(it) + ': ' + (w || 'Cancelled'));
  });
  if (d.added.length) parts.push('Added later');
  return parts.join('; ');
}
function askCancelWhy(i) {
  var it = chg.items[i]; if (!it) return;
  chg.pendingCancel = i;
  chg.cancelPick = '';
  openModal('<h2 id="modalTitle">Why cancel ' + esc(label(it)) + '?</h2>' +
    '<p class="deal-note">This comes off the order. Pick why for this item.</p>' +
    '<div class="chips tight" id="chgCancelWhy">' + CANCEL_WHY.map(function (w) {
      return '<button type="button" data-act="chg-cancel-why" data-v="' + w + '">' + w + '</button>';
    }).join('') + '</div>' +
    '<input type="text" id="chgCancelOther" class="hidden" maxlength="60" placeholder="Say what happened" aria-label="Other reason">' +
    '<div class="modal-actions"><button type="button" class="btn secondary" data-act="chg-cancel-abort">Keep item</button>' +
    '<button type="button" class="btn primary" data-act="chg-cancel-go" id="chgCancelGo" disabled>Remove</button></div>');
}
function pickCancelWhy(v) {
  if (!chg || chg.pendingCancel == null) return;
  chg.cancelPick = v;
  [].forEach.call(document.querySelectorAll('#chgCancelWhy button'), function (b) {
    b.classList.toggle('on', b.getAttribute('data-v') === v);
  });
  if ($('chgCancelOther')) {
    $('chgCancelOther').classList.toggle('hidden', v !== 'Other');
    if (v === 'Other') $('chgCancelOther').focus();
  }
  if ($('chgCancelGo')) $('chgCancelGo').disabled = false;
}
function confirmCancelWhy() {
  if (!chg || chg.pendingCancel == null || !chg.cancelPick) return;
  var why = chg.cancelPick, other = '';
  if (why === 'Other') {
    other = txt(($('chgCancelOther') && $('chgCancelOther').value) || '', 60).trim();
    if (!other) { toast('Say what happened'); return; }
  }
  applyCancelUnit(chg.pendingCancel, why, other);
}
function applyCancelUnit(i, why, other) {
  var it = chg.items[i]; if (!it) { closeModal(); return; }
  var k = lineKey(it);
  if (!chg.cancels[k]) chg.cancels[k] = { why: why, other: other || '', q: 0, n: label(it) };
  chg.cancels[k].why = why;
  chg.cancels[k].other = other || '';
  chg.cancels[k].q += 1;
  it.q -= 1;
  if (it.q <= 0) chg.items.splice(i, 1);
  chg.pendingCancel = null;
  chg.cancelPick = '';
  closeModal();
  renderChange();
}
function clearCancelCredit(it, by) {
  var k = lineKey(it), c = chg.cancels[k];
  if (!c) return;
  c.q -= by;
  if (c.q <= 0) delete chg.cancels[k];
}
function changeDiff(o) {
  var before = {}, after = {}, added = [], removed = [];
  effectiveItems(o).forEach(function (it) { before[lineKey(it)] = it; });
  chg.items.forEach(function (it) { after[lineKey(it)] = it; });
  Object.keys(after).forEach(function (k) { var a = after[k], b = before[k]; if (!b) added.push(copy(a)); else if (a.q > b.q) { var x = copy(a); x.q = a.q - b.q; added.push(x); } });
  Object.keys(before).forEach(function (k) { var b = before[k], a = after[k]; if (!a) removed.push(copy(b)); else if (b.q > a.q) { var x = copy(b); x.q = b.q - a.q; removed.push(x); } });
  var delta = 0; added.forEach(function (it) { delta += it.p * it.q; }); removed.forEach(function (it) { delta -= it.p * it.q; });
  return { added: added, removed: removed, delta: delta, text: added.map(function (it) { return '+' + it.q + ' ' + label(it); }).concat(removed.map(function (it) { return '-' + it.q + ' ' + label(it); })).join(', ') };
}
/* how many of each line the order already had: what is over that is new, and only the new can take a note */
function chgBeforeQ(o) {
  var bq = {};
  effectiveItems(o).forEach(function (it) { var k = lineKey(it); bq[k] = (bq[k] || 0) + it.q; });
  return bq;
}
function chgNewQ(i) {
  var o = chg && findOrder(chg.id), it = chg && chg.items[i]; if (!o || !it) return 0;
  return Math.max(0, it.q - (chgBeforeQ(o)[lineKey(it)] || 0));
}
/* two lines with the same item, add-ons and note become one, so the change is counted once */
function chgMerge() {
  var seen = {}, out = [];
  chg.items.forEach(function (it) { var k = lineKey(it); if (seen[k]) seen[k].q += it.q; else { seen[k] = it; out.push(it); } });
  chg.items = out;
}
/* the note is set on a copy of just the new ones; the order's own ones stay as they were */
function chgNoteOpen(i) {
  var it = chg && chg.items[i], n = chgNewQ(i); if (!it || !n) return;
  var t = copy(it); t.q = n;
  chg.noteFor = { i: i, k: lineKey(it), q: n, tmp: [t] };
  openLineNote(0, chg.noteFor.tmp, 'chg', n === it.q ? '' : n === 1 ? 'the new one' : 'the ' + n + ' new');
}
function chgNoteApply(clear) {
  var f = chg && chg.noteFor; if (!f) return;
  chg.noteFor = null;
  var it = chg.items[f.i]; if (!it || lineKey(it) !== f.k || it.q < f.q) return;
  if (clear) { setLineMods(0, [], f.tmp); setLineNote(0, '', f.tmp); }
  else { setLineParts(0, partsFromModal(), f.tmp); setLineMods(0, modsFromModal(), f.tmp); setLineNote(0, noteFromModal(), f.tmp); }
  it.q -= f.q;
  chg.items.splice(f.i + 1, 0, f.tmp[0]);
  if (it.q <= 0) chg.items.splice(f.i, 1);
  chgMerge();
  renderChange();
}
function chgNoteWord(it, n) {
  var some = addonsFor(it).length ? 'Add-ons or a note' : choiceParts(it).length ? choiceParts(it).map(function (p) { return p.c; }).join(', ') + ' or a note' : 'Add a note';
  if (n < it.q) return some + ' for the new ' + (n === 1 ? 'one' : n);
  return it.note || hasMods(it) ? 'Change the note' : some;
}
function renderChange() {
  if (!chg || !$('tabChange')) return;
  var o = findOrder(chg.id); if (!o) { closeChangePage(); return; }
  var bq = chgBeforeQ(o);
  var tileScroll = $('chgTiles') ? $('chgTiles').scrollTop : 0;
  var d = changeDiff(o), paid = o.payment !== 'Unpaid', mv = Math.round(d.delta * (100 - Math.min(100, Math.max(0, num(o.discountPct)))) / 100);
  if (paid && TAX.enabled) mv = TAX.compute([{ p: d.delta, q: 1 }], Math.round(d.delta * Math.min(100, Math.max(0, num(o.discountPct))) / 100), chg.pay || (o.deal ? 'Card' : o.payment)).total;
  $('chgNoLbl').textContent = '#' + pad(o.no);
  $('chgNote').textContent = paid
    ? 'Paid order: extras and refunds ring as their own line. Removing an item asks why straight away.'
    : me && me.dev ? 'Not paid yet: the kitchen and the till get the change as soon as you apply it. Removing an item asks why straight away.'
    : 'Not paid yet: this updates the order and prints a change slip. Removing an item asks why straight away.';
  var list = '', cancelKeys = Object.keys(chg.cancels || {});
  chg.items.forEach(function (it, i) {
    var nq = Math.max(0, it.q - (bq[lineKey(it)] || 0));
    list += '<div class="line' + (nq ? ' chg-added' : '') + '"><span class="line-sn num" aria-hidden="true">' + (i + 1) + '</span><div class="line-info"><div class="line-name">' + esc(label(it)) + modsText(it) +
      (nq ? ' <span class="chg-new">' + (nq === it.q ? 'New' : '+' + nq + ' new') + '</span>' : '') + '</div>' +
      (hasParts(it) ? '<div class="line-parts">' + esc(partsText(it)) + '</div>' : '') + (it.note ? '<div class="line-note">' + esc(it.note) + '</div>' : '') +
      (nq ? '<button type="button" class="line-note-btn" data-act="chg-note" data-i="' + i + '">' + esc(chgNoteWord(it, nq)) + '</button>' : '') + '</div>' +
      '<div class="stepper"><button type="button" data-act="chg-dec" data-i="' + i + '" aria-label="One less ' + esc(label(it)) + '">\u2212</button><b>' + it.q + '</b><button type="button" data-act="chg-inc" data-i="' + i + '" aria-label="One more ' + esc(label(it)) + '">+</button></div>' +
      '<div class="line-total">' + n0(it.p * it.q) + '</div></div>';
  });
  if (cancelKeys.length) {
    list += '<p class="deal-tier"><b>Cancelled</b></p>';
    cancelKeys.forEach(function (k) {
      var c = chg.cancels[k];
      list += '<div class="line chg-cancel-line"><span class="line-sn" aria-hidden="true"></span><div class="line-info"><div class="line-name">' + esc(c.n || k) + '</div>' +
        '<div class="line-note">' + esc(chgCancelWhyText(c)) + (c.q > 1 ? ' · ×' + c.q : '') + '</div></div></div>';
    });
  }
  $('chgList').innerHTML = list || '<div class="cart-empty"><div class="scribble">nothing left on the order</div></div>';
  var cat = chg.cat || 'All', cats = '<button type="button" data-act="chg-cat" data-v="All"' + (cat === 'All' ? ' class="on"' : '') + '>All</button>';
  categories().forEach(function (c) {
    cats += '<button type="button" data-act="chg-cat" data-v="' + esc(c) + '"' + (cat === c ? ' class="on"' : '') + '>' + esc(c) + '</button>';
  });
  $('chgCats').innerHTML = cats;
  var tiles = '';
  MENU.forEach(function (m, i) {
    if (cat !== 'All' && m.c !== cat) return;
    var n = chgQty(m), out = isOut(m);
    tiles += '<button type="button" class="tile' + (out ? ' out' : '') + '" data-act="chg-add" data-i="' + i + '" aria-label="' + (out ? 'Out today: ' : 'Add ') + esc(label(m)) + ', ' + m.p + ' rupees">' +
      '<span class="tile-ph">' + picImg(m, 'width="320" height="320"') + (out ? '<i class="out-tag">Out today</i>' : '') +
      '<b class="qty' + (n ? '' : ' hidden') + '">' + n + '</b></span>' +
      '<span class="tile-name">' + esc(m.n) + '</span>' +
      '<span class="tile-meta"><span class="tile-cat">' + esc(m.c) + '</span><span class="tile-price">' + n0(m.p) + '</span></span></button>';
  });
  $('chgTiles').innerHTML = tiles;
  $('chgTiles').scrollTop = tileScroll;
  var showPay = !!(paid && mv);
  $('chgPayWrap').classList.toggle('hidden', !showPay);
  if (showPay) {
    $('chgPayLbl').innerHTML = '<b>' + (mv > 0 ? 'Collect the extra by' : 'Refund by') + '</b>';
    $('chgPay').innerHTML = ['Cash', 'Card', 'Transfer'].map(function (m) {
      return '<button type="button" data-act="chg-pay" data-v="' + m + '"' + (chg.pay === m ? ' class="on"' : '') + '>' + m + '</button>';
    }).join('');
  }
  var deltaLbl = (d.text ? d.text : 'No change yet') + (o.discountPct ? ' (at ' + o.discountPct + '% off)' : '');
  $('chgDeltaText').textContent = deltaLbl;
  $('chgDelta').textContent = (mv > 0 ? '+' : '') + n0(mv);
  $('chgApplyLbl').textContent = paid ? 'Ring the change' : 'Apply the change';
  $('chgBarText').textContent = d.text ? 'Review change' : 'Order #' + pad(o.no);
  $('chgBarDelta').textContent = (mv > 0 ? '+' : '') + n0(mv) + ' PKR';
}
function changeQty(i, by) {
  var it = chg.items[i]; if (!it) return;
  if (by < 0 && chgNewQ(i) > 0) {   /* one just added here: taking it back off is not a cancel */
    it.q -= 1; if (it.q <= 0) chg.items.splice(i, 1);
    renderChange(); return;
  }
  if (by < 0) { askCancelWhy(i); return; }
  it.q += by;
  clearCancelCredit(it, by);
  renderChange();
}
function changeAdd(i) {
  var m = MENU[i]; if (!m) return;
  if (isOut(m)) { toast(outOwn(m) ? m.n + ' is out today' : m.n + ': something in it is out today'); return; }
  var line = newLine(m), sig = partsSig(line), found = null;
  chg.items.forEach(function (c) { if (c.n === m.n && c.c === m.c && !c.note && !hasMods(c) && !c.free && partsSig(c) === sig) found = c; });
  if (found) { found.q++; clearCancelCredit(found, 1); }
  else chg.items.push(line);
  renderChange();
}
function changeSlipHtml(o, d, adjNo) {
  var lines = '';
  function partLines(it) { return partsList(it).map(function (t) { return '<div class="l kl" style="padding-left:10px">&middot; ' + esc(t.toUpperCase()) + '</div>'; }).join(''); }
  d.added.forEach(function (it) { lines += '<div class="l kl"><span>ADD ' + esc(label(it)) + modsText(it) + '</span><span>x' + it.q + '</span></div>' + partLines(it) + (it.note ? '<div class="l kl" style="padding-left:10px;font-weight:700">&raquo; ' + esc(it.note) + '</div>' : ''); });
  d.removed.forEach(function (it) {
    var w = chgCancelWhyText(chg.cancels[lineKey(it)]);
    lines += '<div class="l kl"><span>CANCEL ' + esc(label(it)) + modsText(it) + '</span><span>x' + it.q + '</span></div>' + partLines(it) +
      (w ? '<div class="l kl" style="padding-left:10px;font-weight:700">&raquo; ' + esc(w) + '</div>' : '') +
      (it.note ? '<div class="l kl" style="padding-left:10px;font-weight:700">&raquo; ' + esc(it.note) + '</div>' : '');
  });
  return '<div class="rc kitchen' + (paper80 ? '' : ' narrow') + '"><div class="sub">CHANGE TO #' + pad(o.no) + (adjNo ? ' &middot; RUNG AS #' + pad(adjNo) : '') + '</div>' +
    '<div style="text-align:center;font-family:-apple-system,BlinkMacSystemFont,sans-serif;font-size:46px;font-weight:700;line-height:1.1">' + pad(o.no) + '</div>' +
    '<div class="l"><span>' + esc(timeNow()) + '</span><span>CHANGE</span></div>' +
    (o.customer && o.customer !== 'Walk-in' ? '<div class="l"><span>FOR</span><span>' + esc(o.customer) + '</span></div>' : '') +
    '<div class="rule"></div>' + lines + '<div class="rule"></div></div>';
}
function applyChange(okId) {
  var o = findOrder(chg.id); if (!o) return;
  var d = changeDiff(o), why = chgWhySummary(d);
  if (!d.added.length && !d.removed.length) { toast('Nothing has changed'); return; }
  if (d.removed.length) {
    for (var ri = 0; ri < d.removed.length; ri++) {
      var rk = lineKey(d.removed[ri]), rc = chg.cancels[rk];
      if (!rc || !chgCancelWhyText(rc) || rc.q < d.removed[ri].q) { toast('Say why for each cancelled item'); return; }
    }
  }
  if (!why) { toast('Say why'); return; }
  if (!chg.items.length && o.payment === 'Unpaid') { toast('To take everything off, void the order instead'); return; }
  var paid = o.payment !== 'Unpaid', entry = { at: nowMs(), by: whoName(), why: why, was: o.total, d: txt(d.text, 100) };
  if (!paid) {
    var sub = 0, cogs = 0, pct = num(o.discountPct);
    chg.items.forEach(function (c) { sub += c.p * c.q; cogs += (c.k + (o.channel === 'Foodpanda' ? DELIVERY_PKG : 0)) * c.q; });
    var disc = Math.round(sub * Math.min(100, Math.max(0, pct)) / 100), newTotal = Math.max(0, sub - disc);
    if (newTotal < o.total && needsOk('reduce') && !okId) {
      approve('reduce', o.id, o.total - newTotal, 'Take off #' + pad(o.no) + ': ' + txt(d.text, 50), function (k) { applyChange(k); });
      return;
    }
    if (okId) o.ok = okId;
    o.items = copy(chg.items); o.sub = sub; o.discount = disc; o.total = Math.max(0, sub - disc); o.cogs = cogs;
    applyOrderTax(o);
    entry.now = o.total; o.edits = (o.edits || []).concat([entry]).slice(-20);
    if (o.servedAt && d.added.length) { delete o.servedAt; delete o.servedBy; }   /* something new to make: back on the pass */
    stamp(o); commit('orders', o.id);
    if (!(me && me.dev)) {   /* a waiter's tablet prints nothing: the kitchen printer, or the till, prints the change */
      if (kitchenHere()) { sendToKitchen(changeSlipHtml(o, d, 0)); markKitchenPrinted(o); }
      markSlipPrinted(o);
    }
    if (chg.fromCart) resetOrderForm();   /* the cart went onto this order */
    closeChangePage(); refreshAll(); toast(me && me.dev ? 'Order #' + pad(o.no) + ' changed. The kitchen and the till get the change.' : 'Order #' + pad(o.no) + ' changed');
    return;
  }
  var pctNow = Math.min(100, Math.max(0, num(o.discountPct))), moves = Math.round(d.delta * (100 - pctNow) / 100);
  if (TAX.enabled) moves = TAX.compute([{ p: d.delta, q: 1 }], Math.round(d.delta * pctNow / 100), chg.pay || (o.deal ? 'Card' : o.payment)).total;
  if (moves && !chg.pay) { toast(moves > 0 ? 'How is the extra being paid?' : 'How is the refund going back?'); return; }
  if (o.deal && moves && chg.pay !== 'Card') { toast(o.deal.bank + ' card deal: the difference must go by card'); return; }
  var items = d.added.map(function (it) { var x = copy(it); delete x.free; return x; }).concat(d.removed.map(function (it) { var x = copy(it); x.p = -x.p; x.k = 0; x.cancel = true; delete x.bp; return x; }));
  var sub = 0, cogs = 0, pct = Math.min(100, Math.max(0, num(o.discountPct)));
  items.forEach(function (it) { sub += it.p * it.q; if (!isCancel(it)) cogs += (it.k + (o.channel === 'Foodpanda' ? DELIVERY_PKG : 0)) * it.q; });
  var disc = Math.round(sub * pct / 100), total = sub - disc;   /* the customer paid the original at this discount, so the difference moves at it too */
  if (TAX.enabled) total = TAX.compute(items, disc, chg.pay || (o.deal ? 'Card' : o.payment)).total;
  if (!total) chg.pay = '';
  if (isRole('waiter')) { toast('This order is paid. The till manager changes it.'); return; }
  if (total < 0 && needsOk('refund') && !okId) {
    approve('refund', o.id, -total, 'Refund ' + money(-total) + ' on #' + pad(o.no) + ': ' + why, function (k) { applyChange(k); });
    return;
  }
  seq++;
  var a = { no: seq, id: newId(), date: localeDay(), iso: isoNow(), time: timeNow(), items: items, sub: sub, discount: disc, discountPct: pct, total: total, cogs: cogs,
    channel: o.channel, payment: total ? chg.pay : (o.deal ? 'Card' : 'Cash'), customer: o.customer, adj: { of: o.id, no: o.no, why: why }, u: nowMs() };
  applyOrderTax(a);
  if (o.deal) a.deal = copy(o.deal);
  if (okId) a.ok = okId;
  if (o.table) a.table = o.table;
  if (o.waiter) a.waiter = o.waiter; if (o.phone) a.phone = o.phone; if (o.svc) a.svc = o.svc; if (who) a.by = who;
  a.paidAt = timeNow(); a.paidDate = localeDay(); a.paidIso = isoNow();
  orders.push(a); commit('orders', a.id);
  entry.now = o.total + total; entry.adjNo = a.no; o.edits = (o.edits || []).concat([entry]).slice(-20); stamp(o); commit('orders', o.id);
  var kHere = kitchenHere();
  if (kHere && lanOn()) { sendToKitchen(changeSlipHtml(o, d, a.no)); if (d.delta) sendToPrinter(receiptHtml(a)); }   /* the kitchen's part to the kitchen, the receipt here */
  else { var outHtml = (kHere ? changeSlipHtml(o, d, a.no) : '') + (d.delta ? receiptHtml(a) : ''); if (outHtml) sendToPrinter(outHtml); }
  if (kHere) markKitchenPrinted(o);
  closeChangePage(); refreshAll();
  toast(total > 0 ? 'Extra ' + money(total) + ' collected by ' + chg_payWord(a.payment) + ' as #' + pad(a.no) : total < 0 ? 'Refund ' + money(-total) + ' by ' + chg_payWord(a.payment) + ' as #' + pad(a.no) : 'Change rung as #' + pad(a.no));
}
function chg_payWord(m) { return String(m).toLowerCase(); }
function askRemake(id) {
  var o = findOrder(id); if (!o) return;
  openModal(
    '<div class="remake-sheet">' +
      '<h2 id="modalTitle">Remake from <span class="num">#' + pad(o.no) + '</span></h2>' +
      '<p class="deal-note">Tick what goes back to the kitchen. It is rung at zero against the original.</p>' +
      '<div class="paid-block-h">Select items</div>' +
      '<div class="pick remake-pick" id="remakeLines">' + o.items.map(function (it, i) {
        return '<label><span>' + esc(label(it)) + modsText(it) + (it.q > 1 ? ' ×' + it.q : '') + '</span>' +
          '<input type="checkbox" value="' + i + '" aria-label="' + esc(label(it)) + '"></label>';
      }).join('') + '</div>' +
      '<div class="paid-block-h">Why</div>' +
      '<div class="chips remake-why" id="remakeWhy" role="radiogroup" aria-label="Reason">' +
        ['Undercooked', 'Overcooked', 'Wrong item', 'Cold', 'Dropped', 'Customer changed mind', 'Other'].map(function (w) {
          return '<button type="button" data-chip="' + w + '" data-remake-why="1">' + w + '</button>';
        }).join('') +
      '</div>' +
      '<div class="modal-actions">' +
        '<button type="button" class="btn secondary" data-act="close-modal">Cancel</button>' +
        '<button type="button" class="btn primary" data-act="remake-send" data-id="' + o.id + '">Send to the kitchen</button>' +
      '</div>' +
    '</div>',
  'remake-modal');
}
function sendRemake(id, okId, kept) {
  var o = findOrder(id); if (!o) return;
  var picked, why;
  if (kept) { picked = kept.picked; why = kept.why; }
  else {
    picked = [].map.call(document.querySelectorAll('#remakeLines input:checked'), function (inp) { return o.items[+inp.value]; }).filter(Boolean);
    var whyB = document.querySelector('#remakeWhy button.on'); why = whyB ? whyB.getAttribute('data-chip') : '';
  }
  if (!picked.length) { toast('Select the item being remade'); return; }
  if (!why) { toast('Select why'); return; }
  var cogs = 0, items = picked.map(function (it) { var r = copy(it); r.p = 0; delete r.bp; delete r.free; delete r.cancel; cogs += r.k * r.q; return r; });
  if (needsOk('remake') && !okId) {
    approve('remake', o.id, cogs, 'Remake from #' + pad(o.no) + ': ' + why, function (k) { sendRemake(id, k, { picked: picked, why: why }); });
    return;
  }
  seq++;
  var r = { no: seq, id: newId(), date: localeDay(), iso: isoNow(), time: timeNow(), items: items, sub: 0, discount: 0, total: 0, cogs: cogs,
    channel: o.channel, payment: 'Cash', customer: o.customer, remake: { of: o.id, no: o.no, why: why }, u: nowMs() };
  applyOrderTax(r);
  if (o.waiter) r.waiter = o.waiter; if (o.phone) r.phone = o.phone; if (who) r.by = who;
  if (o.svc) r.svc = o.svc; if (o.table) r.table = o.table; if (okId) r.ok = okId;
  orders.push(r); commit('orders', r.id);
  kitchenSlipHere(r);
  closeModal(); refreshAll(); toast('Remake #' + pad(r.no) + ' sent to the kitchen');
}
function rekitchen(id) {
  var o = findOrder(id); if (!o) return;
  sendToKitchen(kitchenHtml(kitchenView(o)).replace('<div class="sub">KITCHEN</div>', '<div class="sub">KITCHEN &middot; AGAIN</div>'));
  toast('Kitchen slip for #' + pad(o.no) + ' sent again' + (lanOn() ? ' to the kitchen printer' : ''));
}
/* ---- Instructions on a running order (4 Dec 2026). After an order is rung, the till or a waiter can add or change its
   instructions for the kitchen ("no onions on one burger", "bring the drinks first"). It is the order's own note, so the
   kitchen screen, the slips and the receipt already show it; who and when are kept (noteBy, noteAt), and a short kitchen
   slip prints with just the new instructions. No money moves, so no reason or approval is asked. ---- */
var runNoteId = 0;
function canRunNote(o) { return !!(o && !o.remake && !o.adj && (o.payment === 'Unpaid' || isToday(o))); }
function askRunNote(id) {
  var o = findOrder(id); if (!canRunNote(o)) return;
  runNoteId = o.id;
  var meta = [o.customer && o.customer !== 'Walk-in' ? esc(o.customer) : 'Walk-in', o.table ? 'Table ' + num(o.table) : '', o.svc ? esc(o.svc) : ''].filter(Boolean).join(' · ');
  openModal('<h2 id="modalTitle">Instructions for <span class="num">#' + pad(o.no) + '</span></h2>' +
    '<p class="run-note-meta">' + meta + '</p>' +
    '<p class="run-note-items">' + esc(itemsText(o)) + '</p>' +
    '<div class="chips tight run-note-chips" id="runNoteChips" role="group" aria-label="Quick instructions">' + NOTE_CHIPS.map(function (c) {
      return '<button type="button" data-act="run-note-chip" data-v="' + esc(c) + '">' + esc(c) + '</button>';
    }).join('') + '</div>' +
    '<textarea id="runNoteText" class="run-note-text" maxlength="160" rows="3" placeholder="Type the instructions, e.g. no onions on one burger" aria-label="Instructions for the kitchen">' + esc(o.note || '') + '</textarea>' +
    '<p class="deal-note">Shows on the kitchen screen and prints a kitchen slip with the instructions.</p>' +
    '<div class="modal-actions">' + (o.note ? '<button type="button" class="btn secondary" data-act="run-note-clear">Remove</button>' : '<button type="button" class="btn secondary" data-act="close-modal">Cancel</button>') +
    '<button type="button" class="btn primary" data-act="run-note-save">Send to kitchen</button></div>');
  var box = $('runNoteText');
  if (box) { box.addEventListener('input', markRunNoteChips); markRunNoteChips(); }
}
function runNoteParts(text) { return String(text || '').split(',').map(function (s) { return s.trim(); }).filter(Boolean); }
function markRunNoteChips() {
  var have = runNoteParts($('runNoteText') && $('runNoteText').value).map(function (s) { return s.toLowerCase(); });
  [].forEach.call(document.querySelectorAll('#runNoteChips button'), function (b) { b.classList.toggle('on', have.indexOf(String(b.getAttribute('data-v')).toLowerCase()) >= 0); });
}
function toggleRunNoteChip(v) {
  var box = $('runNoteText'); if (!box) return;
  var parts = runNoteParts(box.value), low = parts.map(function (s) { return s.toLowerCase(); }), at = low.indexOf(String(v).toLowerCase());
  if (at >= 0) parts.splice(at, 1); else parts.push(v);
  box.value = txt(parts.join(', '), 160);
  markRunNoteChips();
}
function saveRunNote(clear) {
  var o = findOrder(runNoteId); if (!canRunNote(o)) { closeModal(); return; }
  var text = clear ? '' : txt(($('runNoteText') && $('runNoteText').value) || '', 160).replace(/\s+/g, ' ').trim();
  if (text === (o.note || '')) { closeModal(); toast(text ? 'Instructions are the same' : 'No instructions to save'); return; }
  if (text) o.note = text; else delete o.note;
  o.noteAt = nowMs(); o.noteBy = whoName();
  stamp(o); commit('orders', o.id);
  if (KITCHEN_SLIP && !(me && me.dev)) {   /* a waiter's tablet prints nothing: the till hears of the change and prints it */
    if (kitchenHere()) { sendToKitchen(noteSlipHtml(o)); markKitchenPrinted(o); } else sendToPrinter(noteSlipHtml(o));
  }
  runNoteId = 0;
  closeModal(); refreshAll();
  toast(text ? 'Instructions for #' + pad(o.no) + ' sent to the kitchen' : 'Instructions taken off #' + pad(o.no));
}
function noteSlipHtml(o) {
  var big = 'font-family:-apple-system,BlinkMacSystemFont,sans-serif;';
  return '<div class="rc kitchen' + (paper80 ? '' : ' narrow') + '"><div class="sub">INSTRUCTIONS FOR #' + pad(o.no) + '</div>' +
    '<div style="text-align:center;' + big + 'font-size:46px;font-weight:700;line-height:1.1">' + pad(o.no) + '</div>' +
    '<div class="l"><span>' + esc(timeNow()) + '</span><span>' + (o.note ? 'NEW INSTRUCTIONS' : 'INSTRUCTIONS OFF') + '</span></div>' +
    (o.svc ? '<div style="text-align:center;' + big + 'font-size:20px;font-weight:800;letter-spacing:2px;margin:4px 0">' + esc(String(o.svc).toUpperCase()) + (o.table ? ' &middot; TABLE ' + num(o.table) : '') + '</div>' : '') +
    (o.customer && o.customer !== 'Walk-in' ? '<div class="l"><span>FOR</span><span>' + esc(o.customer) + '</span></div>' : '') +
    '<div class="rule"></div>' +
    '<div class="l kl" style="font-weight:700">' + (o.note ? 'NOTE: ' + esc(o.note) : 'NO SPECIAL INSTRUCTIONS NOW') + '</div>' +
    '<div class="rule"></div>' +
    '<div style="font-size:10px;line-height:1.35">ON THE ORDER: ' + esc(itemsText(o)) + '</div>' +
    '</div>';
}

/* ====== PAY LATER, VOID, EXPENSES ====== */
var paidAsk = null;
function askPaid(id) { askPayMethod(id, 'pay'); }
function paidAskAmount() {
  var o = findOrder(paidAsk && paidAsk.id); if (!o) return { pct: 0, disc: 0, sale: 0 };
  var sale = 0; o.items.forEach(function (it) { sale += it.p * it.q; });
  var pct = Math.min(100, Math.max(0, num(paidAsk.pct)));
  return { pct: pct, disc: Math.round(sale * pct / 100), sale: sale };
}
function paidAskDuePreview() {
  var o = findOrder(paidAsk && paidAsk.id);
  if (!o || !paidAsk) return { sale: 0, disc: 0, pct: 0, due: 0, method: 'Cash' };
  var a = paidAskAmount();
  var method = paidAsk.deal ? 'Card' : (paidAsk.method || orderPayMethod(o));
  var due = TAX.enabled ? TAX.compute(o.items, a.disc, method).total : Math.max(0, a.sale - a.disc);
  return { sale: a.sale, disc: a.disc, pct: a.pct, due: due, method: method };
}
function paidDiscPreviewHtml() {
  var p = paidAskDuePreview();
  var o = findOrder(paidAsk && paidAsk.id);
  var was = p.sale;
  if (o && TAX.enabled) was = TAX.compute(o.items, 0, p.method).total;
  var sub = p.pct
    ? (p.pct + '% off · bill was ' + n0(was))
    : ('Bill ' + n0(was) + (p.method ? ' · ' + p.method : ''));
  return '<div class="disc-preview" id="paidDiscPreview" role="status">' +
    '<span class="disc-preview-l">Customer will pay</span>' +
    '<b class="disc-preview-amt num">' + n0(p.due) + ' PKR</b>' +
    '<span class="disc-preview-sub">' + esc(sub) + '</span>' +
  '</div>';
}
function updatePaidDiscPreview() {
  var el = $('paidDiscPreview'); if (!el || !paidAsk) return;
  el.outerHTML = paidDiscPreviewHtml();
  updatePaidCash();
}
/* Mark paid in cash: what the customer handed over, and the change (the Sell screen's box, for a bill paid at the end) */
function paidCashOn() { return !!(paidAsk && paidAsk.mode === 'pay' && !paidAsk.deal && paidAsk.method === 'Cash'); }
function paidCashHtml() {
  if (!paidCashOn()) return '';
  var got = cashDigits(paidAsk.cashGot), due = paidAskDuePreview().due;
  return '<div class="cash-in in-modal" id="paidCashIn">' +
    '<div class="cash-in-row"><label class="cash-in-got" for="paidCashGot"><span>Cash received</span>' +
    '<input type="tel" id="paidCashGot" inputmode="numeric" placeholder="Amount" aria-label="Cash received from the customer" autocomplete="off" maxlength="7" value="' + (got || '') + '"></label>' +
    '<div class="cash-quick" id="paidCashQuick" role="group" aria-label="Quick cash amounts">' + cashChipsHtml(due, got, 'paid-cash-note') + '</div></div>' +
    '<div class="cash-back hidden" id="paidCashBack" role="status" aria-live="polite"></div></div>';
}
function updatePaidCash() {
  if (!paidCashOn() || !$('paidCashIn')) return;
  var got = cashDigits(paidAsk.cashGot), due = paidAskDuePreview().due;
  $('paidCashQuick').innerHTML = cashChipsHtml(due, got, 'paid-cash-note');
  paintCashBack('paidCashBack', got, due);
}
function paidCashTyped() {
  var box = $('paidCashGot'); if (!box || !paidAsk) return;
  var clean = box.value.replace(/[^\d]/g, '');
  if (clean !== box.value) box.value = clean;
  paidAsk.cashGot = cashDigits(clean);
  updatePaidCash();
}
function renderPaidAsk() { if (paidAsk) askPayMethod(paidAsk.id, 'pay'); }
function openPaidDiscount() {
  if (!paidAsk) return;
  var o = findOrder(paidAsk.id); if (!o) return;
  var std = [0, 5, 10, 15, 20, 50];
  var pct = Math.min(100, Math.max(0, num(paidAsk.pct)));
  var deal = paidAsk.deal || null;
  var deals = '', mayCut = role === 'owner' || can('counter.sell.discount');
  if (BANK_DEALS.length && mayCut) {
    deals = '<div class="deal-sheet">' + BANK_DEALS.map(function (d, di) {
      return '<section class="deal-band">' +
        '<div class="deal-band-h"><span class="deal-pct num">' + d.pct + '%</span><span class="deal-band-t"><b>' + esc(d.bank) + '</b> off when paid with</span></div>' +
        '<div class="chips cards" role="group" aria-label="' + esc(d.bank) + ' ' + d.pct + '% cards">' + d.cards.map(function (c, ci) {
          var on = deal && deal.bank === d.bank && deal.card === c;
          return '<button type="button" data-act="paid-deal" data-v="' + di + ':' + ci + '"' + (on ? ' class="on"' : '') + ' title="' + esc(c) + '">' + cardSvg(c) + '<span>' + esc(cardLabel(c)) + '</span></button>';
        }).join('') + '</div></section>';
    }).join('') +
      '<p class="deal-note">Pick the card they pay with. This order can only close as Card.</p></div>' +
      '<p class="deal-tier disc-other"><b>Other discount</b></p>';
  }
  openModal('<h2 id="modalTitle">' + (mayCut ? 'Discount on this order' : 'Order #' + pad(o.no) + ', ' + esc(paidAsk.method || o.payment)) + '</h2>' + deals +
    '<div class="disc-foot">' + (!mayCut ? '' :
    '<div class="chips disc-pct" role="group" aria-label="Other percentage">' + std.map(function (d) {
      return '<button type="button" data-act="paid-disc" data-v="' + d + '"' + (!deal && pct === d ? ' class="on"' : '') + '>' + (d ? d + '%' : 'None') + '</button>';
    }).join('') + '</div>' +
    '<label for="paidDiscPct">Or type another %</label>' +
    '<div class="split disc-apply"><input type="number" id="paidDiscPct" inputmode="numeric" min="0" max="100" placeholder="0–100"' + (!deal && std.indexOf(pct) < 0 ? ' value="' + pct + '"' : '') + '>' +
    '<button type="button" class="btn primary" data-act="paid-disc-apply">Apply</button></div>') +
    paidDiscPreviewHtml() + paidCashHtml() +
    (paidCashOn()
      ? '<button type="button" class="btn primary paid-cash-go" data-act="paid-disc-apply">Mark paid, print receipt</button>'
      : !mayCut ? '<button type="button" class="btn primary paid-cash-go" data-act="paid-disc-apply">' + (paidAsk.mode === 'pay' ? 'Mark paid, print receipt' : 'Print the bill') + '</button>'
      : '<p class="deal-note">Tap a discount, then Apply to continue to print.</p>') +
    '<button type="button" class="btn quiet" data-act="close-modal">Cancel</button></div>', 'disc-modal');
  var cashBox = $('paidCashGot');
  if (cashBox) { cashBox.addEventListener('input', paidCashTyped); updatePaidCash(); }
  var box = $('paidDiscPct');
  if (box) {
    box.addEventListener('input', function () {
      if (!paidAsk) return;
      paidAsk.deal = null;
      paidAsk.pct = Math.min(100, Math.max(0, num(box.value)));
      updatePaidDiscPreview();
    });
  }
  var applyBtn = $('modalCard') && $('modalCard').querySelector('[data-act="paid-disc-apply"]');
  if (applyBtn && applyBtn.focus) applyBtn.focus();
}
function paidDealPick(key) {
  if (!paidAsk) { toast('Start again from Paid or Reprint'); return; }
  var k = String(key).split(':'), d = BANK_DEALS[+k[0]], c = d && d.cards[+k[1]];
  if (!d || c == null) return;
  paidAsk.deal = { bank: d.bank, card: c, pct: d.pct };
  paidAsk.pct = d.pct;
  paidAsk.method = 'Card';
  openPaidDiscount();
}
function paidDiscPick(pct) {
  if (!paidAsk) { toast('Start again from Paid or Reprint'); return; }
  paidAsk.deal = null;
  paidAsk.pct = Math.min(100, Math.max(0, num(pct)));
  openPaidDiscount();
}
function paidDiscApplyCustom() {
  if (!paidAsk) { toast('Start again from Paid or Reprint'); return; }
  var box = $('paidDiscPct');
  if (box && String(box.value).trim() !== '') {
    paidAsk.deal = null;
    paidAsk.pct = Math.min(100, Math.max(0, num(box.value)));
  }
  finishPaidFromDisc();
}
function finishPaidFromDisc() {
  if (!paidAsk) { toast('Start again from Paid or Reprint'); return; }
  if (!paidAsk.method) { toast('Pick Cash, Card or Transfer first'); return; }
  if (paidAsk.mode === 'pay') markPaid(paidAsk.id, paidAsk.method);
  else finishBillFromDisc();
}
function finishBillFromDisc() {
  if (!paidAsk || !paidAsk.method) return;
  var o = findOrder(paidAsk.id); if (!o) return;
  var method = paidAsk.method;
  if (paidAsk.deal) method = 'Card';
  if (o.payment !== 'Unpaid' && o.deal && method !== 'Card') {
    toast(o.deal.bank + ' card deal: order #' + pad(o.no) + ' can only be paid by card');
    return;
  }
  var a = paidAskAmount();
  o.discountPct = a.pct;
  o.discount = a.disc;
  if (paidAsk.deal) o.deal = copy(paidAsk.deal);
  else if (o.deal && a.pct !== num(o.deal.pct)) delete o.deal;
  if (o.payment === 'Unpaid') {
    o.payBy = method;
    applyOrderTax(o);
    stamp(o);
    commit('orders', o.id);
    paidAsk = null;
    closeModal();
    refreshAll();
    printCustomerBill(o, method);
    toast('Customer bill · ' + method + (a.pct ? ' · ' + a.pct + '% off' : '') + ' · still unpaid');
    return;
  }
  o.payment = method;
  applyOrderTax(o);
  if (o.cash) { if (method !== 'Cash' || o.cash.got < cashDue(o.total)) delete o.cash; else o.cash.back = o.cash.got - cashDue(o.total); }   /* a reprint that changes the bill keeps the change honest */
  stamp(o);
  commit('orders', o.id);
  paidAsk = null;
  closeModal();
  refreshAll();
  printCustomerBill(o, method);
  toast('Customer bill reprinted · ' + method + (a.pct ? ' · ' + a.pct + '% off' : ''));
}
function markPaid(id, method) {
  var o = findOrder(id);
  if (!o) { toast('Order not found'); return; }
  if (o.payment !== 'Unpaid') { toast('Order #' + pad(o.no) + ' is already paid'); return; }
  if (['Cash', 'Card', 'Transfer'].indexOf(method) < 0) { toast('Pick Cash, Card or Transfer'); return; }
  if (paidAsk && paidAsk.id === id && paidAsk.deal) method = 'Card';
  if (o.deal && method !== 'Card') { toast(o.deal.bank + ' card deal: order #' + pad(o.no) + ' can only be paid by card'); return; }
  var got = (method === 'Cash' && paidAsk && paidAsk.id === id) ? cashDigits(paidAsk.cashGot) : 0;
  if (got) {
    var dueNow = paidAskDuePreview().due;
    if (got < cashDue(dueNow)) { toast('Cash received ' + n0(got) + ' is less than the bill ' + n0(dueNow)); if ($('paidCashGot')) $('paidCashGot').focus(); return; }
  }
  var a = (paidAsk && paidAsk.id === id) ? paidAskAmount() : { pct: num(o.discountPct), disc: num(o.discount) };
  o.discountPct = a.pct; o.discount = a.disc;
  if (paidAsk && paidAsk.id === id && paidAsk.deal) o.deal = copy(paidAsk.deal);
  else if (o.deal && a.pct !== num(o.deal.pct)) delete o.deal;
  o.payment = method; applyOrderTax(o); o.paidAt = timeNow(); o.paidDate = localeDay(); o.paidIso = isoNow();
  if (got && got >= cashDue(o.total)) o.cash = { got: got, back: got - cashDue(o.total) }; else delete o.cash;
  stamp(o);
  paidAsk = null;
  commit('orders', o.id); closeModal(); refreshAll(); printReceipt(o);
  if (o.cash) showDone(o.no, 'Paid by cash · give back ' + n0(o.cash.back) + ' PKR', 2600);
  toast('Order #' + pad(o.no) + ' paid by ' + method.toLowerCase() + (a.pct ? ' · ' + a.pct + '% off' : '') + (o.cash ? ' · change ' + n0(o.cash.back) : ''));
}
function askVoid(id) {
  var o = findOrder(id); if (!o) return;
  if (o.adj) { toast('A change is already settled. Ring another change to reverse it.'); return; }
  if (liveAdjustments(o).length) { toast('This order has changes rung against it. Use Change to take the items off instead.'); return; }
  openModal('<h2 id="modalTitle">Void order #' + pad(o.no) + '?</h2>' +
    '<p>' + money(o.total) + ' comes out of the sales. The order stays on record for the owner.</p>' +
    '<label id="voidL">What happened?</label>' +
    '<div class="chips" id="voidReasons" role="group" aria-labelledby="voidL">' +
    ['Wrong items', 'Customer cancelled', 'Rung up twice', 'Other'].map(function (r) {
      return '<button type="button" data-act="void-reason" data-v="' + r + '">' + r + '</button>';
    }).join('') + '</div>' +
    '<input type="text" id="voidOther" class="hidden" placeholder="Say what happened" maxlength="60" aria-label="Reason">' +
    '<div class="modal-actions"><button type="button" class="btn secondary" data-act="close-modal">Keep order</button>' +
    '<button type="button" class="btn dark" data-act="confirm-void" data-id="' + o.id + '" id="voidGo" disabled>Void order</button></div>');
}
function voidOrder(id, okId, whyKept) {
  var o = findOrder(id); if (!o) return;
  var why = whyKept;
  if (why == null) { var on = $('voidReasons') && $('voidReasons').querySelector('.on'); why = on ? on.getAttribute('data-v') : ''; if (why === 'Other') why = $('voidOther').value.trim() || 'Other'; }
  if (rolesOn && role === 'barista' && !why) { toast('Say what happened'); return; }
  if (needsOk('void') && !okId) {
    approve('void', o.id, o.total, 'Void #' + pad(o.no) + ', ' + money(o.total) + (why ? ': ' + why : ''), function (k) { voidOrder(id, k, why); });
    return;
  }
  var r = copy(o);
  if (okId) r.ok = okId;
  r.voidedAt = timeNow(); r.voidedDate = localeDay(); r.voidedIso = isoNow();
  r.reason = why; r.voidedBy = whoName(); r.u = nowMs();
  voided.push(r);
  orders = orders.filter(function (x) { return x.id !== id; });
  if (o.phone) { var cu = customerByPhone(o.phone); if (cu) { cu.visits = Math.max(0, num(cu.visits) - 1); cu.spent = Math.max(0, num(cu.spent) - num(o.total)); stamp(cu); commit('customers', cu.id); } }
  commit('voided', r.id); closeModal(); refreshAll();
  toast('Order #' + pad(o.no) + ' voided, kept on record');
}
function expLineHtml() {
  return '<div class="exp-line">' +
    '<input type="text" class="exp-item-name" placeholder="Item name" maxlength="40" aria-label="Item name">' +
    '<input type="number" class="exp-item-amt" inputmode="numeric" min="0" placeholder="Rate" aria-label="Rate">' +
    '<button type="button" class="btn sm quiet exp-line-x" data-act="exp-line-del" aria-label="Remove item">×</button></div>';
}
function readExpLines(linesId) {
  var box = $(linesId); if (!box) return [];
  var out = [];
  [].forEach.call(box.querySelectorAll('.exp-line'), function (row) {
    var n = txt(((row.querySelector('.exp-item-name') || {}).value || '').trim(), 40);
    var a = parseFloat((row.querySelector('.exp-item-amt') || {}).value);
    if (!n && !(a > 0)) return;
    out.push({ n: n, a: isNaN(a) || a < 0 ? 0 : a });
  });
  return out;
}
function expLinesTotal(lines) { return sumOf(lines || [], function (x) { return num(x.a); }); }
function updateExpTotal(form) {
  var lines = readExpLines(form === 'o' ? 'oExpLines' : 'bExpLines');
  var el = $(form === 'o' ? 'oExpTotal' : 'bExpTotal');
  if (el) el.textContent = n0(expLinesTotal(lines));
}
function addExpLineRow(form) {
  var box = $(form === 'o' ? 'oExpLines' : 'bExpLines'); if (!box) return;
  box.insertAdjacentHTML('beforeend', expLineHtml());
  var rows = box.querySelectorAll('.exp-line');
  var last = rows[rows.length - 1], inp = last && last.querySelector('.exp-item-name');
  if (inp) inp.focus();
  updateExpTotal(form);
}
function clearExpLines(form) {
  var box = $(form === 'o' ? 'oExpLines' : 'bExpLines'); if (!box) return;
  box.innerHTML = expLineHtml();
  updateExpTotal(form);
}
function expenseItemsText(e) {
  if (!e || !Array.isArray(e.items) || !e.items.length) return '';
  return e.items.map(function (x) { return x.n + ' ' + n0(x.a); }).join(', ');
}
/* says where the money came from only when it is not the usual place */
function expTillNote(e) {
  if (EXP_FROM_TILL) return e.till === false ? 'not from the till' : '';
  return e.till !== false ? 'paid from the till' : '';
}
function addExpense(form, by, till, type) {
  var linesId = form === 'o' ? 'oExpLines' : 'bExpLines';
  var stockId = form === 'o' ? 'oExpStock' : 'bExpStock';
  var qtyId = form === 'o' ? 'oExpQty' : 'bExpQty';
  var lineSel = $(form === 'o' ? 'oExpLine' : 'bExpLine');
  var lines = readExpLines(linesId), i;
  for (i = 0; i < lines.length; i++) {
    if (!lines[i].n || !(lines[i].a > 0)) { toast('Each item needs a name and its rate'); return; }
  }
  if (!lines.length) { toast('Add at least one item and its rate'); return; }
  var a = expLinesTotal(lines), n = txt(lines.map(function (x) { return x.n; }).join(', '), 80);
  var item = stockById(num($(stockId).value)), gotResult = item ? enteredQuantity(item, qtyId) : null, got = gotResult && gotResult.q;
  if (item && !gotResult) return;
  if (item && !(got > 0)) { toast('Type how much ' + item.name + ' arrived, in ' + item.unit); return; }
  if (till && needsOk('expense') && !addExpense.ok) {
    var eid = newId();
    approve('expense', eid, a, 'Paid from the drawer: ' + n + ', ' + money(a), function (k) { addExpense.ok = k; addExpense.id = eid; addExpense(form, by, till, type); });
    return;
  }
  var e = {
    id: addExpense.id || newId(), name: n, amount: a, date: localeDay(), iso: isoNow(), time: timeNow(),
    till: till, type: type === 'run' ? 'run' : 'stock', u: nowMs(),
    items: lines.map(function (x) { return { n: x.n, a: num(x.a) }; })
  };
  if (addExpense.ok) { e.ok = addExpense.ok; addExpense.ok = addExpense.id = null; }
  if (lineSel && lineSel.value) e.line = txt(lineSel.value, 20);
  if (by) e.by = (role === 'owner') ? by : whoName();
  if (item) { e.s = item.id; e.q = got; e.type = 'stock'; }
  expenses.push(e);
  commit('expenses', e.id);
  clearExpLines(form);
  $(stockId).value = ''; $(qtyId).value = ''; $(qtyId).classList.add('hidden'); configureQuantity(null, qtyId);
  if (lineSel) lineSel.value = '';
  refreshAll(); toast(item ? 'Expense added, and ' + countText(item.id, got) + ' of ' + item.name + ' added to stock' : 'Expense added');
}
function askDelExpense(id) {
  var e = null; expenses.forEach(function (x) { if (x.id === id) e = x; });
  if (!e) return;
  openModal('<h2 id="modalTitle">Delete this expense?</h2><p>' + esc(e.name) + ', ' + money(e.amount) + '. It will be removed on every device.</p>' +
    '<div class="modal-actions"><button type="button" class="btn secondary" data-act="close-modal">Keep it</button>' +
    '<button type="button" class="btn dark" data-act="confirm-del-exp" data-id="' + e.id + '">Delete expense</button></div>');
}
function delExpense(id) {
  expenses.forEach(function (e) { if (e.id === id) { e.deleted = true; stamp(e); } });
  commit('expenses', id); closeModal(); refreshAll(); toast('Expense deleted');
}
function liveExpenses() { return expenses.filter(function (e) { return !e.deleted; }); }
function unpaidAll() { return orders.filter(function (o) { return o.payment === 'Unpaid'; }); }

/* ====== BARISTA: ORDERS + TILL ====== */
function badge(p) { return '<span class="badge ' + esc(p) + '">' + esc(p === 'Unpaid' ? 'Not paid' : p) + '</span>'; }
function none(t) { return '<div class="empty-state"><p class="empty-state-t">' + esc(t) + '</p></div>'; }
function emptyLane(title, sub, kind) {
  return '<div class="empty-state' + (kind ? ' ' + kind : '') + '">' +
    '<span class="empty-state-ico" aria-hidden="true"></span>' +
    '<p class="empty-state-t">' + esc(title) + '</p>' +
    (sub ? '<p class="empty-state-s">' + esc(sub) + '</p>' : '') +
    '</div>';
}
function snCol(n) {
  return '<div class="row-sn" title="#' + n + '"><span class="row-sn-n num">' + n + '</span></div>';
}
function tableCol(o) {
  if (o.table) return '<div class="row-table" title="Table ' + num(o.table) + '"><span class="row-table-l">Table</span><b class="row-table-n num">' + num(o.table) + '</b></div>';
  return '<div class="row-table empty" title="No table"><span class="row-table-l">Table</span><b class="row-table-n">—</b></div>';
}
function unpaidRow(o, withChannel, sn) {
  return '<div class="row unpaid' + (o.bill ? ' billed' : '') + '">' + snCol(sn || 1) + tableCol(o) + '<div class="row-main"><h3><span class="num">#' + pad(o.no) + '</span> ' + esc(o.customer) +
    (o.bill ? ' <span class="badge Unpaid">Bill asked ' + Math.max(0, Math.round((nowMs() - o.bill) / 60000)) + ' min ago</span>' : '') + (o.servedAt ? ' <span class="badge Cash">Served</span>' : '') +
    (o.waiter && !isRole('waiter') ? ' <small>' + esc(o.waiter) + '</small>' : '') + '</h3>' +
    '<p>' + esc(itemsText(o)) + '</p>' + runNoteLine(o) + '<p>Rung ' + esc(dayText(o)) + ' at ' + esc(shortTime(o)) + (o.svc ? ', ' + esc(o.svc) : '') + (withChannel ? ', ' + esc(o.channel) : '') + '</p></div>' +
    '<div class="row-side"><span class="row-amt">' + n0(o.total) + '</span>' +
    '<button type="button" class="btn sm secondary" data-act="reslip" data-id="' + o.id + '">Print slip</button>' +
    /* the full bill with prices and tax, as on a paid order; the order stays unpaid. Waiters have no printer. */
    (isRole('waiter') ? '' : '<button type="button" class="btn sm secondary" data-act="reprint" data-id="' + o.id + '">Reprint</button>') +
    (rolesOn && !o.servedAt ? '<button type="button" class="btn sm secondary" data-act="served" data-id="' + o.id + '">Served</button>' : '') +
    runNoteBtn(o) +
    '<button type="button" class="btn sm secondary" data-act="chg-ask" data-id="' + o.id + '">Change</button>' +
    (!withChannel && KITCHEN_SLIP ? '<button type="button" class="btn sm secondary" data-act="rekitchen" data-id="' + o.id + '">Kitchen again</button>' : '') +
    (!withChannel ? '<button type="button" class="btn sm secondary" data-act="remake-ask" data-id="' + o.id + '">Remake</button>' : '') +
    (isRole('waiter') && !o.bill ? '<button type="button" class="btn sm primary" data-act="bill-ask" data-id="' + o.id + '">Bill please</button>' : '') +
    '<button type="button" class="btn sm primary" data-act="ask-paid" data-id="' + o.id + '">Mark paid</button>' +
    (role === 'owner' || isToday(o) ? '<button type="button" class="btn sm danger" data-act="ask-void" data-id="' + o.id + '">Void</button>' : '') + '</div></div>';
}
function runNoteLine(o, short) {
  if (!o.note) return '';
  var at = o.noteAt ? new Date(o.noteAt) : null, when = at ? ('0' + at.getHours()).slice(-2) + ':' + ('0' + at.getMinutes()).slice(-2) : '';
  return '<p class="row-note"><b>Instructions</b> ' + esc(o.note) + (!short && o.noteBy && when ? ' <small>· ' + esc(o.noteBy) + ', ' + when + '</small>' : '') + '</p>';
}
function runNoteBtn(o) {
  return canRunNote(o) ? '<button type="button" class="btn sm secondary run-note-btn' + (o.note ? ' has' : '') + '" data-act="run-note" data-id="' + o.id + '">' + (o.note ? 'Edit instructions' : 'Instructions') + '</button>' : '';
}
/* What was typed in the Orders search: "12" is table 12 or order 12, three digits or more also find the orders that start
   with them, "#85" is only an order and "table 5" or "t5" only a table. null: nothing to search for. */
function orderQuery(q) {
  q = String(q || '').trim().toLowerCase();
  if (!q) return null;
  var m = /^(#|t(?:able)?\s*)?0*(\d+)$/.exec(q);
  if (!m) return { none: true };
  return { n: m[2], no: !m[1] || m[1] === '#', table: m[1] !== '#' };
}
function orderFound(o, s) {
  if (!s) return true;
  if (s.none) return false;
  if (s.table && num(o.table) && String(num(o.table)) === s.n) return true;
  return s.no && (String(o.no) === s.n || s.n.length >= 3 && String(o.no).indexOf(s.n) === 0);
}
function paidRow(o, sn) {
  return '<div class="row">' + snCol(sn) + tableCol(o) + '<div class="row-main"><h3><span class="num">#' + pad(o.no) + '</span>' + (o.remake ? '<span class="badge Unpaid">Remake of #' + pad(o.remake.no) + '</span>' : o.adj ? '<span class="badge Unpaid">Change to #' + pad(o.adj.no) + '</span>' + badge(o.payment) : badge(o.payment)) + (o.edits ? ' <span class="badge Unpaid">changed ' + o.edits.length + '×</span>' : '') + '</h3>' +
    '<p>' + esc(itemsText(o)) + (o.remake ? ' (' + esc(o.remake.why) + ')' : o.adj ? ' (' + esc(o.adj.why) + ')' : '') + '</p>' + runNoteLine(o, true) + '<p>' + esc(o.customer) + ', ' + (isToday(o) ? '' : 'rung ' + esc(dayText(o)) + ' at ') + esc(shortTime(o)) + (o.svc ? ', ' + esc(o.svc) : '') + (o.channel !== 'Counter' ? ', ' + esc(o.channel) : '') + '</p></div>' +
    '<div class="row-side"><span class="row-amt">' + n0(o.total) + '</span>' +
    runNoteBtn(o) +
    '<button type="button" class="btn sm secondary" data-act="reprint" data-id="' + o.id + '">Reprint</button>' +
    (KITCHEN_SLIP ? '<button type="button" class="btn sm secondary" data-act="rekitchen" data-id="' + o.id + '">Kitchen again</button>' : '') +
    (o.remake || o.adj ? '' : '<button type="button" class="btn sm secondary" data-act="remake-ask" data-id="' + o.id + '">Remake</button>' +
      (isToday(o) ? '<button type="button" class="btn sm secondary" data-act="chg-ask" data-id="' + o.id + '">Change</button>' : '')) +
    (isToday(o) || role === 'owner' ? '<button type="button" class="btn sm danger" data-act="ask-void" data-id="' + o.id + '">Void</button>' : '') + '</div></div>';
}
function renderOrdersTab() {
  var own = function (o) { return !isRole('waiter') || o.waiter === me.name || o.by === me.name; };
  var allUnp = unpaidAll().filter(own), q = orderQuery(ui.ordQ), hit = function (o) { return orderFound(o, q); };
  var u = allUnp.filter(hit), t = orders.filter(function (o) { return o.payment !== 'Unpaid' && (isToday(o) || o.paidIso === isoNow()); }).filter(own).filter(hit);
  var paidTab = ui.ordersPay === 'Paid', h = '', i, sn = 0;
  /* Dine in / Takeaway narrow the open tab. Delivery and old orders with no service are under All. */
  var svc = SERVICE ? ui.ordSvc : 'All', ofSvc = function (k) { return function (o) { return k === 'All' || o.svc === k; }; };
  var here = paidTab ? t : u, other = paidTab ? u.length : t.length, nU = u.length, nT = t.length;
  u = u.filter(ofSvc(svc)); t = t.filter(ofSvc(svc));
  $('ordersSvcSeg').classList.toggle('hidden', !SERVICE); setSeg('ordersSvcSeg', svc);
  [['ordNUnpaid', nU], ['ordNPaid', nT], ['ordNAll', here.length], ['ordNDine', here.filter(ofSvc('Dine in')).length], ['ordNTake', here.filter(ofSvc('Takeaway')).length]].forEach(function (x) { $(x[0]).textContent = x[1]; $(x[0]).classList.toggle('hidden', !x[1]); });
  setSeg('ordersPaySeg', ui.ordersPay);
  $('ordHead').textContent = svc === 'All' ? (paidTab ? 'Paid today' : 'Waiting to be paid') : svc + (paidTab ? ', paid today' : ', waiting to be paid');
  $('bUnpaid').classList.toggle('hidden', paidTab); $('bOrdersCats').classList.toggle('hidden', !paidTab);
  $('tabUnpaid').textContent = allUnp.length; $('tabUnpaid').classList.toggle('hidden', !allUnp.length);
  /* nothing here for what was searched: say so, and point to the tab where it is */
  var miss = q ? '<div class="empty-state idle"><span class="empty-state-ico" aria-hidden="true"></span><p class="empty-state-t">Nothing found</p>' +
    '<p class="empty-state-s">No ' + (svc === 'All' ? '' : svc.toLowerCase() + ' ') + (paidTab ? 'order paid today' : 'unpaid order') + ' matches \u201c' + esc(ui.ordQ.trim()) + '\u201d</p>' +
    (svc !== 'All' && here.length ? '<button type="button" class="btn sm secondary" data-act="ord-all">' + here.length + ' in All</button>' : '') +
    (other ? '<button type="button" class="btn sm secondary" data-act="ord-other">' + other + ' in ' + (paidTab ? 'Unpaid' : 'Paid') + ' Orders</button>' : '') + '</div>' : '';
  u = u.slice().sort(function (a, b) { return (a.bill ? 0 : 1) - (b.bill ? 0 : 1) || (a.bill || 0) - (b.bill || 0) || b.id - a.id; });
  u.forEach(function (x, ix) { h += unpaidRow(x, false, ix + 1); });
  $('bUnpaid').innerHTML = h || miss || emptyLane('All caught up', 'No ' + (svc === 'All' ? '' : svc.toLowerCase() + ' ') + 'bills waiting', 'ok');
  var cats = {}, catOrder = ['Dine in', 'Takeaway', 'Delivery', 'Other'];
  t.forEach(function (o) { var k = catOrder.indexOf(o.svc) >= 0 ? o.svc : 'Other'; (cats[k] = cats[k] || []).push(o); });
  h = '';
  catOrder.forEach(function (cat) {
    var list = cats[cat]; if (!list) return;
    h += '<div class="orders-cat">' + (svc === 'All' ? '<div class="orders-cat-h"><h3>' + esc(cat) + '</h3></div>' : '') + '<div class="rows orders-lane">';
    for (i = list.length - 1; i >= 0; i--) { sn++; h += paidRow(list[i], sn); }
    h += '</div></div>';
  });
  $('bOrdersCats').innerHTML = h || miss || emptyLane('Nothing paid yet', (svc === 'All' ? 'Orders' : svc + ' orders') + ' show up here once they are paid', 'idle');
  syncOrderTableLbl();   /* a table just paid is free again */
  if (isRole('waiter')) renderSignoffs();
  $('orderNoLbl').textContent = '#' + pad(seq + 1);
  $('bizDayB').textContent = bizLabel();
}
/* The staff view of stock: how many items, how many need counting or are running low, when the last count was. */
function renderStockBrief() {
  var el = $('bsStockNote'); if (!el) return;
  var st = stockState();
  if (!st.length) { el.textContent = 'No stock items yet. The owner adds them from Owner, Stock.'; return; }
  var low = 0, uncounted = 0, last = null;
  st.forEach(function (b) { if (b.onHand == null) uncounted++; if (b.low) low++; if (b.count && (!last || b.count.id > last.id)) last = b.count; });
  el.textContent = st.length + ' items on the list. ' + (uncounted ? uncounted + ' not counted yet. ' : '') + (low ? low + ' running low. ' : '') +
    (last ? 'Last count ' + dayText(last) + (last.by ? ' by ' + last.by : '') + '.' : 'Count once to start; after that the till keeps track and each count becomes a check.');
}
function renderTill() {
  var t = orders.filter(isToday), sales = 0, unpaid = 0, late = 0, tax = 0;
  var got = { Cash: 0, Card: 0, Transfer: 0 };
  t.forEach(function (o) { sales += o.total; if (o.payment === 'Unpaid') unpaid += o.total; else if (o.tax) tax += o.tax.tax; });
  /* money counts on the day it was actually paid */
  orders.forEach(function (o) {
    if (got[o.payment] == null || !paidToday(o)) return;
    got[o.payment] += o.total;
    if (!isToday(o)) late += o.total;
  });
  var ex = liveExpenses().filter(isToday), exTot = 0;
  ex.forEach(function (e) { exTot += e.amount; });
  var fig = dayFigures(isoNow());
  var blindT = isRole('till') && !(fig.rec && fig.rec.counted != null);   /* the count is blind: no totals for the till manager until the day is closed */
  setNum('bsOrders', t.length); setNum('bsUnpaid', unpaid); setNum('bsExp', exTot);
  if ($('bsSalesLbl')) $('bsSalesLbl').textContent = TAX.enabled ? 'Sales (including tax)' : 'Sales';
  if ($('bsTaxRow')) $('bsTaxRow').classList.toggle('hidden', !TAX.enabled);
  if (blindT) {
    ['bsDrawer', 'bsSales', 'bsCash', 'bsCard', 'bsTrans', 'bsTax'].forEach(function (k) { if ($(k)) $(k).textContent = '\u2014'; });
    $('bsDrawerNote').textContent = 'Count the drawer, the card slip and the transfers first. The totals show once the day is closed.';
  } else {
    setNum('bsDrawer', fig.expected); setNum('bsSales', sales);
    if ($('bsTax')) setNum('bsTax', tax);
    setNum('bsCash', got.Cash); setNum('bsCard', got.Card); setNum('bsTrans', got.Transfer);
    $('bsDrawerNote').textContent = 'Opening cash ' + n0(fig.opening) + ', plus cash taken today' + (EXP_FROM_TILL || fig.exTill ? ', less expenses paid from the till' : '') +
      (fig.out || fig.put ? ', with cash taken out or put in' : '') + '.' +
      (late ? ' Includes ' + money(late) + ' paid today for earlier unpaid orders.' : '');
  }
  renderCloseCard('closeB');
  renderStockBrief();

  var tally = {}, arr = [], h = '', max = 0;
  t.forEach(function (o) { o.items.forEach(function (it) { var k = label(it); tally[k] = (tally[k] || 0) + it.q; }); });
  Object.keys(tally).forEach(function (k) { arr.push({ n: k, q: tally[k] }); });
  arr.sort(function (a, b) { return b.q - a.q; });
  arr = arr.slice(0, 5); if (arr.length) max = arr[0].q;
  arr.forEach(function (a) {
    h += '<div class="bar"><div class="bar-top"><span>' + esc(a.n) + '</span><span>' + a.q + '</span></div>' +
      '<div class="track"><i style="width:' + Math.round(a.q / max * 100) + '%"></i></div></div>';
  });
  $('bsTop').innerHTML = h || none('Nothing sold yet today.');
}
/* the counter's expense form and today's list, on the Stock & Expenses page. Weigh-ins have their own list just above, so they are left out here. */
function renderTillExpenses() {
  if (!$('bsExpList')) return;
  fillStockSelect('bExpStock', 'bExpQty');
  var ex = liveExpenses().filter(function (e) { return isToday(e) && e.wkg == null; }), h = '';
  for (var i = ex.length - 1; i >= 0; i--) {
    var bx = expenseItemsText(ex[i]);
    h += '<div class="row"><div class="row-main"><h3>' + esc(ex[i].name) + '</h3><p>' +
      (bx && ex[i].items && ex[i].items.length > 1 ? esc(bx) + '. ' : '') +
      'Logged by ' + esc(ex[i].by || 'Owner') + ' at ' + esc(shortTime(ex[i])) +
      (expTillNote(ex[i]) ? ', ' + expTillNote(ex[i]) : '') + '</p></div><div class="row-side"><span class="row-amt">−' + n0(ex[i].amount) + '</span></div></div>';
  }
  $('bsExpList').innerHTML = h || none('None logged today.');
}
function fillStockSelect(selId, qtyId) {
  var sel = $(selId), items = liveStock();
  if (sel.options.length !== items.length + 1) {
    var keep = sel.value;
    sel.innerHTML = '<option value="">Does not add to a stock item</option>' + items.map(function (it) {
      return '<option value="' + num(it.id) + '">Adds to stock: ' + esc(it.name) + ' (' + esc(it.unit) + ')</option>';
    }).join('');
    sel.value = keep;
  }
  if (!sel._wired) {
    sel._wired = true;
    sel.addEventListener('change', function () {
      configureQuantity(stockById(num(sel.value)), qtyId);
    });
  }
}
function showTab(t) {
  if (!tabOk(t)) t = firstTab('bTabs', 'data-tab') || t;
  if (t === 'credit' && (role !== 'barista' || isRole('waiter'))) { toast('Staff credit is kept at the till'); return; }
  if (t === 'stock' && (role !== 'barista' || isRole('waiter'))) { toast('Stock is weighed in at the till'); return; }
  if (t !== 'change' && chg) {
    chg = null;
    if ($('chgPanel')) $('chgPanel').classList.remove('open');
    document.body.style.overflow = '';
  }
  if (t !== 'orders' && t !== 'change' && ui.ordQ) { ui.ordQ = ''; $('ordSearch').value = ''; renderOrdersTab(); }   /* a search left on would hide orders */
  ui.tab = t;
  [].forEach.call($('bTabs').querySelectorAll('button'), function (b) {
    var tab = b.getAttribute('data-tab');
    b.classList.toggle('on', t === 'change' ? tab === 'orders' : tab === t);
  });
  $('tabSell').classList.toggle('hidden', t !== 'sell');
  $('tabOrders').classList.toggle('hidden', t !== 'orders');
  $('tabTill').classList.toggle('hidden', t !== 'till');
  $('tabStock').classList.toggle('hidden', t !== 'stock');
  $('tabCredit').classList.toggle('hidden', t !== 'credit');
  if (t === 'stock') renderWeigh();
  if (t === 'credit') renderCounterCredit(); else if (creditPass) lockCredit(true);   /* leaving the tab locks it */
  if ($('tabKitchen')) $('tabKitchen').classList.toggle('hidden', t !== 'kitchen');
  if ($('tabChange')) $('tabChange').classList.toggle('hidden', t !== 'change');
  if (t === 'till') renderTill();
  clearInterval(kdsTimer); kdsTimer = null;
  if (t === 'kitchen') {
    renderKitchen();
    /* the pass must see new orders within seconds: pull every 10 s while this tab is open */
    kdsTimer = setInterval(function () { if (BACKEND && !syncing) runSync(); renderKitchen(); }, 10000);
  }
  window.scrollTo(0, 0);
}

/* ====== STOCK IN BY WEIGHT (18 Dec 2026) ======
   The stock scale weighs what arrived; the counter types what was paid. Each one is saved as a stock expense
   on that stock item, the same record the expense form makes, so the stock on hand and the owner's accounts
   follow it. Whether it comes off the drawer is CFG.EXPENSES_FROM_TILL. gas.js reads the scale and calls back here (FATMAN_TILL.onWeigh). */
var wgh = { cat: 'meat', sel: 0, conn: '', last: null };   /* last: {kg, at} of the last weight taken from the scale */
function weighScale() { return window.FATMAN_GAS && window.FATMAN_GAS.weigh ? window.FATMAN_GAS.weigh() : null; }
function capName(s) { s = String(s || ''); return s.charAt(0).toUpperCase() + s.slice(1); }
function weighItems(cat) {
  return ((CFG.WEIGH || {})[cat] || []).map(stockById).filter(function (it) { return it && (it.unit === 'g' || it.unit === 'kg'); });
}
function weighCatOf(id) { return ((CFG.WEIGH || {}).meat || []).indexOf(id) >= 0 ? 'meat' : 'veg'; }
function kgText(kg) { return (Math.round(num(kg) * 1000) / 1000).toFixed(3); }
function kgShort(kg) { return String(Math.round(num(kg) * 100) / 100); }
function kgQty(it, kg) { return it.unit === 'g' ? Math.round(kg * 1000) : Math.round(kg * 1000) / 1000; }
function listPerKg(it) { var c = unitCost(it); return it.unit === 'g' ? c * 1000 : c; }
function weighedToday() {
  return liveExpenses().filter(function (e) { return e.wkg != null && e.iso === isoNow(); }).sort(function (a, b) { return b.id - a.id; });
}
function stockImg(it) {
  return it.i || (CFG.STOCK_PICS || {})[it.id] || '';
}
function weighThumb(it, cls) {
  var img = stockImg(it);
  return img ? '<img class="' + cls + '" src="/img/' + esc(img) + '.jpg" alt="" loading="lazy">'
    : '<span class="' + cls + ' wgh-ini ' + weighCatOf(it.id) + '" aria-hidden="true">' + esc(capName(it.name).charAt(0)) + '</span>';
}
function renderWeigh() {
  if (!$('tabStock')) return;
  setSeg('wghCat', wgh.cat);
  renderWeighItems(); renderWeighForm(); renderWeighList(); paintWeigh();
  renderTillExpenses();
}
function renderWeighItems() {
  var st = {}, inToday = {}, items = weighItems(wgh.cat);
  stockState().forEach(function (b) { st[b.item.id] = b; });
  weighedToday().forEach(function (e) { inToday[num(e.s)] = (inToday[num(e.s)] || 0) + num(e.wkg); });
  $('wghItems').innerHTML = items.length ? items.map(function (it) {
    var b = st[it.id];
    return '<button type="button" class="wgh-item' + (wgh.sel === it.id ? ' on' : '') + '" data-act="wgh-pick" data-id="' + num(it.id) + '">' +
      weighThumb(it, 'wgh-pic') + '<b>' + esc(capName(it.name)) + '</b>' +
      '<small>' + (b && b.onHand != null ? esc(countText(it.id, b.onHand)) + ' on hand' : 'Not counted yet') + '</small>' +
      (inToday[it.id] ? '<small class="wgh-in-today">+' + kgShort(inToday[it.id]) + ' kg today</small>' : '') + '</button>';
  }).join('') : none('No items in this list yet.');
}
function renderWeighForm() {
  var it = stockById(wgh.sel);
  $('wghForm').classList.toggle('wgh-none', !it);
  $('wghSel').innerHTML = it
    ? weighThumb(it, 'wgh-sel-pic') + '<span class="wgh-sel-t"><small>Weighing</small><b>' + esc(capName(it.name)) + '</b></span>' +
      '<button type="button" class="btn sm quiet" data-act="wgh-clear">Change</button>'
    : '<span class="wgh-sel-t"><small>Step 1</small><b>Tap what arrived</b></span>';
  weighNotes();
}
/* the weight comes only from the scale: nobody can type it */
function paintWeigh() {
  if (ui.tab !== 'stock' || !$('wghW') || $('tabStock').classList.contains('hidden')) return;
  var s = weighScale(), live = s && s.live, cls, word, note, conn = '';
  if (!s || !s.serial) {
    cls = 'none'; word = 'No scale here';
    note = 'Open the till in Chrome on the computer the stock scale is plugged into.';
  } else if (live) {
    cls = live.st ? 'ok' : 'move'; word = live.st ? 'Steady' : 'Settling';
    note = live.st ? 'Reading on this till.' : 'Hold still for a moment.';
    conn = '<button type="button" class="wgh-off" data-act="wgh-forget">Stop using this scale here</button>';
  } else if (s.on) {
    cls = 'wait'; word = 'Connected'; note = 'Waiting for the next reading…';
  } else if (s.opening) {
    cls = 'wait'; word = 'Opening'; note = 'Opening the scale…';
  } else {
    cls = 'none'; word = 'Not connected';
    note = s.err || (s.gasOn ? 'This till reads the gas scale. Connect the stock scale too: pick its port when Chrome asks.'
      : 'Connect the stock scale once. After that this till opens it by itself.');
    conn = '<button type="button" class="btn primary" data-act="wgh-connect">Connect the stock scale</button>';
  }
  $('wghScale').className = 'wgh-scale ' + cls;
  $('wghState').textContent = word;
  $('wghW').textContent = live ? kgText(live.w) : '0.000';
  $('wghNote').textContent = note;
  if (wgh.conn !== conn) { wgh.conn = conn; $('wghConn').innerHTML = conn; }
  $('wghKg').textContent = live ? kgText(live.w) : '0.000';
  $('wghKg').parentNode.classList.toggle('move', !live || !live.st);
  weighNotes();
}
function weighNotes() {
  var it = stockById(wgh.sel), s = weighScale(), live = s && s.live;
  var kg = live ? live.w : 0, a = parseFloat($('wghAmt').value);
  $('wghKgNote').textContent = live ? (live.st ? 'From the scale.' : 'Settling, hold still.') : 'Waiting for the scale.';
  var per = it ? listPerKg(it) : 0, note = '';
  if (it && kg > 0 && a > 0) note = n0(a / kg) + ' a kg' + (per ? ' (list price ' + n0(per) + ')' : '') + '.';
  else if (it && kg > 0 && per) note = 'At the list price (' + n0(per) + ' a kg) about ' + n0(kg * per) + '.';
  else if (it && per) note = 'List price ' + n0(per) + ' a kg.';
  $('wghAmtNote').textContent = note;
}
function addWeighed() {
  var it = stockById(wgh.sel);
  if (!it) { toast('Tap what arrived first'); return; }
  var s = weighScale(), live = s && s.live, kg;
  if (!live) { toast('No reading from the stock scale. Check it is connected.'); return; }
  if (!live.st) { toast('Wait for the weight to settle'); return; }
  kg = live.w;
  if (!(kg > 0)) { toast('Put it on the scale first'); return; }
  /* the same load still on the scale: it must come off (back to about zero) before the next one is taken */
  if (wgh.last && num(s.emptyAt) < wgh.last.at && Math.abs(kg - wgh.last.kg) <= 0.01) {
    toast('That weight was just added. Take it off the scale, then weigh the next one.', 4000); return;
  }
  var a = Math.round(parseFloat($('wghAmt').value));
  if (!(a > 0)) { toast('Type what was paid for the ' + it.name.toLowerCase()); $('wghAmt').focus(); return; }
  kg = Math.round(kg * 1000) / 1000;
  var nm = capName(it.name);
  var e = {
    id: newId(), name: txt(nm + ', ' + kgText(kg) + ' kg', 80), amount: a, date: localeDay(), iso: isoNow(), time: timeNow(),
    till: EXP_FROM_TILL, type: 'stock', u: nowMs(), items: [{ n: txt(nm, 40), a: a }],
    s: it.id, q: kgQty(it, kg), wkg: kg, wsrc: 'scale', by: whoName()
  };
  function save(k) {
    if (k) e.ok = k;
    expenses.push(e);
    commit('expenses', e.id);
    wgh.last = { kg: kg, at: Date.now() };
    wgh.sel = 0;
    $('wghAmt').value = '';
    refreshAll();
    toast(kgText(kg) + ' kg of ' + it.name.toLowerCase() + ' added to stock');
  }
  if (e.till && needsOk('expense')) { approve('expense', e.id, a, 'Paid from the drawer: ' + e.name + ', ' + money(a), save); return; }
  save();
}
function renderWeighList() {
  var list = weighedToday(), h = '', paid = 0, meat = 0, veg = 0;
  list.forEach(function (e) {
    var it = stockById(num(e.s));
    paid += num(e.amount);
    if (it && weighCatOf(it.id) === 'meat') meat += num(e.wkg); else veg += num(e.wkg);
    h += '<div class="row wgh-row">' + (it ? weighThumb(it, 'wgh-row-pic') : '') +
      '<div class="row-main"><h3>' + esc(it ? capName(it.name) : e.name) + ' <span class="num">' + kgText(e.wkg) + ' kg</span>' +
      '</h3>' +
      '<p>' + esc(shortTime(e)) + ' by ' + esc(e.by || 'Owner') + (num(e.wkg) > 0 ? ' · ' + n0(num(e.amount) / num(e.wkg)) + ' a kg' : '') + '</p></div>' +
      '<div class="row-side"><span class="row-amt">−' + n0(e.amount) + '</span></div></div>';
  });
  $('wghList').innerHTML = h || none('Nothing weighed in yet today.');
  $('wghToday').innerHTML = list.length
    ? (meat ? '<span><b class="num">' + kgShort(meat) + '</b> kg meat</span>' : '') + (veg ? '<span><b class="num">' + kgShort(veg) + '</b> kg vegetables</span>' : '') +
      '<span><b class="num">' + n0(paid) + '</b> PKR paid</span>'
    : '';
}

/* ====== OWNER DASHBOARD ====== */
function hourLabel(h) { return (h % 12 || 12) + (h < 12 ? 'a' : 'p'); }
function drawChart(cols) {
  var max = 0, peak = -1, h = '';
  cols.forEach(function (c, i) { if (c.v > max) { max = c.v; peak = i; } });
  cols.forEach(function (c, i) {
    var pct = max ? Math.max(2, Math.round(c.v / max * 100)) : 2;
    h += '<div class="col' + (i === peak ? ' peak' : '') + (c.v ? '' : ' zero') + '" title="' + esc(c.t) + ': ' + money(c.v) + '">' +
      '<span class="col-v">' + (c.v ? (c.v >= 10000 ? (c.v / 1000).toFixed(c.v >= 100000 ? 0 : 1) + 'k' : n0(c.v)) : '') + '</span>' +
      '<span class="col-b" style="height:' + (c.v ? pct : 2) + '%"></span><span class="col-l">' + esc(c.l) + '</span></div>';
  });
  $('chart').innerHTML = h;
}
function renderChart(list) {
  var cols = [], i;
  if (period === 'today') {
    var by = {}; list.forEach(function (o) { var clock = displayClock(o); if (!clock) return; var hr = clock.h; by[hr] = (by[hr] || 0) + o.total; });
    var hrs = []; for (i = 0; i < 24; i++) hrs.push((DAY_CUTOFF_HOUR + i) % 24);
    var a = hrs.indexOf(11), b = hrs.indexOf(2);
    if (a < 0 || b < a) { a = 0; b = 23; }
    hrs.forEach(function (hr, ix) { if (by[hr]) { if (ix < a) a = ix; if (ix > b) b = ix; } });
    for (i = a; i <= b; i++) cols.push({ l: hourLabel(hrs[i]), t: hourLabel(hrs[i]) + 'm', v: by[hrs[i]] || 0 });
    $('chartTitle').textContent = 'Sales by hour';
  } else {
    var ym = periodMonth(), ymP = ym.split('-');
    var byDay = {}, days = period === 'past' ? new Date(+ymP[0], +ymP[1], 0).getDate() : bizDate().getDate();
    list.forEach(function (o) { if (o.iso) byDay[o.iso] = (byDay[o.iso] || 0) + o.total; });
    for (i = 1; i <= days; i++) { var iso = ym + '-' + ('0' + i).slice(-2); cols.push({ l: String(i), t: iso, v: byDay[iso] || 0 }); }
    $('chartTitle').textContent = 'Sales by day ' + periodWord();
  }
  drawChart(cols);
}
function renderVoid() {
  var src = periodVoidedSrc(), list = voidAll ? src : src.filter(inPeriodVoid);
  if (!list.length) { $('voidList').innerHTML = none('No voided orders.'); return; }
  var lost = 0; list.forEach(function (v) { lost += v.total; });
  var h = '<div class="banner">' + list.length + ' voided, ' + money(lost) + ' removed from sales</div>';
  for (var i = list.length - 1; i >= 0; i--) {
    var v = list[i];
    h += '<div class="row void"><div class="row-main"><h3><span class="num">#' + pad(v.no) + '</span>' + money(v.total) + '</h3>' +
      '<p>' + esc(itemsText(v)) + '</p><p>' + esc(v.customer) + ', ' + esc(v.payment) + ', rung at ' + esc(shortTime(v)) + '</p>' +
      '<p>Voided ' + esc(v.voidedAt || '') + ' on ' + esc(v.voidedDate || '') + (v.voidedBy ? ' by ' + esc(v.voidedBy) : '') + (v.reason ? ': ' + esc(v.reason) : '') + '</p></div></div>';
  }
  $('voidList').innerHTML = h;
}
/* Sales by waiter (11 Oct 2026): orders, sales, average ticket and tips to the kitchen (notes) per waiter, for the chosen period. */
function renderWaiterSales(t) {
  var box = $('waiterRows'); if (!box) return;
  var by = {}, noWaiter = 0, total = 0;
  t.forEach(function (o) {
    total += o.total;
    if (!o.waiter) { if (!o.remake && !o.adj) noWaiter++; return; }
    var w = by[o.waiter] || (by[o.waiter] = { n: 0, sales: 0, items: 0, deals: 0, remakes: 0 });
    if (o.remake) { w.remakes++; return; }
    if (o.adj) { w.sales += o.total; return; }
    w.n++; w.sales += o.total; w.items += itemCount(o); if (o.deal) w.deals++;
  });
  var names = Object.keys(by).sort(function (a, b) { return by[b].sales - by[a].sales; });
  box.innerHTML = (names.length ? names.map(function (n) {
    var w = by[n];
    return '<div class="row person"><div class="row-main"><h3>' + faceHtml(n) + esc(n) + '</h3><p>' + w.n + (w.n === 1 ? ' order, ' : ' orders, ') + w.items + (w.items === 1 ? ' item' : ' items') + (w.n ? ', average ' + n0(w.sales / w.n) : '') + (w.deals ? ', ' + w.deals + ' on a card deal' : '') +
      (total ? ', ' + Math.round(w.sales * 100 / total) + '% of sales' : '') + (w.remakes ? ', <b>' + w.remakes + (w.remakes === 1 ? ' remake' : ' remakes') + '</b>' : '') + '</p></div><div class="row-side"><span class="row-amt">' + n0(w.sales) + '</span></div></div>';
  }).join('') + (noWaiter ? '<p class="hint">' + noWaiter + (noWaiter === 1 ? ' order' : ' orders') + ' rung with no waiter chosen.</p>' : '')
    : '<p class="hint">No waiter chosen on any order ' + periodWord() + '.</p>');
}
/* Griddle camera against the till (11 Oct 2026): the server posts 'feed' rows (kind griddle, one per trading day). */
function burgersRung(list) {
  var n = 0;
  list.forEach(function (o) { o.items.forEach(function (it) {
    var s = isCancel(it) ? -1 : 1;
    if (it.c === 'Burgers') n += s * it.q;
    if (hasParts(it)) it.parts.forEach(function (p) { if (p.c === 'Burgers') n += s * it.q * p.q; });   /* the burgers inside a deal */
  }); });
  return n;
}
function renderGriddleFeed(t) {
  var box = $('griddleRows'); if (!box) return;
  var feeds = more.feed.filter(function (f) { return f.kind === 'griddle' && inPeriod({ iso: f.day }); }).sort(function (a, b) { return a.day < b.day ? 1 : -1; });
  if (!feeds.length) { box.innerHTML = '<p class="hint">No camera figures ' + periodWord() + '. They arrive from the griddle camera every two minutes while it is on.</p>'; return; }
  var h = '', seenAll = 0, rungAll = 0, modernAll = false, excluded = 0;
  feeds.forEach(function (f) {
    var rung = burgersRung(t.filter(function (o) { return o.iso === f.day; })), seen = num(f.burgers), diff = seen - rung;
    var modern = ['patties_counter', 'patties_live', 'burgers_why', 'tickets_complete', 'ticket_burgers', 'burgers_basis'].some(function (k) { return Object.prototype.hasOwnProperty.call(f, k); });
    modernAll = modernAll || modern;
    var comparable = !modern || (f.tickets_complete !== false && !f.burgers_why);
    if (comparable) { seenAll += seen; rungAll += rung; } else excluded++;
    if (modern) {
      var why = String(f.burgers_why || ('not comparable: ' + (f.tickets_basis ? f.tickets_basis + ' tickets incomplete' : 'tickets incomplete')));
      if (!/^not comparable/i.test(why)) why = 'not comparable: ' + why;
      h += '<div class="row"><div class="row-main"><h3>' + (period === 'today' ? 'Today' : esc(dayWord(f.day))) + ': ' +
        (comparable ? 'about ' + seen + ' seen, ' + rung + ' rung' + (seen ? ' <span class="badge ' + (diff > 2 ? 'Unpaid' : 'Cash') + '">' + (diff > 0 ? diff + ' more on the griddle' : diff < 0 ? (-diff) + ' more on the till' : 'matches') + '</span>' : '') : esc(why) + ', ' + rung + ' rung') + '</h3>' +
        '<p>' + num(f.patties) + ' official patties (' + esc(f.patties_counter || 'counter unspecified') + ')' + (f.patties_why ? ': ' + esc(f.patties_why) : '') + '</p>' +
        '<p>Live patties: ' + (f.patties_live == null ? 'not available' : num(f.patties_live)) + '</p>' +
        '<p>' + num(f.doubles) + ' doubles, ' + num(f.singles) + ' singles, ' + num(f.cheese) + ' cheese' +
        (f.ticket_burgers != null ? ', ' + num(f.ticket_burgers) + ' burgers on tickets' : '') + (f.tickets_basis ? ' (' + esc(f.tickets_basis) + ')' : '') +
        (f.pass_burgers ? ', ' + num(f.pass_burgers) + ' handed out at the pass' : '') + (f.first ? ', griddle ' + esc(f.first) + ' to ' + esc(f.last) : '') +
        (num(f.bare_hands) ? ', bare hands seen ' + num(f.bare_hands) + '×' : '') + '</p>' +
        (comparable && f.burgers_basis ? '<p>' + esc(f.burgers_basis) + '</p>' : '') + '</div></div>';
      return;
    }
    h += '<div class="row"><div class="row-main"><h3>' + (period === 'today' ? 'Today' : esc(dayWord(f.day))) + ': about ' + seen + ' seen, ' + rung + ' rung' +
      (seen ? ' <span class="badge ' + (diff > 2 ? 'Unpaid' : 'Cash') + '">' + (diff > 0 ? diff + ' more on the griddle' : diff < 0 ? (-diff) + ' more on the till' : 'matches') + '</span>' : '') + '</h3>' +
      '<p>' + num(f.patties) + ' patties (' + num(f.doubles) + ' doubles, ' + num(f.singles) + ' singles), ' + num(f.cheese) + ' cheese' +
      (f.pass_burgers ? ', ' + num(f.pass_burgers) + ' handed out at the pass' : '') + (f.first ? ', griddle ' + esc(f.first) + ' to ' + esc(f.last) : '') +
      (num(f.bare_hands) ? ', bare hands seen ' + num(f.bare_hands) + '×' : '') + '</p></div></div>';
  });
  if (modernAll) {
    h = (feeds.length > 1 ? '<p class="hint">' + (feeds.length - excluded) + ' comparable days: about ' + seenAll + ' seen on the griddle, ' + rungAll + ' rung on the till' + (feeds.length > excluded ? ', difference ' + (seenAll - rungAll) : '') + '.' + (excluded ? ' ' + excluded + ' days not comparable; excluded from totals.' : '') + '</p>' : '') + h + '<p class="hint">An estimate; a gap is a reason to look, not proof of an unrung sale. The camera cannot tell who rang what.</p>';
  } else if (feeds.length > 1) h = '<p class="hint">' + feeds.length + ' days: about ' + seenAll + ' seen on the griddle, ' + rungAll + ' rung on the till, difference ' + (seenAll - rungAll) + '. Bun halves divided by two, an estimate; a gap is a reason to look, not proof.</p>' + h;
  else h += '<p class="hint">Bun halves toasted, divided by two, against burgers rung (the Burgers category and the burgers inside deals). An estimate; a gap is a reason to look, not proof of an unrung sale. The camera cannot tell who rang what.</p>';
  box.innerHTML = h;
}
/* Waiter shift sign-off (11 Oct 2026): each waiter confirms their own day's figures; 'signoffs' records. */
function waiterDay(iso) {
  var by = {};
  orders.forEach(function (o) {
    if (o.iso !== iso || !o.waiter || o.remake) return;
    var w = by[o.waiter] || (by[o.waiter] = { orders: 0, cash: 0, card: 0, transfer: 0, unpaid: 0 });
    if (o.adj) { var kk = String(o.payment).toLowerCase(); if (w[kk] != null) w[kk] += o.total; return; }
    w.orders++; var k = String(o.payment).toLowerCase(); if (w[k] != null) w[k] += o.total;
  });
  return by;
}
function signoffOf(iso, name) { for (var i = 0; i < more.signoffs.length; i++) { var x = more.signoffs[i]; if (x.iso === iso && x.name === name && !x.deleted) return x; } return null; }
function renderSignoffs() {
  var iso = isoNow(), by = waiterDay(iso), names = Object.keys(by).sort(), h = '';
  if (isRole('waiter')) names = names.filter(function (n) { return n === me.name; });
  names.forEach(function (n) {
    var w = by[n], sg = signoffOf(iso, n);
    h += '<div class="row person"><div class="row-main"><h3>' + faceHtml(n) + esc(n) + (sg ? ' <span class="badge Cash">Signed ' + esc(String(sg.at).replace(/:\d\d$/, '')) + '</span>' : '') + '</h3>' +
      '<p>' + w.orders + (w.orders === 1 ? ' order' : ' orders') + ', cash ' + n0(w.cash) + ', card ' + n0(w.card) + (w.transfer ? ', transfer ' + n0(w.transfer) : '') + (w.unpaid ? ', unpaid ' + n0(w.unpaid) : '') +
      (sg && (sg.orders !== w.orders || sg.cash !== w.cash) ? ' <span class="badge Unpaid">changed since signing</span>' : '') + '</p></div>' +
      '<div class="row-side">' + (sg || (rolesOn && role === 'barista' && !(me && me.name === n)) ? '' : '<button type="button" class="btn sm primary" data-act="sign-ask" data-v="' + esc(n) + '">Sign</button>') + '</div></div>';
  });
  ['signRows', 'signRowsO', 'signRowsW'].forEach(function (id) { if ($(id)) $(id).innerHTML = h || '<p class="hint">No orders with a waiter today yet.</p>'; });
}
function askSignoff(name) {
  var w = waiterDay(isoNow())[name]; if (!w) return;
  openModal('<h2 id="modalTitle">' + faceHtml(name, true) + '</h2><p class="deal-tier"><b>' + esc(name) + '</b>, today</p>' +
    '<div class="stats"><div class="stat"><span class="stat-l">Orders</span><b class="num">' + w.orders + '</b></div><div class="stat"><span class="stat-l">Cash taken</span><b class="num">' + n0(w.cash) + '</b></div>' +
    '<div class="stat"><span class="stat-l">Card</span><b class="num">' + n0(w.card) + '</b></div><div class="stat warn"><span class="stat-l">Unpaid</span><b class="num">' + n0(w.unpaid) + '</b></div></div>' +
    '<p class="deal-note">' + (me && me.dev ? 'Signing says these are your orders. The till took the money. The till and the owner see that you signed.' : 'Signing says these are your orders and this is the cash you handed in. The owner sees who has signed.') + '</p>' +
    '<div class="modal-actions"><button type="button" class="btn secondary" data-act="close-modal">Not yet</button>' +
    '<button type="button" class="btn primary" data-act="sign-now" data-v="' + esc(name) + '">That is right, sign</button></div>');
}
function signNow(name) {
  var w = waiterDay(isoNow())[name]; if (!w || signoffOf(isoNow(), name)) { closeModal(); return; }
  var r = { id: newId(), iso: isoNow(), name: name, orders: w.orders, cash: w.cash, card: w.card, transfer: w.transfer, unpaid: w.unpaid, at: timeNow(), by: whoName(), u: 0 };
  more.signoffs.push(r); stamp(r); commit('signoffs', r.id); if (signHeard) signHeard[r.id] = 1;
  closeModal(); renderSignoffs(); toast(name + ' signed off');
}
/* Earlier months (10 Dec 2026): a device keeps only its last KEEP_DAYS days, so a month the owner picks
   is read from the server (pos_history) and laid over what this device still holds. Read-only. */
function histOn() { return period === 'past' && hist.month === pastMonth; }
function mergeById(server, local) {
  var by = {}, out = [];
  (server || []).forEach(function (r) { if (r && r.id != null) by[r.id] = r; });
  local.forEach(function (r) { var s = by[r.id]; if (!s || (r.u || 0) >= (s.u || 0)) by[r.id] = r; });
  Object.keys(by).forEach(function (k) { out.push(by[k]); });
  return out.sort(function (a, b) { return a.id - b.id; });
}
function periodVoidedSrc() { return histOn() ? mergeById(hist.voided, voided) : voided; }
function periodOrdersSrc() {
  if (!histOn()) return orders;
  var gone = {}; periodVoidedSrc().forEach(function (v) { gone[v.id] = 1; });
  return mergeById(hist.orders, orders).filter(function (o) { return !gone[o.id]; });
}
function periodExpensesSrc() { return histOn() ? mergeById(hist.expenses, expenses).filter(function (e) { return !e.deleted; }) : liveExpenses(); }
function onDevice(list, id) { for (var i = 0; i < list.length; i++) if (Number(list[i].id) === Number(id)) return true; return false; }
function loadHistory(m) {
  hist = { month: m, orders: [], expenses: [], voided: [], state: 'loading', err: '' };
  renderOwner();
  if (!BACKEND || !token()) { hist.state = 'local'; renderOwner(); return; }
  api('pos_history', { token: token(), month: m }, function (err, res) {
    if (hist.month !== m) return;   /* another month was picked meanwhile */
    if (err || !res.ok) {
      hist.state = 'error';
      hist.err = err ? err.message : res.error === 'auth' ? 'sign in again' : String(res.error || 'server problem');
    } else {
      hist.orders = res.orders || []; hist.expenses = res.expenses || []; hist.voided = res.voided || [];
      hist.state = res.truncated ? 'truncated' : 'ok';
    }
    if (role === 'owner' && period === 'past' && pastMonth === m) renderOwner();
  });
}
function histNote() {
  if (period !== 'past') return '';
  var m = monthLabel(pastMonth);
  if (hist.state === 'loading') return 'Loading ' + m + ' from the server… ';
  if (hist.state === 'error') return 'Could not load ' + m + ' from the server (' + hist.err + '). Showing only what this device still holds. ';
  if (hist.state === 'local') return 'Showing only what this device holds for ' + m + '. ';
  if (hist.state === 'truncated') return m + ' has more records than the server sends at once; figures may be short. ';
  return '';
}
function fillMonthPick() {
  var sel = $('periodMonth'); if (!sel) return;
  var cur = curMonth();
  if (sel.getAttribute('data-for') !== cur) {
    var p = cur.split('-'), y = +p[0], mo = +p[1], h = '<option value="">Earlier month</option>';
    for (var i = 0; i < 24; i++) { mo--; if (mo < 1) { mo = 12; y--; } var ym = y + '-' + ('0' + mo).slice(-2); h += '<option value="' + ym + '">' + esc(monthLabel(ym)) + '</option>'; }
    sel.innerHTML = h; sel.setAttribute('data-for', cur);
  }
  sel.value = period === 'past' ? pastMonth : '';
  sel.classList.toggle('on', period === 'past');
}
function setPeriod(v, m) {
  period = v; pastMonth = v === 'past' ? m : ''; ordPage = 0; expPage = 0;
  setSeg('periodSeg', v);
  fillMonthPick();
  if (v === 'past') loadHistory(m); else renderOwner();
}
/* Long lists show a page at a time, newest first. */
function pagerHtml(kind, page, pages, total, size) {
  if (pages <= 1) return '';
  var from = page * size + 1, to = Math.min(total, (page + 1) * size);
  return '<div class="pager">' +
    '<button type="button" class="btn sm secondary" data-act="page" data-v="' + kind + ':' + (page - 1) + '"' + (page > 0 ? '' : ' disabled') + '>&lsaquo; Newer</button>' +
    '<span class="pager-l">Page ' + (page + 1) + ' of ' + pages + '<small>' + from + '&ndash;' + to + ' of ' + total + '</small></span>' +
    '<button type="button" class="btn sm secondary" data-act="page" data-v="' + kind + ':' + (page + 1) + '"' + (page < pages - 1 ? '' : ' disabled') + '>Older &rsaquo;</button></div>';
}
function goPage(v) {
  var p = String(v).split(':'), n = Math.max(0, +p[1] || 0);
  if (p[0] === 'ord') ordPage = n; else expPage = n;
  renderOwner();
  var head = $(p[0] === 'ord' ? 'periodLbl' : 'expPeriodLbl');
  if (head) window.scrollTo(0, Math.max(0, head.getBoundingClientRect().top + window.pageYOffset - 24));
}
function renderOwner() {
  fillMonthPick();
  var t = periodOrdersSrc().filter(inPeriod), ex = periodExpensesSrc().filter(inPeriod);
  var sales = 0, cogs = 0, disc = 0, exp = 0, i, h, sn;
  var pay = { Cash: 0, Card: 0, Transfer: 0, Unpaid: 0, Credit: 0 }, deal = 0, dealN = 0, dealBy = {}, byWaiter = {}, remakes = 0, remakeCost = 0, remakeWhy = {}, rewards = 0, bySvc = {}, changes = 0, changeNet = 0, adjs = 0;
  t.forEach(function (o) {
    if (o.edits) o.edits.forEach(function (e) { changes++; changeNet += num(e.now) - num(e.was); });
    if (o.adj) { adjs++; }
    if (o.svc && !o.remake && !o.adj) { var sv = bySvc[o.svc] || (bySvc[o.svc] = { n: 0, sales: 0 }); sv.n++; sv.sales += o.total; }
    if (o.remake) { remakes++; remakeCost += o.cogs; remakeWhy[o.remake.why] = (remakeWhy[o.remake.why] || 0) + 1; }
    if (o.reward) rewards++;
    sales += o.total; cogs += o.cogs; disc += o.discount || 0; if (pay[o.payment] != null) pay[o.payment] += o.total;
    if (o.deal) { deal += o.discount || 0; dealN++; var k = o.deal.bank + ' ' + o.deal.pct + '%'; dealBy[k] = (dealBy[k] || 0) + 1; }
    if (o.waiter) byWaiter[o.waiter] = (byWaiter[o.waiter] || 0) + 1;
  });
  if ($('sWaiters')) {
    var wn = Object.keys(byWaiter).sort(function (a, b) { return byWaiter[b] - byWaiter[a]; });
    $('sWaiters').textContent = wn.length ? 'by waiter: ' + wn.map(function (n) { return n + ' ' + byWaiter[n]; }).join(', ') : '';
  }
  renderWaiterSales(t);
  renderGriddleFeed(t);
  if ($('sRepeat')) {
    var seen = {}, withPhone = 0, repeat = 0;
    periodOrdersSrc().slice().sort(function (a, b) { return a.id - b.id; }).forEach(function (o) {
      if (!o.phone) return;
      if (inPeriod(o)) { withPhone++; if (seen[o.phone]) repeat++; }
      seen[o.phone] = 1;
    });
    $('sRepeat').textContent = repeat;
    $('sRepeatNote').textContent = withPhone ? 'of ' + withPhone + ' with a phone number' : 'no phone numbers taken';
  }
  var stockBought = 0;
  ex.forEach(function (e) { if (e.type === 'run') exp += e.amount; else stockBought += e.amount; });
  var gross = sales - cogs, net = gross - exp;
  var unp = unpaidAll(), unpTot = 0; unp.forEach(function (o) { unpTot += o.total; });
  var word = periodWord();

  setNum('sNet', net); $('sNet').parentNode.classList.toggle('neg', net < 0);
  $('heroEq').textContent = histNote() + 'Sales ' + n0(sales) + ', less ingredients ' + n0(cogs) + ' and running costs ' + n0(exp) + '.' +
    (stockBought ? ' Stock bought (' + n0(stockBought) + ') is not taken off again.' : '') +
    (pay.Unpaid ? ' ' + n0(pay.Unpaid) + ' of these sales is not paid yet.' : '');
  setNum('sSales', sales); setNum('sCogs', cogs); setNum('sGross', gross); setNum('sExp', exp);
  setNum('sOrders', t.length - remakes - adjs); setNum('sDisc', disc); setNum('sStock', stockBought); setNum('sUnpaid', unpTot);
  if ($('sChanges')) { setNum('sChanges', changes); $('sChangesNote').textContent = changes ? 'net ' + (changeNet >= 0 ? '+' : '') + n0(changeNet) + (adjs ? ', ' + adjs + ' rung as a separate line' : '') + '; clips on the exceptions page' : ''; }
  if ($('sService')) {
    var sk = Object.keys(bySvc).sort(function (a, b) { return bySvc[b].sales - bySvc[a].sales; });
    $('sService').textContent = sk.length ? sk.map(function (k) { return k + ' ' + bySvc[k].n; }).join(' · ') : '—';
    $('sServiceNote').textContent = sk.length ? sk.map(function (k) { return k + ' ' + n0(bySvc[k].sales); }).join(', ') : '';
  }
  if ($('sRemake')) {
    setNum('sRemake', remakes);
    var rw = Object.keys(remakeWhy).sort(function (a, b) { return remakeWhy[b] - remakeWhy[a]; });
    $('sRemakeNote').textContent = remakes ? 'cost ' + n0(remakeCost) + ', ' + rw.map(function (w) { return w.toLowerCase() + ' ' + remakeWhy[w]; }).join(', ') + (rewards ? '; ' + rewards + ' loyalty free' : '') : (rewards ? rewards + ' loyalty free item' + (rewards === 1 ? '' : 's') : '');
  }
  if ($('sDeal')) {
    setNum('sDeal', deal);
    $('sDealNote').textContent = dealN ? dealN + (dealN === 1 ? ' order' : ' orders') + Object.keys(dealBy).sort().map(function (k) { return ', ' + k + ': ' + dealBy[k]; }).join('') : 'none ' + word;
  }
  if ($('sPass')) {
    var pm = t.map(passMinutes).filter(function (x) { return x != null; });
    var avg = pm.length ? pm.reduce(function (a, b) { return a + b; }, 0) / pm.length : null;
    var slow = pm.filter(function (x) { return x >= 8; }).length;
    $('sPass').textContent = avg == null ? '—' : avg.toFixed(1);
    $('sPassNote').textContent = avg == null ? 'no served times yet' : pm.length + ' timed' + (slow ? ', ' + slow + ' over 8 min' : '');
  }
  var exAll = 0; ex.forEach(function (e) { exAll += e.amount; });
  $('periodLbl').textContent = periodName() + (t.length ? ' · ' + t.length + (t.length === 1 ? ' order' : ' orders') : '');
  $('expPeriodLbl').textContent = periodName() + (ex.length ? ' · ' + ex.length + (ex.length === 1 ? ' entry, ' : ' entries, ') + money(exAll) : '');
  $('bizDayO').textContent = bizLabel();

  h = ''; var lg = '';
  ['Cash', 'Card', 'Transfer', 'Unpaid', 'Credit'].forEach(function (p) {
    if (p === 'Credit' && !pay.Credit) return;   /* only shown on days staff ate on credit */
    h += '<i class="pc-' + p + '" style="flex-grow:' + (pay[p] || 0) + '"></i>';
    lg += '<span><i class="pc-' + p + '"></i>' + (p === 'Unpaid' ? 'Not paid yet' : p === 'Credit' ? 'Staff credit' : p) + ' <b>' + n0(pay[p]) + '</b></span>';
  });
  $('payBar').innerHTML = sales ? h : ''; $('payLegend').innerHTML = lg;
  renderChart(t);

  var cats = {}, chans = {};
  t.forEach(function (o) {
    /* share the order's discount and its packaging cost across its lines, so sections add up to Sales */
    var list = 0, cost = 0;
    o.items.forEach(function (it) { list += it.p * it.q; cost += it.k * it.q; });
    var fr = list ? o.total / list : 0, fk = cost ? o.cogs / cost : 1;
    o.items.forEach(function (it) {
      if (!cats[it.c]) cats[it.c] = { q: 0, r: 0, k: 0 };
      cats[it.c].q += it.q; cats[it.c].r += it.p * it.q * fr; cats[it.c].k += it.k * it.q * fk;
    });
    if (!chans[o.channel]) chans[o.channel] = { n: 0, r: 0 };
    chans[o.channel].n++; chans[o.channel].r += o.total;
  });
  var keys = Object.keys(cats).sort(function (a, b) { return cats[b].r - cats[a].r; }), top = keys.length ? cats[keys[0]].r : 0;
  h = '';
  keys.forEach(function (kx) {
    var d = cats[kx];
    h += '<div class="bar"><div class="bar-top"><span>' + esc(kx) + ' ×' + d.q + '</span><span>' + n0(d.r) + '</span></div>' +
      '<div class="track"><i style="width:' + (top ? Math.max(3, Math.round(d.r / top * 100)) : 0) + '%"></i></div>' +
      '<div class="bar-sub"><span>cost ' + n0(d.k) + '</span><span class="good">+' + n0(d.r - d.k) + ' margin</span></div></div>';
  });
  $('catList').innerHTML = h || none('No sales ' + word + ' yet.');
  h = '';
  Object.keys(chans).forEach(function (kx) {
    h += '<div class="row"><div class="row-main"><h3>' + esc(kx === 'FatMan' ? 'FatMan counter' : kx) + '</h3><p>' + chans[kx].n + (chans[kx].n === 1 ? ' order' : ' orders') + '</p></div>' +
      '<div class="row-side"><span class="row-amt">' + n0(chans[kx].r) + '</span></div></div>';
  });
  $('chanList').innerHTML = h || none('No orders ' + word + ' yet.');

  h = '';
  var exPages = Math.max(1, Math.ceil(ex.length / EXP_PAGE));
  if (expPage > exPages - 1) expPage = exPages - 1;
  var exFrom = ex.length - 1 - expPage * EXP_PAGE, exTo = Math.max(0, exFrom - EXP_PAGE + 1);
  for (i = exFrom; i >= exTo; i--) {
    var e = ex[i], bits = expenseItemsText(e);
    h += '<div class="row"><div class="row-main"><h3>' + esc(e.name) + '</h3><p>' +
      (bits && e.items && e.items.length > 1 ? esc(bits) + '. ' : '') +
      (period !== 'today' ? esc(dayText(e)) + ', ' : '') + esc(shortTime(e)) + ', ' + (e.type === 'run' ? 'running cost' : 'stock') + ', logged by ' + esc(e.by || 'Owner') +
      (expTillNote(e) ? ', ' + expTillNote(e) : '') + '</p></div><div class="row-side"><span class="row-amt">−' + n0(e.amount) + '</span>' +
      (onDevice(expenses, e.id) ? '<button type="button" class="btn sm danger" data-act="ask-del-exp" data-id="' + e.id + '">Delete</button>' : '') + '</div></div>';
  }
  $('expList').innerHTML = h ? h + pagerHtml('exp', expPage, exPages, ex.length, EXP_PAGE) : none('No expenses ' + word + '.');

  h = '';
  sn = 0;
  for (i = unp.length - 1; i >= 0; i--) { sn++; h += unpaidRow(unp[i], true, sn); }
  $('oUnpaid').innerHTML = h || none('Nothing unpaid.');

  h = '';
  var ordPages = Math.max(1, Math.ceil(t.length / ORD_PAGE));
  if (ordPage > ordPages - 1) ordPage = ordPages - 1;
  var oFrom = t.length - 1 - ordPage * ORD_PAGE, oTo = Math.max(0, oFrom - ORD_PAGE + 1);
  for (i = oFrom; i >= oTo; i--) {
    var o = t[i], mine = !histOn() || !!findOrder(o.id);   /* an order only the server holds has nothing on this device to reprint or change */
    h += '<div class="row"><div class="row-main"><h3><span class="num">#' + pad(o.no) + '</span>' + (o.remake ? '<span class="badge Unpaid">Remake of #' + pad(o.remake.no) + ', ' + esc(o.remake.why) + '</span>' : o.adj ? '<span class="badge Unpaid">Change to #' + pad(o.adj.no) + ', ' + esc(o.adj.why) + '</span>' + badge(o.payment) : badge(o.payment)) +
      (o.edits ? o.edits.map(function (e) { return ' <span class="badge Unpaid">' + esc(e.d) + ', ' + esc(e.why) + ', ' + esc(e.by || '') + '</span>'; }).join('') : '') + '</h3>' +
      '<p>' + esc(itemsText(o)) + '</p><p>' + esc(o.customer) + ', ' + (period !== 'today' ? esc(dayText(o)) + ' ' : '') + esc(shortTime(o)) + ', ' + esc(channelLabel(o.channel)) + (o.by ? ', by ' + esc(o.by) : '') + (passMinutes(o) != null ? ', to pass ' + passMinutes(o).toFixed(1) + ' min' : '') +
      (o.discount > 0 ? ', ' + (o.deal ? esc(o.deal.bank) + ' deal ' : 'discount ') + (o.discountPct ? o.discountPct + '% = ' : '') + n0(o.discount) : '') + (o.waiter ? ', waiter ' + esc(o.waiter) : '') + (o.note ? '<br>Note: ' + esc(o.note) : '') + '</p></div>' +
      '<div class="row-side"><span class="row-amt">' + n0(o.total) + '<small>+' + n0(o.total - o.cogs) + '</small></span>' +
      (mine ? '<button type="button" class="btn sm secondary" data-act="reprint" data-id="' + o.id + '">Reprint</button>' +
      (KITCHEN_SLIP ? '<button type="button" class="btn sm secondary" data-act="rekitchen" data-id="' + o.id + '">Kitchen again</button>' : '') +
      (o.remake || o.adj ? '' : '<button type="button" class="btn sm secondary" data-act="remake-ask" data-id="' + o.id + '">Remake</button>' +
        (isToday(o) ? '<button type="button" class="btn sm secondary" data-act="chg-ask" data-id="' + o.id + '">Change</button>' : '')) +
      '<button type="button" class="btn sm danger" data-act="ask-void" data-id="' + o.id + '">Void</button>' : '') + '</div></div>';
  }
  $('oOrders').innerHTML = h ? h + pagerHtml('ord', ordPage, ordPages, t.length, ORD_PAGE) : none('No orders ' + word + '.');

  fillStockSelect('oExpStock', 'oExpQty');
  $('matchaMode').value = matchaLocal ? 'local' : 'prem';
  setSeg('paperSeg', paper80 ? '80' : '58');
  var kb = 0; try { kb = Math.round((localStorage.getItem(KEY) || '').length / 1024); } catch (err) {}
  $('storeInfo').textContent = BACKEND
    ? orders.length + ' recent orders on this device (about ' + kb.toLocaleString() + ' KB). The server keeps the full history; this device keeps the last ' + KEEP_DAYS + ' days.'
    : orders.length + ' orders kept on this device, using about ' + kb.toLocaleString() + ' KB of roughly 5,000.' + (kb > 4000 ? ' Nearly full: download a full backup now.' : '');
  $('pinHint').textContent = BACKEND
    ? 'Type a new PIN. It changes on the server, and every device asks for it at the next sign-in.'
    : 'PINs live in the file config.js so they are the same on every device. Type a new PIN here to get the line to paste into that file, then upload the folder to Netlify again.';
  $('pinGo').textContent = BACKEND ? 'Change PIN' : 'Make the line';
  $('pinOutRow').classList.toggle('hidden', !BACKEND);
  renderVoid();
}
/* ====== DEALS THE OWNER MAKES (10 Dec 2026) ======
   A deal is a menu item in the Deals category whose parts are other menu items (see newLine above):
   the till sells it at its own price and the kitchen, the receipt and stock see what is inside.
   The owner makes, edits and switches deals off here; the server keeps them (pos_deal_save) and
   every till picks them up with the menu (loadMenuFromServer, every two minutes). */
var dealsAdmin = { list: [], state: '', err: '' }, dealDraft = null;
var DEAL_ERR = { auth: 'Sign in again', owner_only: 'Only the owner can change deals', no_items: 'Add at least one item', too_many_items: 'Eight items at most',
  unknown_item: 'Not on the menu now', bad_qty: 'Each quantity must be 1 to 20', duplicate_item: 'That item is in the deal twice; raise its quantity instead',
  too_many_swaps: 'Too many swaps', bad_price: 'Give the deal a whole-rupee price', bad_name: 'Give the deal a name, 2 to 60 letters',
  name_taken: 'A deal with that name already exists', not_found: 'That deal is gone',
  photo_too_big: 'That photo is too big', photo_failed: 'The photo did not upload, nothing was saved' };
function dealErr(res, err) {
  if (err) return /not implemented/i.test(err.message) ? 'This server does not know deals yet: update the backend' : 'Could not reach the server';
  return (DEAL_ERR[res.error] || res.error || 'Not saved') + (res.item ? ': ' + res.item : '') + (res.error === 'photo_failed' && res.message ? ' (' + res.message + ')' : '');
}
/* what a deal may hold: plain menu items, not other deals, shelf or one-off items */
function dealItems() { return MENU.filter(function (m) { return !m.custom && !m.shelf && !hasParts(m) && m.c !== 'Deals'; }); }
function dealSeparate(parts) { var s = 0; parts.forEach(function (p) { var mi = menuItem(p.c, p.n); s += (mi ? num(mi.p) : 0) * p.q; }); return s; }
function dealCostOf(parts) { var k = 0; parts.forEach(function (p) { var mi = menuItem(p.c, p.n); k += (mi ? num(mi.k) : 0) * p.q; }); return k; }
function dealById(id) { for (var i = 0; i < dealsAdmin.list.length; i++) if (dealsAdmin.list[i].id === id) return dealsAdmin.list[i]; return null; }
function loadDeals() {
  if (!$('dealList')) return;
  if (!BACKEND) { dealsAdmin.state = 'nobackend'; renderDealsAdmin(); return; }
  if (!dealsAdmin.list.length) { dealsAdmin.state = 'loading'; renderDealsAdmin(); }
  api('pos_deals', { token: token() }, function (err, res) {
    if (err || !res.ok) { dealsAdmin.state = 'error'; dealsAdmin.err = dealErr(res || {}, err); }
    else { dealsAdmin.list = res.deals || []; dealsAdmin.state = 'ok'; }
    renderDealsAdmin();
  });
}
function renderDealsAdmin() {
  var box = $('dealList'); if (!box) return;
  if (dealsAdmin.state === 'nobackend') { box.innerHTML = '<p class="hint">Deals are kept on the server, and this till has none.</p>'; return; }
  if (dealsAdmin.state === 'loading') { box.innerHTML = '<p class="hint">Loading deals…</p>'; return; }
  var h = dealsAdmin.state === 'error' ? '<p class="hint">' + esc(dealsAdmin.err) + '</p>' : '';
  h += dealsAdmin.list.map(function (d) {
    var parts = d.parts || [], sep = dealSeparate(parts), cost = num(d.k), on = d.active !== false;
    return '<div class="row deal-row' + (on ? '' : ' off') + '">' + picImg(d, 'width="64" height="64"', 'deal-thumb') +
      '<div class="row-main"><h3>' + esc(d.n) + ' <span class="badge ' + (on ? 'Cash' : 'Unpaid') + '">' + (on ? 'On the menu' : 'Off') + '</span></h3>' +
      '<p>' + esc(parts.map(function (p) { return (p.q > 1 ? p.q + '× ' : '') + p.n + (p.alt && p.alt.length ? ' (or ' + p.alt.join(', ') + ')' : ''); }).join(', ')) + '</p>' +
      '<p>' + (sep ? 'Separately ' + n0(sep) + (sep > d.p ? ', customer saves ' + n0(sep - d.p) : '') + '. ' : '') + 'Cost ' + n0(cost) + ', margin ' + n0(d.p - cost) + '</p></div>' +
      '<div class="row-side"><span class="row-amt">' + n0(d.p) + '</span>' +
      '<button type="button" class="btn sm secondary" data-act="deal-edit" data-v="' + esc(d.id) + '">Edit</button>' +
      '<button type="button" class="btn sm ' + (on ? 'danger' : 'secondary') + '" data-act="deal-onoff" data-v="' + esc(d.id) + '">' + (on ? 'Turn off' : 'Turn on') + '</button></div></div>';
  }).join('');
  box.innerHTML = h || none('No deals yet. Make one: pick the items, set one price.');
}
function askDeal(id) {
  var d = id ? dealById(id) : null;
  if (id && !d) return;
  var items = dealItems();
  if (!items.length) { toast('The menu has not loaded yet'); return; }
  /* photo: a new photo picked here, not uploaded yet (it goes up with Save); had: the deal's
     uploaded photo now; drop: take that one off on Save */
  dealDraft = { id: d ? d.id : '', parts: d ? copy(d.parts || []) : [{ c: items[0].c, n: items[0].n, q: 1 }],
    photo: '', had: d && isPhotoUrl(d.img) ? d.img : '', drop: false };
  var imgs = {}; MENU.forEach(function (m) { if (m.i) imgs[m.i] = 1; }); ['deal-meal', 'deal-strips', 'food'].forEach(function (k) { imgs[k] = 1; });
  var cur = d ? d.i : '';
  openModal('<h2 id="modalTitle">' + (d ? 'Edit ' + esc(d.n) : 'Make a deal') + '</h2>' +
    '<label for="dlName">Name</label><input type="text" id="dlName" maxlength="60" value="' + esc(d ? d.n : '') + '" placeholder="Family Deal"' + (d ? ' disabled' : '') + '>' +
    (d ? '<p class="hint">The name stays. To rename, make a new deal and turn this one off; past orders keep their names.</p>' : '') +
    '<label>What is inside</label><div id="dlParts" class="dl-parts"></div>' +
    '<button type="button" class="btn sm secondary dl-add" data-act="deal-part-add">+ Add an item</button>' +
    '<label for="dlPrice">Deal price, PKR</label><input type="number" id="dlPrice" inputmode="numeric" min="1" step="1" value="' + (d ? d.p : '') + '" placeholder="0">' +
    '<p class="hint dl-sum" id="dlSum"></p>' +
    '<label for="dlImg">Picture on the till</label><div class="dl-img"><img id="dlImgPrev" src="/img/food.jpg" alt="" width="88" height="88">' +
    '<div class="dl-img-ctl"><select id="dlImg" aria-label="Picture from the till\'s own"><option value="">Same as the first item</option>' + Object.keys(imgs).sort().map(function (k) {
      return '<option value="' + esc(k) + '"' + (k === cur ? ' selected' : '') + '>' + esc(k.replace(/-/g, ' ')) + '</option>';
    }).join('') + '</select>' +
    '<div class="dl-photo-acts"><label class="btn sm secondary" for="dlFile"><span id="dlFileL">Upload a photo</span><input type="file" id="dlFile" accept="image/*" class="hidden"></label>' +
    '<button type="button" class="btn sm quiet" data-act="deal-photo-del" id="dlPhotoDel">Remove photo</button></div>' +
    '<p class="hint dl-photo-note" id="dlPhotoNote"></p></div></div>' +
    '<label class="check"><input type="checkbox" id="dlOn"' + (!d || d.active !== false ? ' checked' : '') + '> On the menu now</label>' +
    '<div class="modal-actions"><button type="button" class="btn secondary" data-act="close-modal">Cancel</button>' +
    '<button type="button" class="btn primary" data-act="deal-save">' + (d ? 'Save' : 'Make the deal') + '</button></div>', 'deal-modal');
  drawDealParts();
}
/* the parts as the form shows them now; a swap is kept only if it is still another item of the same section */
function readDealParts() {
  if (!dealDraft || !$('dlParts')) return;
  dealDraft.parts = [].map.call(document.querySelectorAll('#dlParts .dl-part'), function (row) {
    var v = row.querySelector('.dl-item').value, cut = v.indexOf('|'), c = v.slice(0, cut), n = v.slice(cut + 1);
    var q = Math.max(1, Math.min(20, Math.floor(num(row.querySelector('.dl-q').value)) || 1));
    var alt = [].map.call(row.querySelectorAll('.dl-alt button.on'), function (b) { return b.getAttribute('data-chip'); })
      .filter(function (a) { return a !== n && !!menuItem(c, a); });
    var p = { c: c, n: n, q: q }; if (alt.length) p.alt = alt; return p;
  });
}
function drawDealParts() {
  var box = $('dlParts'); if (!box || !dealDraft) return;
  var items = dealItems(), cats = [];
  items.forEach(function (m) { if (cats.indexOf(m.c) < 0) cats.push(m.c); });
  box.innerHTML = dealDraft.parts.map(function (p, j) {
    var key = p.c + '|' + p.n, same = items.filter(function (m) { return m.c === p.c && m.n !== p.n; });
    return '<div class="dl-part"><div class="dl-row">' +
      '<select class="dl-item" aria-label="Item ' + (j + 1) + '">' + (menuItem(p.c, p.n) ? '' : '<option value="' + esc(key) + '" selected>' + esc(p.n) + ' (not on the menu now)</option>') +
      cats.map(function (c) {
        return '<optgroup label="' + esc(c) + '">' + items.filter(function (m) { return m.c === c; }).map(function (m) {
          var k = m.c + '|' + m.n; return '<option value="' + esc(k) + '"' + (k === key ? ' selected' : '') + '>' + esc(m.n) + ' · ' + n0(m.p) + '</option>';
        }).join('') + '</optgroup>';
      }).join('') + '</select>' +
      '<input type="number" class="dl-q" inputmode="numeric" min="1" max="20" value="' + p.q + '" aria-label="How many of item ' + (j + 1) + '">' +
      '<button type="button" class="btn sm quiet" data-act="deal-part-del" data-i="' + j + '" aria-label="Remove item ' + (j + 1) + '"' + (dealDraft.parts.length > 1 ? '' : ' disabled') + '>×</button></div>' +
      (same.length ? '<p class="dl-alt-l">The counter may swap it for, same deal price</p><div class="chips tight dl-alt">' + same.map(function (m) {
        return '<button type="button" data-chip="' + esc(m.n) + '"' + ((p.alt || []).indexOf(m.n) >= 0 ? ' class="on"' : '') + '>' + esc(m.n) + '</button>';
      }).join('') + '</div>' : '') + '</div>';
  }).join('');
  updateDealSum();
}
function updateDealSum() {
  if (!$('dlSum') || !dealDraft) return;
  readDealParts();
  var sep = dealSeparate(dealDraft.parts), cost = dealCostOf(dealDraft.parts), price = Math.round(num($('dlPrice').value));
  $('dlSum').innerHTML = 'Separately <b>' + n0(sep) + '</b> · our cost <b>' + n0(cost) + '</b>' +
    (price ? ' · margin <b' + (price < cost ? ' class="bad"' : '') + '>' + n0(price - cost) + '</b>' + (sep > price ? ' · customer saves <b>' + n0(sep - price) + '</b>' : '') : '') +
    (price && price < cost ? '<br><b class="bad">The price is below what the items cost.</b>' : '');
  drawDealPic();
}
/* the photo the deal will show after Save: a new one, else the one it has unless taken off */
function dealPhotoNow() { return dealDraft ? dealDraft.photo || (dealDraft.drop ? '' : dealDraft.had) : ''; }
function drawDealPic() {
  if (!dealDraft || !$('dlImgPrev')) return;
  var ph = dealPhotoNow(), first = dealDraft.parts[0] && menuItem(dealDraft.parts[0].c, dealDraft.parts[0].n);
  $('dlImgPrev').src = ph || '/img/' + ($('dlImg').value || (first && first.i) || 'food') + '.jpg';
  $('dlImgPrev').classList.toggle('own', !!ph);
  $('dlImg').classList.toggle('hidden', !!ph);
  $('dlPhotoDel').classList.toggle('hidden', !ph);
  $('dlFileL').textContent = ph ? 'Change photo' : 'Upload a photo';
  $('dlPhotoNote').textContent = dealDraft.photo ? 'New photo. It uploads when you save.' :
    ph ? 'Your photo shows on every till.' : 'Pick one of the till\'s pictures, or upload your own photo.';
}
function pickDealPhoto(file) {
  resizeImageFile(file, function (url, msg) {
    if (!url) { toast(msg); return; }
    if (!dealDraft) return;
    dealDraft.photo = url; dealDraft.drop = false; drawDealPic();
  }, { max: 900, pick: 'Pick a photo: JPG or PNG' });
}
function dropDealPhoto() {
  if (!dealDraft) return;
  if (dealDraft.photo) dealDraft.photo = ''; else dealDraft.drop = true;
  drawDealPic();
}
function addDealPart() {
  readDealParts();
  if (dealDraft.parts.length >= 8) { toast('Eight items at most'); return; }
  var have = {}; dealDraft.parts.forEach(function (p) { have[p.c + '|' + p.n] = 1; });
  var next = dealItems().filter(function (m) { return !have[m.c + '|' + m.n]; })[0];
  if (!next) { toast('Every item is in the deal already'); return; }
  dealDraft.parts.push({ c: next.c, n: next.n, q: 1 });
  drawDealParts();
}
function delDealPart(j) {
  readDealParts();
  if (dealDraft.parts.length > 1) dealDraft.parts.splice(j, 1);
  drawDealParts();
}
function saveDealForm() {
  if (!dealDraft) return;
  readDealParts();
  var name = $('dlName').value.replace(/\s+/g, ' ').trim(), price = Math.round(num($('dlPrice').value));
  if (!dealDraft.id && name.length < 2) { toast('Give the deal a name'); return; }
  if (!(price >= 1)) { toast('Give the deal a price'); return; }
  var seen = {};
  for (var i = 0; i < dealDraft.parts.length; i++) {
    var k = dealDraft.parts[i].c + '|' + dealDraft.parts[i].n;
    if (seen[k]) { toast(dealDraft.parts[i].n + ' is in the deal twice; raise its quantity instead'); return; }
    seen[k] = 1;
  }
  var btn = document.querySelector('[data-act="deal-save"]'), was = btn ? btn.textContent : '';
  if (btn) { btn.disabled = true; btn.textContent = dealDraft.photo ? 'Uploading the photo…' : 'Saving…'; }
  api('pos_deal_save', { token: token(), id: dealDraft.id, name: name, price: price, imageKey: $('dlImg').value, active: $('dlOn').checked, parts: dealDraft.parts,
    photo: dealDraft.photo || undefined, dropPhoto: !dealDraft.photo && dealDraft.drop }, function (err, res) {
    if (btn) { btn.disabled = false; btn.textContent = was; }
    if (err || !res.ok) { toast(dealErr(res || {}, err)); return; }
    dealDraft = null; closeModal();
    toast(res.deal.n + (res.deal.active ? ' is on the menu' : ' is saved, off the menu'));
    loadDeals(); loadMenuFromServer();
  });
}
function toggleDeal(id) {
  var d = dealById(id); if (!d) return;
  var on = d.active === false;
  if (!on && !confirm('Take ' + d.n + ' off the menu? Past orders keep it, and you can turn it on again.')) return;
  api('pos_deal_active', { token: token(), id: id, active: on }, function (err, res) {
    if (err || !res.ok) { toast(dealErr(res || {}, err)); return; }
    toast(d.n + (on ? ' is on the menu' : ' is off the menu'));
    loadDeals(); loadMenuFromServer();
  });
}

function refreshAll() {
  if (role === 'barista') { renderOrdersTab(); if (ui.tab === 'till') { renderTill(); renderSignoffs(); renderOuts(); } if (ui.tab === 'kitchen') renderKitchen(); if (ui.tab === 'credit' && creditUnlocked()) renderCredit(); if (ui.tab === 'stock') renderWeigh(); }
  else if (role === 'owner') { renderOwner(); renderAccounts(); renderCredit(); renderDays(); renderStock(); renderPeople(); renderSignoffs(); renderOuts(); renderPass(); if (VENDORS_ON) renderShelf(); }
  if ($('vendorDelBtn')) $('vendorDelBtn').classList.toggle('hidden', !VENDORS_ON || !liveVendors().length);
}


/* ====== THE VENDOR SHELF (10 Oct 2026): other brands' products sold here on consignment ======
   A vendor has items with a shelf price they set. Whipped keeps a cut of each sale (25% unless set otherwise).
   Deliveries and returns are counted by item; sold lines carry v (vendor) and vi (item) on the order.
   Settlement is weekly, Monday to Sunday: sold at shelf price, less the cut, is what the vendor is owed. */
function liveVendors() { return (more.vendors || []).filter(function (v) { return !v.deleted; }); }
function vendorById(id) { for (var i = 0; i < (more.vendors || []).length; i++) if (more.vendors[i].id === id) return more.vendors[i]; return null; }
function vendorItems(v) { return (v && Array.isArray(v.items) ? v.items : []).filter(function (it) { return !it.deleted; }); }
function vendorItem(v, vi) { var its = v && Array.isArray(v.items) ? v.items : []; for (var i = 0; i < its.length; i++) if (its[i].id === vi) return its[i]; return null; }
function liveVendorMoves() { return (more.vendormoves || []).filter(function (m) { return !m.deleted; }); }
/* Shelf items appear on the Sell screen under "Shelf", tagged with whose they are. */
function shelfMenu() {
  if (!VENDORS_ON) return;
  for (var i = MENU.length - 1; i >= 0; i--) if (MENU[i].shelf) MENU.splice(i, 1);
  liveVendors().forEach(function (v) {
    /* the vendor's share is the cost of a shelf item, so the till's margin on it is our cut and nothing more */
    vendorItems(v).forEach(function (it) { MENU.push({ c: 'Shelf', n: it.n, p: num(it.p), k: Math.round(num(it.p) * (1 - (num(v.cut) || 0.25))), v: v.id, vi: it.id, shelf: true, i: 'food', vendor: v.name }); });
  });
}
function mondayOf(iso) { var d = new Date(iso + 'T12:00:00'); var wd = (d.getDay() + 6) % 7; d.setDate(d.getDate() - wd); return isoOf(d); }
function plusDays(iso, n) { var d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() + n); return isoOf(d); }
/* Every sold line of a vendor's items, optionally inside a day range (inclusive). */
function vendorSales(vid, from, to) {
  var out = [];
  orders.forEach(function (o) {
    if (from && (o.iso || '') < from) return; if (to && (o.iso || '') > to) return;
    (o.items || []).forEach(function (it) { if (it.v === vid) out.push({ o: o, it: it }); });
  });
  return out;
}
/* What should be on the shelf now, per item: delivered, less returned, less sold. */
function shelfStock(v) {
  var by = {};
  vendorItems(v).forEach(function (it) { by[it.id] = { it: it, delivered: 0, returned: 0, sold: 0 }; });
  liveVendorMoves().forEach(function (m) {
    if (m.v !== v.id || !Array.isArray(m.lines)) return;
    m.lines.forEach(function (l) { if (by[l.i]) { if (m.kind === 'delivery') by[l.i].delivered += num(l.q); if (m.kind === 'return') by[l.i].returned += num(l.q); } });
  });
  vendorSales(v.id).forEach(function (s) { if (by[s.it.vi]) by[s.it.vi].sold += s.it.q; });
  return Object.keys(by).map(function (k) { var b = by[k]; b.onHand = b.delivered - b.returned - b.sold; return b; });
}
function settlementFor(v, week) {
  var to = plusDays(week, 6), lines = {}, gross = 0;
  vendorSales(v.id, week, to).forEach(function (s) {
    var l = lines[s.it.vi] || (lines[s.it.vi] = { n: s.it.n, q: 0, amount: 0, p: s.it.p });
    l.q += s.it.q; l.amount += s.it.p * s.it.q; gross += s.it.p * s.it.q;
  });
  var returned = 0;
  liveVendorMoves().forEach(function (m) { if (m.v === v.id && m.kind === 'return' && m.iso >= week && m.iso <= to) (m.lines || []).forEach(function (l) { returned += num(l.q); }); });
  var cut = Math.round(gross * (num(v.cut) || 0.25)), settled = null;
  liveVendorMoves().forEach(function (m) { if (m.v === v.id && m.kind === 'settle' && m.week === week) settled = m; });
  return { week: week, to: to, lines: Object.keys(lines).map(function (k) { return lines[k]; }), gross: gross, cut: cut, due: gross - cut, returned: returned, settled: settled };
}
function vendorStatement(vid, week) {
  var v = vendorById(vid); if (!v) return '';
  var s = settlementFor(v, week), out = [BRAND.name + ' shelf statement for ' + v.name, 'Week ' + week + ' to ' + s.to, ''];
  s.lines.forEach(function (l) { out.push(l.n + ' x' + l.q + ' at ' + n0(l.p) + ' = ' + n0(l.amount)); });
  if (!s.lines.length) out.push('Nothing sold this week.');
  out.push('', 'Sold at shelf price: ' + n0(s.gross), BRAND.name + ' ' + Math.round((num(v.cut) || 0.25) * 100) + '%: ' + n0(s.cut), 'Due to ' + v.name + ': ' + n0(s.due));
  if (s.returned) out.push('Returned to you this week: ' + s.returned + ' pcs');
  var onShelf = shelfStock(v).map(function (b) { return b.it.n + ' ' + b.onHand; }).join(', ');
  if (onShelf) out.push('On the shelf now: ' + onShelf);
  out.push('', s.settled ? 'Settled ' + s.settled.iso + (s.settled.by ? ' by ' + s.settled.by : '') : 'Not settled yet');
  return out.join('\n');
}
function renderShelf() {
  var el = $('shelfList'); if (!el) return;
  var vs = liveVendors(), h = '', thisWeek = mondayOf(isoNow()), lastWeek = plusDays(thisWeek, -7);
  if (!vs.length) { el.innerHTML = none('No vendors yet. Add the first brand that puts its products on the shelf.'); $('shelfNote').textContent = ''; return; }
  var dueAll = 0;
  vs.forEach(function (v) {
    var st = shelfStock(v), tw = settlementFor(v, thisWeek), lw = settlementFor(v, lastWeek);
    if (!lw.settled) dueAll += lw.due;
    h += '<div class="card pad vendor"><div class="row-main"><h3>' + esc(v.name) + ' <small>' + Math.round((num(v.cut) || 0.25) * 100) + '% to ' + esc(BRAND.name) + (v.phone ? ' · ' + esc(v.phone) : '') + '</small></h3></div>' +
      '<div class="btn-row"><button type="button" class="btn secondary small" data-act="vendor-edit" data-id="' + v.id + '">Edit vendor</button>' +
      '<button type="button" class="btn secondary small" data-act="vitem-edit" data-id="' + v.id + '" data-vi="0">Add an item</button>' +
      '<button type="button" class="btn secondary small" data-act="vdel-ask" data-id="' + v.id + '">Delivery</button>' +
      '<button type="button" class="btn secondary small" data-act="vret-ask" data-id="' + v.id + '">Return</button></div>';
    h += '<table class="plain"><tr><th>Item</th><th>Price</th><th>Delivered</th><th>Sold</th><th>Returned</th><th>On shelf</th><th></th></tr>';
    st.forEach(function (b) {
      h += '<tr><td>' + esc(b.it.n) + '</td><td>' + n0(b.it.p) + '</td><td>' + b.delivered + '</td><td>' + b.sold + '</td><td>' + b.returned + '</td><td' + (b.onHand < 0 ? ' class="neg"' : '') + '>' + b.onHand + '</td>' +
        '<td><button type="button" class="btn link small" data-act="vitem-edit" data-id="' + v.id + '" data-vi="' + b.it.id + '">edit</button></td></tr>';
    });
    if (!st.length) h += '<tr><td colspan="7">No items yet.</td></tr>';
    h += '</table>';
    [lw, tw].forEach(function (s, k) {
      h += '<div class="settle' + (s.settled ? ' done' : '') + '"><div class="row-main"><h3>' + (k === 0 ? 'Last week' : 'This week') + ' · ' + esc(s.week.slice(5)) + ' to ' + esc(s.to.slice(5)) + '</h3>' +
        '<p>Sold ' + n0(s.gross) + ' · ' + esc(BRAND.name) + ' keeps ' + n0(s.cut) + ' · <b>due ' + n0(s.due) + '</b>' + (s.returned ? ' · ' + s.returned + ' returned' : '') +
        (s.settled ? ' · settled ' + esc(s.settled.iso) + (s.settled.by ? ' by ' + esc(s.settled.by) : '') : '') + '</p></div>' +
        '<div class="btn-row"><button type="button" class="btn secondary small" data-act="vstatement" data-id="' + v.id + '" data-week="' + s.week + '">Copy statement</button>' +
        (k === 0 && !s.settled && s.gross ? '<button type="button" class="btn primary small" data-act="vsettle" data-id="' + v.id + '" data-week="' + s.week + '">Mark settled</button>' : '') + '</div></div>';
    });
    h += '</div>';
  });
  el.innerHTML = h;
  $('shelfNote').textContent = vs.length + ' vendor' + (vs.length > 1 ? 's' : '') + (dueAll ? ' · ' + n0(dueAll) + ' owed for last week, not yet settled' : ' · last week settled');
}
function askVendor(id) {
  var v = vendorById(id) || { id: 0, name: '', phone: '', cut: 0.25 };
  openModal('<h2 id="modalTitle">' + (v.id ? 'Edit ' + esc(v.name) : 'Add a vendor') + '</h2>' +
    '<label for="vnName">Brand or vendor</label><input type="text" id="vnName" maxlength="40" value="' + esc(v.name) + '" placeholder="Baked">' +
    '<label for="vnPhone">WhatsApp number</label><input type="text" id="vnPhone" maxlength="20" inputmode="tel" value="' + esc(v.phone || '') + '" placeholder="0300 1234567">' +
    '<label for="vnCut">' + esc(BRAND.name) + ' keeps, percent of each sale</label><input type="number" id="vnCut" inputmode="decimal" min="0" max="100" value="' + Math.round((num(v.cut) || 0.25) * 100) + '">' +
    '<div class="modal-actions">' + (v.id ? '<button type="button" class="btn danger" data-act="vendor-del" data-id="' + v.id + '">Remove</button>' : '<button type="button" class="btn secondary" data-act="close-modal">Cancel</button>') +
    '<button type="button" class="btn primary" data-act="vendor-save" data-id="' + num(v.id) + '">Save</button></div>');
}
function saveVendor(id) {
  var name = $('vnName').value.trim(), cut = parseFloat($('vnCut').value);
  if (!name || isNaN(cut) || cut < 0 || cut > 100) { toast('Give the vendor a name and the percentage'); return; }
  var v = vendorById(id);
  if (!v) { v = { id: newId(), u: 0, items: [] }; more.vendors.push(v); }
  v.name = txt(name, 40); v.phone = txt($('vnPhone').value.trim(), 20); v.cut = Math.round(cut) / 100;
  stamp(v); commit('vendors', v.id); shelfMenu(); closeModal(); refreshAll(); toast(v.name + ' saved');
}
function delVendor(id) {
  var v = vendorById(id); if (!v) return;
  if (!confirm('Remove ' + v.name + ' from the shelf? Past sales and statements stay.')) return;
  v.deleted = true; stamp(v); commit('vendors', v.id); shelfMenu(); closeModal(); refreshAll();
}
function askVendorItem(vid, vi) {
  var v = vendorById(vid); if (!v) return;
  var it = vendorItem(v, vi) || { id: 0, n: '', p: '' };
  openModal('<h2 id="modalTitle">' + (it.id ? 'Edit ' + esc(it.n) : 'Add an item for ' + esc(v.name)) + '</h2>' +
    '<label for="viName">Item</label><input type="text" id="viName" maxlength="60" value="' + esc(it.n) + '" placeholder="Brownie box of 4">' +
    '<label for="viPrice">Shelf price, set by the vendor, PKR</label><input type="number" id="viPrice" inputmode="numeric" min="0" value="' + esc(it.p) + '" placeholder="0">' +
    '<div class="modal-actions">' + (it.id ? '<button type="button" class="btn danger" data-act="vitem-del" data-id="' + v.id + '" data-vi="' + it.id + '">Remove</button>' : '<button type="button" class="btn secondary" data-act="close-modal">Cancel</button>') +
    '<button type="button" class="btn primary" data-act="vitem-save" data-id="' + v.id + '" data-vi="' + num(it.id) + '">Save</button></div>');
}
function saveVendorItem(vid, vi) {
  var v = vendorById(vid); if (!v) return;
  var n = $('viName').value.trim(), p = parseFloat($('viPrice').value);
  if (!n || !(p >= 0)) { toast('Name and price, please'); return; }
  var it = vendorItem(v, vi);
  if (!it) { it = { id: newId() }; v.items = Array.isArray(v.items) ? v.items : []; v.items.push(it); }
  it.n = txt(n, 60); it.p = Math.round(p); delete it.deleted;
  stamp(v); commit('vendors', v.id); shelfMenu(); closeModal(); refreshAll(); toast(it.n + ' saved');
}
function delVendorItem(vid, vi) {
  var v = vendorById(vid), it = v && vendorItem(v, vi); if (!it) return;
  it.deleted = true; stamp(v); commit('vendors', v.id); shelfMenu(); closeModal(); refreshAll();
}
function askVendorMove(kind, vid) {
  var vs = liveVendors(); if (!vs.length) { toast('No vendors yet'); return; }
  var v = vendorById(vid) || vs[0];
  var h = '<h2 id="modalTitle">' + (kind === 'delivery' ? 'Delivery from ' : 'Return to ') + esc(v.name) + '</h2>';
  if (vs.length > 1) h += '<label for="vmVendor">Vendor</label><select id="vmVendor" onchange="askVendorMove(\'' + kind + '\', +this.value)">' + vs.map(function (x) { return '<option value="' + x.id + '"' + (x.id === v.id ? ' selected' : '') + '>' + esc(x.name) + '</option>'; }).join('') + '</select>';
  var its = vendorItems(v);
  if (!its.length) h += '<p class="hint">This vendor has no items yet. The owner adds them under Shelf.</p>';
  its.forEach(function (it) { h += '<div class="split"><div><label>' + esc(it.n) + '</label></div><div><input type="number" class="vm-q" data-i="' + it.id + '" inputmode="numeric" min="0" placeholder="0"></div></div>'; });
  h += '<label for="vmNote">Note (optional)</label><input type="text" id="vmNote" maxlength="80" placeholder="' + (kind === 'delivery' ? 'Counted with the vendor' : 'Past best-before') + '">' +
    '<p class="hint">' + (kind === 'delivery' ? 'Count the pieces with the vendor before you save. The count is what the settlement rests on.' : 'Unsold stock going back to the vendor. It leaves the shelf count.') + '</p>' +
    '<div class="modal-actions"><button type="button" class="btn secondary" data-act="close-modal">Cancel</button><button type="button" class="btn primary" data-act="vmove-save" data-kind="' + kind + '" data-id="' + v.id + '">Save</button></div>';
  openModal(h);
}
function saveVendorMove(kind, vid) {
  var v = vendorById(vid); if (!v) return;
  var lines = [];
  [].forEach.call(document.querySelectorAll('.vm-q'), function (inp) { var q = Math.floor(num(inp.value)); if (q > 0) lines.push({ i: num(inp.getAttribute('data-i')), q: q }); });
  if (!lines.length) { toast('Enter at least one quantity'); return; }
  var m = { id: newId(), v: v.id, kind: kind === 'return' ? 'return' : 'delivery', iso: isoNow(), date: localeDay(), time: timeNow(), lines: lines, note: txt($('vmNote').value.trim(), 80), u: 0 };
  if (whoName()) m.by = whoName();
  more.vendormoves.push(m); stamp(m); commit('vendormoves', m.id); closeModal(); refreshAll();
  toast((kind === 'return' ? 'Return' : 'Delivery') + ' saved for ' + v.name);
}
function markSettled(vid, week) {
  var v = vendorById(vid); if (!v) return;
  var s = settlementFor(v, week);
  if (!confirm('Mark ' + v.name + ' settled for the week of ' + week + ': ' + n0(s.due) + ' paid to them?')) return;
  var m = { id: newId(), v: v.id, kind: 'settle', iso: isoNow(), date: localeDay(), time: timeNow(), week: week, amount: s.due, gross: s.gross, cut: s.cut, u: 0 };
  if (whoName()) m.by = whoName();
  more.vendormoves.push(m); stamp(m); commit('vendormoves', m.id); refreshAll(); toast('Settled');
}

/* ====== BACKUP ====== */
function download(name, text, type) {
  var a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: type }));
  a.download = name; document.body.appendChild(a); a.click();
  setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500);
}
function csvCell(v) { v = String(v == null ? '' : v); if (/^[=+\-@]/.test(v)) v = "'" + v; return '"' + v.replace(/"/g, '""') + '"'; }
function exportCsv() {
  var rows = [['Order', 'Date', 'Time', 'Customer', 'Channel', 'Service', 'Payment', 'Items', 'Note', 'Waiter', 'Subtotal', 'Discount', 'Deal', 'Total', 'Ingredient cost', 'Status', 'By', 'To pass (min)']];
  var dealCol = function (o) { return o.deal ? o.deal.bank + ' ' + o.deal.pct + '% ' + o.deal.card : ''; };
  orders.forEach(function (o) { rows.push([o.no, o.iso || o.date, o.time, o.customer, o.channel, o.svc || '', o.payment, itemsText(o), o.note || '', o.waiter || '', o.sub, o.discount, dealCol(o), o.total, Math.round(o.cogs), o.remake ? 'Remake of #' + pad(o.remake.no) + ': ' + o.remake.why : o.adj ? 'Change to #' + pad(o.adj.no) + ': ' + o.adj.why : (o.edits ? 'Sold, changed ' + o.edits.length + '× (' + o.edits.map(function (e) { return e.why; }).join('; ') + ')' : o.reward ? 'Sold, free ' + o.reward : 'Sold'), o.by || '', passMinutes(o) == null ? '' : passMinutes(o).toFixed(1)]); });
  voided.forEach(function (o) { rows.push([o.no, o.iso || o.date, o.time, o.customer, o.channel, o.svc || '', o.payment, itemsText(o), o.note || '', o.waiter || '', o.sub, o.discount, dealCol(o), o.total, Math.round(o.cogs), 'Voided' + (o.reason ? ': ' + o.reason : ''), o.voidedBy || o.by || '']); });
  download(BRAND.filePrefix + '-orders-' + isoNow() + '.csv', rows.map(function (r) { return r.map(csvCell).join(','); }).join('\r\n'), 'text/csv');
}
function exportJson() { download(BRAND.filePrefix + '-backup-' + isoNow() + '.json', payload(), 'application/json'); }
function makePinLine() {
  var p = $('pinNew').value.trim(), r = $('pinRole').value, out = $('pinOut'), whoRole = r === 'owner' ? 'Owner' : 'Barista';
  out.classList.remove('hidden');
  if (!new RegExp('^\\d{' + PIN_DIGITS + '}$').test(p)) { out.innerHTML = '<span class="bad">Type exactly ' + PIN_DIGITS + ' digits.</span>'; return; }
  $('pinNew').value = '';
  if (BACKEND) {
    if (!token()) { out.innerHTML = '<span class="bad">This device is not signed in to the server. Lock, sign in again with internet, then retry.</span>'; return; }
    out.innerHTML = 'Changing\u2026';
    var kick = $('pinOut').checked;
    api('pos_set_pin', { token: token(), role: r, pin: p, signOut: kick }, function (err, res) {
      if (err || !res.ok) { out.innerHTML = '<span class="bad">The PIN was not changed' + (err ? ' (' + esc(err.message) + ')' : '') + '. Try again.</span>'; return; }
      if (auth.roles[r]) { if (kick) delete auth.roles[r]; else auth.roles[r].ver = ''; saveAuth(); }
      $('pinOut').checked = false;
      out.innerHTML = '<span class="good">' + whoRole + ' PIN changed.</span> ' +
        (kick ? 'Every ' + whoRole.toLowerCase() + ' device is signed out and needs the new PIN, with internet, to get back in.'
              : 'Devices stay signed in and ask for the new PIN at their next unlock.');
    });
    return;
  }
  var name = r === 'owner' ? 'PIN_OWNER_HASH' : 'PIN_BARISTA_HASH';
  out.innerHTML = 'In <strong>config.js</strong>, replace the ' + name + ' line with this one, save, and upload the folder again:' +
    '<code>' + name + ": '" + pinHash(r, p) + "',</code>The old PIN keeps working until you upload.";
}

/* Camera baskets (4 November 2026): the till prices the camera's lines and claims a visit once. */
var CAMERAS = CFG.SHELF_CAMERAS === true, basketData = { open: [], left: [] }, basketBusy = false, basketPollBusy = false, basketLast = 0, basketPanel = false, basketNote = '';
function basketSession() { return token() + '|' + (me ? me.session : '') + '|' + role; }
function basketAuth() { return { token: token(), staff: me ? me.session : '', outlet: OUTLET, by: whoName() }; }
function basketLines(b) {
  var out = [], missing = [], pieces = 0, total = 0;
  (b.items || []).forEach(function (l) {
    var found = null;
    MENU.forEach(function (m) { if (l.t === 'shelf' ? m.shelf && m.v === l.v && m.vi === l.vi : !m.shelf && m.c === l.c && m.n === l.n) found = m; });
    pieces += num(l.q);
    if (!found) { missing.push(l.t === 'shelf' ? 'Shelf item ' + l.v + '/' + l.vi : l.c + ': ' + l.n); return; }
    var it = { n: found.n, c: found.c, p: found.p, k: !matchaLocal && found.kPrem ? found.kPrem : found.k, q: l.q };
    if (found.v) { it.v = found.v; it.vi = found.vi; }
    if (!l.sure) it.cameraCheck = true;
    out.push(it); total += it.p * it.q;
  });
  return { lines: out, missing: missing, pieces: pieces, total: total };
}
function basketPhoto(b) {
  return typeof b.photo === 'string' && b.photo.length <= 12000 && /^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(b.photo)
    ? '<img class="basket-photo" src="' + esc(b.photo) + '" alt="Customer for Basket ' + esc(b.no) + '">' : '';
}
function basketRow(b, left) {
  var x = basketLines(b), age = Math.max(0, Math.floor((nowMs() - Date.parse(b.seen_at)) / 60000));
  return '<article class="basket-card">' + basketPhoto(b) + '<div><h3>Basket ' + esc(b.no) + '</h3><p>' + esc({ shopping: 'Still shopping', at_till: 'At the counter', left: 'Left' }[b.state] || b.state) + ' · ' + x.pieces + ' pieces · ' + money(x.total) + '</p><p>' + age + ' min since seen · ' + esc(new Date(b.seen_at).toLocaleTimeString()) + '</p>' +
    (left ? '<p>' + esc(x.lines.map(function (it) { return it.q + '× ' + it.n; }).concat(x.missing).join(', ')) + '</p>' : '') +
    (x.missing.length ? '<p>Unmatched: ' + esc(x.missing.join(', ')) + '</p>' : '') +
    '<button type="button" class="btn primary" data-act="basket-take" data-v="' + esc(b.id) + '">' + (left ? 'Paid after all' : 'Ring it up') + '</button> ' +
    '<button type="button" class="btn secondary" data-act="' + (left ? 'basket-dismiss' : 'basket-drop') + '" data-v="' + esc(b.id) + '">' + (left ? 'Dismiss' : 'Drop') + '</button></div></article>';
}
function renderBaskets() {
  if (!CAMERAS) return;
  /* a visit with nothing picked (a coffee-only customer) is not a basket the till needs to see */
  var signed = role && token() && (!rolesOn || role === 'owner' || me),
    open = signed ? basketData.open.filter(function (b) { return b.items && b.items.length; }) : [], left = signed ? basketData.left : [];
  $('basketTools').classList.toggle('hidden', !signed);
  $('basketCount').textContent = open.filter(function (b) { return b.state === 'shopping'; }).length;
  $('basketStatus').textContent = navigator.onLine === false ? 'Offline: camera baskets are unavailable.' : '';
  $('basketCounter').innerHTML = navigator.onLine === false ? '' : open.filter(function (b) { return b.state === 'at_till'; }).map(function (b) { return basketRow(b, false); }).join('');
  $('basketLeft').classList.toggle('hidden', !signed || role !== 'owner');
  $('basketLeftTotal').textContent = (navigator.onLine === false ? 'Offline: camera baskets are unavailable. Last read: ' : '') + left.length + ' left without paying · ' + money(left.reduce(function (s, b) { return s + basketLines(b).total; }, 0));
  $('basketLeftList').innerHTML = navigator.onLine === false ? '' : left.map(function (b) { return basketRow(b, true); }).join('') || none('No customers left with items today.');
  if (basketPanel) basketShow();
}
function basketShow() {
  basketPanel = true;
  openModal('<h2 id="modalTitle">Baskets</h2>' + (navigator.onLine === false ? '<p>Offline: camera baskets are unavailable.</p>' : basketData.open.filter(function (b) { return b.items && b.items.length; }).map(function (b) { return basketRow(b, false); }).join('') || none('No customers shopping.')) + '<button type="button" class="btn secondary" data-act="basket-close">Close</button>');
}
function pollBaskets(force) {
  if (!CAMERAS || !BACKEND) return;
  if (!role || !token() || (rolesOn && role !== 'owner' && !me)) { basketData = { open: [], left: [] }; basketLast = 0; renderBaskets(); return; }
  if (navigator.onLine === false) { renderBaskets(); return; }
  var delay = !$('tabSell').classList.contains('hidden') && !$('baristaScreen').classList.contains('hidden') ? 5000 : 20000;
  if (basketPollBusy || (!force && Date.now() - basketLast < delay)) return;
  basketPollBusy = true; basketLast = Date.now(); var session = basketSession();
  api('pos_baskets', basketAuth(), function (err, res) {
    basketPollBusy = false;
    if (session !== basketSession()) return;
    if (!err && res.ok) { basketData = { open: res.open || [], left: res.left || [] }; renderBaskets(); }
    else $('basketStatus').textContent = 'Camera baskets unavailable. Try again shortly.';
  });
}
function basketAct(id, action, reason) {
  if (!CAMERAS || basketBusy) return;
  if (navigator.onLine === false) { toast('Offline: camera baskets are unavailable.'); return; }
  if (action === 'take' && cart.length) { toast('Finish or clear the current order first.'); return; }
  var b = basketData.open.concat(basketData.left).filter(function (x) { return x.id === id; })[0]; if (!b) return;
  var session = basketSession(), p = basketAuth(); p.id = id; p.action = action; if (reason) p.reason = reason;
  basketBusy = true;
  api('pos_basket_take', p, function (err, res) {
    basketBusy = false;
    if (session !== basketSession()) return;
    if (err || !res.ok) { toast(res && res.error === 'gone' ? 'This basket was already taken or dropped.' : 'Could not claim the basket. Try again.'); pollBaskets(true); return; }
    basketData.open = basketData.open.filter(function (x) { return x.id !== id; }); basketData.left = basketData.left.filter(function (x) { return x.id !== id; });
    basketPanel = false; closeModal();
    if (action === 'take') {
      b.items = res.items; var x = basketLines(b); cart = x.lines;
      ui.channel = 'Counter'; ui.payment = 'Cash'; ui.payNow = false; ui.deal = null; setDiscount(0); renderChannels();
      basketNote = 'Basket ' + res.no; if ($('orderNote')) $('orderNote').value = basketNote;
      if (role === 'owner') { $('ownerScreen').classList.add('hidden'); $('baristaScreen').classList.remove('hidden'); $('basketOwnerBack').classList.remove('hidden'); }
      showTab('sell'); renderCats(); renderTiles(); renderCart();
      if (x.missing.length) openModal('<h2 id="modalTitle">Some items were not added</h2><p>' + esc(x.missing.join(', ')) + '</p><button type="button" class="btn primary" data-act="close-modal">OK</button>');
      else toast('Basket ' + res.no + ' is on the till.');
    }
    renderBaskets(); pollBaskets(true);
  });
}
function initBaskets() {
  if (!CAMERAS) return;
  var tools = document.createElement('div'); tools.id = 'basketTools'; tools.className = 'hidden';
  tools.innerHTML = '<button type="button" class="btn secondary" data-act="basket-show">Baskets <b id="basketCount">0</b></button> <button type="button" id="basketOwnerBack" class="btn secondary hidden" data-act="basket-owner">Back to Owner</button><p id="basketStatus" role="status"></p><div id="basketCounter" class="basket-cards"></div>';
  $('tabSell').querySelector('.menu-col').insertBefore(tools, $('tabSell').querySelector('.menu-col').firstChild);
  var left = document.createElement('section'); left.id = 'basketLeft'; left.className = 'hidden';
  left.innerHTML = '<h2 class="h">Left without paying</h2><p id="basketLeftTotal"></p><div id="basketLeftList"></div>';
  $('oToday').appendChild(left);
  setInterval(function () { pollBaskets(false); }, 1000);
  window.addEventListener('focus', function () { pollBaskets(true); });
  window.addEventListener('online', function () { pollBaskets(true); });
  window.addEventListener('offline', renderBaskets);
  pollBaskets(true);
}

/* ====== WIRING ====== */
function onClick(ev) {
  lastActive = Date.now();
  if (basketBusy) { toast('Please wait for the basket.'); return; }
  /* button[data-otab] only: #ownerScreen itself carries data-otab (for the CSS), and matching it made every click on the dashboard reopen the tab and jump to the top */
  var el = ev.target.closest ? ev.target.closest('[data-act],[data-cat],[data-k],[data-tab],button[data-otab],[data-role],[data-d],[data-chip],[data-deal],[data-waiter]') : null;
  if (!el) { if (ev.target === $('modal')) closeModal(); return; }
  if (el.hasAttribute('data-k')) { pressKey(el.getAttribute('data-k')); return; }
  if (el.hasAttribute('data-role')) { loginRole = el.getAttribute('data-role'); pin = ''; ownMsg(''); drawDots(); if (!lockLeft()) pinMsg('Enter your PIN'); showLoginMode(); return; }
  if (el.hasAttribute('data-tab')) { showTab(el.getAttribute('data-tab')); return; }
  if (el.hasAttribute('data-otab')) { showOTab(el.getAttribute('data-otab')); return; }
  if (el.hasAttribute('data-cat')) { ui.cat = el.getAttribute('data-cat'); ui.q = ''; $('searchInput').value = ''; renderCats(); renderTiles(); return; }
  if (el.hasAttribute('data-deal')) { setDeal(el.getAttribute('data-deal')); closeModal(); return; }
  if (el.hasAttribute('data-chip')) {
    if (el.getAttribute('data-remake-why') || (el.parentNode && (el.parentNode.id === 'remakeWhy' || el.parentNode.classList.contains('combo-pick')))) {   /* pick one */
      [].forEach.call((el.parentNode || document).querySelectorAll('button[data-chip]'), function (b) { b.classList.toggle('on', b === el); });
    } else {
      el.classList.toggle('on');
    }
    return;
  }
  if (el.hasAttribute('data-waiter')) { setWaiter(el.getAttribute('data-waiter')); closeModal(); return; }
  if (el.hasAttribute('data-d')) { ui.deal = null; setDiscount(el.getAttribute('data-d')); closeModal(); return; }
  var id = +el.getAttribute('data-id'), i = +el.getAttribute('data-i');
  if (blockedForMe(el.getAttribute('data-act'), el.getAttribute('data-v'))) return;
  switch (el.getAttribute('data-act')) {
    case 'basket-show': basketShow(); break;
    case 'basket-close': basketPanel = false; closeModal(); break;
    case 'basket-owner':
      $('baristaScreen').classList.add('hidden'); $('ownerScreen').classList.remove('hidden'); refreshAll(); break;
    case 'basket-take': basketAct(el.getAttribute('data-v'), 'take'); break;
    case 'basket-drop': if (window.confirm('Drop this basket?')) basketAct(el.getAttribute('data-v'), 'drop'); break;
    case 'basket-dismiss':
      basketPanel = false;
      openModal('<h2 id="modalTitle">Why dismiss this basket?</h2>' + ['picked up by staff', 'put back', 'camera mistake', 'other'].map(function (why) { return '<button type="button" class="btn secondary" data-act="basket-reason" data-v="' + esc(el.getAttribute('data-v')) + '" data-why="' + why + '">' + why + '</button>'; }).join('')); break;
    case 'basket-reason': basketAct(el.getAttribute('data-v'), 'drop', el.getAttribute('data-why')); break;
    case 'basket-check': delete cart[i].cameraCheck; renderCart(); break;
    case 'add': addToCart(i, el); break;
    case 'inc': cart[i].q++; renderCart(true); break;
    case 'dec': cart[i].q--; if (cart[i].q <= 0) cart.splice(i, 1); renderCart(true); break;
    case 'clear-cart': cart = []; if (CAMERAS && $('orderNote') && $('orderNote').value === basketNote) $('orderNote').value = ''; basketNote = ''; renderCart(); break;
    case 'charge':
      var ca = channelAccount();
      if (ca) confirmOrder('Unpaid', { acct: ca.id, name: ca.name });
      else if (ui.payment === 'Credit') askCredit(function (p) { confirmOrder('Credit', { name: p.name, credit: { id: p.id, name: p.name } }); });
      else confirmOrder(ui.payment);
      break;
    case 'pay-later': if (CFG.PAY_LATER_SIMPLE) confirmOrder('Unpaid'); else askAccount(); break;
    case 'pay-now': ui.payNow = true; renderCart(); break;
    case 'cash-note': if ($('cashGot')) { $('cashGot').value = el.getAttribute('data-v'); cashTyped(); } break;
    case 'paid-cash-note': if ($('paidCashGot')) { $('paidCashGot').value = el.getAttribute('data-v'); paidCashTyped(); } break;
    case 'run-note': askRunNote(id); break;
    case 'run-note-chip': toggleRunNoteChip(el.getAttribute('data-v')); break;
    case 'run-note-save': saveRunNote(false); break;
    case 'run-note-clear': saveRunNote(true); break;
    case 'acct-pick':
      var pick = accountById(id); closeModal();
      if (pick) confirmOrder('Unpaid', { acct: pick.id, name: pick.name });
      break;
    case 'acct-other':
      var who = $('acctOther').value.trim(), known = accountNamed(who);
      if (!who) { toast('Type their name'); break; }
      closeModal(); confirmOrder('Unpaid', known ? { acct: known.id, name: known.name } : { name: who });
      break;
    case 'acct-receive': askReceive(el.getAttribute('data-key')); break;
    case 'credit-pick': pickCredit(num(el.getAttribute('data-id'))); break;
    case 'credit-new': takeTypedCredit(); break;
    case 'credit-view': var ck = el.getAttribute('data-key'); creditShow[ck] = !creditShow[ck]; renderCredit(); break;
    case 'credit-copy':
      var cg = creditGroup(el.getAttribute('data-key'));
      if (cg) copyText(creditText(cg, creditMonthNow()), cg.name + '\'s list copied. Paste it into WhatsApp.');
      break;
    case 'credit-copy-all': copyText(creditMonthText(creditMonthNow()), 'Month list copied. Paste it into WhatsApp.'); break;
    case 'credit-csv': creditCsv(creditMonthNow()); break;
    case 'credit-settle': askCreditSettle(el.getAttribute('data-key')); break;
    case 'credit-settle-go': settleCredit(el.getAttribute('data-v') === 'Salary' ? 'Salary' : 'Cash'); break;
    case 'credit-month': loadCreditMonth(shiftMonth(creditMonthNow(), num(el.getAttribute('data-step')))); break;
    case 'credit-lock': lockCredit(); break;
    case 'credit-pin-save': saveCreditPin(); break;
    case 'credit-goto': var gm = el.getAttribute('data-m') || ''; if (/^\d{4}-\d{2}$/.test(gm) && gm <= curMonth()) loadCreditMonth(gm); break;
    case 'credit-add': addCreditPerson(); break;
    case 'credit-del': removeCreditPerson(num(el.getAttribute('data-id'))); break;
    case 'acct-settle': settle(el.getAttribute('data-v')); break;
    case 'acct-statement':
      var grp = owedGroup(el.getAttribute('data-key'));
      if (grp) copyText(statementText(grp), 'Statement copied. Paste it into WhatsApp.');
      break;
    case 'acct-remove':
      var gone = accountById(id);
      if (gone) { gone.deleted = true; stamp(gone); commit('accounts', gone.id); refreshAll(); toast(gone.name + ' removed'); }
      break;
    case 'set-opening':
      var oCard = el.closest('.close-card'); syncDraftFromDom(oCard);
      var oin = oCard.querySelector('.open-in'), ov = parseFloat(oin && oin.value);
      if (isNaN(ov) || ov < 0) { toast('Type the cash the day began with'); break; }
      if (oin) oin.blur();
      saveDay(isoNow(), { opening: ov }); closeDraft = null; refreshAll(); toast('Opening cash set');
      break;
    case 'close-day':
      var closeEl = el.closest('.close-card'); syncDraftFromDom(closeEl);
      var cin = closeEl.querySelector('.count-in'), cv = parseFloat(cin && cin.value), fg = dayFigures(isoNow());
      if (isNaN(cv) || cv < 0) { toast('Count the drawer and type the total first'); break; }
      if (cin) cin.blur();
      var cardV = null, meezanV = null, faysalV = null, transV = null;
      if (CFG.CARD_AT_CLOSE) {
        var meezanEl = closeEl.querySelector('.card-meezan-in'), faysalEl = closeEl.querySelector('.card-faysal-in');
        var transEl = closeEl.querySelector('.transfer-in');
        var bf = bankFeed(isoNow()), cf = cardFeed(isoNow());
        if (cf) {
          cardV = num(cf.total);
        } else {
          meezanV = parseFloat(meezanEl ? meezanEl.value : '');
          faysalV = parseFloat(faysalEl ? faysalEl.value : '');
          if (isNaN(meezanV) || meezanV < 0) { toast('Type the Meezan card total, or 0'); if (meezanEl) meezanEl.focus(); break; }
          if (isNaN(faysalV) || faysalV < 0) { toast('Type the Faysal card total, or 0'); if (faysalEl) faysalEl.focus(); break; }
          cardV = meezanV + faysalV;
        }
        transV = bf ? num(bf.total) : parseFloat(transEl ? transEl.value : '');
        if (isNaN(transV) || transV < 0) { toast('Type the bank transfers received, or 0'); if (transEl) transEl.focus(); break; }
      }
      if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
      var recNow = dayRec(isoNow()), shut = function (k) {
        var patch = { opening: fg.opening, expected: fg.expected, counted: cv, by: whoName(), closedAt: timeNow() }; if (k) patch.ok = k;
        if (cardV != null) {
          patch.cardCounted = cardV;
          if (meezanV != null) patch.cardMeezanCounted = meezanV;
          if (faysalV != null) patch.cardFaysalCounted = faysalV;
          patch.transferCounted = transV;
          patch.cardExpected = fg.cardIn;
          patch.transferExpected = fg.transferIn;
          patch.transferFrom = bankFeed(isoNow()) ? 'bank texts, to ' + txt(bankFeed(isoNow()).last, 5) : 'typed';
          patch.cardFrom = cardFeed(isoNow()) ? 'terminal record, to ' + txt(cardFeed(isoNow()).last, 5) : 'typed (Meezan + Faysal)';
        }
        saveDay(isoNow(), patch); closeDraft = null; refreshAll();
        toast(cv === fg.expected ? 'Day closed. The drawer matches.' : 'Day closed. The drawer is ' + (cv > fg.expected ? 'over' : 'short') + ' by ' + money(Math.abs(cv - fg.expected)));
      };
      if (recNow && recNow.counted != null && (num(recNow.counted) !== cv || (cardV != null && (num(recNow.cardCounted) !== cardV || num(recNow.transferCounted) !== transV))) && needsOk('reclose')) {
        approve('reclose', dayId(isoNow()), 0, 'Count the drawer again: was ' + money(recNow.counted) + ', now ' + money(cv), shut); break;
      }
      shut('');
      break;
    case 'copy-report': copyText(dayReport(el.getAttribute('data-iso')), 'Report copied. Paste it into WhatsApp.'); break;
    case 'move-add':
      var card = el.closest('.close-card'), amt = parseFloat(card.querySelector('.move-amt').value), why = card.querySelector('.move-why').value.trim();
      if (!amt || amt <= 0 || !why) { toast('Type the amount and the reason'); break; }
      var mv = { id: newId(), iso: isoNow(), amount: amt * (el.getAttribute('data-dir') === '1' ? 1 : -1), reason: txt(why, 60), by: whoName(), time: timeNow(), u: nowMs() };
      if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
      var putMove = function (k) { if (k) mv.ok = k; more.moves.push(mv); commit('moves', mv.id); refreshAll(); toast(mv.amount < 0 ? 'Cash taken out recorded' : 'Cash put in recorded'); };
      if (mv.amount < 0 && needsOk('cashout')) { approve('cashout', mv.id, -mv.amount, 'Cash taken out: ' + money(-mv.amount) + ', ' + mv.reason, putMove); break; }
      putMove('');
      break;
    case 'served': markServed(id, false); break;
    case 'unserve': markServed(id, true); break;
    case 'who': if (acct) askMe(); else if (rolesOn) askWhoAmI(false); else askWho(false); break;
    case 'who-pick': setWho(el.getAttribute('data-v')); closeModal(); toast((who || 'Nobody') + ' is on the till'); break;
    case 'count-ask': askCount(); break;
    case 'count-save': saveCount(); break;
    case 'waste-ask': askWaste(); break;
    case 'waste-save':
      var wi = stockById(num($('wsItem').value)), wr = wi ? enteredQuantity(wi, 'wsQty') : null, wq = wr && wr.q;
      if (wi && !wr) break;
      if (!wi || !(wq > 0)) { toast('Pick the item and type how much'); break; }
      var wm = { id: newId(), iso: isoNow(), s: wi.id, q: -wq, kind: 'waste', note: txt($('wsWhy').value.trim(), 60), by: whoName(), time: timeNow(), u: nowMs() };
      more.stockmoves.push(wm); commit('stockmoves', wm.id); closeModal(); refreshAll(); toast(countText(wi.id, wq) + ' of ' + wi.name + ' recorded as waste');
      break;
    case 'vendor-edit': askVendor(id); break;
    case 'vendor-save': saveVendor(id); break;
    case 'vendor-del': delVendor(id); break;
    case 'vitem-edit': askVendorItem(id, num(el.getAttribute('data-vi'))); break;
    case 'vitem-save': saveVendorItem(id, num(el.getAttribute('data-vi'))); break;
    case 'vitem-del': delVendorItem(id, num(el.getAttribute('data-vi'))); break;
    case 'vdel-ask': askVendorMove('delivery', id); break;
    case 'vret-ask': askVendorMove('return', id); break;
    case 'vmove-save': saveVendorMove(el.getAttribute('data-kind'), id); break;
    case 'vsettle': markSettled(id, el.getAttribute('data-week')); break;
    case 'vstatement': copyText(vendorStatement(id, el.getAttribute('data-week')), 'Statement copied. Paste it into WhatsApp.'); break;
    case 'stock-apply': applyStockRevision(); break;
    case 'stock-edit': askStockItem(id); break;
    case 'stock-save': saveStockItem(id); break;
    case 'stock-del':
      var sd = stockById(id);
      if (sd) { sd.deleted = true; stamp(sd); commit('stock', sd.id); closeModal(); refreshAll(); toast(sd.name + ' removed'); }
      break;
    case 'rc-ask': askRecipe(el.getAttribute('data-key')); break;
    case 'rc-add': readRecipe(); rcEdit.lines.push({ s: liveStock()[0].id, q: 0 }); drawRecipe(); break;
    case 'rc-del': readRecipe(); rcEdit.lines.splice(i, 1); drawRecipe(); break;
    case 'rc-save': saveRecipe(); break;
    case 'move-del':
      more.moves.forEach(function (m) { if (m.id === id) { m.deleted = true; stamp(m); commit('moves', m.id); } });
      refreshAll();
      break;
    case 'open-sheet': openSheet(); break;
    case 'close-sheet': closeSheet(); break;
    case 'custom': openCustom(); break;
    case 'discount': openDiscount(); break;
    case 'apply-disc': ui.deal = null; setDiscount($('discountPct').value); closeModal(); break;
    case 'line-note': openLineNote(i); break;
    case 'apply-note': if (el.getAttribute('data-w') === 'chg') chgNoteApply(false); else { setLineParts(i, partsFromModal()); setLineMods(i, modsFromModal()); setLineNote(i, noteFromModal()); } closeModal(); break;
    case 'clear-note': if (el.getAttribute('data-w') === 'chg') chgNoteApply(true); else { setLineMods(i, []); setLineNote(i, ''); } closeModal(); break;
    case 'chg-note': chgNoteOpen(i); break;
    case 'rekitchen': rekitchen(id); break;
    case 'waiter': openWaiter(); break;
    case 'person-add': askPerson(0); break;
    case 'person-edit': askPerson(id); break;
    case 'person-save': savePerson(id); break;
    case 'person-del': removePerson(id); break;
    case 'outs-ask': askOuts(); break;
    case 'remake-ask': askRemake(id); break;
    case 'chg-ask': closeModal(); askChange(id); break;
    case 'ord-other': ui.ordersPay = ui.ordersPay === 'Paid' ? 'Unpaid' : 'Paid'; ui.ordSvc = 'All'; renderOrdersTab(); break;
    case 'ord-all': ui.ordSvc = 'All'; renderOrdersTab(); break;
    case 'table-add': addCartToOrder(id); break;
    case 'chg-dec': changeQty(i, -1); break;
    case 'chg-inc': changeQty(i, 1); break;
    case 'chg-add': changeAdd(i); break;
    case 'chg-cat': chg.cat = el.getAttribute('data-v'); renderChange(); break;
    case 'chg-pay': chg.pay = el.getAttribute('data-v'); renderChange(); break;
    case 'chg-apply': applyChange(); break;
    case 'chg-cancel': closeChangePage(); break;
    case 'chg-open-sheet': if ($('chgPanel')) { $('chgPanel').classList.add('open'); document.body.style.overflow = 'hidden'; } break;
    case 'chg-cancel-why': pickCancelWhy(el.getAttribute('data-v')); break;
    case 'chg-cancel-go': confirmCancelWhy(); break;
    case 'chg-cancel-abort': chg.pendingCancel = null; chg.cancelPick = ''; closeModal(); break;
    case 'me-pick': askMyPin(id); break;
    case 'me-back': askWhoAmI(!me); break;
    case 'me-go': meLogin(id); break;
    case 'ap-who': apAsk.by = el.getAttribute('data-v'); [].forEach.call($('apWho').querySelectorAll('button'), function (b) { b.classList.toggle('on', b === el); }); break;
    case 'ap-go': approveGo(); break;
    case 'bill-ask': billPlease(id); break;
    case 'staff-add': askStaff(0); break;
    case 'staff-edit': askStaff(id); break;
    case 'staff-save': saveStaff(id); break;
    case 'roles-toggle': toggleRoles(); break;
    case 'cap-save': saveCap(); break;
    case 'menu-publish': publishMenu(false); break;
    case 'log-refresh': loadLog(); break;
    case 'remake-send': sendRemake(id); break;
    case 'loyal-add': addFreeItem(); break;
    case 'outs-apply': applyOuts(); break;
    case 'sign-ask': askSignoff(el.getAttribute('data-v')); break;
    case 'bell-test': bellTest(); break;
    case 'sound-on': unlockSound(); ring('sign'); toast('Waiter bell is on'); break;
    case 'sign-now': signNow(el.getAttribute('data-v')); break;
    case 'apply-waiter': setWaiter($('waiterText').value); closeModal(); break;
    case 'clear-waiter': setWaiter(''); closeModal(); break;
    case 'save-custom': addCustom(); break;
    case 'close-modal': closeModal(); break;
    case 'reprint': askPayMethod(id, findOrder(id) && findOrder(id).payment === 'Unpaid' ? 'bill' : 'reprint'); break;
    case 'reprint-by':
    case 'pay-method': payMethodBy(id, el.getAttribute('data-v'), el.getAttribute('data-mode') || ''); break;
    case 'reslip': reslip(id); break;
    case 'ask-paid': askPayMethod(id, 'pay'); break;
    case 'paid-by': markPaid(id, el.getAttribute('data-v')); break;
    case 'paid-deal': paidDealPick(el.getAttribute('data-v')); break;
    case 'paid-disc': paidDiscPick(el.getAttribute('data-v')); break;
    case 'paid-disc-apply': paidDiscApplyCustom(); break;
    case 'ask-void': askVoid(id); break;
    case 'void-reason':
      [].forEach.call($('voidReasons').querySelectorAll('button'), function (b) { b.classList.toggle('on', b === el); });
      $('voidOther').classList.toggle('hidden', el.getAttribute('data-v') !== 'Other');
      $('voidGo').disabled = false;
      if (el.getAttribute('data-v') === 'Other') $('voidOther').focus();
      break;
    case 'confirm-void': voidOrder(id); break;
    case 'ask-del-exp': askDelExpense(id); break;
    case 'exp-line-add':
      addExpLineRow(el.getAttribute('data-form') === 'o' ? 'o' : 'b');
      break;
    case 'exp-line-del':
      var expRow = el.closest('.exp-line'), expBox = el.closest('.exp-lines'), expForm = expBox && expBox.getAttribute('data-form');
      if (expBox && expRow) {
        if (expBox.querySelectorAll('.exp-line').length <= 1) {
          var nm = expRow.querySelector('.exp-item-name'), am = expRow.querySelector('.exp-item-amt');
          if (nm) nm.value = ''; if (am) am.value = '';
        } else expRow.remove();
        updateExpTotal(expForm === 'o' ? 'o' : 'b');
      }
      break;
    case 'confirm-del-exp': delExpense(id); break;
    case 'wgh-pick':
      wgh.sel = id; renderWeighItems(); renderWeighForm();
      if (window.innerWidth <= 900) $('wghScale').scrollIntoView({ behavior: 'smooth', block: 'start' });
      if (window.matchMedia && !window.matchMedia('(pointer:coarse)').matches) $('wghAmt').focus();
      break;
    case 'wgh-clear': wgh.sel = 0; renderWeighItems(); renderWeighForm(); break;
    case 'wgh-connect': if (window.FATMAN_GAS) window.FATMAN_GAS.connect(); else toast('The scale reader did not load. Refresh the page.'); break;
    case 'wgh-forget':
      if (window.FATMAN_GAS && window.FATMAN_GAS.forgetWeigh()) toast('This till stopped reading the stock scale');
      break;
    case 'page': goPage(el.getAttribute('data-v')); break;
    case 'deal-edit': askDeal(el.getAttribute('data-v') || ''); break;
    case 'deal-save': saveDealForm(); break;
    case 'deal-onoff': toggleDeal(el.getAttribute('data-v')); break;
    case 'deal-part-add': addDealPart(); break;
    case 'deal-part-del': delDealPart(i); break;
    case 'deal-photo-del': dropDealPhoto(); break;
    case 'station-on': stationStart(); break;
    case 'station-off': stationStop(); break;
    case 'station-test': stationTest(); break;
    case 'lan-check': lanCheckNow(); break;
    case 'lan-test': lanTest(); break;
    case 'lan-toggle': lanToggle(); break;
    case 'kp-info': toast(noServer() ? 'No internet, so the kitchen printer cannot hear of orders. This till prints the kitchen slips until it is back.' : 'The kitchen printer is offline, so this till prints the kitchen slips. Check the kitchen device.'); break;
    case 'kitchen-toggle': setKitchenPrinter(); break;
    case 'wpin-set': askWaiterPin(id); break;
    case 'wpin-save': saveWaiterPin(id); break;
    case 'wpin-off': dropWaiterPin(id); break;
    case 'sync': syncNow(); break;
    case 'test-sync': testSync(); break;
    case 'export-csv': exportCsv(); break;
    case 'export-json': exportJson(); break;
    case 'pin-line': makePinLine(); break;
    case 'logout': logout(); break;
    case 'mod-pos': openSide('pos'); break;
    case 'mod-counter': openSide('counter'); break;
    case 'mod-waiter': openSide('waiter'); break;
    case 'mod-hr': openHr(); break;
    case 'mod-perms': openHr('/permissions'); break;
    case 'mod-back': if (role && hasModules()) openModules(); break;
    case 'own-eye': (function () {
      var p = $('ownPass'), show = p.type === 'password';
      p.type = show ? 'text' : 'password'; el.textContent = show ? 'Hide' : 'Show';
      el.setAttribute('aria-pressed', String(show)); el.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
    })(); break;
  }
}
function bindSeg(id, fn) {
  $(id).addEventListener('click', function (ev) {
    var b = ev.target.closest('button'); if (!b) return;
    setSeg(id, b.getAttribute('data-v')); fn(b.getAttribute('data-v'));
  });
}
function init() {
  initBaskets();
  if (!VENDORS_ON && $('oTabShelfBtn')) $('oTabShelfBtn').remove();
  if (CFG.TABLES && $('custName')) $('custName').placeholder = 'Table number or name';
  load(); loadAuth();
  /* the way in this device used last; a till that has always opened with its PIN stays on the PIN */
  var mode = ''; try { mode = localStorage.getItem(MODE_KEY) || ''; } catch (e) {}
  loginRole = ['email', 'barista', 'waiter'].indexOf(mode) >= 0 ? mode : auth.roles.barista || !BACKEND ? 'barista' : 'email';
  /* ask the browser not to clear this site's saved orders when the device runs low on space */
  try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(function () {}); } catch (e) {}
  if (!storageOK) $('storageWarning').classList.remove('hidden');
  renderLogin();
  renderChannels();
  if ($('kdsTab')) $('kdsTab').classList.toggle('hidden', !KDS);
  ['bExpLine', 'oExpLine'].forEach(function (id) {
    var sel = $(id); if (!sel) return;
    sel.innerHTML = '<option value="">Which line of the books? (optional)</option>' + (CFG.EXPENSE_LINES || DEFAULT_LINES).map(function (l) {
      return '<option value="' + esc(l[0]) + '">' + esc(l[1]) + '</option>';
    }).join('');
  });
  document.addEventListener('click', onClick);
  $('ownerForm').addEventListener('submit', function (ev) { ev.preventDefault(); emailTryLogin(); });
  document.addEventListener('keydown', function (ev) {
    lastActive = Date.now();
    if (ev.key === 'Escape' && !$('modal').classList.contains('hidden')) { closeModal(); return; }
    if (ev.key === 'Enter' && ev.target.tagName === 'INPUT' && !$('modal').classList.contains('hidden')) {
      var go = $('modalCard').querySelector('.btn.primary, .btn.dark:not([disabled])'); if (go) { ev.preventDefault(); go.click(); } return;
    }
    if (modulesShown() && !ev.metaKey && !ev.ctrlKey && !ev.altKey && $('modal').classList.contains('hidden')) {
      if (ev.key === '1' && hasSide('pos')) { openSide('pos'); return; }
      if (ev.key === '2' && hasSide('hr')) { openHr(); return; }
    }
    if (role || ev.metaKey || ev.ctrlKey || ev.altKey) return;
    if (ev.target && /^(INPUT|TEXTAREA|SELECT)$/.test(ev.target.tagName)) return;
    if (/^\d$/.test(ev.key)) {
      pressKey(ev.key);
      var k = document.querySelector('#keypad [data-k="' + ev.key + '"]'); bump(k, 'hit'); setTimeout(function () { k.classList.remove('hit'); }, 140);
    } else if (ev.key === 'Backspace') pressKey('back');
  });
  $('searchInput').addEventListener('input', function () { ui.q = this.value; renderTiles(); });
  if ($('custPhone')) $('custPhone').addEventListener('input', phoneTyped);
  if ($('tableNo')) $('tableNo').addEventListener('input', syncOrderTableLbl);
  if ($('cashGot')) $('cashGot').addEventListener('input', cashTyped);
  setInterval(function () { updateLate(); if (role === 'owner') { renderPass(); if (ui.otab === 'pass' && BACKEND && !syncing) runSync(); } }, 20000);   /* the late badge and the beep work on every tab, not only the kitchen screen */
  bindSeg('chanSeg', function (v) { ui.channel = v; ui.payNow = false; if (SERVICE && $('svcSeg')) { $('svcSeg').classList.toggle('hidden', v === 'Foodpanda'); } renderCart(); });
  bindSeg('ordersPaySeg', function (v) { ui.ordersPay = v === 'Paid' ? 'Paid' : 'Unpaid'; renderOrdersTab(); });
  bindSeg('ordersSvcSeg', function (v) { ui.ordSvc = v; renderOrdersTab(); });
  $('ordSearch').addEventListener('input', function () { ui.ordQ = this.value; renderOrdersTab(); });
  if ($('svcSeg')) { renderServiceSeg(); bindSeg('svcSeg', function (v) { setService(v); }); }
  bindSeg('paySeg', function (v) { ui.payment = v; renderCart(); });
  bindSeg('bExpType', function (v) { ui.bExpType = v; });
  bindSeg('wghCat', function (v) { wgh.cat = v === 'veg' ? 'veg' : 'meat'; renderWeighItems(); });
  $('wghAmt').addEventListener('input', weighNotes);
  $('wghForm').addEventListener('submit', function (ev) { ev.preventDefault(); addWeighed(); });
  bindSeg('oExpType', function (v) { ui.oExpType = v; });
  $('crLock').addEventListener('submit', function (ev) { ev.preventDefault(); unlockCredit(); });
  $('acctForm').addEventListener('submit', function (ev) {
    ev.preventDefault();
    if (addAccount($('acctName').value)) { $('acctName').value = ''; refreshAll(); toast('Account added'); }
  });
  document.addEventListener('change', function (ev) {
    if (!ev.target.closest || !ev.target.closest('#rcvList')) return;
    updateReceiveTotals();
  });
  /* the deal form: a new item redraws its row (its swaps belong to its section); the rest only redo the sums */
  document.addEventListener('change', function (ev) {
    var t = ev.target; if (!t || !t.classList) return;
    if (t.classList.contains('dl-item')) { readDealParts(); drawDealParts(); } else if (t.id === 'dlImg') updateDealSum();
    else if (t.id === 'dlFile') { var f = t.files && t.files[0]; t.value = ''; if (f) pickDealPhoto(f); }
  });
  document.addEventListener('input', function (ev) {
    var t = ev.target; if (!t || !t.classList) return;
    if (t.id === 'dlPrice' || t.classList.contains('dl-q')) updateDealSum();
  });
  document.addEventListener('input', function (ev) {
    var t = ev.target;
    if (!t || !t.classList || !(t.classList.contains('exp-item-name') || t.classList.contains('exp-item-amt'))) return;
    var box = t.closest('.exp-lines');
    updateExpTotal(box && box.getAttribute('data-form') === 'o' ? 'o' : 'b');
  });
  bindSeg('periodSeg', function (v) { setPeriod(v); });
  if ($('periodMonth')) $('periodMonth').addEventListener('change', function () { if (this.value) setPeriod('past', this.value); else setPeriod('month'); });
  bindSeg('voidSeg', function (v) { voidAll = v === 'all'; renderVoid(); });
  bindSeg('paperSeg', function (v) { paper80 = v === '80'; save(); toast('Receipts set to ' + v + ' mm paper'); });
  $('matchaMode').addEventListener('change', function () { matchaLocal = this.value === 'local'; save(); toast('Matcha cost updated'); });
  $('bExpForm').addEventListener('submit', function (ev) { ev.preventDefault(); addExpense('b', 'Barista', EXP_FROM_TILL, ui.bExpType); });
  $('expTill').parentNode.classList.toggle('hidden', !EXP_FROM_TILL);
  $('oExpForm').addEventListener('submit', function (ev) { ev.preventDefault(); addExpense('o', '', EXP_FROM_TILL && $('expTill').checked, ui.oExpType); $('expTill').checked = true; });
  window.addEventListener('resize', measureTop);
  window.addEventListener('storage', function (ev) {
    if (ev.key === AUTH_KEY) { loadAuth(); return; }
    if (ev.key !== KEY || !ev.newValue) return;
    var d; try { d = JSON.parse(ev.newValue); } catch (e) { return; }
    /* another tab on this device saved: take in its orders and its upload list */
    var grew = mergeRemote(Object.assign({}, d, d.more && typeof d.more === 'object' ? d.more : {}));
    Object.keys(d.outbox && typeof d.outbox === 'object' ? d.outbox : {}).forEach(function (k) { if (recFor(k)) outbox[k] = d.outbox[k]; });
    if (num(d.cursor) > cursor) cursor = num(d.cursor);
    if (role) { if (grew) renderTiles(); refreshAll(); if (role === 'barista') renderCart(); }
  });
  window.addEventListener('online', function () { if (role) runSync(); });
  document.addEventListener('visibilitychange', function () {
    if (!document.hidden && role) { refreshAll(); runSync(); }
  });
  setInterval(function () {
    if (acct && modulesShown()) {
      if (Date.now() - lastActive > OWNER_IDLE_MS) {
        /* the till's own PC goes back to the counter: locked, it would stop printing the waiters' slips */
        if (role === 'barista' && !(me && me.dev)) openSide('counter'); else logout('Locked after 5 minutes idle');
        return;
      }
      if (!document.hidden) loadModData();
    }
    if (!role) {
      $('loginDay').textContent = bizLabel(); return;
    }
    if (role === 'owner' && Date.now() - lastActive > OWNER_IDLE_MS) { logout('Dashboard locked after 5 minutes idle'); return; }
    if (!document.hidden) { runSync(); if (Date.now() - menuAt > 110000) loadMenuFromServer(); }
  }, 60000);
  setInterval(fastSyncTick, 2000);
  /* Chrome slows a page's timers once it is behind other windows (to once a minute after five minutes), and the
     waiters' kitchen slips would wait for it. A worker's timer is not slowed, so it also ticks the page. */
  try {
    var tickWorker = new Worker(URL.createObjectURL(new Blob(['setInterval(function(){postMessage(1)},2000)'], { type: 'text/javascript' })));
    tickWorker.onmessage = function () { if (document.hidden) fastSyncTick(); };
  } catch (e) {}
  loadMenuFromServer();
}
/* gas.js (the gas cylinders' scale, 11 Dec 2026) works through these */
window.FATMAN_TILL = {
  $: $, api: api, token: token, can: can, esc: esc, toast: toast, openModal: openModal, closeModal: closeModal, showOTab: showOTab,
  role: function () { return authRole(); }, otab: function () { return ui.otab; },
  onWeigh: function () { paintWeigh(); }
};
init();
})();
