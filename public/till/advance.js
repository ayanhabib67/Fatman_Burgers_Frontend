/* FATMAN POS — advances and Sheraz (25 Dec 2026).
   An advance is cash given to someone on the staff from the drawer; money for Sheraz is cash given to him. Both are
   cash-out records ('moves', amount below zero) with adv: the name, or sir: true, so the drawer, the day close and the
   day-end message take them off by themselves. The counter gives them on its Advance and Sheraz tabs; the owner sees
   both, month by month, under Advances. */
(function () {
'use strict';
var T = window.FATMAN_TILL;
if (!T || !T.stock) return;
var S = T.stock, $ = T.$, esc = T.esc, num = S.num, n0 = S.n0;
var QUICK = [1000, 2000, 3000, 4000, 5000];
var ui = { advAmt: '', sirAmt: '', month: '' };

function owner() { return T.role() === 'owner'; }
function cap(s) { s = String(s || '').trim().replace(/\s+/g, ' '); return s.charAt(0).toUpperCase() + s.slice(1); }
function key(s) { return String(s || '').trim().replace(/\s+/g, ' ').toLowerCase(); }
function live() { return S.cash().filter(function (m) { return !m.deleted && num(m.amount) < 0 && (m.adv || m.sir); }); }
function advances(month) { return live().filter(function (m) { return m.adv && (!month || String(m.iso).slice(0, 7) === month); }).sort(function (a, b) { return b.id - a.id; }); }
function sheraz(month) { return live().filter(function (m) { return m.sir && !m.adv && (!month || String(m.iso).slice(0, 7) === month); }).sort(function (a, b) { return b.id - a.id; }); }
function sum(list) { return list.reduce(function (t, m) { return t + Math.abs(num(m.amount)); }, 0); }
function byPerson(list) {
  var g = {}, out = [];
  list.forEach(function (m) { var k = key(m.adv); if (!g[k]) { g[k] = { name: cap(m.adv), list: [] }; out.push(g[k]); } g[k].list.push(m); });
  out.forEach(function (p) { p.total = sum(p.list); });
  return out.sort(function (a, b) { return b.total - a.total; });
}
function monthName(m) { var p = m.split('-'); return new Date(+p[0], +p[1] - 1, 15).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' }); }
function lastMonth() { var p = S.curMonth().split('-'), d = new Date(+p[0], +p[1] - 2, 15); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'); }
function dayName(iso) {
  if (iso === S.today()) return 'Today';
  if (iso === S.plusDays(S.today(), -1)) return 'Yesterday';
  return new Date(iso + 'T12:00:00').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
}
function names() {
  var seen = {}, out = [];
  advances('').concat().forEach(function (m) { var k = key(m.adv); if (!seen[k]) { seen[k] = 1; out.push(cap(m.adv)); } });
  S.names().forEach(function (n) { var k = key(n); if (!seen[k]) { seen[k] = 1; out.push(cap(n)); } });
  return out;
}
/* a counter may take back what was given today, by mistake; anything older is the owner's to remove */
function mayDel(m) { return owner() ? T.can('pos.advance.remove') : T.can(m.adv ? 'counter.advance.give' : 'counter.sheraz.give') && m.iso === S.today(); }
function row(m, withName) {
  return '<div class="row adv-row"><div class="row-main"><h3>' + esc(withName ? cap(m.adv) : dayName(m.iso)) + '</h3><p>' +
    esc((withName ? dayName(m.iso) + ', ' : '') + S.shortTime(m) + ' by ' + (m.by || 'Counter') + (m.note ? ' · ' + m.note : '')) + '</p></div>' +
    '<div class="row-side"><span class="row-amt">' + n0(Math.abs(num(m.amount))) + '</span>' +
    (mayDel(m) ? '<button type="button" class="btn sm danger" data-act="adv-del" data-id="' + num(m.id) + '">Remove</button>' : '') + '</div></div>';
}
function amounts(act, now) {
  return '<div class="adv-quick" role="group" aria-label="Amount">' + QUICK.map(function (v) {
    return '<button type="button" data-act="' + act + '" data-v="' + v + '"' + (String(v) === String(now) ? ' class="on"' : '') + '>' + n0(v) + '</button>';
  }).join('') + '</div>';
}

/* ====== COUNTER: ADVANCE ====== */
function drawAdvance() {
  var box = $('advC'), month = advances(S.curMonth()), today = advances(S.today().slice(0, 7)).filter(function (m) { return m.iso === S.today(); });
  if (!box.querySelector('#advForm')) {
    box.innerHTML = '<h1 class="wgh-h">Advance</h1><div class="adv-grid"><form class="adv-card" id="advForm" autocomplete="off" novalidate>' +
      '<h2 class="h">Give an advance</h2>' +
      '<label for="advWho">Who is taking it</label><input type="text" id="advWho" maxlength="40" list="advNames" placeholder="Type a name">' +
      '<datalist id="advNames"></datalist><p class="hint" id="advWhoNote"></p>' +
      '<label for="advAmt">How much</label><div id="advQuick"></div>' +
      '<div class="wgh-in"><input type="number" id="advAmt" inputmode="numeric" min="1" step="1" placeholder="Or type the amount"><span>PKR</span></div>' +
      '<label for="advNote">Note <small>(optional)</small></label><input type="text" id="advNote" maxlength="60" placeholder="For example, for the month">' +
      '<button type="submit" class="btn primary big" id="advGo">Give from the drawer</button>' +
      '<p class="hint">It comes off the cash in the drawer, and shows on the day close as Advance.</p></form>' +
      '<div><div class="h-row"><h2 class="h" id="advMonthH"></h2><span class="adv-total" id="advMonthT"></span></div><div id="advPeople" class="rows"></div>' +
      '<h2 class="h adv-h2">Given today</h2><div id="advToday" class="rows"></div></div></div>';
    $('advForm').addEventListener('submit', function (ev) { ev.preventDefault(); giveAdvance(); });
    $('advAmt').addEventListener('input', function () { ui.advAmt = this.value; paintAdv(); });
    $('advWho').addEventListener('input', paintAdv);
  }
  $('advNames').innerHTML = names().map(function (n) { return '<option value="' + esc(n) + '"></option>'; }).join('');
  $('advMonthH').textContent = monthName(S.curMonth());
  $('advMonthT').innerHTML = month.length ? '<b class="num">' + n0(sum(month)) + '</b> PKR in all' : '';
  $('advPeople').innerHTML = byPerson(month).map(function (p) {
    return '<div class="row"><div class="row-main"><h3>' + esc(p.name) + '</h3><p>' + p.list.length + (p.list.length === 1 ? ' advance' : ' advances') + ', last ' + esc(dayName(p.list[0].iso)) + '</p></div>' +
      '<div class="row-side"><span class="row-amt">' + n0(p.total) + '</span></div></div>';
  }).join('') || S.none('No advances this month.');
  $('advToday').innerHTML = today.map(function (m) { return row(m, true); }).join('') || S.none('None given today.');
  paintAdv();
}
function paintAdv() {
  var a = Math.round(num($('advAmt').value)), who = cap($('advWho').value), had = who ? sum(advances(S.curMonth()).filter(function (m) { return key(m.adv) === key(who); })) : 0;
  $('advQuick').innerHTML = amounts('adv-amt', $('advAmt').value);
  $('advGo').textContent = a > 0 ? 'Give ' + n0(a) + (who ? ' to ' + who : '') + ' from the drawer' : 'Give from the drawer';
  $('advWhoNote').textContent = had ? who + ' has had ' + n0(had) + ' this month already.' : '';
}
function giveAdvance() {
  var who = cap($('advWho').value), a = Math.round(num($('advAmt').value)), note = S.txt($('advNote').value.trim(), 60);
  if (!who) { T.toast('Type who is taking the advance'); $('advWho').focus(); return; }
  if (!(a > 0)) { T.toast('Pick or type the amount'); $('advAmt').focus(); return; }
  var known = names().filter(function (n) { return key(n) === key(who); })[0];
  if (known) who = known;
  var mv = { amount: -a, reason: S.txt('Advance: ' + who, 60), adv: S.txt(who, 40) };
  if (note) mv.note = note;
  save(mv, 'Advance ' + n0(a) + ' to ' + who, function () {
    $('advWho').value = ''; $('advAmt').value = ''; $('advNote').value = ''; ui.advAmt = '';
    T.toast(n0(a) + ' advance to ' + who + ' taken off the drawer');
  });
}

/* ====== COUNTER: SHERAZ ====== */
function drawSheraz() {
  var box = $('sirC'), month = sheraz(S.curMonth()), last = sheraz(lastMonth());
  if (!box.querySelector('#sirForm')) {
    box.innerHTML = '<h1 class="wgh-h">Sheraz</h1><div class="adv-grid"><form class="adv-card" id="sirForm" autocomplete="off" novalidate>' +
      '<h2 class="h">Give money to Sheraz</h2>' +
      '<label for="sirAmt">How much</label><div id="sirQuick"></div>' +
      '<div class="wgh-in"><input type="number" id="sirAmt" inputmode="numeric" min="1" step="1" placeholder="Or type the amount"><span>PKR</span></div>' +
      '<label for="sirNote">What for <small>(optional)</small></label><input type="text" id="sirNote" maxlength="60" placeholder="For example, market, bills">' +
      '<button type="submit" class="btn primary big" id="sirGo">Give from the drawer</button>' +
      '<p class="hint">It comes off the cash in the drawer, and shows on the day close as Sheraz.</p></form>' +
      '<div><div class="adv-sum"><span>Given to Sheraz, <b id="sirMonthN"></b></span><b class="num" id="sirMonthT">0</b><small id="sirLast"></small></div>' +
      '<h2 class="h adv-h2">This month</h2><div id="sirList" class="rows"></div></div></div>';
    $('sirForm').addEventListener('submit', function (ev) { ev.preventDefault(); giveSheraz(); });
    $('sirAmt').addEventListener('input', paintSir);
  }
  $('sirMonthN').textContent = monthName(S.curMonth());
  $('sirMonthT').textContent = n0(sum(month));
  $('sirLast').textContent = month.length + (month.length === 1 ? ' time' : ' times') + (last.length ? '. ' + monthName(lastMonth()) + ': ' + n0(sum(last)) + ' PKR.' : '.');
  $('sirList').innerHTML = month.map(function (m) { return row(m, false); }).join('') || S.none('Nothing given to Sheraz this month.');
  paintSir();
}
function paintSir() {
  var a = Math.round(num($('sirAmt').value));
  $('sirQuick').innerHTML = amounts('sir-amt', $('sirAmt').value);
  $('sirGo').textContent = a > 0 ? 'Give ' + n0(a) + ' to Sheraz from the drawer' : 'Give from the drawer';
}
function giveSheraz() {
  var a = Math.round(num($('sirAmt').value)), note = S.txt($('sirNote').value.trim(), 60);
  if (!(a > 0)) { T.toast('Pick or type the amount'); $('sirAmt').focus(); return; }
  var mv = { amount: -a, reason: 'Sheraz', sir: true };
  if (note) mv.note = note;
  save(mv, 'Given to Sheraz ' + n0(a), function () {
    $('sirAmt').value = ''; $('sirNote').value = '';
    T.toast(n0(a) + ' to Sheraz taken off the drawer');
  });
}

function save(mv, what, done) {
  S.stamped(mv);
  function put(k) { if (k) mv.ok = k; S.save('moves', mv); done(); S.refresh(); }
  /* the same check as any cash taken out, if the owner has asked for one */
  if (S.needsOk('cashout')) { S.approve('cashout', mv.id, -mv.amount, 'Cash taken out: ' + what, put); return; }
  put('');
}

/* ====== OWNER: ADVANCES ====== */
function drawOwner() {
  var box = $('oAdvance'), m = ui.month || S.curMonth(), adv = advances(m), sir = sheraz(m), people = byPerson(adv);
  var h = '<div class="chips tight adv-months" role="group" aria-label="Which month">' + [S.curMonth(), lastMonth()].map(function (x, i) {
    return '<button type="button" data-act="adv-month" data-v="' + x + '"' + (x === m ? ' class="on"' : '') + '>' + (i ? 'Last month' : 'This month') + '</button>';
  }).join('') + '<button type="button" class="btn sm secondary adv-copy" data-act="adv-copy">Copy</button></div>' +
    '<div class="stats adv-stats"><div class="stat"><span class="stat-l">Advances, ' + esc(monthName(m)) + '</span><b class="num">' + n0(sum(adv)) + '</b><span class="stat-note">' + people.length + (people.length === 1 ? ' person' : ' people') + ', ' + adv.length + ' times</span></div>' +
    '<div class="stat"><span class="stat-l">Given to Sheraz</span><b class="num">' + n0(sum(sir)) + '</b><span class="stat-note">' + sir.length + (sir.length === 1 ? ' time' : ' times') + '</span></div>' +
    '<div class="stat"><span class="stat-l">Both together</span><b class="num">' + n0(sum(adv) + sum(sir)) + '</b><span class="stat-note">PKR out of the drawer</span></div></div>' +
    '<div class="two adv-two"><div><h2 class="h">Advances by person</h2>' + (people.map(function (p) {
      return '<details class="adv-person"><summary><span class="adv-pn">' + esc(p.name) + '</span><small>' + p.list.length + (p.list.length === 1 ? ' advance' : ' advances') + '</small><b class="num">' + n0(p.total) + '</b></summary>' +
        '<div class="rows">' + p.list.map(function (x) { return row(x, false); }).join('') + '</div></details>';
    }).join('') || S.none('No advances in ' + monthName(m) + '.')) + '</div>' +
    '<div><h2 class="h">Sheraz</h2><div class="rows">' + (sir.map(function (x) { return row(x, false); }).join('') || S.none('Nothing given to Sheraz in ' + monthName(m) + '.')) + '</div></div></div>' +
    '<p class="hint">Given at the counter from the drawer. This device keeps the last 45 days.</p>';
  box.innerHTML = h;
}
function copyMonth() {
  var m = ui.month || S.curMonth(), adv = advances(m), sir = sheraz(m);
  S.copyText('*' + S.shop + ', ' + monthName(m) + '*\n*Advances: ' + n0(sum(adv)) + '*\n' + byPerson(adv).map(function (p) { return '• ' + p.name + ': ' + n0(p.total) + ' (' + p.list.length + 'x)'; }).join('\n') +
    '\n*Sheraz: ' + n0(sum(sir)) + '*\n' + sir.slice().reverse().map(function (x) { return '• ' + dayName(x.iso) + ': ' + n0(Math.abs(num(x.amount))) + (x.note ? ', ' + x.note : ''); }).join('\n'), 'Copied. Paste it into WhatsApp.');
}

function askDel(id) {
  var m = S.cash().filter(function (x) { return x.id === id; })[0]; if (!m) return;
  T.openModal('<h2 id="modalTitle">Remove this entry?</h2><p>' + esc(m.adv ? 'Advance to ' + cap(m.adv) : 'Given to Sheraz') + ', ' + n0(Math.abs(num(m.amount))) + ' PKR, ' + esc(S.dayText(m)) + ' by ' + esc(m.by || 'Counter') + '.</p>' +
    '<p>The drawer goes back up by this much. Do this only if the money was not given, or was given back.</p>' +
    '<div class="modal-actions"><button type="button" class="btn secondary" data-act="close-modal">Keep it</button><button type="button" class="btn dark" data-act="adv-del-go" data-id="' + id + '">Remove</button></div>');
}
function del(id) {
  var m = S.cash().filter(function (x) { return x.id === id; })[0]; if (!m) return;
  m.deleted = true; S.save('moves', m); T.closeModal(); S.refresh(); T.toast('Entry removed');
}

function show(t) {
  if (owner()) { if (t === 'advance') drawOwner(); return; }
  $('tabAdvance').classList.toggle('hidden', t !== 'advance');
  $('tabSheraz').classList.toggle('hidden', t !== 'sheraz');
  if (t === 'advance') drawAdvance(); else if (t === 'sheraz') drawSheraz();
}
function refresh() {
  if (owner()) { if (S.otab() === 'advance') drawOwner(); return; }
  if (S.tab() === 'advance') drawAdvance(); else if (S.tab() === 'sheraz') drawSheraz();
}
function act(name, el) {
  var id = +el.getAttribute('data-id') || 0, v = el.getAttribute('data-v');
  switch (name) {
    case 'adv-amt': $('advAmt').value = v; ui.advAmt = v; paintAdv(); break;
    case 'sir-amt': $('sirAmt').value = v; paintSir(); break;
    case 'adv-del': askDel(id); break;
    case 'adv-del-go': del(id); break;
    case 'adv-month': ui.month = v; drawOwner(); break;
    case 'adv-copy': copyMonth(); break;
  }
}

window.FATMAN_ADV = { show: show, refresh: refresh, act: act };
})();
