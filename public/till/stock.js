/* FATMAN POS — the inventory (25 Dec 2026).
   One set of books for all stock: what came in (bought, or made here), what the recipes say was sold, what was used in
   the shop or wasted, and what was counted. The counter has it under Stock & Expenses, the owner under Inventory.
   Nothing is kept twice: stock that was bought is an expense on its stock item (e.s, e.q), everything else is a stock
   move (count, waste, use, in), and what is left is always worked out from the last count (stockState in app.js). */
(function () {
'use strict';
var T = window.FATMAN_TILL;
if (!T || !T.stock) return;
var S = T.stock, $ = T.$, esc = T.esc, num = S.num, n0 = S.n0, CFG = S.cfg;
var KINDS = CFG.STOCK_KINDS && CFG.STOCK_KINDS.length ? CFG.STOCK_KINDS : [{ k: 'all', l: 'Stock', ids: [] }];

var where = 'c';   /* whose page is showing the stock-in form: c the counter's, o the owner's */
var view = { c: 'in', o: 'shelf' };
var come = { kind: '', q: '', sel: 0, how: 'buy', conn: '', last: null, per: 'today' };   /* last: {kg, at} of the last weight taken from the scale */
var shelf = { q: '', f: 'all' };
var reg = { pick: 'today', from: '', to: '', all: false, key: '', rows: null, state: '', err: '' };
var draft = {};   /* a stock count being typed: closing the window by mistake must not lose it */

/* ---------- small helpers ---------- */
function put(el, html) { if (el && el._h !== html) { el._h = html; el.innerHTML = html; } }   /* a page that did not change is left alone: nothing jumps while someone reads or types */
function show(id, on) { $(id).classList.toggle('hidden', !on); }
function cap(s) { s = String(s || ''); return s.charAt(0).toUpperCase() + s.slice(1); }
function r3(v) { return Math.round(v * 1000) / 1000; }
function kindOf(it) {
  var i;
  for (i = 0; i < KINDS.length; i++) if (it.cat === KINDS[i].k) return KINDS[i];
  for (i = 0; i < KINDS.length; i++) if ((KINDS[i].ids || []).indexOf(it.id) >= 0) return KINDS[i];
  return KINDS[KINDS.length - 1];
}
function byKind(list, fn) {   /* fn(kind, its items) in the order of the kinds */
  return KINDS.map(function (k) { var mine = list.filter(function (x) { return kindOf(x.item || x) === k; }); return mine.length ? fn(k, mine) : ''; }).join('');
}
function finds(it, q) { q = q.trim().toLowerCase(); return !q || it.name.toLowerCase().indexOf(q) >= 0 || kindOf(it).l.toLowerCase().indexOf(q) >= 0; }
var MANY = { box: 'boxes', pcs: 'pcs' };
function units(u, n) { return n === 1 && u !== 'pcs' ? u : MANY[u] || (/^(g|kg|ml|L)$/.test(u) ? u : u + 's'); }
/* an amount of an item in words: 12.5 kg, 3 packets, 24 bottles */
function amt(it, v) {
  if (S.countMode(it.id)) return S.countText(it.id, v);
  if (it.unit === 'g' || it.unit === 'ml' || it.unit === 'kg') return S.qty(v, it.unit);
  var a = Math.round(Math.abs(num(v)) * 10) / 10;
  return (v < 0 && a ? '−' : '') + a.toLocaleString() + ' ' + units(it.unit, a);
}
function packed(it) { var p = num(it.pack); return p > 1 && !((it.unit === 'g' || it.unit === 'ml') && p === 1000); }
/* what a person may type an amount of it in: [{m: how many of its own unit, l: the word}], the usual one first */
function unitsOf(it) {
  var out = it.unit === 'g' ? [{ m: 1000, l: 'kg' }, { m: 1, l: 'g' }] : it.unit === 'ml' ? [{ m: 1000, l: 'litres' }, { m: 1, l: 'ml' }] : [{ m: 1, l: units(it.unit, 2) }];
  if (packed(it)) out.unshift({ m: num(it.pack), l: 'packs of ' + (it.unit === 'pcs' || /^[a-z]{3,}$/.test(it.unit) ? num(it.pack) : S.qty(it.pack, it.unit)) });
  return out;
}
/* a price in the words it is bought in: {v, l} is "1,830 a kg", "2,060 a pack" */
function rate(it, perUnit) {
  if (it.unit === 'g') return { v: perUnit * 1000, l: 'a kg' };
  if (it.unit === 'kg') return { v: perUnit, l: 'a kg' };
  if (it.unit === 'ml') return packed(it) ? { v: perUnit * num(it.pack), l: 'a pack of ' + S.qty(it.pack, 'ml') } : { v: perUnit * 1000, l: 'a litre' };
  return packed(it) ? { v: perUnit * num(it.pack), l: 'a pack of ' + num(it.pack) } : { v: perUnit, l: 'each' };
}
function rateText(it, perUnit) { var r = rate(it, perUnit); return (r.v < 20 && r.v % 1 ? String(Math.round(r.v * 10) / 10) : n0(r.v)) + ' ' + r.l; }
var noPic = {};   /* pictures the server does not have: the item shows its first letter instead */
function pic(it, cls) {
  var img = S.img(it);
  return img && !noPic[img] ? '<img class="' + cls + '" data-iv="' + num(it.id) + '" src="/img/' + esc(img) + '.jpg" alt="" loading="lazy">'
    : '<span class="' + cls + ' wgh-ini ' + esc(kindOf(it).k) + '" aria-hidden="true">' + esc(cap(it.name).charAt(0)) + '</span>';
}
function owner() { return T.role() === 'owner'; }
function mayCount() { return owner() ? T.can('pos.stock.count') : T.can('counter.till.count'); }
function mayWaste() { return owner() ? T.can('pos.stock.waste') : T.can('counter.till.waste'); }
function mayEdit() { return owner() && T.can('pos.stock.items'); }
function mayReceive() { return owner() ? T.can('pos.stock.receive', 'pos.today.expense') : T.can('counter.stock.weigh', 'counter.stock.expense'); }
/* taking an entry out is the owner's, each kind with its own right, as the server checks it (posRules.js) */
function mayDel(kind) { return owner() && T.can(kind === 'bought' ? 'pos.today.expensedel' : kind === 'in' ? 'pos.stock.receive' : kind === 'count' ? 'pos.stock.count' : 'pos.stock.waste'); }
function num0(id) { var v = $(id).value.trim(); return v === '' ? null : Number(v); }

/* Everything that came in: bought (an expense on its stock item) or made here (a move). Newest first. */
function cameIn(from) {
  var out = S.arrivals().map(function (e) { return { id: e.id, iso: e.iso, s: num(e.s), q: num(e.q), paid: num(e.amount), sup: e.sup || '', np: !!e.np, by: e.by, rec: e }; });
  S.moves().forEach(function (m) { if (m.kind === 'in') out.push({ id: m.id, iso: m.iso, s: m.s, q: num(m.q), paid: 0, sup: '', made: true, by: m.by, rec: m }); });
  return out.filter(function (x) { return x.iso >= from; }).sort(function (a, b) { return b.id - a.id; });
}
function lastBuy(it) {
  return S.arrivals().filter(function (e) { return num(e.s) === it.id && num(e.amount) > 0; }).sort(function (a, b) { return b.id - a.id; })[0] || null;
}

/* ====== STOCK CAME IN ======
   Pick what came, say how much and what was paid. At the counter, meat and vegetables (CFG.WEIGH) are weighed on the stock
   scale and the weight cannot be typed; everything else is typed. The owner may type any of it. */
function scale() { return window.FATMAN_GAS && window.FATMAN_GAS.weigh ? window.FATMAN_GAS.weigh() : null; }
function onScale(it) { var w = CFG.WEIGH || {}; return (it.unit === 'g' || it.unit === 'kg') && ((w.meat || []).indexOf(it.id) >= 0 || (w.veg || []).indexOf(it.id) >= 0); }
function weighed(it) { return !!it && where === 'c' && onScale(it); }
function mayAdd(it) { return where === 'o' || T.can(weighed(it) ? 'counter.stock.weigh' : 'counter.stock.expense'); }
function kgText(kg) { return r3(num(kg)).toFixed(3); }
function kgQty(it, kg) { return it.unit === 'g' ? Math.round(kg * 1000) : r3(kg); }
function chosen() { return S.byId(come.sel); }
function unitNow(it) { return unitsOf(it)[Math.max(0, $('wghUnit').selectedIndex)] || unitsOf(it)[0]; }

function placeIn(w) {
  var fresh = false;
  var box = $('stockInBox'), home = w === 'o' ? $('ivIn') : $('stkIn');
  if (box.parentNode !== home) { home.appendChild(box); come.sel = 0; come.how = 'buy'; clearIn(true); fresh = true; }
  $('wghTill').onchange = renderInForm;
  where = w;
  if (fresh) usualTill();
}
function clearIn(all) { ['wghQty', 'wghAmt', 'wghHad'].forEach(function (id) { $(id).value = ''; }); if (all) $('wghSup').value = ''; }
function renderIn() {
  var may = S.list().filter(mayAdd), kinds = KINDS.filter(function (k) { return may.some(function (it) { return kindOf(it) === k; }); });
  if (kinds.length && !kinds.some(function (k) { return k.k === come.kind; })) come.kind = kinds[0].k;
  put($('wghCat'), kinds.map(function (k) { return '<button type="button" data-act="iv-kind" data-v="' + esc(k.k) + '"' + (k.k === come.kind && !come.q ? ' class="on"' : '') + '>' + esc(k.l) + '</button>'; }).join(''));
  renderInItems(may); renderInForm(); renderCameIn(); paintScale();
}
function renderInItems(may) {
  var st = {}, today = {};
  may = (may || S.list().filter(mayAdd)).filter(function (it) { return come.q ? finds(it, come.q) : kindOf(it).k === come.kind; });
  S.state().forEach(function (b) { st[b.item.id] = b; });
  cameIn(S.today()).forEach(function (x) { today[x.s] = (today[x.s] || 0) + x.q; });
  put($('wghItems'), may.length ? may.map(function (it) {
    var b = st[it.id];
    return '<button type="button" class="wgh-item' + (come.sel === it.id ? ' on' : '') + '" data-act="wgh-pick" data-id="' + num(it.id) + '">' +
      pic(it, 'wgh-pic') + '<b>' + esc(cap(it.name)) + '</b><small>' + (b && b.onHand != null ? esc(amt(it, b.onHand)) + ' on hand' : 'Not counted yet') + '</small>' +
      (today[it.id] ? '<small class="wgh-in-today">+' + esc(amt(it, today[it.id])) + ' today</small>' : '') + '</button>';
  }).join('') : S.none(come.q ? 'Nothing called “' + come.q.trim() + '”.' : 'No stock items yet.'));
}
function renderInForm() {
  var it = chosen(), sc = weighed(it), made = come.how === 'made' && !sc, b = null;
  if (it) S.state().forEach(function (x) { if (x.item.id === it.id) b = x; });
  $('wghForm').classList.toggle('wgh-none', !it);
  put($('wghSel'), it
    ? pic(it, 'wgh-sel-pic') + '<span class="wgh-sel-t"><small>' + (sc ? 'Weighing' : made ? 'Made here' : 'Came in') + '</small><b>' + esc(cap(it.name)) + '</b></span><button type="button" class="btn sm quiet" data-act="wgh-clear">Change</button>'
    : '<span class="wgh-sel-t"><small>Step 1</small><b>Tap what arrived</b></span>');
  S.setSeg('wghHow', made ? 'made' : 'buy');
  /* made here is a stock move, not an expense: on the owner's side that is the inventory's own right */
  show('wghHow', it && !sc && (where === 'c' || T.can('pos.stock.receive')));
  show('wghScale', where === 'c' && (it ? sc : !come.q && S.list().some(function (x) { return kindOf(x).k === come.kind && onScale(x); })));
  show('wghKgBox', sc); show('wghQtyBox', !sc); show('wghAmtBox', !made && !later(it)); show('wghSupBox', !!it && !made);
  /* paid with drawer cash: on at the counter, off on the owner's side; the tick is kept on each expense */
  show('wghTillBox', !!it && !made && S.fromTill);
  /* the first time an item comes in, what was there already is the starting point */
  show('wghHadBox', it && b && !b.count && !b.est && mayCount());
  if (it) {
    var opts = unitsOf(it).map(function (u) { return '<option>' + esc(u.l) + '</option>'; }).join('');
    if ($('wghUnit').getAttribute('data-for') !== it.id + opts) { $('wghUnit').innerHTML = opts; $('wghUnit').setAttribute('data-for', it.id + opts); }
  }
  put($('wghSups'), suppliers().map(function (n) { return '<option value="' + esc(n) + '"></option>'; }).join(''));
  $('wghFoot').textContent = !it ? '' : made ? 'Nothing was paid for it, so no expense is saved.'
    : 'Saved as an expense too. ' + (paidTill() ? 'It comes off the cash in the drawer.' : later(it) ? 'Only the ' + (sc ? 'weight' : 'quantity') + ' is needed. The price is set in POS Admin and it goes on the vendor\'s account.' : onAccount(it) ? 'It goes on the vendor\'s account, to be paid later.' : 'The cash in the drawer stays the same.') + ' Keep the supplier\'s receipt.';
  inNotes();
}
/* a vendor who brings this item on credit is paid later (vendors.js): what comes in goes on that account, not off the drawer */
function onAccount(it) { return !!it && S.creditItems().indexOf(it.id) >= 0; }
/* at the counter such goods are only weighed or counted in: POS Admin, Vendors sets what they cost */
function later(it) { return where === 'c' && onAccount(it) && !paidTill(); }
function usualTill() { $('wghTill').checked = where !== 'o' && !onAccount(chosen()); }
function paidTill() { return S.fromTill && $('wghTill').checked; }
function suppliers() {
  var seen = {}, out = [];
  cameIn('').forEach(function (x) { var k = x.sup.toLowerCase(); if (k && !seen[k]) { seen[k] = 1; out.push(x.sup); } });
  return out.slice(0, 40);
}
/* the weight comes only from the scale: nobody at the counter can type it */
function paintScale() {
  if (where !== 'c' || S.tab() !== 'stock' || view.c !== 'in' || $('tabStock').classList.contains('hidden')) return;
  var s = scale(), live = s && s.live, cls, word, note, conn = '';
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
  $('wghScale').classList.remove('none', 'wait', 'move', 'ok'); $('wghScale').classList.add(cls);
  $('wghState').textContent = word;
  $('wghW').textContent = live ? kgText(live.w) : '0.000';
  $('wghNote').textContent = note;
  if (come.conn !== conn) { come.conn = conn; $('wghConn').innerHTML = conn; }
  $('wghKg').textContent = live ? kgText(live.w) : '0.000';
  $('wghKg').parentNode.classList.toggle('move', !live || !live.st);
  inNotes();
}
function inNotes() {
  var it = chosen(), sc = weighed(it), s = scale(), live = s && s.live, a = later(it) ? 0 : parseFloat($('wghAmt').value), q = 0, u = it ? unitNow(it) : null, note = '';
  if (sc) q = live ? kgQty(it, live.w) : 0; else if (it) q = r3((parseFloat($('wghQty').value) || 0) * u.m);
  $('wghKgNote').textContent = live ? (live.st ? 'From the scale.' : 'Settling, hold still.') : 'Waiting for the scale.';
  $('wghQtyNote').textContent = it && !sc && q > 0 && (u.m !== 1 || S.countMode(it.id)) && unitsOf(it).length > 1 ? 'That is ' + (it.unit === 'pcs' ? q.toLocaleString() + ' pcs' : amt(it, q)) + '.' : '';
  $('wghHadUnit').textContent = it ? (sc ? 'kg' : u.l) : '';
  /* the button says the amount in full: 24 typed as packs of 24 reads "Add 576 bottles" before it is saved */
  $('wghAdd').textContent = it && q > 0 ? 'Add ' + (sc ? kgText(live.w) + ' kg' : it.unit === 'pcs' ? q.toLocaleString() + ' pcs' : amt(it, q)) + ' to stock' : 'Add to stock';
  var cost = it ? S.unitCost(it) : 0;
  if (it && q > 0 && a > 0) note = rateText(it, a / q) + (cost ? ' (list price ' + rateText(it, cost) + ')' : '') + '.';
  else if (it && q > 0 && cost) note = 'At the list price about ' + n0(q * cost) + '.' + (sc && !onAccount(it) ? '' : ' Leave it empty if the bill has not come.');
  else if (it) note = cost ? 'List price ' + rateText(it, cost) + '.' : '';
  $('wghAmtNote').textContent = note;
}
function addIn() {
  var it = chosen();
  if (!it) { T.toast('Tap what arrived first'); return; }
  var sc = weighed(it), made = come.how === 'made' && !sc, s = scale(), live = s && s.live, kg = 0, q, u = unitNow(it);
  if (sc) {
    if (!live) { T.toast('No reading from the stock scale. Check it is connected.'); return; }
    if (!live.st) { T.toast('Wait for the weight to settle'); return; }
    kg = live.w;
    if (!(kg > 0)) { T.toast('Put it on the scale first'); return; }
    /* the same load still on the scale: it must come off (back to about zero) before the next one is taken */
    if (come.last && num(s.emptyAt) < come.last.at && Math.abs(kg - come.last.kg) <= 0.01) {
      T.toast('That weight was just added. Take it off the scale, then weigh the next one.', 4000); return;
    }
    kg = r3(kg); q = kgQty(it, kg);
  } else {
    q = r3((num0('wghQty') || 0) * u.m);
    if (!(q > 0)) { T.toast('Type how much ' + it.name.toLowerCase() + ' came'); $('wghQty').focus(); return; }
  }
  var a = made || later(it) ? 0 : Math.round(num0('wghAmt') || 0), cost = S.unitCost(it);
  if (a < 0 || (sc && !a && (paidTill() || !onAccount(it)))) { T.toast('Type what was paid for the ' + it.name.toLowerCase()); $('wghAmt').focus(); return; }
  /* a slip of the finger, 100 packs for 10: worth one question */
  if (a && cost && (a / q > cost * 3 || a / q < cost / 3) &&
      !confirm(amt(it, q) + ' for ' + n0(a) + ' PKR is ' + rateText(it, a / q) + '. The list price is ' + rateText(it, cost) + '.\n\nIs that right?')) return;
  var hadBox = !$('wghHadBox').classList.contains('hidden') ? num0('wghHad') : null;
  if (hadBox != null && !(hadBox >= 0)) { T.toast('What was already there cannot be less than nothing'); return; }
  function save(k) {
    /* what was there before is a count, dated just ahead of the delivery */
    if (hadBox != null) S.save('stockmoves', S.stamped({ s: it.id, q: sc ? kgQty(it, hadBox) : r3(hadBox * u.m), kind: 'count' }));
    if (made) S.save('stockmoves', S.stamped({ s: it.id, q: q, kind: 'in', note: 'Made here' }));
    else {
      var nm = cap(it.name), sup = S.txt($('wghSup').value.trim(), 40), line = { meat: 'meat', drink: 'beverages', pack: 'disposables' }[kindOf(it).k];
      var e = { id: come.eid || 0, name: S.txt(nm + ', ' + (sc ? kgText(kg) + ' kg' : amt(it, q)), 80), amount: a, date: S.localeDay(), till: paidTill(), type: 'stock', s: it.id, q: q, wsrc: sc ? 'scale' : 'typed' };
      if (a) e.items = [{ n: S.txt(nm, 40), a: a }]; else e.np = true;   /* the bill has not come: the owner adds the price later */
      if (sc) e.wkg = kg; else if (line) e.line = line;
      if (sup) e.sup = sup;
      if (k) e.ok = k;
      S.save('expenses', S.stamped(e));
    }
    if (sc) come.last = { kg: kg, at: Date.now() };
    come.sel = 0; come.eid = 0; clearIn(true); usualTill();
    S.refresh();
    T.toast((sc ? kgText(kg) + ' kg' : amt(it, q)) + ' of ' + it.name.toLowerCase() + ' added to stock' + (!made && !a && !later(it) ? '. The price can be added later.' : ''));
  }
  if (a && paidTill() && S.needsOk('expense')) { come.eid = S.newId(); S.approve('expense', come.eid, a, 'Paid from the drawer: ' + it.name + ', ' + amt(it, q) + ', ' + n0(a) + ' PKR', save); return; }
  save();
}
var PERIODS = [['today', 'Today', 0], ['week', 'Last 7 days', 6], ['month', 'Last 30 days', 29]];
function renderCameIn() {
  var own = where === 'o', per = PERIODS.filter(function (p) { return p[0] === (own ? come.per : 'today'); })[0], from = S.plusDays(S.today(), -per[2]);
  var list = cameIn(from), paid = 0, kg = { meat: 0, veg: 0 }, h = '', day = '';
  $('wghListH').textContent = per[2] ? 'Came in, ' + per[1].toLowerCase() : 'Came in today';
  show('wghPer', own);
  if (own) put($('wghPer'), PERIODS.map(function (p) { return '<button type="button" data-act="iv-per" data-v="' + p[0] + '"' + (p === per ? ' class="on"' : '') + '>' + p[1] + '</button>'; }).join(''));
  list.forEach(function (x) {
    var it = S.byId(x.s), k = it && kindOf(it).k;
    paid += x.paid;
    if (it && kg[k] != null && (it.unit === 'g' || it.unit === 'kg')) kg[k] += it.unit === 'g' ? x.q / 1000 : x.q;
    if (per[2] && x.iso !== day) { day = x.iso; h += '<p class="iv-day">' + esc(dayName(day)) + '</p>'; }
    h += '<div class="row wgh-row' + (x.np ? ' unpaid' : '') + '">' + (it ? pic(it, 'wgh-row-pic') : '') +
      '<div class="row-main"><h3>' + esc(it ? cap(it.name) : x.rec.name || 'Removed item') + ' <span class="num">' + esc(it ? amt(it, x.q) : x.q) + '</span>' + (x.np ? ' <span class="badge Unpaid">no price yet</span>' : '') + '</h3><p>' +
      esc(S.shortTime(x.rec)) + ' by ' + esc(x.by || 'Owner') + (x.made ? ' · made here' : '') + (x.sup ? ' · from ' + esc(x.sup) : '') + (it && x.paid ? ' · ' + esc(rateText(it, x.paid / x.q)) : '') + '</p></div>' +
      '<div class="row-side">' + (x.np || x.made ? '' : '<span class="row-amt">' + n0(x.paid) + '</span>') + (own ? inButtons(x) : '') + '</div></div>';
  });
  put($('wghList'), h || S.none(per[2] ? 'Nothing came in on these days.' : 'Nothing came in yet today.'));
  put($('wghToday'), list.length ? (kg.meat ? '<span><b class="num">' + r3(kg.meat).toLocaleString() + '</b> kg meat</span>' : '') + (kg.veg ? '<span><b class="num">' + r3(kg.veg).toLocaleString() + '</b> kg vegetables</span>' : '') +
    '<span><b class="num">' + n0(paid) + '</b> PKR paid</span>' : '');
}
function inButtons(x) {
  return (x.np ? '<button type="button" class="btn sm primary" data-act="iv-price" data-id="' + x.id + '">Add the price</button>' : '') +
    (!mayDel(x.made ? 'in' : 'bought') ? '' : '<button type="button" class="btn sm danger" data-act="' + (x.made ? 'iv-del' : 'ask-del-exp') + '" data-id="' + x.id + '">Remove</button>');
}
function dayName(iso) {
  if (iso === S.today()) return 'Today';
  if (iso === S.plusDays(S.today(), -1)) return 'Yesterday';
  return new Date(iso + 'T12:00:00').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
}
function askPrice(id) {
  var e = S.expense(id), it = e && S.byId(num(e.s)); if (!it) return;
  T.openModal('<h2 id="modalTitle">What was paid?</h2><p>' + esc(cap(it.name)) + ', ' + esc(amt(it, e.q)) + ', came in ' + esc(S.dayText(e)) + (e.sup ? ' from ' + esc(e.sup) : '') + '.</p>' +
    '<label for="ivPaid">Paid for it, in all, PKR</label><input type="number" id="ivPaid" inputmode="numeric" min="0" placeholder="' + (S.unitCost(it) ? 'About ' + Math.round(S.unitCost(it) * e.q) : '0') + '">' +
    '<div class="modal-actions"><button type="button" class="btn secondary" data-act="close-modal">Cancel</button><button type="button" class="btn primary" data-act="iv-price-save" data-id="' + id + '">Save</button></div>');
}
function savePrice(id) {
  var e = S.expense(id), a = Math.round(num0('ivPaid') || 0); if (!e) return;
  if (!(a > 0)) { T.toast('Type what was paid'); return; }
  e.amount = a; e.items = [{ n: S.txt(e.name.split(',')[0], 40), a: a }]; delete e.np;
  S.save('expenses', e); T.closeModal(); S.refresh(); T.toast('Price saved');
}

/* ====== ON THE SHELF ====== */
function status(b) {
  if (b.onHand == null) return b.est ? 'count it' : 'not counted yet';
  if (b.stale || b.onHand < 0) return 'count again';
  return b.low ? 'running low' : b.est ? 'never counted' : '';
}
function days(b) { var d = b.daysLeft; return d == null || d < 0 || d > 60 || b.stale ? '' : d < 1 ? 'less than a day left' : 'about ' + Math.floor(d) + (Math.floor(d) === 1 ? ' day' : ' days') + ' left'; }
/* enough for a week at this week's pace, or back up to twice the warning level */
function toBuy(b) {
  var it = b.item, need = Math.max(b.week, b.week ? 0 : num(it.low) * 2) - Math.max(0, b.onHand);
  if (!(need > 0)) return '';
  if (packed(it)) { var n = Math.ceil(need / num(it.pack)); return n + (n === 1 ? ' pack of ' : ' packs of ') + (it.unit === 'g' || it.unit === 'ml' ? S.qty(it.pack, it.unit) : num(it.pack)); }
  if (it.unit === 'g' || it.unit === 'ml') return S.qty(Math.ceil(need / 500) * 500, it.unit).replace(/^(\d+) g$/, '$1 g');
  return amt(it, it.unit === 'kg' ? Math.ceil(need * 2) / 2 : Math.ceil(need));
}
function shelfFrame(box) {
  if (box.querySelector('.iv-list')) return;
  box.innerHTML = '<div class="iv-bar"><label class="search iv-search"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>' +
    '<input type="search" class="iv-find" placeholder="Find an item" aria-label="Find an item" autocomplete="off"></label><div class="iv-tools"></div></div>' +
    '<div class="chips tight iv-filter" role="group" aria-label="Which items"></div><div class="iv-list"></div>';
  box.querySelector('.iv-find').addEventListener('input', function () { shelf.q = this.value; renderShelf(box); });
}
function renderShelf(box) {
  shelfFrame(box);
  var own = owner(), st = S.state(), low = st.filter(function (b) { return b.low; }), fresh = st.filter(function (b) { return !b.count; }), today = {};
  cameIn(S.today()).forEach(function (x) { today[x.s] = (today[x.s] || 0) + x.q; });
  if (box.querySelector('.iv-find').value !== shelf.q) box.querySelector('.iv-find').value = shelf.q;
  put(box.querySelector('.iv-tools'), own ? '<button type="button" class="btn sm secondary" data-act="iv-lows">Low-stock levels</button><button type="button" class="btn sm secondary" data-act="stock-edit" data-id="0">+ New item</button>'
    : '<button type="button" class="btn sm secondary" data-act="count-ask">Count the stock</button><button type="button" class="btn sm secondary" data-act="use-ask">Used in the shop</button><button type="button" class="btn sm secondary" data-act="waste-ask">Record waste</button>');
  put(box.querySelector('.iv-filter'), [['all', 'All ' + st.length], ['low', 'Running low ' + low.length], ['new', 'Never counted ' + fresh.length]].concat(KINDS.map(function (k) { return [k.k, k.l]; })).map(function (c) {
    return '<button type="button" data-act="iv-filter" data-v="' + esc(c[0]) + '"' + (shelf.f === c[0] ? ' class="on"' : '') + '>' + esc(c[1]) + '</button>';
  }).join(''));
  var list = (shelf.f === 'low' ? low : shelf.f === 'new' ? fresh : st).filter(function (b) { return finds(b.item, shelf.q) && (['all', 'low', 'new'].indexOf(shelf.f) >= 0 || kindOf(b.item).k === shelf.f); });
  var h = '';
  if (shelf.f === 'low' && low.length) h += '<div class="iv-note"><p>What is running low, and about how much to buy for a week.</p><button type="button" class="btn sm primary" data-act="iv-buycopy">Copy the list</button></div>';
  if (shelf.f === 'new' && fresh.length && mayCount()) h += '<div class="iv-note"><p>Count each of these once. From then on the till keeps track by itself.</p><button type="button" class="btn sm primary" data-act="count-ask" data-v="new">Count them</button></div>';
  h += byKind(list, function (k, mine) {
    return '<h3 class="iv-kind">' + esc(k.l) + ' <span class="soft">' + mine.length + '</span></h3><div class="rows">' + mine.map(function (b) {
      var it = b.item, word = status(b), bits = [];
      if (today[it.id]) bits.push('<b class="iv-plus">+' + esc(amt(it, today[it.id])) + ' came in today</b>');
      if (shelf.f === 'low' && toBuy(b)) bits.push('<b>buy about ' + esc(toBuy(b)) + '</b>');
      if (days(b)) bits.push(days(b));
      if (b.count) bits.push('counted ' + esc(S.dayText(b.count)));
      if (b.onHand != null && num(it.low)) bits.push('warns at ' + esc(amt(it, it.low)));
      return '<button type="button" class="row iv-row' + (b.low ? ' unpaid' : '') + '" data-act="iv-item" data-id="' + num(it.id) + '">' + pic(it, 'wgh-row-pic') +
        '<span class="row-main"><span class="iv-name">' + esc(cap(it.name)) + (word ? ' <span class="badge ' + (word === 'never counted' || word === 'not counted yet' ? 'iv-quiet' : 'Unpaid') + '">' + word + '</span>' : '') + '</span>' +
        (bits.length ? '<span class="iv-sub">' + bits.join(' · ') + '</span>' : '') + '</span>' +
        '<span class="iv-amt num' + (b.onHand == null ? ' none' : '') + '">' + (b.onHand == null ? '—' : esc(amt(it, b.onHand))) + '</span><span class="iv-go" aria-hidden="true">›</span></button>';
    }).join('') + '</div>';
  });
  put(box.querySelector('.iv-list'), list.length ? h : S.none(shelf.q ? 'Nothing called “' + shelf.q.trim() + '” here.' : shelf.f === 'low' ? 'Nothing is running low.' : shelf.f === 'new' ? 'Every item has been counted.' : 'No stock items yet.'));
}
function buyText() {
  var low = S.state().filter(function (b) { return b.low; });
  return '*' + S.shop + ', to buy, ' + dayLong(S.today()) + '*\n' + low.map(function (b) {
    return '• ' + cap(b.item.name) + (toBuy(b) ? ': ' + toBuy(b) : '') + ' (' + amt(b.item, Math.max(0, b.onHand)) + ' left)';
  }).join('\n');
}
function dayLong(iso) { return new Date(iso + 'T12:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }); }

/* ====== THE BOOKS OF ONE ITEM, OR OF ANY DAYS ======
   Every movement in the order it happened. A count sets the balance; what it was off by is the gap. */
function local() { return { moves: S.moves(), ins: S.arrivals(), orders: S.orders(), start: S.minDay() }; }
/* what the server sent for the days this device no longer holds, with this device's own records for the rest: an entry
   added or removed here a moment ago counts at once */
function withOlder(old) {
  var min = S.minDay(), have = {}, l = local();
  l.orders.forEach(function (o) { have[o.id] = 1; });
  return {
    moves: l.moves.concat(old.moves.filter(function (m) { return m.iso < min && !S.move(m.id); })),
    ins: l.ins.concat(old.ins.filter(function (e) { return e.iso < min && !S.expense(e.id); })),
    orders: l.orders.concat(old.orders.filter(function (o) { return o.iso < min && !have[o.id]; })),
    start: old.start < min ? old.start : min
  };
}
function eventsOf(src) {
  var by = {};
  function add(s, ev) { (by[s] = by[s] || []).push(ev); }
  src.ins.forEach(function (e) { add(num(e.s), { t: num(e.id), d: e.iso, k: 'in', q: num(e.q), v: num(e.amount), r: e }); });
  src.moves.forEach(function (m) { add(num(m.s), { t: num(m.id), d: m.iso, k: m.kind, q: m.kind === 'count' || m.kind === 'in' ? num(m.q) : Math.abs(num(m.q)), v: 0, r: m }); });
  src.orders.forEach(function (o) { var t = S.orderMs(o); S.uses(o, function (sid, q) { add(sid, { t: t, d: o.iso, k: 'sale', q: q }); }); });
  Object.keys(by).forEach(function (s) { by[s].sort(function (a, b) { return a.t - b.t; }); });
  return by;
}
/* runs the balance through an item's events: bal null while nothing is known, est until the first count */
function step(st, ev) {
  ev.gap = null;
  if (ev.k === 'count') {
    if (st.counted) ev.gap = ev.q - st.bal; else if (ev.r.exp != null) ev.gap = ev.q - num(ev.r.exp);
    st.bal = ev.q; st.counted = true; st.stale = ev.d < st.start;
  } else if (ev.k === 'in') st.bal = (st.bal == null ? 0 : st.bal) + ev.q;
  else if (st.bal != null) st.bal -= ev.q;
  ev.after = st.bal; ev.est = !st.counted;
}
function register(src, from, to) {
  var by = eventsOf(src);
  return S.list().map(function (it) {
    var st = { bal: null, counted: false, stale: false, start: src.start }, x = { item: it, open: null, inn: 0, paid: 0, sale: 0, use: 0, waste: 0, gap: null, moved: false }, opened = false;
    (by[it.id] || []).forEach(function (ev) {
      if (ev.d > to) return;
      if (ev.d >= from && !opened) { opened = true; x.open = st.bal; x.openEst = !st.counted; x.stale = st.stale; }
      /* first count of an item nothing was known of: what was there when the days began is that count plus what had gone out by then */
      if (ev.k === 'count' && st.bal == null && ev.d >= from) { x.open = ev.q + x.sale + x.use + x.waste; x.openEst = x.open !== ev.q; }
      step(st, ev);
      if (ev.d < from) return;
      x.moved = true;
      if (ev.k === 'in') { x.inn += ev.q; x.paid += ev.v; } else if (ev.k === 'count') { if (ev.gap != null) x.gap = (x.gap || 0) + ev.gap; else x.first = true; } else x[ev.k] = (x[ev.k] || 0) + ev.q;
    });
    if (!opened) { x.open = st.bal; x.openEst = !st.counted; x.stale = st.stale; }
    x.close = st.bal; x.est = !st.counted;
    if (x.stale) x.open = null;   /* counted before the first day these records reach back to: what moved in between is not known */
    if (st.stale) { x.close = null; x.stale = true; }
    if (x.est && x.close < 0) x.close = null;
    if (x.openEst && x.open < 0) x.open = null;
    return x;
  });
}
var WHAT = { in: 'Came in', use: 'Used in the shop', waste: 'Wasted', sale: 'Sold, by the recipes', count: 'Counted' };
function askItem(id) {
  var it = S.byId(id), b = null; if (!it) return;
  S.state().forEach(function (x) { if (x.item.id === id) b = x; });
  var own = owner(), st = { bal: null, counted: false, start: S.minDay() }, rows = [], buy = lastBuy(it), cost = S.unitCost(it), from = S.plusDays(S.today(), -6), week = 0, h;
  (eventsOf(local())[id] || []).forEach(function (ev) {
    step(st, ev);
    if (ev.k === 'in' && ev.d >= from) week += ev.q;
    var last = rows[rows.length - 1];
    if (ev.k === 'sale' && last && last.k === 'sale' && last.d === ev.d) { last.q += ev.q; last.n++; last.after = ev.after; } else { ev.n = 1; rows.push(ev); }
  });
  h = '<div class="iv-top">' + pic(it, 'wgh-sel-pic') + '<div><h2 id="modalTitle">' + esc(cap(it.name)) + '</h2><p>' + esc(kindOf(it).l) + (it.pl ? ' · ' + esc(it.pl) : '') + '</p></div><button type="button" class="btn sm quiet" data-act="close-modal">Close</button></div>' +
    '<div class="iv-now' + (b.low || b.onHand < 0 ? ' low' : '') + '"><span>' + (b.onHand == null ? 'Not known yet' : 'On the shelf now') + '</span><b class="num">' + (b.onHand == null ? '—' : esc(amt(it, b.onHand))) + '</b><small>' +
    esc(b.onHand == null ? (b.est ? 'More was sold than came in, so some was there before. Count it once.' : 'Count it once, or add what comes in. From then on the till keeps track.')
      : b.onHand < 0 ? 'Less than nothing: something came in that was not added, or a recipe is off. Count it again.'
      : b.stale ? 'The last count is too old to follow. Count it again.'
      : b.est ? 'Never counted: only what came in, less what was sold. Count it once to be exact.'
      : 'Counted ' + S.dayText(b.count) + (b.count.by ? ' by ' + b.count.by : '') + '.' + (days(b) ? ' ' + cap(days(b)) + ' at this week\'s pace.' : '')) + '</small></div>' +
    '<div class="iv-acts">' + (mayReceive() && (own || mayAdd(it)) ? '<button type="button" class="btn primary" data-act="iv-in" data-id="' + id + '">Stock came in</button>' : '') +
    (mayCount() ? '<button type="button" class="btn secondary" data-act="count-ask" data-id="' + id + '">Count it</button>' : '') +
    (mayWaste() ? '<button type="button" class="btn secondary" data-act="use-ask" data-id="' + id + '">Used</button><button type="button" class="btn secondary" data-act="waste-ask" data-id="' + id + '">Wasted</button>' : '') + '</div>' +
    '<dl class="iv-facts"><div><dt>Came in, last 7 days</dt><dd>' + esc(amt(it, week)) + '</dd></div><div><dt>Sold, last 7 days</dt><dd>' + esc(amt(it, b.week)) + '</dd></div>' +
    '<div><dt>Warns at</dt><dd>' + (num(it.low) ? esc(amt(it, it.low)) : 'not set') + '</dd></div>' +
    (own ? '<div><dt>List price</dt><dd>' + (cost ? esc(rateText(it, cost)) : 'not set') + '</dd></div><div><dt>Worth on the shelf</dt><dd>' + (b.onHand > 0 && cost ? n0(b.onHand * cost) + ' PKR' : '—') + '</dd></div>' : '') +
    (buy ? '<div><dt>Last paid</dt><dd>' + esc(rateText(it, buy.amount / buy.q)) + '<small>' + esc(S.dayText(buy)) + (buy.sup ? ', ' + esc(buy.sup) : '') + '</small></dd></div>' : '') + '</dl>';
  if (buy && mayEdit() && (!cost || Math.abs(buy.amount / buy.q / cost - 1) > 0.01)) {
    h += '<div class="iv-note"><p>' + (cost ? 'The last price paid is ' + Math.round(Math.abs(buy.amount / buy.q / cost - 1) * 100) + '% ' + (buy.amount / buy.q > cost ? 'above' : 'below') + ' the list price.' : 'This item has no list price yet.') + ' Recipes and the stock value use the list price.</p>' +
      '<button type="button" class="btn sm secondary" data-act="iv-useprice" data-id="' + id + '">Use the last price</button></div>';
  }
  h += '<h3 class="iv-kind">What happened</h3><div class="iv-hist">' + (rows.slice(-60).reverse().map(function (ev) {
    var minus = ev.k === 'sale' || ev.k === 'use' || ev.k === 'waste', r = ev.r || {}, bits = [];
    if (ev.k === 'sale') bits.push(ev.n + (ev.n === 1 ? ' line' : ' lines')); else bits.push(S.shortTime(r) + ' by ' + (r.by || 'Owner'));
    if (r.note) bits.push(r.note);
    if (r.sup) bits.push('from ' + r.sup);
    if (ev.k === 'in' && ev.v) bits.push(n0(ev.v) + ' PKR');
    if (r.np) bits.push('no price yet');
    if (ev.gap != null) bits.push(Math.abs(ev.gap) < 0.05 ? 'matches' : amt(it, Math.abs(ev.gap)) + (ev.gap < 0 ? ' short' : ' over'));
    return '<div class="iv-ev iv-k-' + ev.k + '"><span class="iv-when">' + esc(dayName(ev.d)) + '</span><span class="iv-what"><b>' + WHAT[ev.k] + '</b><small>' + esc(bits.join(' · ')) + '</small></span>' +
      '<b class="iv-q">' + (minus ? '−' : ev.k === 'in' ? '+' : '= ') + esc(amt(it, ev.q)) + '</b>' + (ev.k !== 'sale' && mayDel(ev.k === 'in' && r.kind !== 'in' ? 'bought' : ev.k) ? '<button type="button" class="iv-x" data-act="' + (ev.k === 'in' && r.kind !== 'in' ? 'ask-del-exp' : 'iv-del') + '" data-id="' + num(r.id) + '" aria-label="Remove this entry" title="Remove this entry">×</button>' : '') + '</div>';
  }).join('') || '<p class="hint">Nothing yet.</p>') + '</div>' +
    (own ? !mayEdit() ? '' : '<div class="modal-actions"><button type="button" class="btn secondary" data-act="stock-edit" data-id="' + id + '">Edit the item</button></div>' : '<p class="hint">Something wrong here? The owner can take an entry out under Inventory.</p>');
  T.openModal(h, 'iv-wide');
}
function askDel(id) {
  var m = S.move(id), it = m && S.byId(m.s); if (!it) return;
  T.openModal('<h2 id="modalTitle">Remove this entry?</h2><p>' + esc(WHAT[m.kind]) + ': ' + esc(cap(it.name)) + ', ' + esc(amt(it, Math.abs(num(m.q)))) + ', ' + esc(S.dayText(m)) + ' by ' + esc(m.by || 'Owner') + '.</p>' +
    '<p>' + (m.kind === 'count' ? 'The stock is worked out from the count before it again.' : 'The stock goes back to what it was without it.') + ' It is removed on every device.</p>' +
    '<div class="modal-actions"><button type="button" class="btn secondary" data-act="close-modal">Keep it</button><button type="button" class="btn dark" data-act="iv-del-go" data-id="' + id + '">Remove</button></div>');
}
function delMove(id) {
  var m = S.move(id); if (!m) return;
  m.deleted = true; S.save('stockmoves', m); T.closeModal(); S.refresh(); T.toast('Entry removed');
}

/* ====== COUNT, USED, WASTED ====== */
function looseUnit(it) { return it.unit === 'g' || it.unit === 'ml' ? (packed(it) && num(it.pack) < 2000 ? { m: 1, l: it.unit } : { m: 1000, l: it.unit === 'g' ? 'kg' : 'litres' }) : { m: 1, l: packed(it) ? (it.unit === 'pcs' ? 'loose' : 'loose ' + units(it.unit, 2)) : units(it.unit, 2) }; }
function askCount(id, only) {
  var st = S.state().filter(function (b) { return id ? b.item.id === id : only !== 'new' || !b.count; });
  if (!st.length) { T.toast('Add a stock item first'); return; }
  var typed = Object.keys(draft).length && !id;
  T.openModal('<h2 id="modalTitle">Count the stock</h2><p>Weigh or count what is on the shelf now. An item left empty is skipped.' + (typed ? ' What you typed before is still here.' : '') + '</p>' +
    (id ? '' : '<label class="search iv-search"><input type="search" id="ivCountFind" placeholder="Find an item" aria-label="Find an item" autocomplete="off"></label>') +
    '<div class="iv-sheet" id="countList">' + byKind(st, function (k, mine) {
      return '<div class="iv-sec"><h3 class="iv-kind">' + esc(k.l) + '</h3>' + mine.map(function (b) {
        var it = b.item, was = draft[it.id] || [], u = looseUnit(it);
        function box(i, label) { return '<label><input type="number" inputmode="decimal" min="0" step="any" data-b="' + i + '" value="' + esc(was[i] || '') + '" aria-label="' + esc(it.name + ', ' + label) + '"><small>' + esc(label) + '</small></label>'; }
        return '<div class="iv-line" data-s="' + num(it.id) + '" data-n="' + esc((it.name + ' ' + k.l).toLowerCase()) + '">' + pic(it, 'wgh-row-pic') + '<span class="iv-line-n"><b>' + esc(cap(it.name)) + '</b><small>' +
          (b.onHand != null && !b.stale ? 'should be about ' + esc(amt(it, Math.max(0, b.onHand))) : 'first count') + '</small></span><span class="iv-boxes">' +
          (packed(it) ? box(0, 'packs of ' + (it.unit === 'g' || it.unit === 'ml' ? S.qty(it.pack, it.unit) : num(it.pack))) : '') + box(1, u.l) + '</span></div>';
      }).join('') + '</div>';
    }) + '</div><div class="modal-actions"><button type="button" class="btn secondary" data-act="close-modal">Close</button><button type="button" class="btn primary" data-act="count-save">Save the count</button></div>', 'iv-wide');
  if (!id) $('ivCountFind').addEventListener('input', function () {
    var q = this.value.trim().toLowerCase();
    [].forEach.call($('countList').querySelectorAll('.iv-line'), function (l) { l.classList.toggle('hidden', !!q && l.getAttribute('data-n').indexOf(q) < 0); });
    [].forEach.call($('countList').querySelectorAll('.iv-sec'), function (s) { s.classList.toggle('hidden', !s.querySelector('.iv-line:not(.hidden)')); });
  });
}
function lineBoxes(line) { var out = ['', '']; [].forEach.call(line.querySelectorAll('input[data-b]'), function (x) { out[+x.getAttribute('data-b')] = x.validity && x.validity.badInput ? 'x' : x.value.trim(); }); return out; }
function saveCount() {
  var st = {}, got = [], bad = '', worst = null, n = 0;
  S.state().forEach(function (b) { st[b.item.id] = b; });
  [].forEach.call($('countList').querySelectorAll('.iv-line'), function (line) {
    var b = st[+line.getAttribute('data-s')], v = lineBoxes(line);
    if (!b || (v[0] === '' && v[1] === '')) return;
    var packs = Number(v[0] || 0), loose = Number(v[1] || 0);
    if (!(packs >= 0) || !(loose >= 0)) { bad = bad || b.item.name; return; }
    got.push({ b: b, q: r3(packs * num(b.item.pack) + loose * looseUnit(b.item).m) });
  });
  if (bad) { T.toast('Check the number typed for ' + bad); return; }
  if (!got.length) { T.toast('Nothing was typed in'); return; }
  got.forEach(function (g) {
    var it = g.b.item, m = { s: it.id, q: g.q, kind: 'count' };
    if (g.b.count && !g.b.stale) {   /* the first count is the starting point, there is nothing to compare it with */
      m.exp = r3(g.b.onHand);
      var worth = Math.abs(g.q - m.exp) * S.unitCost(it);
      if (!worst || worth > worst.worth) worst = { worth: worth, it: it, gap: g.q - m.exp };
    }
    S.save('stockmoves', S.stamped(m)); delete draft[it.id]; n++;
  });
  T.closeModal(); S.refresh();
  T.toast(n + (n === 1 ? ' item' : ' items') + ' counted.' + (worst && worst.worth >= 1 ? ' Biggest gap: ' + worst.it.name + ', ' + amt(worst.it, Math.abs(worst.gap)) + (worst.gap < 0 ? ' short.' : ' over.') : ''), 5000);
}
function askOut(kind, id) {
  var list = S.list(); if (!list.length) { T.toast('Add a stock item first'); return; }
  T.openModal('<h2 id="modalTitle">' + (kind === 'use' ? 'Used in the shop' : 'Record waste') + '</h2><p>' +
    (kind === 'use' ? 'Gloves, tissue, cleaning things, staff food, or what went into a sauce made here.' : 'Spilled, expired, or made wrong and thrown away.') + '</p>' +
    '<label for="wsItem">What</label><select id="wsItem">' + (id ? '' : '<option value="">Pick an item</option>') + byKind(list, function (k, mine) {
      return '<optgroup label="' + esc(k.l) + '">' + mine.map(function (it) { return '<option value="' + num(it.id) + '"' + (it.id === id ? ' selected' : '') + '>' + esc(cap(it.name)) + '</option>'; }).join('') + '</optgroup>';
    }) + '</select><div class="iv-two"><div><label for="wsQty">How much</label><input type="number" id="wsQty" inputmode="decimal" min="0" step="any" placeholder="0"></div><div><label for="wsUnit">Counted in</label><select id="wsUnit"></select></div></div>' +
    '<p class="hint" id="wsNote"></p><label for="wsWhy">' + (kind === 'use' ? 'What for' : 'Why') + ' <small>(optional)</small></label><input type="text" id="wsWhy" maxlength="60" placeholder="' + (kind === 'use' ? 'Kitchen, cleaning, staff meal' : 'Dropped a carton, past its date') + '">' +
    '<div class="modal-actions"><button type="button" class="btn secondary" data-act="close-modal">Cancel</button><button type="button" class="btn primary" data-act="waste-save" data-v="' + kind + '">' + (kind === 'use' ? 'Save' : 'Record waste') + '</button></div>');
  function draw() {
    var it = S.byId(num($('wsItem').value)), b = null;
    $('wsUnit').innerHTML = it ? unitsOf(it).slice().reverse().map(function (u) { return '<option value="' + u.m + '">' + esc(u.l) + '</option>'; }).join('') : '';
    if (it) S.state().forEach(function (x) { if (x.item.id === it.id) b = x; });
    $('wsNote').textContent = !it ? '' : (b.onHand != null ? amt(it, b.onHand) + ' on the shelf now. ' : '') + (b.week > 0 ? 'Sales take this off by themselves: write only what went out without a sale.' : '');
  }
  $('wsItem').addEventListener('change', draw); draw();
  if (id) $('wsQty').focus();
}
function saveOut(kind) {
  var it = S.byId(num($('wsItem').value)), q = r3((num0('wsQty') || 0) * num($('wsUnit').value));
  if (!it || !(q > 0)) { T.toast('Pick the item and type how much'); return; }
  var m = { s: it.id, q: -q, kind: kind }, why = S.txt($('wsWhy').value.trim(), 60);
  if (why) m.note = why;
  S.save('stockmoves', S.stamped(m)); T.closeModal(); S.refresh();
  T.toast(amt(it, q) + ' of ' + it.name.toLowerCase() + (kind === 'use' ? ' taken off the stock' : ' recorded as waste'));
}

/* ====== THE LIST OF ITEMS (owner) ====== */
var MEASURE = [['g', 'grams'], ['kg', 'kilograms'], ['ml', 'millilitres'], ['pcs', 'pieces'], ['bottle', 'bottles'], ['box', 'boxes'], ['pack', 'packs'], ['roll', 'rolls']];
function askEdit(id) {
  var it = S.byId(id) || { id: 0, name: '', unit: 'pcs', pack: '', cost: '', low: '' }, list = MEASURE.slice();
  if (it.unit && !list.some(function (u) { return u[0] === it.unit; })) list.push([it.unit, it.unit]);
  T.openModal('<h2 id="modalTitle">' + (it.id ? 'Edit ' + esc(it.name) : 'Add a stock item') + '</h2>' +
    '<label for="siName">Name</label><input type="text" id="siName" maxlength="40" value="' + esc(it.name) + '" placeholder="Paper cups">' +
    '<div class="iv-two"><div><label for="siKind">Kind</label><select id="siKind">' + KINDS.map(function (k) { return '<option value="' + esc(k.k) + '"' + (it.id && kindOf(it) === k ? ' selected' : '') + '>' + esc(k.l) + '</option>'; }).join('') + '</select></div>' +
    '<div><label for="siUnit">Counted in</label><select id="siUnit">' + list.map(function (u) { return '<option value="' + esc(u[0]) + '"' + (it.unit === u[0] ? ' selected' : '') + '>' + esc(u[1]) + '</option>'; }).join('') + '</select></div></div>' +
    '<div class="iv-two"><div><label for="siPack">One pack holds, <span class="iv-u"></span></label><input type="number" id="siPack" inputmode="decimal" min="0" step="any" value="' + esc(it.pack) + '" placeholder="1"></div>' +
    '<div><label for="siCost">A pack costs, PKR</label><input type="number" id="siCost" inputmode="decimal" min="0" step="any" value="' + esc(it.cost) + '" placeholder="0"></div></div>' +
    '<label for="siLow">Warn me when it falls to, <span class="iv-u"></span> <small>(optional)</small></label><input type="number" id="siLow" inputmode="decimal" min="0" step="any" value="' + (num(it.low) || '') + '" placeholder="0">' +
    (it.id || !mayCount() ? '' : '<label for="siOpen">On the shelf now, <span class="iv-u"></span> <small>(optional)</small></label><input type="number" id="siOpen" inputmode="decimal" min="0" step="any" placeholder="0">') +
    '<div class="iv-two"><div><label for="siPL">Pack label <small>(optional)</small></label><input type="text" id="siPL" maxlength="30" value="' + esc(it.pl || '') + '" placeholder="1 kg bag"></div>' +
    '<div><label for="siW">One piece weighs, grams <small>(optional)</small></label><input type="number" id="siW" min="0" step="any" inputmode="decimal" value="' + (num(it.w) || '') + '"></div></div>' +
    '<div class="modal-actions">' + (it.id ? '<button type="button" class="btn danger" data-act="stock-del" data-id="' + num(it.id) + '">Remove</button>' : '<button type="button" class="btn secondary" data-act="close-modal">Cancel</button>') +
    '<button type="button" class="btn primary" data-act="stock-save" data-id="' + num(it.id) + '">Save</button></div>');
  function word() { var o = $('siUnit').options[$('siUnit').selectedIndex].text; [].forEach.call($('modalCard').querySelectorAll('.iv-u'), function (s) { s.textContent = 'in ' + o; }); }
  $('siUnit').addEventListener('change', word); word();
}
function saveEdit(id) {
  var name = $('siName').value.trim(), pack = num0('siPack'), cost = num0('siCost'), w = num0('siW'), low = num0('siLow'), open = $('siOpen') ? num0('siOpen') : null, unit = $('siUnit').value;
  if (!name) { T.toast('Give the item a name'); return; }
  if (pack == null) pack = 1;
  if (!(pack > 0) || cost == null || !(cost >= 0)) { T.toast('Fill in the pack size and what a pack costs'); return; }
  if ((w != null && !(w > 0)) || (low != null && !(low >= 0)) || (open != null && !(open >= 0))) { T.toast('Check the numbers'); return; }
  if (S.list().some(function (x) { return x.id !== id && x.name.trim().toLowerCase() === name.toLowerCase(); })) { T.toast(name + ' is already on the list'); return; }
  var it = S.byId(id), fresh = !it, moved = !fresh && unit !== it.unit && (S.arrivals().some(function (e) { return num(e.s) === id; }) || S.moves().some(function (m) { return m.s === id; }));
  if (moved && !confirm(it.name + ' was counted in ' + units(it.unit, 2) + ' until now. Its old counts and deliveries stay as numbers and will be read in ' + units(unit, 2) + ', so count it again right away.\n\nChange it?')) return;
  if (fresh) it = { id: S.newId(), u: Date.now() };
  it.name = S.txt(name, 40); it.cat = $('siKind').value; it.unit = unit; it.pack = pack; it.cost = cost; it.low = low || 0; it.pl = S.txt($('siPL').value.trim(), 30);
  if (w) it.w = w; else delete it.w;
  S.save('stock', it);
  if (open != null) S.save('stockmoves', S.stamped({ s: it.id, q: r3(open), kind: 'count' }));
  T.closeModal(); S.refresh(); T.toast(it.name + ' saved');
}
function lastPrice(id) {
  var it = S.byId(id), e = it && lastBuy(it); if (!e) return;
  if (!(num(it.pack) > 0)) it.pack = 1;
  it.cost = Math.round(num(e.amount) / num(e.q) * num(it.pack) * 100) / 100;
  S.save('stock', it); T.closeModal(); S.refresh(); T.toast('List price of ' + it.name.toLowerCase() + ' is now ' + rateText(it, S.unitCost(it)));
}
function askLows() {
  T.openModal('<h2 id="modalTitle">Low-stock levels</h2><p>When an item falls to this much it is marked running low and goes on the list to buy. Leave it empty for no warning. An item with a recipe also warns by itself when less than two days are left.</p>' +
    '<div class="iv-sheet" id="lowList">' + byKind(S.list(), function (k, mine) {
      return '<div class="iv-sec"><h3 class="iv-kind">' + esc(k.l) + '</h3>' + mine.map(function (it) {
        var u = unitsOf(it)[0];
        return '<div class="iv-line" data-s="' + num(it.id) + '">' + pic(it, 'wgh-row-pic') + '<span class="iv-line-n"><b>' + esc(cap(it.name)) + '</b></span><span class="iv-boxes"><label><input type="number" inputmode="decimal" min="0" step="any" value="' + (num(it.low) ? r3(it.low / u.m) : '') +
          '" aria-label="Warn at, ' + esc(it.name) + '"><small>' + esc(u.l) + '</small></label></span></div>';
      }).join('') + '</div>';
    }) + '</div><div class="modal-actions"><button type="button" class="btn secondary" data-act="close-modal">Cancel</button><button type="button" class="btn primary" data-act="iv-lows-save">Save the levels</button></div>', 'iv-wide');
}
function saveLows() {
  var n = 0, bad = '';
  var set = [].map.call($('lowList').querySelectorAll('.iv-line'), function (l) {
    var it = S.byId(+l.getAttribute('data-s')), v = Number(l.querySelector('input').value || 0);
    if (it && !(v >= 0)) bad = bad || it.name;
    return { it: it, v: v };
  });
  if (bad) { T.toast('Check the number typed for ' + bad); return; }
  set.forEach(function (x) {
    if (!x.it) return;
    var m = unitsOf(x.it)[0].m;
    if (r3(num(x.it.low) / m) === x.v) return;
    x.it.low = r3(x.v * m); S.save('stock', x.it); n++;
  });
  T.closeModal(); S.refresh(); T.toast(n ? n + (n === 1 ? ' level' : ' levels') + ' saved' : 'Nothing was changed');
}

/* ====== THE REGISTER (owner) ======
   Opening, in, out and closing of every item for any days. This device holds recent weeks; anything earlier is read
   from the server (pos_stock_rows) and goes through the same sums. */
var RANGES = [['today', 'Today'], ['yest', 'Yesterday'], ['week', 'Last 7 days'], ['month', 'This month'], ['last', 'Last month']];
function setRange(p) {
  var t = S.today(), first = t.slice(0, 8) + '01';
  reg.pick = p;
  if (p === 'today') reg.from = reg.to = t;
  else if (p === 'yest') reg.from = reg.to = S.plusDays(t, -1);
  else if (p === 'week') { reg.from = S.plusDays(t, -6); reg.to = t; }
  else if (p === 'month') { reg.from = first; reg.to = t; }
  else if (p === 'last') { reg.to = S.plusDays(first, -1); reg.from = reg.to.slice(0, 8) + '01'; }
}
function regRows() {
  var min = S.minDay(), key = reg.from + '|' + reg.to, x = register(local(), reg.from, reg.to);
  if (reg.from >= min && !x.some(function (r) { return r.stale; })) return { rows: x };
  if (reg.key === key && reg.state === 'ok') return { rows: register(withOlder(reg.rows), reg.from, reg.to), note: reg.rows.truncated ? 'There are more records in these days than the server sends at once: the figures may be short.' : '' };
  if (reg.key !== key) {
    reg.key = key; reg.state = 'loading';
    T.api('pos_stock_rows', { token: T.token(), from: reg.from, to: reg.to }, function (err, res) {
      if (reg.key !== key) return;
      if (err || !res.ok) { reg.state = 'error'; reg.err = err ? err.message : res.error === 'auth' ? 'sign in again' : String(res.error); }
      else { reg.state = 'ok'; reg.rows = res; }
      renderReg();
    });
  }
  if (reg.state === 'error') return { rows: reg.from >= min ? x : [], note: 'Could not read these days from the server (' + reg.err + ').' + (reg.from >= min ? ' Showing what this device holds.' : '') , retry: true };
  return { rows: reg.from >= min ? x : [], note: 'Reading these days from the server…', busy: true };
}
function rangeText() { return reg.from === reg.to ? dayLong(reg.from) : dayLong(reg.from) + ' to ' + dayLong(reg.to); }
function renderReg() {
  var box = $('ivReg');
  if (owner() && T.otab() !== 'stock') return;
  if (!box.querySelector('.iv-regbody')) {
    box.innerHTML = '<div class="chips tight iv-ranges" role="group" aria-label="Which days"></div><div class="iv-dates"><label>From <input type="date" class="iv-from"></label><label>To <input type="date" class="iv-to"></label><label class="iv-all"><input type="checkbox"> Show items that did not move too</label></div><div class="iv-regbody"></div>';
    ['iv-from', 'iv-to'].forEach(function (c) {
      box.querySelector('.' + c).addEventListener('change', function () {
        var f = box.querySelector('.iv-from').value, t = box.querySelector('.iv-to').value;
        if (!f || !t) return;
        if (f > t) { if (c === 'iv-from') t = f; else f = t; }
        if (t > S.today()) t = S.today();
        if (f > t) f = t;
        if (S.plusDays(f, 100) < t) { T.toast('Pick 100 days or less'); if (c === 'iv-from') t = S.plusDays(f, 100); else f = S.plusDays(t, -100); }
        reg.pick = ''; reg.from = f; reg.to = t; renderReg();
      });
    });
    box.querySelector('.iv-all input').addEventListener('change', function () { reg.all = this.checked; renderReg(); });
  }
  if (!reg.from || (reg.pick && reg.day !== S.today())) { reg.day = S.today(); setRange(reg.pick || 'today'); }
  put(box.querySelector('.iv-ranges'), RANGES.map(function (r) { return '<button type="button" data-act="iv-range" data-v="' + r[0] + '"' + (reg.pick === r[0] ? ' class="on"' : '') + '>' + r[1] + '</button>'; }).join(''));
  var f = box.querySelector('.iv-from'), t = box.querySelector('.iv-to');
  if (document.activeElement !== f) f.value = reg.from;
  if (document.activeElement !== t) t.value = reg.to;
  f.max = t.max = S.today();

  var got = regRows(), rows = got.rows.filter(function (x) { return reg.all || x.moved; }), sum = { paid: 0, sale: 0, out: 0, gap: 0 }, h = '';
  rows.forEach(function (x) { var c = S.unitCost(x.item); sum.paid += x.paid; sum.sale += x.sale * c; sum.out += (x.use + x.waste) * c; sum.gap += num(x.gap) * c; });
  if (got.note) h += '<div class="iv-note"><p>' + esc(got.note) + '</p>' + (got.retry ? '<button type="button" class="btn sm secondary" data-act="iv-retry">Try again</button>' : '') + '</div>';
  if (rows.length) {
    h += '<div class="stats iv-sums"><div class="stat"><span class="stat-l">Paid for stock</span><b class="num">' + n0(sum.paid) + '</b></div><div class="stat"><span class="stat-l">Sold, at cost</span><b class="num">' + n0(sum.sale) + '</b></div>' +
      '<div class="stat"><span class="stat-l">Used and wasted</span><b class="num">' + n0(sum.out) + '</b></div><div class="stat' + (sum.gap < -0.5 ? ' warn' : '') + '"><span class="stat-l">' + (sum.gap > 0.5 ? 'Over at counts' : 'Missing at counts') + '</span><b class="num">' + n0(Math.abs(sum.gap)) + '</b></div></div>' +
      '<div class="iv-note"><p>' + esc(rangeText()) + '. Sold is worked out from the recipes as they are now.</p><span class="btn-row"><button type="button" class="btn sm secondary" data-act="iv-regcopy">Copy</button><button type="button" class="btn sm secondary" data-act="iv-regcsv">Download for Excel</button></span></div>' +
      '<div class="iv-table"><table><thead><tr><th scope="col">Item</th><th scope="col">Opening</th><th scope="col">Came in</th><th scope="col">Sold</th><th scope="col">Used</th><th scope="col">Wasted</th><th scope="col">Count gap</th><th scope="col">' + (reg.to === S.today() ? 'Left now' : 'Closing') + '</th></tr></thead><tbody>' +
      byKind(rows, function (k, mine) {
        return '<tr class="iv-tk"><th scope="colgroup" colspan="8">' + esc(k.l) + '</th></tr>' + mine.map(function (x) {
          var it = x.item, cell = function (v, sign, cls) { return '<td class="' + (v ? cls : 'nil') + '">' + (v ? sign + esc(amt(it, v)) : '—') + '</td>'; };
          return '<tr><th scope="row"><button type="button" data-act="iv-item" data-id="' + num(it.id) + '">' + esc(cap(it.name)) + '</button></th><td' + (x.open == null ? ' class="nil"' : '') + '>' + (x.open == null ? '—' : (x.openEst ? '≈ ' : '') + esc(amt(it, x.open))) + '</td>' +
            cell(x.inn, '+', 'in') + cell(x.sale, '−', '') + cell(x.use, '−', '') + cell(x.waste, '−', 'bad') +
            '<td class="' + (x.gap == null ? 'nil' : x.gap < -0.05 ? 'bad' : '') + '">' + (x.gap == null ? (x.first ? 'first count' : '—') : Math.abs(x.gap) < 0.05 ? 'matches' : (x.gap > 0 ? '+' : '−') + esc(amt(it, Math.abs(x.gap)))) + '</td>' +
            '<td class="end">' + (x.close == null ? '—' : (x.est ? '≈ ' : '') + esc(amt(it, x.close))) + '</td></tr>';
        }).join('');
      }) + '</tbody></table></div>' + '<p class="hint">— is not known: the item was not counted by then. ≈ is worked out from what came in and went out, not counted.</p>';
  } else if (!got.busy) h += S.none('Nothing moved on ' + (reg.from === reg.to ? 'this day' : 'these days') + '.');
  put(box.querySelector('.iv-regbody'), h);
}
function regCopy() {
  var rows = regRows().rows.filter(function (x) { return x.moved; });
  S.copyText('*' + S.shop + ' stock, ' + rangeText() + '*\n' + rows.map(function (x) {
    var it = x.item, b = [];
    if (x.inn) b.push('came in ' + amt(it, x.inn));
    if (x.sale) b.push('sold ' + amt(it, x.sale));
    if (x.use) b.push('used ' + amt(it, x.use));
    if (x.waste) b.push('wasted ' + amt(it, x.waste));
    if (x.gap != null && Math.abs(x.gap) >= 0.05) b.push('count ' + amt(it, Math.abs(x.gap)) + (x.gap < 0 ? ' short' : ' over'));
    if (x.close != null) b.push('*left ' + amt(it, x.close) + '*');
    return '• ' + cap(it.name) + ': ' + b.join(', ');
  }).join('\n'), 'Register copied. Paste it into WhatsApp.');
}
function regCsv() {
  /* plain numbers in the item's own unit, so Excel can add them up */
  var rows = [['Item', 'Kind', 'Unit', 'Opening', 'Came in', 'Paid (PKR)', 'Sold', 'Used', 'Wasted', 'Count gap', 'Closing', 'Cost per unit']];
  regRows().rows.forEach(function (x) {
    if (!reg.all && !x.moved) return;
    rows.push([cap(x.item.name), kindOf(x.item).l, x.item.unit, x.open, x.inn, x.paid, x.sale, x.use, x.waste, x.gap, x.close, S.unitCost(x.item)]);
  });
  S.download(S.filePrefix + '-stock-' + reg.from + (reg.to === reg.from ? '' : '-to-' + reg.to) + '.csv', '\ufeff' + rows.map(function (r) {
    return r.map(function (v) { return typeof v === 'number' ? r3(v) : v == null ? '' : '"' + (/^[=+\-@]/.test(v) ? "'" : '') + String(v).replace(/"/g, '""') + '"'; }).join(',');
  }).join('\r\n'), 'text/csv');
}

/* ====== THE TWO PAGES ====== */
function drawOwner() {
  var st = S.state(), low = 0, fresh = 0, value = 0, priced = 0, list = cameIn(S.today()), paid = 0;
  st.forEach(function (b) { if (b.low) low++; if (!b.count) fresh++; if (b.onHand != null) { priced++; value += Math.max(0, b.onHand) * S.unitCost(b.item); } });
  list.forEach(function (x) { paid += x.paid; });
  $('oTabLow').textContent = low; $('oTabLow').classList.toggle('hidden', !low);
  if (T.otab() !== 'stock') return;
  placeIn('o');
  S.setNum('stockValue', value); S.setNum('ivInToday', paid); S.setNum('ivBuyN', low); S.setNum('ivNewN', fresh);
  $('ivValNote').textContent = !st.length ? '' : priced === st.length ? 'PKR, all ' + st.length + ' items' : 'PKR, ' + priced + ' of ' + st.length + ' items known';
  $('ivInNote').textContent = list.length ? 'PKR, ' + list.length + (list.length === 1 ? ' entry' : ' entries') : 'PKR, nothing yet';
  $('ivBuyTile').classList.toggle('warn', low > 0);
  S.setSeg('ivSeg', view.o);
  [['shelf', 'ivShelf'], ['in', 'ivIn'], ['reg', 'ivReg'], ['checks', 'ivChecks'], ['recipes', 'ivRecipes']].forEach(function (v) { show(v[1], view.o === v[0]); });
  if (view.o === 'shelf') renderShelf($('ivShelf')); else if (view.o === 'in') renderIn(); else if (view.o === 'reg') renderReg();
}
function drawCounter() {
  placeIn('c');
  /* a person who may not add stock starts on the shelf; one who may not log expenses has no Expenses page */
  var add = T.can('counter.stock.weigh', 'counter.stock.expense'), low = S.state().filter(function (b) { return b.low; }).length;
  if (view.c === 'in' && !add) view.c = 'shelf';
  $('stkSeg').querySelector('[data-v="in"]').classList.toggle('hidden', !add);
  $('stkLow').textContent = low; $('stkLow').classList.toggle('hidden', !low);
  S.setSeg('stkSeg', view.c);
  show('stkIn', view.c === 'in'); show('stkShelf', view.c === 'shelf'); show('stkExp', view.c === 'exp');
  if (view.c === 'in') renderIn(); else if (view.c === 'shelf') renderShelf($('stkShelf'));
}
function redraw() { if (owner()) drawOwner(); else drawCounter(); }
function goView(v) { view[owner() ? 'o' : 'c'] = v; redraw(); }

function act(name, el) {
  var id = +el.getAttribute('data-id') || 0, v = el.getAttribute('data-v');
  switch (name) {
    case 'wgh-pick':
      come.sel = id; come.how = 'buy'; clearIn(false); usualTill(); renderInItems(); renderInForm(); paintScale();
      if (window.innerWidth <= 900) $(weighed(chosen()) ? 'wghScale' : 'wghForm').scrollIntoView({ behavior: 'smooth', block: 'start' });
      if (window.matchMedia && !window.matchMedia('(pointer:coarse)').matches) $(weighed(chosen()) ? 'wghAmt' : 'wghQty').focus({ preventScroll: true });
      break;
    case 'wgh-clear': come.sel = 0; clearIn(false); usualTill(); renderInItems(); renderInForm(); break;
    case 'iv-kind': come.kind = v; come.q = ''; $('wghFind').value = ''; renderIn(); break;
    case 'iv-in':
      T.closeModal(); goView('in');
      if (id && S.byId(id)) { come.sel = id; come.how = 'buy'; come.kind = kindOf(S.byId(id)).k; come.q = ''; $('wghFind').value = ''; clearIn(false); usualTill(); renderIn(); }
      $('stockInBox').scrollIntoView({ block: 'start' });
      if (id && window.matchMedia && !window.matchMedia('(pointer:coarse)').matches) $(weighed(chosen()) ? 'wghAmt' : 'wghQty').focus({ preventScroll: true });
      break;
    case 'iv-per': come.per = v; renderCameIn(); break;
    case 'iv-price': askPrice(id); break;
    case 'iv-price-save': savePrice(id); break;
    case 'iv-show': shelf.f = v; shelf.q = ''; goView('shelf'); break;
    case 'iv-filter': shelf.f = shelf.f === v ? 'all' : v; redraw(); break;
    case 'iv-item': askItem(id); break;
    case 'iv-buycopy': S.copyText(buyText(), 'List copied. Paste it into WhatsApp.'); break;
    case 'iv-del': askDel(id); break;
    case 'iv-del-go': delMove(id); break;
    case 'iv-lows': askLows(); break;
    case 'iv-lows-save': saveLows(); break;
    case 'iv-useprice': lastPrice(id); break;
    case 'iv-range': setRange(v); renderReg(); break;
    case 'iv-retry': reg.key = ''; renderReg(); break;
    case 'iv-regcopy': regCopy(); break;
    case 'iv-regcsv': regCsv(); break;
    case 'count-ask': askCount(id, v); break;
    case 'count-save': saveCount(); break;
    case 'use-ask': askOut('use', id); break;
    case 'waste-ask': askOut('waste', id); break;
    case 'waste-save': saveOut(v === 'use' ? 'use' : 'waste'); break;
    case 'stock-edit': askEdit(id); break;
    case 'stock-save': saveEdit(id); break;
  }
}

S.bindSeg('stkSeg', goView);
S.bindSeg('ivSeg', goView);
S.bindSeg('wghHow', function (v) { come.how = v; renderInForm(); });
$('wghForm').addEventListener('submit', function (ev) { ev.preventDefault(); addIn(); });
$('wghFind').addEventListener('input', function () { come.q = this.value; renderIn(); });
['wghQty', 'wghAmt'].forEach(function (id) { $(id).addEventListener('input', inNotes); });
$('wghUnit').addEventListener('change', inNotes);
document.addEventListener('error', function (ev) {   /* load errors do not bubble, so this listens on the way down */
  var el = ev.target, it = el && el.tagName === 'IMG' && el.hasAttribute('data-iv') && S.byId(num(el.getAttribute('data-iv')));
  if (!it) return;
  noPic[S.img(it)] = 1; el.outerHTML = pic(it, el.className);
}, true);
/* in a long sheet Enter goes to the next box, not to Save; and a count being typed is kept until it is saved */
$('modalCard').addEventListener('keydown', function (ev) {
  if (ev.key !== 'Enter' || ev.target.tagName !== 'INPUT' || !ev.target.closest('.iv-sheet')) return;
  ev.preventDefault(); ev.stopPropagation();
  var all = [].filter.call($('modalCard').querySelectorAll('.iv-sheet input'), function (x) { return x.offsetParent; }), next = all[all.indexOf(ev.target) + 1];
  if (next) { next.focus(); next.select(); } else ev.target.blur();
});
$('modalCard').addEventListener('input', function (ev) {
  var line = ev.target.closest('#countList .iv-line'); if (!line) return;
  var v = lineBoxes(line);
  if (v[0] === '' && v[1] === '') delete draft[line.getAttribute('data-s')]; else draft[line.getAttribute('data-s')] = v;
});

window.FATMAN_STOCK = { owner: drawOwner, counter: drawCounter, act: act, paintScale: paintScale };
})();
