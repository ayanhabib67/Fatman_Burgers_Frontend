/* FATMAN POS — customer reviews (22 Dec 2026).
   The receipt ends with a QR code that opens /review/, where the customer rates the visit. This is the owner's side:
   the average, how the ratings are spread, and every review with the order it was for. */
(function () {
'use strict';
var T = window.FATMAN_TILL;
if (!T) return;

var WORDS = ['', 'Bad', 'Meh', 'Okay', 'Good', 'Wow!'];   /* the same words the customer taps */
var SEEN_KEY = 'fatman_reviews_seen_v1';
var r = { data: null, at: 0, loading: false, err: '', show: 'all', seen: 0, fresh: 0 };
try { r.seen = Number(localStorage.getItem(SEEN_KEY)) || 0; } catch { /* no storage: every review counts as new */ }
var esc = T.esc;

function load() {
  var tok = T.token();
  if (!tok || r.loading) return;
  r.loading = true; r.at = Date.now();
  T.api('pos_reviews', { token: tok }, function (err, j) {
    r.loading = false;
    if (err || !j || !j.ok) r.err = 'Could not load the reviews' + (err ? ': ' + err.message : '') + '.';
    else { r.err = ''; r.data = j; }
    badge();
    if (T.otab() === 'reviews') { render(); markSeen(); }
  });
}
function badge() {
  var n = r.data ? r.data.reviews.filter(function (x) { return x.at > r.seen; }).length : 0, el = T.$('oTabReviews');
  if (T.otab() === 'reviews') n = 0;
  el.textContent = n; el.classList.toggle('hidden', !n);
}
/* looking at the page is having seen them; what was new keeps its mark until the page is opened again */
function markSeen() {
  if (!r.data || !r.data.reviews.length) return;
  r.seen = Math.max(r.seen, r.data.reviews[0].at);
  try { localStorage.setItem(SEEN_KEY, String(r.seen)); } catch { /* no storage */ }
  badge();
}
function when(ms) {
  var d = new Date(ms);
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) + ', ' + d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
}
function card(x) {
  var o = x.order, low = x.stars < 4;
  return '<div class="card pad rv' + (low ? ' low' : '') + '"><div class="rv-top"><span class="rv-n num">' + x.stars + '</span><div class="row-main"><h3>' + WORDS[x.stars] +
    (x.name ? ' <small>' + esc(x.name) + '</small>' : '') + (x.at > r.fresh ? ' <span class="badge Unpaid">New</span>' : '') + '</h3><p>' + esc(when(x.at)) +
    (o ? ' · Order #' + esc(('000' + o.no).slice(-Math.max(4, String(o.no).length))) + (o.svc ? ', ' + esc(o.svc) : '') + (o.table ? ', table ' + esc(o.table) : '') + (o.waiter ? ', served by ' + esc(o.waiter) : '') : '') + '</p></div></div>' +
    (x.text ? '<p class="rv-text">' + esc(x.text) + '</p>' : '') +
    (x.tags.length ? '<p class="rv-tags">' + x.tags.map(function (t) { return '<span>' + esc(t) + '</span>'; }).join('') + '</p>' : '') +
    (o && o.items.length ? '<p class="rv-ate">Had ' + esc(o.items.join(', ')) + '</p>' : '') +
    (x.phone ? '<p class="rv-ate">Wants a call back: <a href="tel:' + esc(x.phone) + '">' + esc(x.phone) + '</a></p>' : '') + '</div>';
}
function render() {
  var el = T.$('oReviews'), d = r.data;
  var head = '<div class="rv-head"><h2 class="h">Reviews</h2><a class="btn sm secondary" href="/review/" target="_blank" rel="noopener">See the customer\'s page</a></div>';
  if (!d) { el.innerHTML = head + '<p class="hint">' + (r.err ? esc(r.err) + ' It tries again in a minute.' : 'Loading the reviews…') + '</p>'; return; }
  if (!d.all.count) {
    el.innerHTML = head + '<div class="empty-state idle"><span class="empty-state-ico" aria-hidden="true"></span><p class="empty-state-t">No reviews yet</p><p class="empty-state-s">They show up here once customers scan the QR code on the receipt</p></div>';
    return;
  }
  var m = d.month, bars = '';
  for (var n = 5; n > 0; n--) {
    bars += '<div class="rv-bar"><span>' + n + ' ' + WORDS[n] + '</span><div class="track"><i style="width:' + Math.round(d.all.by[n - 1] / d.all.count * 100) + '%"></i></div><b class="num">' + d.all.by[n - 1] + '</b></div>';
  }
  var list = d.reviews.filter(function (x) { return r.show === 'all' || (r.show === 'low') === (x.stars < 4); });
  el.innerHTML = head + (r.err ? '<p class="hint">' + esc(r.err) + ' These are from before.</p>' : '') +
    '<div class="card pad rv-sum"><div class="rv-avg"><b class="num">' + d.all.avg.toFixed(1) + '</b><span>out of 5, from ' + d.all.count + (d.all.count === 1 ? ' review' : ' reviews') + '</span>' +
    (m.count ? '<span>Last 30 days: <b>' + m.avg.toFixed(1) + '</b> from ' + m.count + '</span>' : '') + '</div><div class="rv-bars">' + bars + '</div></div>' +
    '<div class="chips rv-show" role="group" aria-label="Which reviews">' + [['all', 'All'], ['low', 'To fix (1 to 3)'], ['good', 'Happy (4 and 5)']].map(function (c) {
      return '<button type="button" data-rv="' + c[0] + '" class="' + (r.show === c[0] ? 'on' : '') + '" aria-pressed="' + (r.show === c[0]) + '">' + c[1] + '</button>';
    }).join('') + '</div>' +
    (list.length ? '<div class="rv-list">' + list.map(card).join('') + '</div>' : '<p class="hint">None of these' + (d.reviews.length < d.all.count ? ' in the last ' + d.reviews.length : '') + '.</p>') +
    (d.reviews.length < d.all.count ? '<p class="hint">Showing the last ' + d.reviews.length + ' of ' + d.all.count + '.</p>' : '');
}
document.addEventListener('click', function (ev) {
  var b = ev.target.closest ? ev.target.closest('[data-rv]') : null;
  if (b) { r.show = b.getAttribute('data-rv'); render(); }
});
/* the owner's screen asks again every five minutes, every minute while the page is open */
function tick() {
  if (T.role() !== 'owner' || document.hidden || !T.can('pos.reviews')) return;
  if (Date.now() - r.at > (T.otab() === 'reviews' ? 60000 : 300000)) load();
}
window.FATMAN_REVIEWS = { tab: function () { r.fresh = r.seen; render(); markSeen(); load(); } };
setInterval(tick, 5000);
})();
