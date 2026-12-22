/* The page behind the receipt's QR code. /review/?o=<order id in base 36>: the server answers with that order's number
   and what was on it, so the customer can point at the item. Without an order the page works just the same. */
(function () {
'use strict';
var $ = function (id) { return document.getElementById(id); };
var ref = (/[?&]o=([0-9a-z]{7,10})(?:&|$)/.exec(location.search) || [])[1] || '';
var CX = 246, TRAY = 346;
/* bottom to top, as they are drawn; h: how much each lifts what is above it */
var PIECES = [['bunB', 26], ['patty', 20], ['cheese', 9], ['patty', 20], ['cheese', 9], ['tomato', 11], ['lettuce', 12], ['bunT', 58]];
/* which pieces are on the tray for each rating */
var STACK = [[], [0, 7], [0, 1, 7], [0, 1, 2, 7], [0, 1, 2, 5, 6, 7], [0, 1, 2, 3, 4, 5, 6, 7]];
var SAY = ['My tray is empty! The better it was, the bigger you build it.',
  'Just a bun? Ouch. What went wrong?',
  'A bit dry, huh. We can do better.',
  'Not bad, not great. What was missing?',
  'Now that’s a burger! So close to perfect.',
  'Double smash! You just made my night.'];
var GOOD = ['Taste', 'Service', 'Fast', 'Clean place', 'Good value'];
var FIX = ['Food was cold', 'Too slow', 'Wrong order', 'Staff', 'Not clean', 'Too pricey'];
var state = { n: 0, items: [], picked: {}, busy: false };

var layers = PIECES.map(function (p) {
  var g = document.createElementNS('http://www.w3.org/2000/svg', 'use');
  g.setAttribute('href', '#' + p[0]); g.setAttribute('class', 'layer');
  $('burger').appendChild(g);
  return g;
});
function build(n, was) {
  var y = TRAY, fresh = 0;
  layers.forEach(function (el, i) {
    var on = STACK[n].indexOf(i) >= 0, had = STACK[was].indexOf(i) >= 0;
    el.style.transitionDelay = on && !had ? (fresh++ * 70) + 'ms' : '0ms';
    el.style.transform = 'translate(' + CX + 'px,' + (on ? y : y - 190) + 'px)';
    el.classList.toggle('in', on);
    if (on) y -= PIECES[i][1];
  });
}
function say(t) {
  var b = $('bubble'); if (b.textContent === t) return;
  b.textContent = t; b.classList.remove('pop'); void b.offsetWidth; b.classList.add('pop');
}
function chips() {
  var good = state.n > 3, box = $('chips');
  $('tagTitle').textContent = good ? 'What hit the spot?' : 'What should we fix?';
  $('textLbl').textContent = good ? 'Tell us more' : 'Tell us what happened';
  $('phoneBox').hidden = good;
  box.textContent = '';
  (state.items.length ? state.items : ['Burger', 'Fries', 'Chicken strips', 'Drinks']).concat(good ? GOOD : FIX).forEach(function (t) {
    var b = document.createElement('button');
    b.type = 'button'; b.textContent = t; b.setAttribute('aria-pressed', state.picked[t] ? 'true' : 'false');
    b.addEventListener('click', function () {
      state.picked[t] = !state.picked[t]; b.setAttribute('aria-pressed', state.picked[t] ? 'true' : 'false');
    });
    box.appendChild(b);
  });
}
function rate(n) {
  var was = state.n; if (n === was) return;
  if (was && (was > 3) !== (n > 3)) state.picked = {};   /* "Fast" does not carry over to what should be fixed */
  state.n = n;
  document.body.setAttribute('data-n', n);
  [].forEach.call($('bites').querySelectorAll('label'), function (l, i) { l.classList.toggle('on', i < n); l.classList.toggle('now', i === n - 1); });
  build(n, was); say(SAY[n]);
}
function party() {
  var kinds = ['fry', 'fry', 'pickle', 'tom'], box = $('party');
  for (var i = 0; i < 34; i++) {
    var p = document.createElement('i'); p.className = kinds[i % 4];
    p.style.left = Math.random() * 100 + '%';
    p.style.animationDuration = 1.7 + Math.random() * 1.6 + 's'; p.style.animationDelay = Math.random() * 0.9 + 's';
    p.style.setProperty('--dx', Math.round(Math.random() * 120 - 60) + 'px'); p.style.setProperty('--r', Math.round(Math.random() * 900 - 450) + 'deg');
    box.appendChild(p);
  }
  setTimeout(function () { box.textContent = ''; }, 4600);
}
function finish(n, before) {
  rate(n);
  $('form').hidden = true; $('bites').hidden = true; $('done').hidden = false;
  document.body.classList.add('sent');
  $('title').textContent = before ? 'Already served' : 'Review served!';
  say(before ? 'You reviewed this order already. Shukriya!' : n > 3 ? 'Shukriya! This one goes on my wall.' : 'Shukriya for being honest. I’m on it.');
  $('doneText').textContent = before ? 'One review for each order. See you at the next burger!'
    : n > 3 ? 'Thank you for telling us. See you at the next burger!' : 'Your review is with the FatMan team, and we read every one.';
  window.scrollTo(0, 0);
  if (before) return;
  $('burger').classList.add('smash');
  if (n > 3) party();
}
function call(fn, p) {
  var ctl = window.AbortController ? new AbortController() : null, t = setTimeout(function () { if (ctl) ctl.abort(); }, 15000);
  return fetch('/api/v1/rpc/' + fn, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ p: p }), signal: ctl ? ctl.signal : undefined })
    .then(function (r) { return r.json(); }).then(function (j) { clearTimeout(t); return j; }, function (e) { clearTimeout(t); throw e; });
}
function fail(t) { $('err').textContent = t; $('err').hidden = !t; }

$('bites').addEventListener('change', function (ev) {
  var first = !state.n, was = state.n; rate(Number(ev.target.value));
  if (first || (was > 3) !== (state.n > 3)) chips();
  $('form').hidden = false;
  if (navigator.vibrate) navigator.vibrate(state.n === 5 ? [15, 40, 25] : 12);
  if (first) setTimeout(function () {
    var below = $('tagTitle').getBoundingClientRect().bottom + 70 - window.innerHeight;
    if (below > 0) window.scrollBy({ top: below, behavior: 'smooth' });
  }, 900);
});
$('form').addEventListener('submit', function (ev) {
  ev.preventDefault();
  if (state.busy || !state.n) return;
  state.busy = true; fail(''); $('send').disabled = true; $('send').textContent = 'Serving…';
  var n = state.n;
  call('review_send', {
    o: ref, stars: n, tags: Object.keys(state.picked).filter(function (t) { return state.picked[t]; }),
    text: $('text').value, name: $('name').value, phone: n > 3 ? '' : $('phone').value
  }).then(function (j) {
    if (j && j.ok) { finish(n, !!j.already); return; }
    fail(j && j.error === 'too_many' ? 'Too many reviews from this connection just now. Please try again in ten minutes.' : 'That did not go through. Please tap the button again.');
  }, function () { fail('That did not go through. Check your internet and tap the button again.'); }).then(function () {
    state.busy = false; $('send').disabled = false; $('send').textContent = 'Serve my review';
  });
});

build(0, 0);
if (ref) call('review_open', { o: ref }).then(function (j) {
  if (!j || !j.ok || !j.order) return;
  state.items = j.order.items || [];
  $('orderTag').textContent = 'Order #' + ('000' + j.order.no).slice(-Math.max(4, String(j.order.no).length)); $('orderTag').hidden = false;
  if (j.done) finish(j.done, true); else if (state.n) chips();
}, function () { /* no answer: the page works without the order */ });
})();
