/* FATMAN POS — vendors and what they were paid (1 Jan 2027).
   POS Admin, Vendors: a vendor is added once, then every payment is entered under it: how much, on which day, for which
   days, what came in, how it was paid and by whom. The history stays on the server, whole, newest first. Nothing here is
   an expense and nothing touches the drawer. The page and each of its buttons have their own permission (pos.vendors). */
(function () {
'use strict';
var T = window.FATMAN_TILL;
if (!T) return;
var $ = T.$, esc = T.esc, n0 = T.stock.n0, num = T.stock.num;
var METHODS = [['Cheque', 'By Cheque'], ['Cash', 'By Cash'], ['Transfer', 'By Account Transfer']];
var ERR = {
  auth: 'Your sign-in has ended. Sign in again.', owner_only: 'Vendors are in POS Admin only.', not_allowed: 'This is not switched on for you. Ask the super admin.',
  no_name: 'Type the vendor\'s name.', exists: 'There is already a vendor with this name.', no_vendor: 'That vendor is not there any more.',
  has_payments: 'This vendor has payments, so it stays.', no_payment: 'That payment is not there any more.',
  bad_amount: 'Type the amount that was paid.', bad_day: 'Pick the day it was paid, today or earlier.', bad_period: 'Pick both dates of the period, the first one first.',
  no_material: 'Type what was received.', bad_qty: 'Type how much was received.', bad_method: 'Pick how it was paid.', no_payer: 'Type who made the payment.'
};
/* the field each mistake belongs to */
var AT = { no_vendor: 'vnVendor', bad_amount: 'vnAmt', bad_day: 'vnDay', bad_period: 'vnFrom', no_material: 'vnMat', bad_qty: 'vnQty', no_payer: 'vnBy' };
var s = fresh('');

function fresh(tok) { return { tok: tok, view: 'list', list: null, today: '', payers: [], err: '', hist: {}, id: '', form: null, back: 'list', find: '', busy: false }; }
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
    if (!bad) { s.list = j.vendors; s.today = j.today; s.payers = j.payers; }
    if (s.view !== 'pay') draw();
  });
}
function loadHist(id) {
  call('pos_vendor_history', { vendor: id }, function (bad, j) {
    s.hist[id] = bad ? { err: bad, rows: (s.hist[id] || {}).rows } : { rows: j.payments };
    if (s.view === 'vendor' && s.id === id) draw();
    else if (s.view === 'pay') paint();
  });
}

/* ====== THE VENDORS ====== */
function vendorRow(v) {
  return '<button type="button" class="row vn-row" data-vn="open" data-id="' + esc(v.id) + '"><span class="row-main"><b class="vn-name">' + esc(v.name) + '</b>' +
    '<span class="vn-sub">' + esc([v.supplies, v.count ? 'last paid ' + date(v.last) : 'no payments yet'].filter(Boolean).join(' · ')) + '</span></span>' +
    '<span class="row-side"><span class="row-amt">' + n0(v.total) + '<small>' + esc(plural(v.count, 'payment')) + '</small></span></span></button>';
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
    '<div class="rows" id="vnRows">' + rowsHtml() + '</div><p class="hint vn-foot">This is a record of its own. Payments here are not added to Expenses and do not come off the drawer.</p>';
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
  if (!v) { s.view = 'list'; return drawList(); }
  var out = '<button type="button" class="btn small link vn-back" data-vn="list">‹ All vendors</button>' +
    '<div class="h-row vn-head"><div><h2 class="h">' + esc(v.name) + '</h2><p class="hint">' + (v.phone ? '<a href="tel:' + esc(v.phone.replace(/[^\d+]/g, '')) + '">' + esc(v.phone) + '</a>' : '') +
    esc([v.phone ? '' : null, v.supplies, 'added ' + new Date(v.addedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) + (v.addedBy ? ' by ' + v.addedBy : '')].filter(function (x) { return x !== null; }).join(' · ')) + '</p></div>' +
    '<div class="vn-btns">' + (may('edit') ? '<button type="button" class="btn sm secondary" data-vn="vendor-edit">Edit vendor</button>' : '') +
    (may('pay') ? '<button type="button" class="btn sm primary" data-vn="pay" data-id="' + esc(v.id) + '">Enter a payment</button>' : '') + '</div></div>';
  if (h.err) out += '<p class="vn-note bad" role="alert">' + esc(h.err) + ' <button type="button" class="btn small link" data-vn="again">Try again</button></p>';
  if (!h.rows) return out + (h.err ? '' : '<p class="hint">Loading the payments…</p>');
  var total = h.rows.reduce(function (t, r) { return t + num(r.amount); }, 0), last = h.rows[0];
  out += '<div class="stats"><div class="stat"><span class="stat-l">Paid in all</span><b class="num">' + n0(total) + '</b><span class="stat-note">PKR, ' + plural(h.rows.length, 'payment') + '</span></div>' +
    (last ? '<div class="stat"><span class="stat-l">Last payment</span><b class="num">' + n0(last.amount) + '</b><span class="stat-note">' + esc(date(last.day)) + '</span></div>' +
      '<div class="stat"><span class="stat-l">Paid up to</span><b class="num">' + esc(date(h.rows.reduce(function (m, r) { return r.to > m ? r.to : m; }, ''), false)) + '</b><span class="stat-note">the last day any payment covers</span></div>' : '') + '</div>';
  return out + '<h2 class="h">Payment history</h2>' + (h.rows.map(payRow).join('') || T.stock.none('No payments to ' + v.name + ' yet'));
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
    }).join('') + '</select>', 'wide') +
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
    s.form = null; openVendor(p.vendor); load();
  });
}

/* ====== DIALOGS ====== */
function askVendor(v) {
  T.openModal('<h2 id="modalTitle">' + (v ? 'Edit vendor' : 'Add a vendor') + '</h2>' +
    '<label for="vnName">Vendor name</label><input type="text" id="vnName" maxlength="60" autocomplete="off" value="' + esc(v ? v.name : '') + '" placeholder="For example, Gas cylinder wala">' +
    '<label for="vnSup">What they supply (optional)</label><input type="text" id="vnSup" maxlength="80" autocomplete="off" value="' + esc(v ? v.supplies : '') + '" placeholder="For example, gas cylinders">' +
    '<label for="vnTel">Phone (optional)</label><input type="tel" id="vnTel" maxlength="30" autocomplete="off" value="' + esc(v ? v.phone : '') + '">' +
    '<p class="vn-note bad" id="vnBadV" role="alert"></p>' +
    '<div class="modal-actions">' + (v && !v.count ? '<button type="button" class="btn danger" data-vn="vendor-del">Remove</button>' : '<button type="button" class="btn secondary" data-act="close-modal">Cancel</button>') +
    '<button type="button" class="btn primary" data-vn="vendor-save" data-id="' + esc(v ? v.id : newId()) + '">Save</button></div>');
}
function say(bad) { var el = $('vnBadV'); if (el) el.textContent = bad; else T.toast(bad); }
function saveVendor(btn) {
  var id = btn.getAttribute('data-id');
  if (!$('vnName').value.trim()) { say(ERR.no_name); $('vnName').focus(); return; }
  btn.disabled = true;
  call('pos_vendor_save', { id: id, name: $('vnName').value, supplies: $('vnSup').value, phone: $('vnTel').value }, function (bad, j) {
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
  $('oVendors').innerHTML = s.view === 'pay' ? drawPay() : s.view === 'vendor' ? drawVendor() : drawList();
  if (s.view === 'pay') paint();
}
function tab() {
  /* somebody else signed in on this device: start clean */
  if (s.tok !== T.token()) s = fresh(T.token());
  if (s.view !== 'pay' || !$('vnForm')) draw();
  load();
  if (s.view === 'vendor') loadHist(s.id);
}
function act(name, el) {
  var id = el.getAttribute('data-id') || '';
  switch (name) {
    case 'add': askVendor(null); break;
    case 'open': openVendor(id); break;
    case 'list': s.view = 'list'; draw(); break;
    case 'again': tab(); break;
    case 'pay': openPay(id, null); break;
    case 'edit': if (payment(id)) openPay(s.id, payment(id)); break;
    case 'back': s.form = null; s.view = s.back; draw(); break;
    case 'method': s.form.method = el.getAttribute('data-v'); $('vnBad').textContent = ''; paint(); break;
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
document.addEventListener('input', function (ev) {
  if (ev.target.id === 'vnFind') { s.find = ev.target.value; $('vnRows').innerHTML = rowsHtml(); return; }
  if (!ev.target.closest || !ev.target.closest('#vnForm')) return;
  $('vnBad').textContent = '';
  if (ev.target.id === 'vnVendor') pickedVendor(ev.target.value); else paint();
});
window.FATMAN_VENDORS = { tab: tab };
})();
