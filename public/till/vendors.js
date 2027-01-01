/* FATMAN POS — expenses and vendors (1 Jan 2027).
   POS Admin, Expenses: first all the money going out in one list, from the counter, from the admin and to vendors. Then
   the vendors: a vendor is added once, then every payment is entered under it: how much, on which day, for which
   days, what came in, how it was paid and by whom. The history stays on the server, whole, newest first. Nothing here is
   an expense and nothing touches the drawer. A vendor may bring goods on credit: the stock that comes in then adds to
   what is owed by itself, and whoever signs in is told once it nears the limit. The page and each of its buttons have their own permission (pos.vendors). */
(function () {
'use strict';
var T = window.FATMAN_TILL;
if (!T) return;
var $ = T.$, esc = T.esc, n0 = T.stock.n0, num = T.stock.num;
var METHODS = [['Cheque', 'By Cheque'], ['Cash', 'By Cash'], ['Transfer', 'By Account Transfer']];
var ERR = {
  auth: 'Your sign-in has ended. Sign in again.', owner_only: 'Vendors are in POS Admin only.', not_allowed: 'This is not switched on for you. Ask the super admin.',
  no_name: 'Type the vendor\'s name.', exists: 'There is already a vendor with this name.', no_vendor: 'That vendor is not there any more.',
  no_entry: 'That entry is not there any more.', bad_dates: 'Pick both dates, the first one first.', too_long: 'Pick 100 days or fewer at a time.',
  built_in: 'This vendor is always there and cannot be removed.', has_payments: 'This vendor has payments, so it stays.', no_payment: 'That payment is not there any more.',
  bad_amount: 'Type the amount that was paid.', bad_day: 'Pick the day it was paid, today or earlier.', bad_period: 'Pick both dates of the period, the first one first.',
  bad_limit: 'Type the credit limit.', bad_warn: 'The reminder has to start above 0 and not above the limit.', bad_opening: 'Type what was already owed, or 0.',
  bad_since: 'Pick the day to count from, today or earlier.', no_items: 'Pick what this vendor brings.', item_taken: 'Another credit vendor already brings one of these items.',
  bad_rate: 'Type the rate.', bad_cost: 'Type what this delivery cost.', not_theirs: 'This vendor does not bring that item.', no_delivery: 'That delivery is not there any more.',
  no_material: 'Type what was received.', bad_qty: 'Type how much was received.', bad_method: 'Pick how it was paid.', no_payer: 'Type who made the payment.'
};
/* the field each mistake belongs to */
var AT = { no_vendor: 'vnVendor', bad_amount: 'vnAmt', bad_day: 'vnDay', bad_period: 'vnFrom', no_material: 'vnMat', bad_qty: 'vnQty', no_payer: 'vnBy' };
var PAGE = 40;
var s = fresh('');

function fresh(tok) { return { tok: tok, view: 'all', list: null, out: null, outErr: '', from: '', to: '', per: 'month', group: '', shown: PAGE, adding: false, today: '', payers: [], err: '', hist: {}, id: '', form: null, back: 'list', find: '', busy: false }; }
function newId() { return 'v' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10) + 'x'; }
function may(what) { return T.can('pos.vendors.' + what); }
function told(err, j) { return err ? 'Could not reach the server. Check the internet and try again.' : ERR[j.error] || 'The server could not do that. Try again.'; }
function call(fn, p, cb) {
  var mine = s; p.token = T.token();
  T.api(fn, p, function (err, j) { if (mine === s) cb(err || !j.ok ? told(err, j) : '', j, j && j.error); });
}
function vendor(id) { return (s.list || []).filter(function (v) { return v.id === id; })[0] || null; }
function payment(id) { return ((s.hist[s.id] || {}).rows || []).filter(function (r) { return r.id === id; })[0] || null; }
function methodName(m) { return METHODS.filter(function (x) { return x[0] === m; }).map(function (x) { return x[1]; })[0] || m; }
function date(iso, year) { return new Date(iso + 'T12:00:00').toLocaleDateString('en-GB', year === false ? { day: 'numeric', month: 'short' } : { day: 'numeric', month: 'short', year: 'numeric' }); }
function period(a, b) { return a === b ? date(a) : date(a, a.slice(0, 4) !== b.slice(0, 4)) + ' to ' + date(b); }
function plural(n, one) { return n + ' ' + one + (n === 1 ? '' : 's'); }
/* 1000000 is easy to get a zero wrong in, so it is said back as people say it */
function spoken(n) {
  if (!(n >= 1e5)) return '';
  var big = n >= 1e7, v = Math.round(n / (big ? 1e7 : 1e5) * 1000) / 1000;
  return v + (big ? ' crore' : ' lakh');
}

/* ====== LOADING ====== */
function load() {
  call('pos_vendors', {}, function (bad, j) {
    s.err = bad;
    if (!bad) { badge(j.vendors.filter(function (v) { return v.credit && v.credit.level; }).length); s.list = j.vendors; s.today = j.today; s.payers = j.payers; }
    var next = s.payNext; s.payNext = '';
    if (next && vendor(next) && s.view === 'vendor' && s.id === next) { openPay(next, null); return; }
    if (s.view !== 'pay') draw();
  });
}
function loadHist(id) {
  call('pos_vendor_history', { vendor: id }, function (bad, j) {
    s.hist[id] = bad ? { err: bad, rows: (s.hist[id] || {}).rows } : { rows: j.payments, came: j.deliveries || [], credit: j.credit };
    if (s.view === 'vendor' && s.id === id) draw();
    else if (s.view === 'pay') paint();
  });
}

/* ====== BUYING ON CREDIT ====== */
function badge(n) { s.due = n; var el = $('oTabVendors'); el.textContent = n; el.classList.toggle('hidden', !n); }
function bar(c, limit) { return '<span class="vn-bar ' + c.level + '" aria-hidden="true"><i style="width:' + Math.max(0, Math.min(100, c.owed / limit * 100)).toFixed(1) + '%"></i></span>'; }
function room(c, limit) { return c.owed > limit ? n0(c.owed - limit) + ' over the limit' : c.owed === limit ? 'the limit is reached' : n0(limit - c.owed) + ' left'; }
function unpriced(c) { return c.noPrice === 1 ? '1 delivery has no price yet, so it is not counted' : c.noPrice + ' deliveries have no price yet, so they are not counted'; }
function owedTop(label, c) {
  return '<div><span class="stat-l">' + esc(label) + '</span><b class="num">' + n0(c.owed) + '</b><small>PKR' + (spoken(c.owed) ? ', ' + spoken(c.owed) : '') + '</small></div>';
}
function creditBox(v, c) {
  return '<div class="card vn-credit ' + c.level + '"><div class="vn-credit-top">' + owedTop('Owed now', c) +
    (c.level ? '<span class="vn-chip hot">' + (c.level === 'over' ? 'Limit reached, pay now' : 'Time to pay') + '</span>' : '') + '</div>' + bar(c, v.limit) +
    '<p>' + esc('Limit ' + n0(v.limit) + ', ' + room(c, v.limit) + '. Reminder from ' + n0(v.warnAt) + '.') + '</p>' +
    '<p class="hint">' + esc('Since ' + date(v.since) + ': ' + n0(v.opening) + ' owed at the start, ' + n0(c.brought) + ' came in, ' + n0(c.payments) + ' paid.') + '</p>' +
    (c.noPrice ? '<p class="vn-warn">' + esc(unpriced(c)) + '. ' + (may('edit') ? 'Set the rate below and they are priced by it.' : 'The rate has to be set.') + '</p>' : '') + '</div>';
}
/* ====== WHAT THE GOODS COST ======
   The counter only weighs the goods in; the rate set here prices each delivery as it arrives. */
function item(sid) { return T.stock.byId(sid); }
function measure(sid) {   /* what a rate is for: {per: how many of the item's own unit, unit: the word} */
  var u = (item(sid) || {}).unit;
  return u === 'g' ? { per: 1000, unit: 'kg' } : u === 'ml' ? { per: 1000, unit: 'litre' } : { per: 1, unit: u === 'kg' ? 'kg' : !u || u === 'pcs' ? 'piece' : u };
}
function itemName(sid) { var n = (item(sid) || {}).name || 'Removed item'; return n.charAt(0).toUpperCase() + n.slice(1); }
function rateOf(v, sid) { return (v.rates || []).filter(function (r) { return r.s === sid; })[0] || null; }
function money2(n) { return num(n).toLocaleString('en-US', { maximumFractionDigits: 2 }); }
function rateSaid(r) { return money2(r.rate) + ' per ' + r.unit; }
function weight(d) { var m = measure(d.s), q = d.q / m.per; return q.toLocaleString('en-US', { maximumFractionDigits: 3 }) + ' ' + m.unit + (m.unit === 'piece' && q !== 1 ? 's' : ''); }
function waitingFor(sid) { return ((s.hist[s.id] || {}).came || []).filter(function (d) { return d.s === sid && d.owed && d.noPrice; }); }
function ratesBox(v) {
  return '<h2 class="h">Rate</h2><div class="rows">' + v.items.map(function (sid) {
    var r = rateOf(v, sid);
    return '<div class="row' + (r ? '' : ' unpaid') + '"><div class="row-main"><h3>' + esc(itemName(sid)) + '</h3><p>' + (r ? 'Each delivery is priced at this rate when it arrives' : 'No rate yet, so deliveries wait for a price') + '</p></div>' +
      '<div class="row-side">' + (r ? '<span class="row-amt">' + esc(money2(r.rate)) + '<small>PKR per ' + esc(r.unit) + '</small></span>' : '') +
      (may('edit') ? '<button type="button" class="btn sm ' + (r ? 'secondary' : 'primary') + '" data-vn="rate" data-id="' + sid + '">' + (r ? 'Change' : 'Set the rate') + '</button>' : '') + '</div></div>';
  }).join('') + '</div>';
}
function askRate(v, sid) {
  var r = rateOf(v, sid), m = measure(sid), n = waitingFor(sid).length;
  T.openModal('<h2 id="modalTitle">Rate of ' + esc(itemName(sid)) + '</h2><label for="vnRate">PKR per ' + esc(m.unit) + '</label>' + input('vnRate', 'number', r ? r.rate : '', 'inputmode="decimal" min="0" step="any" placeholder="0"') +
    '<p>' + (n ? (n === 1 ? '1 delivery is waiting for a price and gets' : n + ' deliveries are waiting for a price and get') + ' this rate too. ' : '') + 'Deliveries that already have a price stay as they are.</p>' +
    '<p class="vn-note bad" id="vnBadV" role="alert"></p><div class="modal-actions"><button type="button" class="btn secondary" data-act="close-modal">Cancel</button><button type="button" class="btn primary" data-vn="rate-save" data-id="' + sid + '">Save the rate</button></div>');
}
function saveRate(btn) {
  var sid = num(btn.getAttribute('data-id')), m = measure(sid), rate = num($('vnRate').value), id = s.id;
  if (!(rate > 0)) { say(ERR.bad_rate); $('vnRate').focus(); return; }
  btn.disabled = true;
  call('pos_vendor_rate', { vendor: id, s: sid, rate: rate, per: m.per, unit: m.unit }, function (bad, j) {
    btn.disabled = false;
    if (bad) { say(bad); return; }
    T.closeModal(); T.toast('Rate saved' + (j.priced ? ', ' + (j.priced === 1 ? '1 delivery' : j.priced + ' deliveries') + ' priced' : ''));
    load(); loadHist(id);
  });
}
function delivery(id) { return ((s.hist[s.id] || {}).came || []).filter(function (d) { return d.id === id; })[0] || null; }
function askCost(v, d) {
  var m = measure(d.s), r = rateOf(v, d.s), q = d.q / m.per, rate = d.noPrice ? (r ? r.rate : '') : q ? Math.round(d.amount / q * 100) / 100 : '';
  T.openModal('<h2 id="modalTitle">' + (d.noPrice ? 'Price this delivery' : 'Correct this delivery') + '</h2><p>' + esc(itemName(d.s) + ', ' + weight(d) + ', came in ' + date(d.day) + (d.by ? ', by ' + d.by : '')) + '.</p>' +
    '<div class="vn-pair">' + field('vnDRate', 'PKR per ' + esc(m.unit), input('vnDRate', 'number', rate, 'inputmode="decimal" min="0" step="any" data-q="' + q + '"')) +
    field('vnDAmt', 'Cost in all, PKR', input('vnDAmt', 'number', d.noPrice ? (rate ? Math.round(rate * q) : '') : d.amount, 'inputmode="numeric" min="0" step="1" data-q="' + q + '"')) + '</div>' +
    '<label class="check"><input type="checkbox" id="vnDTill"' + (d.owed ? '' : ' checked') + '> Paid with cash from the drawer, so it is not owed</label>' +
    '<p>This changes only this delivery. Its cost in Expenses changes with it' + (d.owed ? '' : ', and without the tick it no longer comes off that day\'s drawer') + '.</p>' +
    '<p class="vn-note bad" id="vnBadV" role="alert"></p><div class="modal-actions"><button type="button" class="btn secondary" data-act="close-modal">Cancel</button><button type="button" class="btn primary" data-vn="cost-save" data-id="' + esc(d.id) + '">Save</button></div>');
}
function saveCost(btn) {
  var a = Math.round(num($('vnDAmt').value)), id = s.id;
  if (!(a > 0)) { say(ERR.bad_cost); $('vnDAmt').focus(); return; }
  btn.disabled = true;
  call('pos_vendor_price', { vendor: id, id: btn.getAttribute('data-id'), amount: a, till: $('vnDTill').checked }, function (bad) {
    btn.disabled = false;
    if (bad) { say(bad); return; }
    T.closeModal(); T.toast('Delivery saved'); load(); loadHist(id);
  });
}
function cameRow(d) {
  var m = measure(d.s), q = d.q / m.per;
  return '<div class="row' + (d.owed && d.noPrice ? ' unpaid' : '') + '"><div class="row-main"><h3>' + esc(date(d.day)) + ' <span class="num">' + esc(weight(d)) + '</span></h3><p>' + esc(itemName(d.s) + (!d.noPrice && q ? ' · ' + n0(d.amount / q) + ' per ' + m.unit : '') + (d.by ? ', by ' + d.by : '') + (d.owed ? '' : ' · paid from the drawer, not owed')) + '</p></div>' +
    '<div class="row-side">' + (d.noPrice ? '<span class="badge Unpaid">no price yet</span>' : '<span class="row-amt">' + n0(d.amount) + '</span>') +
    (may('change') ? '<button type="button" class="btn sm ' + (d.owed && d.noPrice ? 'primary' : 'secondary') + '" data-vn="cost" data-id="' + esc(d.id) + '">' + (d.noPrice ? 'Price' : 'Edit') + '</button>' : '') + '</div></div>';
}
/* at sign-in: every vendor that has reached its reminder, until it is paid down */
function due(tok) {
  badge(0);
  if (!tok) return;
  T.api('pos_vendor_due', { token: tok }, function (err, j) {
    if (err || !j.ok || tok !== T.ownerToken()) return;
    badge(j.due.length);
    /* never over an order being rung, or over a window already open */
    if (!j.due.length || T.atCounter() || !$('modal').classList.contains('hidden')) return;
    T.openModal('<h2 id="modalTitle">' + esc(j.due.length === 1 ? 'Time to pay ' + j.due[0].name : 'Time to pay ' + j.due.length + ' vendors') + '</h2>' + j.due.map(function (v) {
      var c = v.credit;
      return '<div class="vn-due ' + c.level + '"><div class="vn-credit-top">' + owedTop('Owed to ' + v.name, c) + '</div>' + bar(c, v.limit) +
        '<p>' + esc('Credit limit ' + n0(v.limit) + ', ' + room(c, v.limit) + '.' + (c.noPrice ? ' ' + unpriced(c) + '.' : '')) + '</p>' +
        '<button type="button" class="btn ' + (j.due.length === 1 ? 'primary' : 'secondary') + '" data-vn="due-open" data-id="' + esc(v.id) + '">' + (T.can('pos.vendors.pay') ? 'Enter a payment' : 'See the account') + '</button></div>';
    }).join('') + '<div class="modal-actions"><button type="button" class="btn secondary" data-act="close-modal">Later</button></div>');
  });
}
function dueOpen(id) {
  T.closeModal();
  if (!T.toVendors()) return;
  openVendor(id);
  if (!may('pay')) return;
  if (s.list) openPay(id, null); else s.payNext = id;   /* the form needs the list of vendors first */
}

/* ====== ALL THE MONEY GOING OUT ====== */
var PERIODS = [['today', 'Today'], ['week', 'Last 7 days'], ['month', 'This month'], ['last', 'Last month'], ['dates', 'Custom date']];
var GROUPS = [
  ['', 'Money out', 'Counter, admin and vendors together'],
  ['counter', 'From the counter', 'Entered on the till'],
  ['admin', 'By admin', 'Entered in POS Admin'],
  ['vendor', 'Paid to vendors', 'Vendor payments'],
  ['account', 'Came on account', 'Goods to pay for later, not in Money out']
];
function setPeriod(k) {
  var t = T.stock.today(), m = t.slice(0, 8) + '01', last = T.stock.plusDays(m, -1);
  s.per = k;
  if (k === 'today') s.from = s.to = t;
  else if (k === 'week') { s.from = T.stock.plusDays(t, -6); s.to = t; }
  else if (k === 'month') { s.from = m; s.to = t; }
  else if (k === 'dates') { s.from = s.to = t; }
  else if (k === 'last') { s.from = last.slice(0, 8) + '01'; s.to = last; }
}
function loadOut() {
  if (!s.from) setPeriod(s.per);
  var from = s.from, to = s.to;
  call('pos_spending', { from: from, to: to }, function (bad, j) {
    if (from !== s.from || to !== s.to) return;   /* other dates were picked meanwhile */
    s.outErr = bad; s.out = bad ? null : j;
    if (s.view === 'all') draw();
  });
}
var TAGS = { counter: 'Counter', admin: 'Admin', vendor: 'Vendor', account: 'On account' };
/* the shop's clock, whatever the device is set to */
function clock(ms) { return new Date(ms).toLocaleTimeString('en-US', { timeZone: 'Asia/Karachi', hour: 'numeric', minute: '2-digit' }); }
function shopDay(ms) { return new Date(ms).toLocaleDateString('en-CA', { timeZone: 'Asia/Karachi' }); }
function isTime(ms) { return ms > 1e12; }
function moneyRow(r) {
  return '<button type="button" class="row vn-row' + (r.noPrice ? ' unpaid' : '') + '" data-vn="entry" data-id="' + esc(r.id) + '"><span class="row-main"><b class="vn-name">' + esc(r.name) + ' <span class="vn-chip of-' + r.group + '">' + TAGS[r.group] + '</span></b><span class="vn-sub">' +
    esc([isTime(r.at) && r.group !== 'vendor' ? clock(r.at) : '', r.detail, (r.by ? (r.group === 'vendor' ? 'paid by ' : 'by ') + r.by : ''), r.group === 'account' ? 'entered ' + (r.side === 'admin' ? 'by admin' : 'at the counter') : '', r.how].filter(Boolean).join(' · ')) + '</span></span>' +
    '<span class="row-side">' + (r.noPrice ? '<span class="badge Unpaid">no price yet</span>' : '<span class="row-amt' + (r.group === 'account' ? ' vn-soft' : '') + '">' + n0(r.amount) + '</span>') + '<span class="vn-go-in" aria-hidden="true">›</span></span></button>';
}
/* one entry, opened: everything that was written down with it */
function openEntry(id) {
  var r = s.out && s.out.rows.filter(function (x) { return x.id === id; })[0];
  if (!r) return;
  var head = '<h2 id="modalTitle">' + esc(r.name) + '</h2><p class="vn-entry-top"><b class="num">' + (r.noPrice ? 'No price yet' : n0(r.amount) + ' <small>PKR</small>') + '</b> <span class="vn-chip of-' + r.group + '">' + TAGS[r.group] + '</span></p>';
  T.openModal(head + '<div id="vnEntry" data-id="' + esc(id) + '"><p class="hint">Loading the details…</p></div><div class="modal-actions">' +
    (r.vendor && vendor(r.vendor) ? '<button type="button" class="btn secondary" data-vn="entry-vendor" data-id="' + esc(r.vendor) + '">Open the vendor</button>' : '') + '<button type="button" class="btn primary" data-act="close-modal">Close</button></div>');
  call('pos_spending_entry', { id: id }, function (bad, j) {
    var box = $('vnEntry');
    if (!box || box.getAttribute('data-id') !== id) return;   /* closed, or another one was opened */
    box.innerHTML = bad ? '<p class="vn-note bad" role="alert">' + esc(bad) + '</p>' : entryHtml(r, j.entry);
  });
}
function entryHtml(r, e) {
  function bit(k, v) { return v ? '<div><dt>' + k + '</dt><dd>' + esc(v) + '</dd></div>' : ''; }
  var m = measure(e.s), q = e.q ? e.q / m.per : 0, pays = r.group === 'vendor', on = isTime(e.at) ? shopDay(e.at) : '';
  var line = T.stock.lines().filter(function (l) { return l[0] === e.line; })[0];
  return '<dl class="vn-dl vn-entry">' +
    bit('Time', on ? clock(e.at) : e.time) + bit(pays ? 'Entered on' : 'Date', date(on || e.day)) +
    bit(pays ? 'Paid on' : 'Counted in the day of', pays || (on && on !== e.day) ? date(e.day) : '') +
    bit('Entered by', e.by) + bit('Entered at', e.side === 'admin' ? 'POS Admin' : 'Counter') +
    bit('Paid by', e.paidBy) + bit('How it was paid', r.how.charAt(0).toUpperCase() + r.how.slice(1)) +
    (pays ? bit('Payment period', period(e.from, e.to)) + bit('Material received', e.material) + bit('Quantity', num(e.qty).toLocaleString('en-US', { maximumFractionDigits: 3 }) + (e.unit ? ' ' + e.unit : '')) : '') +
    (q ? bit('Stock item', e.item || itemName(e.s)) + bit('Quantity', weight(e)) + bit('Rate', r.noPrice ? '' : money2(Math.round(r.amount / q * 100) / 100) + ' per ' + m.unit) + bit('Weight', e.scale === null ? '' : e.scale ? 'From the scale' : 'Typed by hand') : '') +
    bit('Bought from', e.supplier) + bit('Kind', e.type === 'run' ? 'Running cost' : e.type === 'stock' ? 'Stock' : '') + bit('Line of the books', line ? line[1] : '') + bit('Note', e.note) + '</dl>' +
    (e.items && e.items.length > 1 ? '<h3 class="vn-day">On this receipt</h3><ul class="vn-lines">' + e.items.map(function (i) { return '<li><span>' + esc(i.name) + '</span><b>' + n0(i.amount) + '</b></li>'; }).join('') + '</ul>' : '') +
    (e.changes.length ? '<h3 class="vn-day">Changed since</h3><ul class="vn-changes">' + e.changes.map(function (c) {
      return '<li><b>' + esc(date(shopDay(c.at)) + ', ' + clock(c.at) + (c.by ? ', by ' + c.by : '')) + '</b>' + c.details.map(function (d) { return '<span>' + esc(d.k + ': ' + (d.from ? d.from + ' → ' : '') + (d.to || 'removed')) + '</span>'; }).join('') + '</li>';
    }).join('') + '</ul>' : '');
}
function drawAll() {
  var h = '<div class="chips vn-per" role="group" aria-label="Dates">' + PERIODS.map(function (p) { return '<button type="button" data-vn="period" data-v="' + p[0] + '" aria-pressed="' + (p[0] === s.per) + '"' + (p[0] === s.per ? ' class="on"' : '') + '>' + p[1] + '</button>'; }).join('') + '</div>' +
    (s.per === 'dates' ? '<div class="vn-dates">' + field('vnOutFrom', 'Date', input('vnOutFrom', 'date', s.from, 'max="' + T.stock.today() + '"')) + field('vnOutTo', 'Up to <small>(optional)</small>', input('vnOutTo', 'date', s.to === s.from ? '' : s.to, 'min="' + s.from + '" max="' + T.stock.today() + '"')) + '</div><p class="hint">For one day, pick only the first date. For more days, pick both.</p>' : '');
  if (s.outErr) return h + '<p class="vn-note bad" role="alert">' + esc(s.outErr) + ' <button type="button" class="btn small link" data-vn="again">Try again</button></p>';
  if (!s.out) return h + '<p class="hint">Loading the expenses…</p>';
  var t = s.out.totals, rows = s.out.rows.filter(function (r) { return !s.group || r.group === s.group; }), day = '', name = GROUPS.filter(function (g) { return g[0] === s.group; })[0][1];
  h += '<div class="vn-sums" role="group" aria-label="Show">' + GROUPS.map(function (g) {
    var x = t[g[0] || 'out'], on = g[0] === s.group;
    return '<button type="button" class="vn-sum' + (g[0] ? '' : ' main') + (on ? ' on' : '') + '" data-vn="group" data-v="' + g[0] + '" aria-pressed="' + on + '"><span>' + g[1] + '</span><b class="num">' + n0(x.amount) + '</b><small>' + g[2] + '</small></button>';
  }).join('') + '</div>' +
  '<p class="hint vn-foot">Goods that come on a vendor\'s account are not money out on the day they come. They count when the vendor is paid, so nothing is counted twice.' +
  (s.out.advances ? '' : ' Advances to staff are not shown to you and are not in these totals.') + '</p>' +
  '<h2 class="h">' + (s.group ? name : 'Everything') + ', ' + esc(s.out.from === s.out.to ? date(s.out.from) : period(s.out.from, s.out.to)) + '</h2>';
  h += rows.slice(0, s.shown).map(function (r) {
    var d = r.day === day ? '' : (day ? '</div>' : '') + '<h3 class="vn-day">' + esc(new Date(r.day + 'T12:00:00').toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'short' })) + '</h3><div class="rows">';
    day = r.day;
    return d + moneyRow(r);
  }).join('') + (day ? '</div>' : T.stock.none('Nothing on these dates'));
  if (rows.length > s.shown) h += '<button type="button" class="btn secondary vn-more" data-vn="more">Show more, ' + (rows.length - s.shown) + ' left</button>';
  return h + (s.out.cut ? '<p class="hint">Only the newest 3,000 entries are listed. The totals count all of them.</p>' : '');
}
/* the name of the page and its two halves; a vendor's own page and the payment form stand alone */
function drawTop() {
  var on = s.view === 'all' || s.view === 'list', adds = s.view === 'all' && T.can('pos.today.expense');
  $('vnTop').innerHTML = !on ? '' : '<div class="h-row"><h2 class="h vn-title">Expenses</h2><div class="vn-btns">' +
    (adds ? '<button type="button" class="btn sm ' + (s.adding ? 'secondary' : 'primary') + '" data-vn="expense" aria-expanded="' + s.adding + '">' + (s.adding ? 'Close the form' : 'Add an expense') + '</button>' : '') + '</div></div>' +
    '<div class="seg vn-seg" role="group" aria-label="Expenses or vendors"><button type="button" data-vn="all"' + (s.view === 'all' ? ' class="on"' : '') + '>All expenses</button>' +
    '<button type="button" data-vn="list"' + (s.view === 'list' ? ' class="on"' : '') + '>Vendors' + (s.due ? ' <b class="tab-badge">' + s.due + '</b>' : '') + '</button></div>';
  $('vnExp').classList.toggle('hidden', !(on && adds && s.adding));
}
/* one expense form for the owner's side: it sits on Today, and comes here while this page is open */
var formHome = null;
function place(t) {
  var box = $('oExpBox');
  if (!box) return;
  if (!formHome) formHome = box.parentNode;
  var to = t === 'vendors' ? $('vnExp') : formHome;
  if (box.parentNode !== to) to.appendChild(box);
}
/* an expense goes up with the till's own sync; the list is the server's, so it is read again after that */
function afterExpense() { var mine = s; T.sync(function (ok) { if (mine === s) { if (ok) loadOut(); else setTimeout(loadOut, 2000); } }); }   /* not ok: a round was already under way */

/* ====== THE VENDORS ====== */
function vendorRow(v) {
  return '<button type="button" class="row vn-row" data-vn="open" data-id="' + esc(v.id) + '"><span class="row-main"><b class="vn-name">' + esc(v.name) + '</b>' +
    '<span class="vn-sub">' + esc([v.supplies, v.count ? 'last paid ' + date(v.last) : 'no payments yet'].filter(Boolean).join(' · ')) + '</span>' +
    (v.credit ? '<span class="vn-owe ' + v.credit.level + '">' + esc('Owed ' + n0(v.credit.owed) + ' of ' + n0(v.limit)) + '</span>' + bar(v.credit, v.limit) : '') + '</span>' +
    '<span class="row-side"><span class="row-amt">' + n0(v.total) + '<small>paid, ' + esc(plural(v.count, 'payment')) + '</small></span></span></button>';
}
function rowsHtml() {
  var f = s.find.trim().toLowerCase(), shown = s.list.filter(function (v) { return !f || (v.name + ' ' + v.supplies).toLowerCase().indexOf(f) >= 0; });
  return shown.map(vendorRow).join('') || T.stock.none('No vendor by that name');
}
function drawList() {
  var h = '<div class="h-row"><h2 class="h">Vendors</h2><div class="vn-btns">' +
    (may('edit') ? '<button type="button" class="btn sm secondary" data-vn="add">Add vendor</button>' : '') +
    (may('pay') && s.list && s.list.length ? '<button type="button" class="btn sm primary" data-vn="pay">Enter a payment</button>' : '') + '</div></div>';
  if (s.err) h += '<p class="vn-note bad" role="alert">' + esc(s.err) + ' <button type="button" class="btn small link" data-vn="again">Try again</button></p>';
  if (!s.list) return h + (s.err ? '' : '<p class="hint">Loading the vendors…</p>');
  if (!s.list.length) {
    return h + '<div class="empty-state idle"><span class="empty-state-ico" aria-hidden="true"></span><p class="empty-state-t">No vendors yet</p>' +
      '<p class="empty-state-s">Add a vendor once. Every payment after that goes under it.</p></div>';
  }
  return h + (s.list.length > 6 ? '<input type="search" id="vnFind" aria-label="Find a vendor" class="vn-find" placeholder="Find a vendor" value="' + esc(s.find) + '">' : '') +
    '<div class="rows" id="vnRows">' + rowsHtml() + '</div><p class="hint vn-foot">A payment to a vendor does not come off the cash drawer.</p>';
}

/* ====== ONE VENDOR AND ITS HISTORY ====== */
function payRow(r) {
  function bit(k, v) { return v ? '<div><dt>' + k + '</dt><dd>' + esc(v) + '</dd></div>' : ''; }
  return '<article class="card vn-pay"><div class="vn-pay-top"><div><h3>' + esc(date(r.day)) + '</h3><span class="vn-chip">' + esc(methodName(r.method)) + '</span></div>' +
    '<b class="num">' + n0(r.amount) + ' <small>PKR</small></b></div>' +
    '<dl class="vn-dl">' + bit('Payment period', period(r.from, r.to)) + bit('Material received', r.material) + bit('Quantity', num(r.qty).toLocaleString('en-US', { maximumFractionDigits: 3 }) + (r.unit ? ' ' + r.unit : '')) +
    bit('Payment made by', r.paidBy) + bit('Note', r.note) + '</dl>' +
    '<div class="vn-pay-foot"><small>Entered by ' + esc(r.enteredBy) + (r.editedBy ? ', corrected by ' + esc(r.editedBy) : '') + '</small>' +
    (may('change') ? '<span><button type="button" class="btn small link" data-vn="edit" data-id="' + esc(r.id) + '">Edit</button><button type="button" class="btn small link vn-del" data-vn="del" data-id="' + esc(r.id) + '">Remove</button></span>' : '') + '</div></article>';
}
function drawVendor() {
  var v = vendor(s.id), h = s.hist[s.id] || {};
  if (!v && !s.list) return '<p class="hint">Loading the vendor…</p>';
  if (!v) { s.view = 'list'; return drawList(); }
  var out = '<button type="button" class="btn small link vn-back" data-vn="list">‹ All vendors</button>' +
    '<div class="h-row vn-head"><div><h2 class="h">' + esc(v.name) + '</h2><p class="hint">' + (v.phone ? '<a href="tel:' + esc(v.phone.replace(/[^\d+]/g, '')) + '">' + esc(v.phone) + '</a>' : '') +
    esc([v.phone ? '' : null, v.supplies, 'added ' + new Date(v.addedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) + (v.addedBy ? ' by ' + v.addedBy : '')].filter(function (x) { return x !== null; }).join(' · ')) + '</p></div>' +
    '<div class="vn-btns">' + (may('edit') ? '<button type="button" class="btn sm secondary" data-vn="vendor-edit">Edit vendor</button>' : '') +
    (may('pay') ? '<button type="button" class="btn sm primary" data-vn="pay" data-id="' + esc(v.id) + '">Enter a payment</button>' : '') + '</div></div>';
  if (h.err) out += '<p class="vn-note bad" role="alert">' + esc(h.err) + ' <button type="button" class="btn small link" data-vn="again">Try again</button></p>';
  if (!h.rows) return out + (h.err ? '' : '<p class="hint">Loading the payments…</p>');
  var total = h.rows.reduce(function (t, r) { return t + num(r.amount); }, 0), last = h.rows[0];
  if (h.credit) out += creditBox(v, h.credit);
  out += '<div class="stats"><div class="stat"><span class="stat-l">Paid in all</span><b class="num">' + n0(total) + '</b><span class="stat-note">PKR, ' + plural(h.rows.length, 'payment') + '</span></div>' +
    (last ? '<div class="stat"><span class="stat-l">Last payment</span><b class="num">' + n0(last.amount) + '</b><span class="stat-note">' + esc(date(last.day)) + '</span></div>' +
      '<div class="stat"><span class="stat-l">Paid up to</span><b class="num">' + esc(date(h.rows.reduce(function (m, r) { return r.to > m ? r.to : m; }, ''), false)) + '</b><span class="stat-note">the last day any payment covers</span></div>' : '') + '</div>';
  return out + (h.credit ? ratesBox(v) + '<h2 class="h">What came in</h2><div class="rows">' + (h.came.map(cameRow).join('') || T.stock.none('Nothing came in since ' + date(v.since))) + '</div>' : '') +
    '<h2 class="h">Payment history</h2>' + (h.rows.map(payRow).join('') || T.stock.none('No payments to ' + v.name + ' yet'));
}

/* ====== ENTERING A PAYMENT ====== */
function openPay(vendorId, r) {
  s.back = s.view === 'vendor' ? 'vendor' : 'list';
  s.form = r ? { id: r.id, edit: true, vendor: r.vendor, method: r.method, v: r } : { id: newId(), edit: false, vendor: vendorId || '', method: '', v: { day: s.today, paidBy: T.me() } };
  s.view = 'pay'; draw();
  if (s.form.vendor) pickedVendor(s.form.vendor);
  window.scrollTo(0, 0);
}
function field(id, label, input, cls) { return '<div class="field' + (cls ? ' ' + cls : '') + '"><label class="field-l" for="' + id + '">' + label + '</label>' + input + '</div>'; }
function input(id, type, val, more) { return '<input type="' + type + '" id="' + id + '" value="' + esc(val == null ? '' : val) + '" ' + (more || '') + '>'; }
function drawPay() {
  var f = s.form, v = f.v;
  return '<button type="button" class="btn small link vn-back" data-vn="back">‹ Back</button><h2 class="h vn-pay-h">' + (f.edit ? 'Correct a payment' : 'Enter a payment') + '</h2>' +
    '<form class="card pad vn-form" id="vnForm" autocomplete="off" novalidate>' +
    field('vnVendor', 'Vendor name', '<select id="vnVendor"' + (f.edit ? ' disabled' : '') + '><option value="">Pick the vendor</option>' + s.list.map(function (x) {
      return '<option value="' + esc(x.id) + '"' + (x.id === f.vendor ? ' selected' : '') + '>' + esc(x.name) + '</option>';
    }).join('') + '</select><small class="hint vn-owed" id="vnOwed"></small>', 'wide') +
    field('vnAmt', 'Payment amount, PKR', input('vnAmt', 'number', v.amount, 'inputmode="decimal" min="1" step="any" placeholder="0"') + '<small class="hint" id="vnSay"></small>') +
    field('vnDay', 'Payment date', input('vnDay', 'date', v.day, 'max="' + esc(s.today) + '"')) +
    '<fieldset class="wide vn-set"><legend class="field-l">Payment period, the days this pays for</legend><div class="vn-pair">' +
    field('vnFrom', 'From date', input('vnFrom', 'date', v.from)) + field('vnTo', 'To date', input('vnTo', 'date', v.to)) + '</div><p class="vn-warn" id="vnOver" role="status"></p></fieldset>' +
    field('vnMat', 'Material received', input('vnMat', 'text', v.material, 'maxlength="120" placeholder="For example, gas cylinders"'), 'wide') +
    field('vnQty', 'Material quantity', input('vnQty', 'number', v.qty, 'inputmode="decimal" min="0" step="any" placeholder="0"')) +
    field('vnUnit', 'Unit', input('vnUnit', 'text', v.unit, 'maxlength="20" list="vnUnits" placeholder="Cylinders, kg, packets"') + '<datalist id="vnUnits"><option value="cylinders"></option><option value="kg"></option><option value="pieces"></option><option value="packets"></option><option value="litres"></option></datalist>') +
    '<fieldset class="wide vn-set"><legend class="field-l">Payment method</legend><div class="chips">' + METHODS.map(function (m) { return '<button type="button" data-vn="method" data-v="' + m[0] + '">' + m[1] + '</button>'; }).join('') + '</div></fieldset>' +
    field('vnBy', 'Payment made by', input('vnBy', 'text', v.paidBy, 'maxlength="60" list="vnPayers" placeholder="Who paid the vendor"') + '<datalist id="vnPayers">' + s.payers.map(function (n) { return '<option value="' + esc(n) + '"></option>'; }).join('') + '</datalist>') +
    field('vnMemo', 'Note <small>(optional)</small>', input('vnMemo', 'text', v.note, 'maxlength="160" placeholder="Cheque or transfer number"')) +
    '<div class="wide vn-go"><p class="vn-note bad" id="vnBad" role="alert"></p><button type="submit" class="btn primary big" id="vnSave"></button></div></form>';
}
/* only what follows from what is typed: the fields themselves are left alone */
function paint() {
  var f = s.form;
  if (!f || !$('vnForm')) return;
  [].forEach.call($('vnForm').querySelectorAll('[data-vn="method"]'), function (b) { var on = b.getAttribute('data-v') === f.method; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); });
  var a = num($('vnAmt').value), say = spoken(a), from = $('vnFrom').value, to = $('vnTo').value;
  $('vnSay').textContent = a > 0 ? n0(a) + ' PKR' + (say ? ', ' + say : '') : '';
  var c = (s.hist[f.vendor] || {}).credit || (vendor(f.vendor) || {}).credit;
  $('vnOwed').textContent = c ? 'Owed now: ' + n0(c.owed) + ' PKR' : '';
  /* three people pay the same vendors: days already paid for are pointed out, not refused */
  var over = from && to && from <= to ? ((s.hist[f.vendor] || {}).rows || []).filter(function (r) { return r.id !== f.id && r.from <= to && r.to >= from; }) : [];
  $('vnOver').textContent = over.length ? 'Check first: ' + over.slice(0, 2).map(function (r) { return n0(r.amount) + ' PKR was already paid for ' + period(r.from, r.to) + ' by ' + r.paidBy; }).join('; ') + '.' : '';
  $('vnSave').disabled = s.busy;
  $('vnSave').textContent = s.busy ? 'Saving…' : f.edit ? 'Save the correction' : 'Save payment';
}
/* what this vendor brought last time is the likely answer again; nothing already typed is replaced */
function pickedVendor(id) {
  s.form.vendor = id;
  var v = vendor(id);
  if (v && !s.form.edit && !$('vnMat').value) $('vnMat').value = v.supplies;
  if (id) loadHist(id);
  paint();
}
function wrong(code, text) {
  $('vnBad').textContent = text || ERR[code];
  var el = AT[code] && $(AT[code]); if (el) el.focus();
}
function savePay() {
  var f = s.form;
  if (s.busy) return;
  var p = {
    id: f.id, edit: f.edit, vendor: f.vendor, amount: num($('vnAmt').value), day: $('vnDay').value, from: $('vnFrom').value, to: $('vnTo').value,
    material: $('vnMat').value.trim(), qty: num($('vnQty').value), unit: $('vnUnit').value.trim(), method: f.method, paidBy: $('vnBy').value.trim(), note: $('vnMemo').value.trim()
  };
  var no = !p.vendor ? 'no_vendor' : !(p.amount > 0) ? 'bad_amount' : !p.day ? 'bad_day' : !p.from || !p.to || p.from > p.to ? 'bad_period' : !p.material ? 'no_material' : !(p.qty > 0) ? 'bad_qty' : !p.method ? 'bad_method' : !p.paidBy ? 'no_payer' : '';
  if (no) { wrong(no, no === 'no_vendor' ? 'Pick the vendor.' : ''); return; }
  $('vnBad').textContent = ''; s.busy = true; paint();
  call('pos_vendor_pay', p, function (bad, j, code) {
    s.busy = false;
    if (bad) { if (s.form === f && $('vnForm')) { paint(); wrong(code, bad); } return; }
    T.toast(f.edit ? 'Payment corrected' : n0(p.amount) + ' to ' + (vendor(p.vendor) || {}).name + ' saved');
    s.form = null; openVendor(p.vendor); load(); loadOut();
  });
}

/* ====== DIALOGS ====== */
function creditFields(v) {
  var on = !!(v && v.limit), has = on ? v.items : [];
  return '<label class="check"><input type="checkbox" id="vnCr"' + (on ? ' checked' : '') + '> Brings goods on credit</label>' +
    '<div id="vnCrBox" class="vn-cr' + (on ? '' : ' hidden') + '"><div class="vn-pair">' +
    field('vnLimit', 'Credit limit, PKR', input('vnLimit', 'number', on ? v.limit : '', 'inputmode="numeric" min="1" placeholder="500000"')) +
    field('vnWarn', 'Remind from, PKR', input('vnWarn', 'number', on ? v.warnAt : '', 'inputmode="numeric" min="1" placeholder="400000"')) +
    field('vnSince', 'Count from', input('vnSince', 'date', on ? v.since : s.today, 'max="' + esc(s.today) + '"')) +
    field('vnOpen', 'Already owed then, PKR', input('vnOpen', 'number', on ? v.opening : 0, 'inputmode="numeric"')) + '</div>' +
    '<p>What they bring. When it comes in on the till, its cost is added to what is owed. Set the rate on the vendor\'s page.</p><div class="vn-items">' +
    T.stock.list().slice().sort(function (a, b) { return a.name.localeCompare(b.name); }).map(function (it) {
      return '<label class="check"><input type="checkbox" data-vnitem="' + num(it.id) + '"' + (has.indexOf(it.id) >= 0 ? ' checked' : '') + '> ' + esc(it.name) + '</label>';
    }).join('') + '</div></div>';
}
function readCredit() {
  if (!$('vnCr').checked) return { limit: 0 };
  return {
    limit: num($('vnLimit').value) || -1, warnAt: num($('vnWarn').value), since: $('vnSince').value, opening: num($('vnOpen').value),
    items: [].map.call($('vnCrBox').querySelectorAll('[data-vnitem]:checked'), function (x) { return num(x.getAttribute('data-vnitem')); })
  };
}
function askVendor(v) {
  T.openModal('<h2 id="modalTitle">' + (v ? 'Edit vendor' : 'Add a vendor') + '</h2>' +
    '<label for="vnName">Vendor name</label><input type="text" id="vnName" maxlength="60" autocomplete="off" value="' + esc(v ? v.name : '') + '" placeholder="For example, Gas cylinder wala">' +
    '<label for="vnSup">What they supply (optional)</label><input type="text" id="vnSup" maxlength="80" autocomplete="off" value="' + esc(v ? v.supplies : '') + '" placeholder="For example, gas cylinders">' +
    '<label for="vnTel">Phone (optional)</label><input type="tel" id="vnTel" maxlength="30" autocomplete="off" value="' + esc(v ? v.phone : '') + '">' +
    creditFields(v) +
    '<p class="vn-note bad" id="vnBadV" role="alert"></p>' +
    '<div class="modal-actions">' + (v && !v.count && !v.fixed ? '<button type="button" class="btn danger" data-vn="vendor-del">Remove</button>' : '<button type="button" class="btn secondary" data-act="close-modal">Cancel</button>') +
    '<button type="button" class="btn primary" data-vn="vendor-save" data-id="' + esc(v ? v.id : newId()) + '">Save</button></div>');
}
function say(bad) { var el = $('vnBadV'); if (el) el.textContent = bad; else T.toast(bad); }
function saveVendor(btn) {
  var id = btn.getAttribute('data-id');
  if (!$('vnName').value.trim()) { say(ERR.no_name); $('vnName').focus(); return; }
  btn.disabled = true;
  call('pos_vendor_save', Object.assign({ id: id, name: $('vnName').value, supplies: $('vnSup').value, phone: $('vnTel').value }, readCredit()), function (bad, j) {
    btn.disabled = false;
    if (bad) { say(bad); return; }
    T.closeModal(); T.toast(j.vendor.name + ' saved');
    var was = vendor(id);
    if (was) Object.assign(was, j.vendor);
    else s.list = (s.list || []).concat(Object.assign({ total: 0, count: 0, last: '' }, j.vendor));
    openVendor(id); load();
  });
}
function removeVendor() {
  call('pos_vendor_remove', { id: s.id }, function (bad) {
    if (bad) { say(bad); return; }
    T.closeModal(); T.toast('Vendor removed'); s.view = 'list'; load();
  });
}
function askDel(r) {
  T.openModal('<h2 id="modalTitle">Remove this payment?</h2><p>' + esc(n0(r.amount) + ' PKR to ' + vendor(r.vendor).name + ', paid on ' + date(r.day) + ' by ' + r.paidBy + '.') + '</p>' +
    '<p>Do this only if it was entered by mistake. The super admin can see that it was removed.</p><p class="vn-note bad" id="vnBadV" role="alert"></p>' +
    '<div class="modal-actions"><button type="button" class="btn secondary" data-act="close-modal">Keep it</button><button type="button" class="btn dark" data-vn="del-go" data-id="' + esc(r.id) + '">Remove</button></div>');
}
function del(id) {
  call('pos_vendor_pay_remove', { id: id }, function (bad) {
    if (bad) { say(bad); return; }
    T.closeModal(); T.toast('Payment removed'); loadHist(s.id); load();
  });
}

/* ====== THE PAGE ====== */
function openVendor(id) { s.id = id; s.view = 'vendor'; draw(); loadHist(id); window.scrollTo(0, 0); }
function draw() {
  $('vnBody').innerHTML = s.view === 'pay' ? drawPay() : s.view === 'vendor' ? drawVendor() : s.view === 'all' ? drawAll() : drawList();
  drawTop();
  if (s.view === 'pay') paint();
}
function tab() {
  /* somebody else signed in on this device: start clean */
  if (s.tok !== T.token()) s = fresh(T.token());
  if (s.view !== 'pay' || !$('vnForm')) draw();
  load(); loadOut();
  if (s.view === 'vendor') loadHist(s.id);
}
function act(name, el) {
  var id = el.getAttribute('data-id') || '';
  switch (name) {
    case 'add': askVendor(null); break;
    case 'open': openVendor(id); break;
    case 'due-open': dueOpen(id); break;
    case 'list': case 'all': s.view = name; draw(); break;
    case 'expense': s.adding = !s.adding; drawTop(); break;
    case 'period': setPeriod(el.getAttribute('data-v')); s.shown = PAGE; s.out = null; draw(); loadOut(); break;
    case 'entry': openEntry(id); break;
    case 'entry-vendor': T.closeModal(); openVendor(id); break;
    case 'group': s.group = el.getAttribute('data-v'); s.shown = PAGE; draw(); break;
    case 'more': s.shown += PAGE * 2; draw(); break;
    case 'again': tab(); break;
    case 'pay': openPay(id, null); break;
    case 'edit': if (payment(id)) openPay(s.id, payment(id)); break;
    case 'back': s.form = null; s.view = s.back; draw(); break;
    case 'method': s.form.method = el.getAttribute('data-v'); $('vnBad').textContent = ''; paint(); break;
    case 'rate': askRate(vendor(s.id), num(id)); break;
    case 'rate-save': saveRate(el); break;
    case 'cost': if (delivery(id)) askCost(vendor(s.id), delivery(id)); break;
    case 'cost-save': saveCost(el); break;
    case 'vendor-edit': askVendor(vendor(s.id)); break;
    case 'vendor-save': saveVendor(el); break;
    case 'vendor-del': removeVendor(); break;
    case 'del': if (payment(id)) askDel(payment(id)); break;
    case 'del-go': del(id); break;
  }
}
document.addEventListener('click', function (ev) {
  var b = ev.target.closest ? ev.target.closest('[data-vn]') : null;
  if (b) act(b.getAttribute('data-vn'), b);
});
document.addEventListener('submit', function (ev) { if (ev.target.id === 'vnForm') { ev.preventDefault(); savePay(); } });
/* after the till's own handler has saved it */
document.addEventListener('submit', function (ev) { if (ev.target.id === 'oExpForm' && T.stock.otab() === 'vendors') setTimeout(afterExpense, 0); });
document.addEventListener('change', function (ev) {
  if (ev.target.id !== 'vnOutFrom' && ev.target.id !== 'vnOutTo') return;
  var from = $('vnOutFrom').value, to = $('vnOutTo').value;
  if (!from) return;
  s.from = from; s.to = to && to >= from ? to : from; s.shown = PAGE;
  loadOut();
});
document.addEventListener('input', function (ev) {
  if (ev.target.id === 'vnCr') { $('vnCrBox').classList.toggle('hidden', !ev.target.checked); return; }
  /* the rate and the cost in all are one thing said two ways */
  if (ev.target.id === 'vnDRate') { $('vnDAmt').value = Math.round(num(ev.target.value) * ev.target.getAttribute('data-q')) || ''; return; }
  if (ev.target.id === 'vnDAmt') { $('vnDRate').value = Math.round(num(ev.target.value) / ev.target.getAttribute('data-q') * 100) / 100 || ''; return; }
  if (ev.target.id === 'vnFind') { s.find = ev.target.value; $('vnRows').innerHTML = rowsHtml(); return; }
  if (!ev.target.closest || !ev.target.closest('#vnForm')) return;
  $('vnBad').textContent = '';
  if (ev.target.id === 'vnVendor') pickedVendor(ev.target.value); else paint();
});
window.FATMAN_VENDORS = { place: place, tab: tab, due: due };
})();
