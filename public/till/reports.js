/* FATMAN POS — the sales report (31 Dec 2026).
   POS Admin, Reports: pick the days, press the button, and the server makes the file: sales, tax, discounts, every item
   sold and every expense, as PDF or Excel. The page asks for its own permission (pos.reports). */
(function () {
'use strict';
var T = window.FATMAN_TILL, CFG = window.WHIPPED_CONFIG || {};
if (!T) return;

var URL_ = String(CFG.API_RPC_BASE || '/api/v1/rpc').replace(/\/rpc\/?$/, '') + '/report/sales';
var MAX_DAYS = 100, WAIT_MS = 90000;
var r = { pick: 'month', from: '', to: '', busy: '', note: '', bad: false };
var esc = T.esc;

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
  var d = days(r.pick), no = wrong(d);
  if (no) { say(no, true); return; }
  if (!T.token()) { say(errorText({ error: 'auth' }), true); return; }
  r.busy = format; say('', false);
  var ctl = window.AbortController ? new AbortController() : null;
  var t = setTimeout(function () { if (ctl) ctl.abort(); }, WAIT_MS);
  fetch(URL_, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: ctl ? ctl.signal : undefined,
    body: JSON.stringify({ p: { token: T.token(), from: d[0], to: d[1], format: format } })
  }).then(function (res) {
    if (/json/.test(res.headers.get('Content-Type') || '') || !res.ok) {
      return res.json().catch(function () { return null; }).then(function (j) { throw { told: errorText(j) }; });
    }
    return res.blob();
  }).then(function (blob) {
    var name = 'Fatman_Report_' + d[0] + '_to_' + d[1] + '.' + format;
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
  var d = days(r.pick);
  if (T.$('rpFrom').value !== d[0]) T.$('rpFrom').value = d[0];
  if (T.$('rpTo').value !== d[1]) T.$('rpTo').value = d[1];
  T.$('rpFrom').max = T.$('rpTo').max = today();
  T.$('rpOpen').classList.toggle('hidden', d[1] !== today());
  [['pdf', 'Download PDF report'], ['xlsx', 'Download Excel']].forEach(function (x) {
    var b = el.querySelector('[data-rp-get="' + x[0] + '"]');
    b.disabled = !!r.busy; b.textContent = r.busy === x[0] ? 'Making the report…' : x[1];
  });
  var n = T.$('rpNote'); n.textContent = r.note; n.classList.toggle('bad', r.bad);
}
function render() {
  T.$('oReports').innerHTML = '<h2 class="h">Sales report</h2>' +
    '<div class="card pad rp">' +
    '<div class="chips" role="group" aria-label="Which days">' + [['month', 'This month'], ['last', 'Last month'], ['today', 'Today'], ['own', 'Other dates']].map(function (c) {
      return '<button type="button" data-rp-pick="' + c[0] + '">' + esc(c[1]) + '</button>';
    }).join('') + '</div>' +
    '<div class="rp-days"><div class="field"><label class="field-l" for="rpFrom">From</label><input type="date" id="rpFrom"></div>' +
    '<div class="field"><label class="field-l" for="rpTo">To</label><input type="date" id="rpTo"></div></div>' +
    '<p class="hint" id="rpOpen">Today is still open: its sales go in as they are now. A day closes at 4 AM.</p>' +
    '<div class="rp-go"><button type="button" class="btn primary big" data-rp-get="pdf"></button><button type="button" class="btn secondary" data-rp-get="xlsx"></button></div>' +
    '<p class="rp-note" id="rpNote" role="status"></p></div>' +
    '<h2 class="h">What is in it</h2><div class="card pad"><ul class="rp-in"><li>Sales, tax, discounts and expenses for each day</li><li>Card, cash, bank transfer, staff credit and unpaid, with the tax on each</li>' +
    '<li>How many of every item were sold</li><li>Discounts: the total, and who got how much</li><li>Every expense, with staff names as typed</li><li>A summary of all totals on the last page</li></ul></div>';
  paint();
}
document.addEventListener('click', function (ev) {
  var b = ev.target.closest ? ev.target.closest('[data-rp-pick],[data-rp-get]') : null;
  if (!b) return;
  if (b.hasAttribute('data-rp-get')) { get(b.getAttribute('data-rp-get')); return; }
  var pick = b.getAttribute('data-rp-pick');
  if (pick === 'own') { var d = days(r.pick); r.from = d[0]; r.to = d[1]; }
  r.pick = pick; say('', false);
  if (pick === 'own') T.$('rpFrom').focus();
});
document.addEventListener('change', function (ev) {
  if (ev.target.id !== 'rpFrom' && ev.target.id !== 'rpTo') return;
  r.from = T.$('rpFrom').value; r.to = T.$('rpTo').value; r.pick = 'own'; say('', false);
});
window.FATMAN_REPORTS = { tab: function () { if (T.$('oReports').firstChild) paint(); else render(); } };
})();
