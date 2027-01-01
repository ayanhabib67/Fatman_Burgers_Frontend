/* FATMAN POS — the reports (31 Dec 2026).
   POS Admin, Reports: pick what the report is about and the days, press the button, and the server makes the file, as PDF
   or Excel. The full report has sales, tax, discounts, items and expenses together; since 1 Jan 2027 each thing can also
   be had on its own. The page asks for its own permission (pos.reports), and a section whose figures have a page of their
   own asks for that page's too. The server checks the same (report/sections.js there has the same keys). */
(function () {
'use strict';
var T = window.FATMAN_TILL, CFG = window.WHIPPED_CONFIG || {};
if (!T) return;

var URL_ = String(CFG.API_RPC_BASE || '/api/v1/rpc').replace(/\/rpc\/?$/, '') + '/report/sales';
var MAX_DAYS = 100, WAIT_MS = 90000;
/* [key, name, the page it also needs, what is in it] */
var FULL = ['', 'Full sales report', '', ['Sales, tax, discounts and expenses for each day', 'Card, cash, bank transfer, staff credit and unpaid, with the tax on each',
  'How many of every item were sold', 'Discounts: the total, and who got how much', 'Every expense, with staff names as typed', 'A summary of all totals on the last page']];
var GROUPS = [
  ['Sales', [
    ['sales', 'Daily sales', '', ['Orders, discounts, tax and total sales for each day', 'Dine in, takeaway and delivery']],
    ['tax', 'Tax', '', ['Tax for each day', 'Tax on card, cash and transfer, with the rate']],
    ['payments', 'Payment methods', '', ['Card, cash, bank transfer, staff credit and unpaid', 'How customers paid on each day']],
    ['items', 'Items sold', '', ['How many of every item were sold, and for how much', 'What went out inside deals, and add-ons']],
    ['categories', 'Sales by category', '', ['Burgers, fries, drinks and the rest, with the share of each']],
    ['discounts', 'Discounts', '', ['The total, and each kind of discount', 'Who got how much', 'Every order with a discount']],
    ['voids', 'Voided orders', 'pos.today', ['Every voided order, why, and who voided it']]
  ]],
  ['Money', [
    ['expenses', 'Expenses', '', ['What the money went on, added up', 'Every expense, day by day']],
    ['vendors', 'Vendor payments', 'pos.vendors', ['How much each vendor was paid', 'Every payment: material, quantity, method and who paid']],
    ['advance', 'Advances & Sheraz', 'pos.advance', ['Advances by person, and every advance', 'Money given to Sheraz']],
    ['credit', 'Staff credit', 'pos.credit', ['Who ate how much on credit', 'What is paid, cut from salary, and still to settle']],
    ['accounts', 'Unpaid orders', 'pos.accounts', ['Who still owes for orders of these days', 'Every unpaid order']],
    ['days', 'Day closes & cash', 'pos.days', ['The drawer at each day close, over or short', 'Card machines and bank against the till', 'Cash put in and taken out']]
  ]],
  ['Stock & customers', [
    ['stock', 'Inventory', 'pos.stock', ['Every stock item: opening, came in, sold, used, wasted and closing', 'What came in and what was paid for it', 'Stock counts and their gaps']],
    ['gas', 'Gas', 'pos.gas', ['Gas used and hours burning for each day', 'Cylinders put on and taken off']],
    ['reviews', 'Customer reviews', 'pos.reviews', ['How many of each star', 'Every review, with what they said']]
  ]],
  ['Staff', [
    ['attendance', 'Attendance', 'hr.attendance', ['Days worked, late, absent and on leave, by person', 'In and out times for every day']],
    ['leave', 'Leave', 'hr.leave', ['Every leave in these days, and if it was approved']],
    ['overtime', 'Overtime', 'hr.overtime', ['Overtime hours by person', 'Every overtime, with the work done']]
  ]]
];
var r = { what: '', pick: 'month', from: '', to: '', busy: '', note: '', bad: false };
var esc = T.esc;

function may(x) { return !x[2] || T.can(x[2]); }
function chosen() {
  var hit = FULL;
  GROUPS.forEach(function (g) { g[1].forEach(function (x) { if (x[0] === r.what && may(x)) hit = x; }); });
  return hit;
}
function today() { return T.stock.today(); }
function monthStart(iso) { return iso.slice(0, 8) + '01'; }
/* the days each choice stands for, worked out when asked: a till stays open past midnight */
function days(pick) {
  var now = today(), first = monthStart(now);
  if (pick === 'today') return [now, now];
  if (pick === 'last') { var end = T.stock.plusDays(first, -1); return [monthStart(end), end]; }
  if (pick === 'own') return [r.from, r.to];
  return [first, now];
}
function wrong(d) {
  if (!d[0] || !d[1]) return 'Pick both dates.';
  if (d[0] > d[1]) return 'The first date is after the last one.';
  if (d[1] > today()) return 'The last date has not come yet.';
  if (T.stock.plusDays(d[0], MAX_DAYS - 1) < d[1]) return 'Pick ' + MAX_DAYS + ' days or fewer.';
  return '';
}
function errorText(j) {
  var e = j && j.error;
  return e === 'auth' ? 'Your sign-in has ended. Sign in again.'
    : e === 'not_allowed' || e === 'owner_only' ? 'The sales report is not switched on for you. Ask the super admin.'
    : e === 'section_not_allowed' ? 'This report is not switched on for you. Ask the super admin.'
    : e === 'too_long' ? 'Pick ' + (j.days || MAX_DAYS) + ' days or fewer.'
    : e === 'bad_days' ? 'Those dates do not work. Check them and try again.'
    : 'The server could not make the report. Try again.';
}
function save(blob, name) {
  var a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click();
  setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 60000);
}
function get(format) {
  if (r.busy) return;
  var d = days(r.pick), no = wrong(d), what = chosen()[0];
  if (no) { say(no, true); return; }
  if (!T.token()) { say(errorText({ error: 'auth' }), true); return; }
  r.busy = format; say('', false);
  var name = 'Fatman_' + (what || 'Report') + '_' + d[0] + '_to_' + d[1] + '.' + format;
  var ctl = window.AbortController ? new AbortController() : null;
  var t = setTimeout(function () { if (ctl) ctl.abort(); }, WAIT_MS);
  fetch(URL_, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: ctl ? ctl.signal : undefined,
    body: JSON.stringify({ p: { token: T.token(), from: d[0], to: d[1], format: format, section: what } })
  }).then(function (res) {
    if (/json/.test(res.headers.get('Content-Type') || '') || !res.ok) {
      return res.json().catch(function () { return null; }).then(function (j) { throw { told: errorText(j) }; });
    }
    name = (/filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') || '') || [])[1] || name;
    return res.blob();
  }).then(function (blob) {
    save(blob, name);
    done(name + ' is in your downloads.', false);
  }).catch(function (e) {
    done(e && e.told ? e.told : e && e.name === 'AbortError' ? 'The report took too long. Try fewer days.' : 'Could not reach the server. Check the internet and try again.', true);
  });
  function done(note, bad) { clearTimeout(t); r.busy = ''; say(note, bad); }
}
function say(note, bad) { r.note = note; r.bad = bad; paint(); }

/* only what changes after the page is drawn, so a date being typed is left alone */
function paint() {
  var el = T.$('oReports');
  if (!el.firstChild) return;
  [].forEach.call(el.querySelectorAll('[data-rp-pick]'), function (b) {
    var on = b.getAttribute('data-rp-pick') === r.pick;
    b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on));
  });
  var x = chosen();
  [].forEach.call(el.querySelectorAll('[data-rp-what]'), function (b) {
    var on = b.getAttribute('data-rp-what') === x[0];
    b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on));
  });
  T.$('rpName').textContent = x[1];
  T.$('rpIn').innerHTML = x[3].map(function (l) { return '<li>' + esc(l) + '</li>'; }).join('');
  var d = days(r.pick);
  if (T.$('rpFrom').value !== d[0]) T.$('rpFrom').value = d[0];
  if (T.$('rpTo').value !== d[1]) T.$('rpTo').value = d[1];
  T.$('rpFrom').max = T.$('rpTo').max = today();
  T.$('rpOpen').classList.toggle('hidden', d[1] !== today());
  [['pdf', 'Download PDF'], ['xlsx', 'Download Excel']].forEach(function (x) {
    var b = el.querySelector('[data-rp-get="' + x[0] + '"]');
    b.disabled = !!r.busy; b.textContent = r.busy === x[0] ? 'Making the report…' : x[1];
  });
  var n = T.$('rpNote'); n.textContent = r.note; n.classList.toggle('bad', r.bad);
}
/* drawn again when someone else signs in: they may not have the same reports */
var seen = '';
function allowed() { return GROUPS.map(function (g) { return g[1].map(function (x) { return may(x) ? 1 : 0; }).join(''); }).join('-'); }
function render() {
  function one(x) { return '<button type="button" data-rp-what="' + x[0] + '">' + esc(x[1]) + '</button>'; }
  seen = allowed();
  T.$('oReports').innerHTML = '<h2 class="h">What do you want a report of?</h2>' +
    '<div class="card pad rp-pick"><div class="chips rp-full" role="group" aria-label="Everything together">' + one(FULL) + '</div>' +
    GROUPS.map(function (g) {
      var mine = g[1].filter(may);
      return mine.length ? '<div class="rp-group"><h3 id="rpG' + esc(g[1][0][0]) + '">' + esc(g[0]) + '</h3><div class="chips" role="group" aria-labelledby="rpG' + esc(g[1][0][0]) + '">' + mine.map(one).join('') + '</div></div>' : '';
    }).join('') + '</div>' +
    '<h2 class="h" id="rpName"></h2><div class="card pad rp"><ul class="rp-in" id="rpIn"></ul>' +
    '<div class="chips" role="group" aria-label="Which days">' + [['month', 'This month'], ['last', 'Last month'], ['today', 'Today'], ['own', 'Other dates']].map(function (c) {
      return '<button type="button" data-rp-pick="' + c[0] + '">' + esc(c[1]) + '</button>';
    }).join('') + '</div>' +
    '<div class="rp-days"><div class="field"><label class="field-l" for="rpFrom">From</label><input type="date" id="rpFrom"></div>' +
    '<div class="field"><label class="field-l" for="rpTo">To</label><input type="date" id="rpTo"></div></div>' +
    '<p class="hint" id="rpOpen">Today is still open: its figures go in as they are now. A day closes at 4 AM.</p>' +
    '<div class="rp-go"><button type="button" class="btn primary big" data-rp-get="pdf"></button><button type="button" class="btn secondary" data-rp-get="xlsx"></button></div>' +
    '<p class="rp-note" id="rpNote" role="status"></p></div>';
  paint();
}
document.addEventListener('click', function (ev) {
  var b = ev.target.closest ? ev.target.closest('[data-rp-what],[data-rp-pick],[data-rp-get]') : null;
  if (!b) return;
  if (b.hasAttribute('data-rp-get')) { get(b.getAttribute('data-rp-get')); return; }
  if (b.hasAttribute('data-rp-what')) { r.what = b.getAttribute('data-rp-what'); say('', false); return; }
  var pick = b.getAttribute('data-rp-pick');
  if (pick === 'own') { var d = days(r.pick); r.from = d[0]; r.to = d[1]; }
  r.pick = pick; say('', false);
  if (pick === 'own') T.$('rpFrom').focus();
});
document.addEventListener('change', function (ev) {
  if (ev.target.id !== 'rpFrom' && ev.target.id !== 'rpTo') return;
  r.from = T.$('rpFrom').value; r.to = T.$('rpTo').value; r.pick = 'own'; say('', false);
});
window.FATMAN_REPORTS = { tab: function () { if (T.$('oReports').firstChild && seen === allowed()) paint(); else render(); } };
})();
