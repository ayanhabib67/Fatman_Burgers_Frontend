/* FATMAN RIDER (26 Dec 2026). A rider's phone: their orders, the trip, the cash.
   What is on the screen comes from the server (/api/v1/rider/me) every few seconds. The phone keeps only the sign-in, and
   a tap that could not be sent yet; no customer is ever stored on it.
   The order being worked on has a map in the page itself: the branch, the customer, the rider and the road between them
   (Mapbox directions when there is a token, else a straight line). Before Start delivery the phone's place is only shown on
   this phone and the road starts at the branch; nothing is sent.
   While a trip is on the road the page sends the phone's location every 5 to 10 seconds. A web page can only do that while
   it is open with the screen on, so the page keeps the screen awake and says so. */
(function () {
'use strict';
var API = '/api/v1', KEY = 'fatman_rider', WAITING = 'fatman_rider_waiting';
var app = document.getElementById('app'), dlg = document.getElementById('ask'), toastEl = document.getElementById('toast');
var token = read(KEY), me = null, tab = 'orders', online = true, busy = false, map = null, known = null, install = null, mapsKey = null, mapbox = '';
var pend = null; try { pend = JSON.parse(read(WAITING) || 'null'); } catch (e) {}
var gps = { id: 0, state: '', pos: null, sentAt: 0, sentOk: 0, seq: 0, trip: '', busy: false, told: 0 }, lock = null;
var rt = { key: '', pts: null, from: null, at: 0, busy: false, info: '' }, keyDone = false;   /* the road on the map */

function read(k) { try { return localStorage.getItem(k) || ''; } catch (e) { return ''; } }
function keep(k, v) { try { if (v) localStorage.setItem(k, v); else localStorage.removeItem(k); } catch (e) {} }
function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
function rs(n) { return 'Rs ' + Number(n || 0).toLocaleString('en-US'); }
function no(j) { return '#' + ('0000' + j.no).slice(-4); }
function toast(t) { toastEl.textContent = t; toastEl.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(function () { toastEl.classList.remove('on'); }, 4200); }
function ago(ms) { var s = Math.max(0, Math.round(ms / 1000)); return s < 60 ? s + ' seconds' : Math.floor(s / 60) + ' min'; }

/* ---- the server: cb(answer), or cb(null) when it could not be reached ---- */
function call(path, body, cb) {
  var ctl = new AbortController(), t = setTimeout(function () { ctl.abort(); }, 15000), as = token;
  fetch(API + path, { method: body ? 'POST' : 'GET', headers: Object.assign({ 'Content-Type': 'application/json' }, token ? { Authorization: 'Bearer ' + token } : {}), body: body ? JSON.stringify(body) : undefined, signal: ctl.signal, cache: 'no-store' })
    .then(function (r) { return r.status >= 500 && r.status !== 503 ? null : r.json(); }).catch(function () { return null; })
    .then(function (r) {
      clearTimeout(t);
      if (as !== token) return;   /* signed out meanwhile */
      if (r && r.error === 'auth' && token) { signedOut('Your sign-in has ended. Sign in again.'); return; }
      cb(r);
    });
}
var SAY = { off: 'Deliveries are switched off right now', trip_over: 'This order is no longer yours. Ask the restaurant if you have the food.', not_now: 'That is not possible now. The order was changed.', not_ready: 'The kitchen is still making it', other_trip: 'Finish the delivery you are on first', has_jobs: 'You still have orders. Finish or decline them first.',
  cash_first: 'Take the cash first', amount: 'The amount has changed. Look at it again.', bad_login: 'The number or the PIN is wrong', switched_off: 'This sign-in is switched off. Ask the restaurant.', too_many: 'Too many tries. Wait a few minutes.' };
function say(r) { return r.error === 'locked' ? 'Too many wrong PINs. Try again in ' + Math.ceil(r.wait / 60) + ' min.' : SAY[r.error] || 'That did not work'; }

function load() {
  if (!token || busy) return;
  busy = true;
  call('/rider/me', null, function (r) {
    busy = false; online = !!r;
    if (r && r.ok) take(r); else { if (r) toast(say(r)); draw(); }
    if (r && pend) flush();
  });
}
function take(r) {
  me = r;
  /* a new order rings and shakes until the rider has seen the page */
  var now = {}; me.jobs.forEach(function (j) { if (j.status === 'assigned') now[j.id + j.trip] = j; });
  if (known) Object.keys(now).forEach(function (k) { if (!known[k]) { ring(); toast('New order ' + no(now[k])); } });
  known = now;
  follow(); draw();
}

/* ---- a tap: sent at once. Without a connection it is kept and labelled, and sent when the connection is back ---- */
var NAMES = { accept: 'Accepted', decline: 'Declined', pickup: 'Picked up', start: 'Started', arrive: 'Arrived', cash: 'Cash received', cash_undo: 'Cash not received', deliver: 'Delivered', issue: 'Problem reported' };
function act(j, action, more, btn) {
  if (pend) { toast('Wait until the last tap is sent'); return; }
  if (btn) btn.disabled = true;
  pend = Object.assign({ id: j.id, trip: j.trip, action: action }, more || {});
  keep(WAITING, JSON.stringify(pend)); flush();
}
var sending = false;
function flush() {
  if (!pend || sending) return;
  sending = true;
  call('/rider/act', pend, function (r) {
    sending = false; online = !!r;
    if (!r) { draw(); return; }   /* still waiting; tried again with the next look at the server */
    var p = pend; pend = null; keep(WAITING, '');
    if (r.ok) { take(r); if (p.action === 'deliver') { stopGps(); toast('Delivered. Well done!'); } else if (p.action === 'issue') toast('The restaurant has been told'); }
    else { toast(say(r)); load(); }
    draw();
  });
}

/* ====== THE LOCATION ====== */
function trip() { return me && me.jobs.filter(function (j) { return j.status === 'on_way' || j.status === 'arrived'; })[0] || null; }
/* the order the map is for: the one on the road, else the first one the rider has taken */
function focus() { return trip() || (me && me.jobs.filter(function (j) { return j.status !== 'assigned'; })[0]) || null; }
function follow() {
  var j = trip();
  if (!focus()) { stopGps(); return; }
  if (j) {
    if (gps.trip !== j.id + ':' + j.trip) { gps.trip = j.id + ':' + j.trip; gps.seq = j.seq; gps.sentOk = 0; }
    gps.seq = Math.max(gps.seq, j.seq);
    awake();
  }
  startGps();   /* sendFix sends nothing until the trip has started */
}
function startGps() {
  if (gps.id || gps.state === 'denied') return;
  if (!navigator.geolocation) { gps.state = 'unavailable'; return; }
  gps.state = 'waiting';
  gps.id = navigator.geolocation.watchPosition(function (p) { gps.pos = p; gps.here = { lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy }; gps.state = 'ok'; sendFix(); paintGps(); }, function (e) {
    gps.state = e.code === 1 ? 'denied' : 'unavailable';
    if (e.code === 1) { navigator.geolocation.clearWatch(gps.id); gps.id = 0; }
    tellGps(true); draw();
  }, { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 });
}
function stopGps() {
  if (gps.id) navigator.geolocation.clearWatch(gps.id);
  gps = { id: 0, state: '', pos: null, sentAt: 0, sentOk: 0, seq: 0, trip: '', busy: false, told: 0 };
  if (lock) { lock.release().catch(function () {}); lock = null; }
}
function sendFix() {
  var j = trip(), p = gps.pos; if (!j || !p || gps.busy || Date.now() - gps.sentAt < 5000) return;
  var age = Date.now() - p.timestamp; if (age > 25000) return;   /* old news is not sent as new */
  gps.busy = true; gps.sentAt = Date.now(); gps.pos = null; gps.seq++;
  call('/rider/fix', { id: j.id, trip: j.trip, seq: gps.seq, lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy, age: Math.max(0, age) }, function (r) {
    gps.busy = false; online = !!r;
    if (r && r.ok) { gps.sentOk = Date.now(); gps.last = { lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy }; }
    else if (r && r.error === 'trip_over') { stopGps(); load(); }
    paintGps();
  });
}
/* a phone that stands still reports nothing by itself: ask it, so a rider waiting at a door does not look lost */
function nudge() {
  if (!gps.id || Date.now() - (gps.asked || 0) < 6000) return;
  gps.asked = Date.now();
  navigator.geolocation.getCurrentPosition(function (p) { if (trip()) { gps.pos = p; gps.here = { lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy }; gps.state = 'ok'; sendFix(); } }, function () {}, { enableHighAccuracy: true, maximumAge: 0, timeout: 8000 });
}
/* there is no new location: say why, so the restaurant sees "phone connected, no location" and not just silence */
function tellGps(at_once) {
  var j = trip(); if (!j || (!at_once && Date.now() - gps.told < 10000)) return;
  gps.told = Date.now();
  call('/rider/gps', { id: j.id, trip: j.trip, state: gps.state === 'denied' ? 'denied' : gps.state === 'unavailable' ? 'unavailable' : 'waiting' }, function (r) { online = !!r; });
}
function awake() {
  if (lock || !navigator.wakeLock || document.hidden) return;
  navigator.wakeLock.request('screen').then(function (l) { lock = l; l.addEventListener('release', function () { lock = null; }); }).catch(function () {});
}
function paintGps() {
  if (map && gps.here) map.pin('me', { lat: gps.here.lat, lng: gps.here.lng, kind: 'bike', color: '#141414', text: 'You', glide: true, acc: gps.here.acc });
  routeFor(focus()); paintRoute();
  var el = document.getElementById('gps'), j = trip(); if (!el || !j) return;
  var a = gps.sentOk ? Date.now() - gps.sentOk : 0;
  el.className = 'gps' + (gps.state === 'denied' || !online ? ' off' : !gps.sentOk || a > 20000 ? ' old' : '');
  el.textContent = gps.state === 'denied' ? 'Location is switched off' : !online ? 'No connection: your location is not going out' : gps.state === 'unavailable' ? 'The phone cannot find its location' : !gps.sentOk ? 'Finding your location…' : a > 20000 ? 'Last location sent ' + ago(a) + ' ago' : 'Your location is being shared';
}

/* ====== THE ROAD ====== */
/* from the branch until Start delivery, from the rider's own place after it; asked again after 200 m or 2 minutes */
function routeFor(j) {
  if (!j || !j.pin || !me || rt.busy || !keyDone) return;
  var road = j.status === 'on_way' || j.status === 'arrived', from = road ? gps.here : (me.branch || gps.here);
  if (!from) return;
  var k = j.id + ':' + (road ? 'r' : 'b');
  if (rt.key === k && rt.pts && !(rt.retry && Date.now() - rt.at > 15000) && (!road || (window.FATMAN_MAP.metres(rt.from, from) < 200 && Date.now() - rt.at < 120000))) return;
  rt.busy = true; rt.key = k; rt.from = { lat: from.lat, lng: from.lng }; rt.at = Date.now(); rt.retry = false;
  var to = j.pin, straight = [[from.lat, from.lng], [to.lat, to.lng]];
  function done(pts, info) {
    rt.busy = false; rt.pts = pts; rt.info = info;
    if (map && map.for === j.id) { map.route(pts); if (!map.routed) { map.routed = true; map.fit(); } }
    paintRoute();
  }
  function line() { rt.retry = !!mapbox; done(straight, (window.FATMAN_MAP.metres(from, to) / 1000).toFixed(1) + ' km in a straight line'); }
  if (!mapbox) { line(); return; }
  fetch('https://api.mapbox.com/directions/v5/mapbox/driving/' + from.lng + ',' + from.lat + ';' + to.lng + ',' + to.lat + '?geometries=geojson&overview=full&access_token=' + encodeURIComponent(mapbox), { cache: 'no-store' })
    .then(function (r) { return r.json(); })
    .then(function (d) {
      var r0 = d && d.routes && d.routes[0]; if (!r0) { line(); return; }
      done(r0.geometry.coordinates.map(function (c) { return [c[1], c[0]]; }), (r0.distance / 1000).toFixed(1) + ' km · about ' + Math.max(1, Math.round(r0.duration / 60)) + ' min by road' + (road ? '' : ', from the branch'));
    })
    .catch(line);
}
function paintRoute() {
  var el = document.getElementById('route'), f = focus();
  if (el) el.textContent = f && rt.info && rt.key.indexOf(f.id + ':') === 0 ? rt.info : f && f.pin ? 'Finding the road…' : '';
}

/* ====== THE PAGE ====== */
function draw() {
  if (!token) { drawLogin(); return; }
  var html, j = trip();
  if (!me) html = bar() + (online ? '<p class="wait">Loading…</p>' : '<div class="note bad"><b>No connection</b>Your orders show here as soon as the phone is online again.</div>' + waiting());
  else html = bar() + banners() + (tab === 'orders' ? orders(j) : tab === 'history' ? history_() : mine()) +
    '<nav class="tabs">' + [['orders', 'My orders'], ['history', 'History'], ['me', 'Me']].map(function (t) { return '<button type="button" data-tab="' + t[0] + '"' + (tab === t[0] ? ' class="on" aria-current="page"' : '') + '>' + t[1] + '</button>'; }).join('') + '</nav>';
  if (app._h === html) { paintGps(); return; }
  /* the map stays as it is while the words around it change */
  var old = document.getElementById('map'), oldFor = old && old.getAttribute('data-for');
  app._h = html; app.innerHTML = html;
  var el = document.getElementById('map');
  if (el && old && oldFor === el.getAttribute('data-for')) el.replaceWith(old); else if (el) drawMap(el); else map = null;
  paintGps();
}
function bar() { return '<div class="bar"><span class="wordmark">FATMAN</span>' + (me ? '<button type="button" class="duty' + (me.rider.duty ? ' on' : '') + '" data-do="duty" aria-pressed="' + me.rider.duty + '">' + (me.rider.duty ? 'Available' : 'Off duty') + '</button>' : '') + '</div>'; }
function waiting() { return pend ? '<p class="pend">Waiting to be sent: ' + esc(NAMES[pend.action] || pend.action) + '. It goes out when the phone is online.</p>' : ''; }
function banners() {
  var h = online ? '' : '<div class="note bad"><b>No connection</b>What you see is from before. Taps are kept and sent when the phone is online.</div>';
  if (trip() && gps.state === 'denied') h += '<div class="note bad"><b>The restaurant and the customer cannot see where you are</b><ol><li>Open the phone’s settings for this site or app and allow Location.</li><li>Check that Location is on for the whole phone.</li><li>Come back and tap Try again.</li></ol><button type="button" data-do="gps">Try again</button></div>';
  return h;
}
function address(j) { var a = j.address || {}; return esc([a.house, a.street].filter(Boolean).join(', ')) + '<br>' + esc(a.phaseLabel || '') + (a.landmark ? '<small>Near ' + esc(a.landmark) + '</small>' : ''); }
var ST = { assigned: 'New: accept?', accepted: 'Accepted', picked_up: 'You have the food', on_way: 'On the way', arrived: 'At the door' };
function parcel(j) { return '<ul class="parcel">' + j.parcel.map(function (p) { return '<li><b>' + p.q + '×</b> ' + esc(p.n) + (p.more.length ? '<small>' + esc(p.more.join(', ')) + '</small>' : '') + '</li>'; }).join('') + '</ul>'; }
function b(j, act_, text, cls, off) { return '<button type="button" class="btn ' + (cls || '') + '" data-act="' + act_ + '" data-id="' + j.id + '"' + (off || pend ? ' disabled' : '') + '>' + text + '</button>'; }
function steps(j) {
  if (pend && pend.id === j.id) return waiting();
  switch (j.status) {
    case 'assigned': return b(j, 'accept', 'Accept', 'big') + b(j, 'decline', 'Decline', 'sub');
    case 'accepted': return (j.ready ? b(j, 'pickup', 'I have the food', 'big') : '<p class="pend">The kitchen is still making it</p>') + b(j, 'decline', 'I cannot take it', 'sub');
    case 'picked_up': return b(j, 'start', 'Start delivery', 'big', !!trip()) + (trip() ? '<p class="pend">Finish the delivery you are on first</p>' : '');
    case 'on_way': return b(j, 'arrive', 'I have arrived', 'big');
    default: return (j.prepaid || j.collected ? b(j, 'deliver', 'Delivered', 'big') : b(j, 'cash', 'Cash received: ' + rs(j.cash), 'big cashb')) + (j.collected ? b(j, 'cash_undo', 'I did not get the cash', 'sub') : '');
  }
}
function card(j, now, withMap) {
  return '<article class="card' + (now ? ' now' : '') + '"><header><span class="no">' + no(j) + '</span><span class="st' + (now ? ' go' : '') + '">' + ST[j.status] + '</span></header>' +
    '<p class="who">' + esc(j.name) + '</p><p class="where">' + address(j) + '</p>' + (j.note ? '<p class="say">' + esc(j.note) + '</p>' : '') + (j.issue ? '<p class="pend">Problem reported. The restaurant is looking at it.</p>' : '') +
    (now || withMap ? '<div class="map" id="map" data-for="' + j.id + '"></div><p class="route" id="route"></p>' + (now ? '<p class="gps" id="gps"></p>' : '') : '') +
    '<p class="cash"><span>' + (j.prepaid ? 'Paid already' : j.collected ? 'Cash taken' : 'Cash to take') + '</span><b>' + (j.prepaid ? 'Take nothing' : rs(j.cash)) + '</b></p>' +
    (j.status === 'assigned' ? parcel(j) : '<div class="links one"><a href="tel:' + esc(j.phone) + '">Call ' + esc(j.name.split(' ')[0]) + '</a></div>' + (now || withMap ? '<a class="navlink" href="https://www.google.com/maps/dir/?api=1&travelmode=driving&destination=' + j.pin.lat + ',' + j.pin.lng + '" target="_blank" rel="noopener">Want spoken turn-by-turn directions? Open Google Maps</a>' : '')) +
    steps(j) + (j.status === 'assigned' ? '' : (now ? '<div class="note warn">Keep this page open with the screen on. When the phone is locked or another app is open, Google Maps too, it stops sending your location until you come back here.</div>' : '') + '<details><summary>What is in the bag</summary>' + parcel(j) + '</details>') +
    (j.status === 'assigned' ? '' : b(j, 'issue', 'Report a problem', 'sub')) + '</article>';
}
function orders(j) {
  var rest = me.jobs.filter(function (x) { return x !== j; }), f = focus();
  if (!me.jobs.length) return waiting() + '<div class="empty"><img src="/img/empty.png" alt=""><b>' + (me.rider.duty ? 'No orders yet' : 'You are off duty') + '</b>' + (me.rider.duty ? 'Keep this page open. It rings when an order comes.' : 'Tap Off duty at the top when you are ready to ride.') + '</div>';
  return (j ? card(j, true) : '') + (rest.length && j ? '<h2>After this one</h2>' : '') + rest.map(function (x) { return card(x, false, x === f); }).join('');
}
function history_() {
  return '<h1>History</h1>' + (me.history.length ? me.history.map(function (h) {
    return '<div class="hist"><div>' + no(h) + ' ' + esc(h.phase) + '<small>' + new Date(h.at).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true }) + '</small></div><b>' + (h.prepaid ? 'Paid already' : rs(h.cash) + '<small>' + (h.handed ? 'Handed in' : 'With you') + '</small>') + '</b></div>';
  }).join('') : '<p class="empty">Your deliveries of the last 14 days show here.</p>');
}
function mine() {
  var app_ = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  return '<h1>' + esc(me.rider.name) + '</h1><p class="cash"><span>Cash with you</span><b>' + rs(me.held.sum) + '</b></p><p>Hand it in at the counter. It leaves this list when they have received it.</p>' +
    (app_ ? '' : '<h2>Put it on the home screen</h2><div class="note">' + (install ? 'It then opens like an app.<button type="button" data-do="install">Install</button>' : /iphone|ipad/i.test(navigator.userAgent) ? 'In Safari tap Share, then Add to Home Screen.' : 'In Chrome open the menu ⋮, then Add to Home screen.') + '</div>') +
    '<h2>Your location</h2><div class="note">It is sent only between Start delivery and Delivered, to the restaurant and to that customer. Only the last place is kept, and it is deleted when the delivery ends.</div>' +
    '<button type="button" class="btn" data-do="out">Sign out</button>';
}
function drawMap(el) {
  var j = byId(el.getAttribute('data-for')); if (!j) return;
  if (mapsKey === null) {   /* asked for once */
    mapsKey = '';
    call('/maps-key', null, function (r) { mapsKey = r && r.key || ''; mapbox = r && r.mapbox || ''; keyDone = true; rt.key = ''; rt.pts = null; var e = document.getElementById('map'); if ((mapsKey || mapbox) && e) drawMap(e); });
  }
  map = window.FATMAN_MAP.make(el, { key: mapsKey, mapbox: mapbox }); map.for = j.id;
  if (me.branch) map.pin('shop', { lat: me.branch.lat, lng: me.branch.lng, kind: 'shop', text: 'FatMan' });
  if (j.pin) map.pin('home', { lat: j.pin.lat, lng: j.pin.lng, kind: 'home', text: esc(j.name.split(' ')[0]) });
  if (gps.here) map.pin('me', { lat: gps.here.lat, lng: gps.here.lng, kind: 'bike', color: '#141414', text: 'You', glide: true, acc: gps.here.acc });
  if (rt.pts && rt.key.indexOf(j.id + ':') === 0) { map.route(rt.pts); map.routed = true; }
  map.fit();
}

/* ---- signing in ---- */
function drawLogin(err) {
  if (app.querySelector('form') && !err) return;
  app._h = '';
  var was = app.querySelector('#ph') ? app.querySelector('#ph').value : '';
  app.innerHTML = '<form class="login" novalidate><img src="/img/empty.png" alt=""><h1>FatMan Rider</h1><label for="ph">Mobile number</label><input id="ph" type="tel" autocomplete="username" placeholder="0300 1234567" value="' + esc(was) + '">' +
    '<label for="pin">PIN</label><input id="pin" type="password" inputmode="numeric" autocomplete="current-password" maxlength="6">' + (err ? '<p class="err" role="alert">' + esc(err) + '</p>' : '') + '<button class="btn big">Sign in</button><p class="empty">The restaurant gives you your PIN.</p></form>';
  app.querySelector('form').addEventListener('submit', function (ev) {
    ev.preventDefault(); sound();
    var btn = ev.target.querySelector('button'); btn.disabled = true;
    call('/rider/login', { phone: document.getElementById('ph').value, pin: document.getElementById('pin').value }, function (r) {
      if (!r || !r.ok) { drawLogin(r ? say(r) : 'No connection. Try again.'); return; }
      token = r.token; keep(KEY, token); online = true; known = null; take(r);
    });
  });
}
function signedOut(why) { stopGps(); token = ''; me = null; pend = null; known = null; map = null; keep(KEY, ''); keep(WAITING, ''); if (dlg.open) dlg.close(); drawLogin(why); }

/* ---- questions ---- */
function ask(html) { dlg.innerHTML = html; if (!dlg.open) dlg.showModal(); }
function askWhy(j, action, title, list) {
  ask('<h2>' + title + '</h2><div class="chips">' + list.map(function (x) { return '<button type="button" data-chip="' + x[0] + '">' + x[1] + '</button>'; }).join('') + '</div><label for="why">Say more, if it helps</label><textarea id="why" rows="2" maxlength="160"></textarea>' +
    '<button type="button" class="btn big" data-send="' + action + '" data-id="' + j.id + '">' + (action === 'issue' ? 'Tell the restaurant' : 'Decline') + '</button><button type="button" class="btn sub" data-close>Go back</button>');
}
function byId(id) { return me && me.jobs.filter(function (j) { return j.id === id; })[0]; }
dlg.addEventListener('click', function (ev) {
  var t = ev.target.closest('button'); if (!t) return;
  if (t.hasAttribute('data-close')) { dlg.close(); return; }
  if (t.hasAttribute('data-chip')) { [].forEach.call(dlg.querySelectorAll('[data-chip]'), function (x) { x.classList.toggle('on', x === t); }); return; }
  var j = byId(t.getAttribute('data-id')), s = t.getAttribute('data-send');
  if (!j) { dlg.close(); toast('This order was changed'); return; }
  if (s === 'cash') { dlg.close(); act(j, 'cash', { amount: j.cash }); return; }
  var on = dlg.querySelector('[data-chip].on'), more = document.getElementById('why').value.trim();
  if (!on) { toast('Pick a reason'); return; }
  dlg.close();
  if (s === 'issue') act(j, 'issue', { kind: on.getAttribute('data-chip'), why: more }); else act(j, 'decline', { why: on.textContent + (more ? '. ' + more : '') });
});
app.addEventListener('click', function (ev) {
  sound();
  var t = ev.target.closest('button'); if (!t) return;
  if (t.hasAttribute('data-tab')) { tab = t.getAttribute('data-tab'); draw(); scrollTo(0, 0); return; }
  var d = t.getAttribute('data-do'), a = t.getAttribute('data-act');
  if (d === 'duty') { t.disabled = true; call('/rider/duty', { on: !me.rider.duty }, function (r) { t.disabled = false; if (!r) { online = false; toast('No connection. Try again.'); draw(); } else if (r.ok) take(r); else toast(say(r)); }); return; }
  if (d === 'gps') { gps.state = ''; follow(); draw(); return; }
  if (d === 'install') { install.prompt(); install = null; draw(); return; }
  if (d === 'out') {
    if (trip()) { toast('Finish the delivery you are on first'); return; }
    call('/rider/logout', {}, function (r) { if (r) signedOut(''); else toast('No connection. Try again.'); }); return;
  }
  var j = a && byId(t.getAttribute('data-id')); if (!j) return;
  if (a === 'decline') askWhy(j, 'decline', 'Why can’t you take it?', [['1', 'Too far'], ['2', 'Bike problem'], ['3', 'I am leaving'], ['4', 'Something else']]);
  else if (a === 'issue') askWhy(j, 'issue', 'What is wrong?', [['no_answer', 'Customer not answering'], ['wrong_address', 'Wrong address'], ['refused', 'Customer refuses it'], ['bike', 'Bike problem'], ['accident', 'Accident'], ['food', 'Food damaged'], ['other', 'Something else']]);
  else if (a === 'cash') ask('<h2>Do you have ' + rs(j.cash) + ' in your hand?</h2><p>Count it first. You hand this amount in at the counter.</p><button type="button" class="btn big cashb" data-send="cash" data-id="' + j.id + '">Yes, I have it</button><button type="button" class="btn sub" data-close>Not yet</button>');
  else if (a === 'start' && navigator.geolocation) {
    /* the phone asks for permission now, while the rider is looking at it. The trip starts whatever the answer is */
    t.disabled = true; var went = false, go = function () { if (!went) { went = true; act(j, 'start'); } };
    gps.state = '';
    navigator.geolocation.getCurrentPosition(go, go, { enableHighAccuracy: true, timeout: 8000, maximumAge: 0 }); setTimeout(go, 15000);
  } else act(j, a, null, t);
});

/* ---- the bell: a browser lets a page make a sound only after it has been touched ---- */
var audio = null;
function sound() { try { audio = audio || new (window.AudioContext || window.webkitAudioContext)(); if (audio.state === 'suspended') audio.resume(); } catch (e) {} }
function ring() {
  if (navigator.vibrate) navigator.vibrate([300, 150, 300, 150, 300]);
  if (!audio) return;
  [0, 0.22, 0.9, 1.12].forEach(function (at, i) {
    var o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime + at;
    o.frequency.value = i % 2 ? 2093 : 1568; g.gain.setValueAtTime(0.5, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.5);
    o.connect(g); g.connect(audio.destination); o.start(t); o.stop(t + 0.5);
  });
}

addEventListener('online', load);
addEventListener('offline', function () { online = false; draw(); });
addEventListener('beforeinstallprompt', function (ev) { ev.preventDefault(); install = ev; draw(); });
document.addEventListener('visibilitychange', function () { if (!document.hidden) { load(); follow(); } });
setInterval(load, 6000);
setInterval(function () { if (!trip()) return; if (gps.pos) sendFix(); else if (Date.now() - gps.sentAt > 9000) { nudge(); tellGps(false); } paintGps(); }, 1000);
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/rider/sw.js', { scope: '/rider/' }).catch(function () {});
draw(); load();
})();
