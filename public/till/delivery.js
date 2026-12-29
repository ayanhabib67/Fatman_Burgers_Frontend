/* FATMAN POS — website orders and their delivery (26 Dec 2026).
   The counter's Delivery tab takes orders from the website, gives them to riders, follows them on the map and receives the
   cash the riders bring back. The owner has the same tab, with the riders, the area, the fees, the hours and the website's
   menu as well. Everything here lives on the server and is asked for every few seconds (rpc pos_dlv_queue), so every till
   shows the same. The tab stays hidden until the server has website orders switched on.
   This till asking is also what tells the website that someone is here to accept an order. */
(function () {
'use strict';
var T = window.FATMAN_TILL, MAP = window.FATMAN_MAP;
if (!T || !T.stock || !MAP) return;
var S = T.stock, $ = T.$, esc = T.esc, num = S.num, n0 = S.n0;
var EVERY = 5000, SLOW = 60000, BELL_EVERY = 15000;
var q = null, qAt = 0, asked = 0, busy = false, shown = false, lost = false, heard = null, bellAt = 0;
var ui = { view: 'orders', set: null, links: null, draft: null, mode: 'look', map: null, setMap: null };

function owner() { return T.role() === 'owner'; }
function may(a) { return !!(q && q.may && q.may[a]); }
function box() { return $(owner() ? 'oDelivery' : 'dlvC'); }
function open_() { return owner() ? S.otab() === 'delivery' : S.tab() === 'delivery'; }
function now() { return q ? q.now + (Date.now() - qAt) : Date.now(); }   /* the server's clock */
function pad(n) { n = String(num(n)); return n.length >= 4 ? n : ('0000' + n).slice(-4); }
function name(o) { return o.no ? '#' + pad(o.no) : o.ref; }
function byId(id) { return q ? q.orders.concat(q.done).filter(function (o) { return o.id === id; })[0] : null; }
function clock(ms) { return new Date(ms).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }); }
function ago(ms) { var s = Math.max(0, Math.round(ms / 1000)); return s < 60 ? s + ' s' : s < 3600 ? Math.floor(s / 60) + ' min' : Math.floor(s / 3600) + ' h ' + Math.floor(s % 3600 / 60) + ' min'; }
function put(el, html) { if (el && el._h !== html) { el._h = html; el.innerHTML = html; } }

/* ====== ASKING THE SERVER ====== */
function tick() {
  if (!T.token() || T.waiter() || T.station() || (!owner() && T.role() !== 'barista')) return;
  /* the owner's phone in a pocket has nothing to hear; the counter's till has */
  if (document.hidden && owner()) return;
  if (busy || Date.now() - asked < (shown ? EVERY : SLOW)) return;
  load();
}
function load(cb) {
  busy = true; asked = Date.now();
  var side = owner();
  T.api('pos_dlv_queue', { token: T.token(), watch: !side }, function (err, r) {
    busy = false;
    if (side !== owner()) return;
    if (err) { lost = shown; paint(); return; }
    lost = false;
    if (!r.ok) { q = null; setShown(false); return; }
    q = r; qAt = Date.now(); setShown(true); listen(); paint();
    if (cb) cb();
  });
}
function setShown(on) {
  if (shown === on) return;
  shown = on;
  $('dlvTabBtn').classList.toggle('hidden', !on); $('bTabs').parentNode.classList.toggle('with-dlv', on); $('dlvOTabBtn').classList.toggle('hidden', !on);
  if (!on && open_()) { if (owner()) T.showOTab('today'); else T.showTab('sell'); }
}
/* a new order rings until someone answers it; a rider's trouble rings once */
function listen() {
  if (owner()) return;
  var wait = q.orders.filter(function (o) { return o.status === 'placed'; }), keys = {}, fresh = [];
  q.orders.forEach(function (o) {
    if (o.status === 'placed') keys['n' + o.id] = 'Website order from ' + o.name + ', ' + n0(o.total) + ' PKR';
    o.alerts.forEach(function (a) { if (a.k !== 'waiting' && a.k !== 'no_rider') keys[a.k + o.id + o.delivery.trip] = name(o) + ': ' + a.t; });
  });
  if (heard) Object.keys(keys).forEach(function (k) { if (!heard[k]) fresh.push(k); });
  heard = keys;
  if (fresh.length) T.toast(keys[fresh[0]], 7000);
  if (fresh.some(function (k) { return k.charAt(0) !== 'n'; })) T.ring('change');
  if (wait.length && may('accept') && Date.now() - bellAt >= BELL_EVERY) { bellAt = Date.now(); T.ring('order'); }
}
var WORDS = { auth: 'Sign in again', not_allowed: 'That is not switched on for you. Ask the super admin.', off: 'Website orders are switched off on the server' };
function ask(fn, p, done, btn) {
  if (btn) btn.disabled = true;
  p.token = T.token();
  T.api('pos_dlv_' + fn, p, function (err, r) {
    if (btn) btn.disabled = false;
    if (err) { T.toast('Could not reach the server. Nothing was changed, try again.', 4000); return; }
    if (!r.ok) { T.toast(r.message || WORDS[r.error] || 'That did not work', 5000); if (fn !== 'setup' && fn !== 'rider') load(); return; }
    if (done) done(r);
    load(); 
  });
}

/* ====== THE SCREEN ====== */
var VIEWS = [['orders', 'Orders'], ['cash', 'Cash'], ['riders', 'Riders'], ['done', 'Finished']];
function views() { return VIEWS.concat(owner() && may('setup') ? [['setup', 'Setup'], ['menu', 'Website menu']] : []); }
var CLOSED = { off: 'Switched off by the owner', hours: 'Outside the online hours', offline: 'No till is watching', busy: 'Too many orders are waiting', no_delivery: 'Delivery is off', no_pickup: 'Pickup is off' };

function badges() {
  var n = q ? q.orders.filter(function (o) { return o.status === 'placed' || o.alerts.length; }).length : 0;
  ['tabDlv', 'oTabDlv'].forEach(function (id) { $(id).textContent = n; $(id).classList.toggle('hidden', !n); });
}
function paint() {
  badges();
  if (!open_() || !q) return;
  var b = box();
  if (!b.querySelector('.dlv')) {
    b.innerHTML = '<div class="dlv"><div class="dlv-top"><h1 class="wgh-h">Delivery</h1><div class="dlv-state" role="status"></div><div class="seg dlv-seg" role="group" aria-label="What to show"></div></div>' +
      '<div class="dlv-miss"></div>' +
      '<div class="dlv-orders"><div class="dlv-list"></div><aside class="dlv-side"><div class="dlv-fleet"></div><div class="dlv-map"></div><div class="dlv-mapkey"></div></aside></div><div class="dlv-page"></div></div>';
    ui.map = null; ui.setMap = null;
  }
  var root = b.querySelector('.dlv'), s = q.shop;
  if (!views().some(function (v) { return v[0] === ui.view; })) ui.view = 'orders';
  put(root.querySelector('.dlv-state'), lost ? '<span class="dlv-pill bad">No connection. This is how it was ' + ago(Date.now() - qAt) + ' ago.</span>' :
    '<span class="dlv-pill ' + (s.why ? 'bad' : 'good') + '">' + (s.why ? 'Website closed: ' + esc(CLOSED[s.why] || s.why) : 'Taking website orders') + '</span>');
  put(root.querySelector('.dlv-seg'), views().map(function (v) {
    var n = v[0] === 'cash' ? q.cash.length : v[0] === 'orders' ? q.orders.length : 0;
    return '<button type="button" data-act="dlv-view" data-v="' + v[0] + '"' + (ui.view === v[0] ? ' class="on" aria-pressed="true"' : ' aria-pressed="false"') + '>' + v[1] + (n ? ' <small>' + n + '</small>' : '') + '</button>';
  }).join(''));
  put(root.querySelector('.dlv-miss'), s.missing.length ? '<div class="banner">Delivery cannot open yet. ' + (owner() ? 'Fill in under Setup: ' : 'The owner still has to fill in: ') + esc(s.missing.map(function (m) { return m.t; }).join('; ')) + '.</div>' : '');
  var orders = ui.view === 'orders';
  root.querySelector('.dlv-orders').classList.toggle('hidden', !orders);
  root.querySelector('.dlv-page').classList.toggle('hidden', orders);
  if (orders) { drawOrders(root.querySelector('.dlv-list')); drawMap(root); }
  else {
    var page = root.querySelector('.dlv-page');
    if (page._v !== ui.view) { page._v = ui.view; page._h = null; page.innerHTML = ''; }
    if (ui.view === 'cash') drawCash(page); else if (ui.view === 'riders') drawRiders(page); else if (ui.view === 'done') drawDone(page);
    else if (ui.view === 'setup') drawSetup(page); else drawMenu(page);
  }
  seconds();
}

/* ---- the orders ---- */
var KITCHEN = { placed: 'New', confirmed: 'Accepted', preparing: 'Being made', ready: 'Ready' };
var TRIP = { assigned: 'Asked ', accepted: 'Accepted by ', picked_up: 'Picked up by ', on_way: 'On the way with ', arrived: 'At the door: ' };
function payWord(o) {
  if (o.pay.state === 'paid') return '<span class="badge Transfer">Paid by ' + esc(o.method.toLowerCase()) + '</span>';
  if (o.pay.state === 'collected') return '<span class="badge Cash">Cash with ' + esc(o.pay.riderName) + '</span>';
  if (o.pay.state === 'handed') return '<span class="badge Cash">Cash received</span>';
  if (o.pay.state === 'void') return '';
  return '<span class="badge Unpaid">' + (o.service === 'delivery' ? 'Cash on delivery' : 'Pays at the counter, ' + esc(o.method.toLowerCase())) + '</span>';
}
function linesHtml(o) {
  return '<ul class="dlv-items">' + o.lines.map(function (l) {
    var more = (l.parts || []).map(function (p) { return (p.q * l.q > 1 ? p.q * l.q + '× ' : '') + p.n; }).concat(l.mods.map(function (m) { return '+ ' + m; }), l.note ? ['“' + l.note + '”'] : []);
    return '<li><b>' + l.q + '×</b> ' + esc(l.n) + (more.length ? '<small>' + esc(more.join(', ')) + '</small>' : '') + '</li>';
  }).join('') + '</ul>';
}
function whereHtml(o) {
  var a = o.address, tel = '<a href="tel:' + esc(o.phone) + '">' + esc(o.phone) + '</a>';
  return '<p class="dlv-where">' + (o.service === 'delivery'
    ? esc([a.house, a.street, a.phaseLabel].filter(Boolean).join(', ')) + (a.landmark ? ', near ' + esc(a.landmark) : '') + (o.km ? ' · ' + o.km.toFixed(1) + ' km' : '')
    : 'Pickup at the counter') + ' · ' + tel + '</p>' + (o.note ? '<p class="row-note"><b>Instructions</b> ' + esc(o.note) + '</p>' : '');
}
function btn(act, o, text, cls, v) { return '<button type="button" class="btn sm ' + cls + '" data-act="dlv-' + act + '" data-id="' + o.id + '"' + (v ? ' data-v="' + v + '"' : '') + '>' + text + '</button>'; }
function actions(o) {
  var h = '', st = o.delivery.status, del = o.service === 'delivery';
  if (o.status === 'placed') return btn('accept', o, 'Accept', 'primary dlv-go') + btn('reject', o, 'Reject', 'danger') + btn('more', o, 'Details', 'quiet');
  if (del && ['none', 'failed'].indexOf(st) >= 0) h += btn('assign', o, st === 'failed' ? 'Send again' : 'Choose rider', 'primary');
  if (o.status === 'confirmed') h += btn('making', o, 'Being made', 'secondary');
  if (o.status === 'confirmed' || o.status === 'preparing') h += btn('ready', o, 'Food ready', 'secondary');
  if (del && ['assigned', 'accepted'].indexOf(st) >= 0) h += btn('assign', o, 'Change rider', 'secondary');
  if (del && ['picked_up', 'on_way', 'arrived'].indexOf(st) >= 0) h += btn('settle', o, 'Problem', 'secondary') + (o.pay.state === 'collected' ? '' : btn('assign', o, 'Hand over', 'secondary'));
  if (del && o.pay.state === 'due' && ['on_way', 'arrived'].indexOf(st) < 0) h += btn('prepaid', o, 'Transfer received', 'secondary');
  return h + btn('more', o, 'Details', 'quiet') + (o.pay.state === 'collected' ? '' : btn('cancel', o, 'Cancel', 'danger'));
}
function fixHtml(o) {
  if (['on_way', 'arrived'].indexOf(o.delivery.status) < 0) return '';
  if (!o.fix) return '<p class="dlv-fix old">No location yet' + (o.phoneAge != null && o.phoneAge < 30000 ? '. The phone is connected.' : '') + '</p>';
  /* the phone being online and a new location are two things, and shown as two */
  return '<p class="dlv-fix" data-fix="' + (now() - o.fix.age) + '"></p><p class="dlv-fix-net">' + (o.phoneAge < 30000 ? 'Phone connected' : 'Phone last heard from ' + ago(o.phoneAge) + ' ago') + ', accurate to ' + n0(o.fix.acc) + ' m</p>';
}
function card(o) {
  var st = o.delivery.status, trip = TRIP[st] ? TRIP[st] + o.delivery.riderName : '', rider = withRider(o);
  return '<article class="dlv-card s-' + o.status + (o.alerts.length && o.status !== 'placed' ? ' warn' : '') + (rider ? ' has-rider' : '') + '" data-id="' + o.id + '"' + (rider ? ' style="--rc:' + colorOf(o.delivery.rider) + '"' : '') + '>' +
    '<header><h3><span class="num">' + esc(name(o)) + '</span> ' + esc(o.name) + '</h3><span class="dlv-amt num">' + n0(o.total) + '</span></header>' +
    '<p class="dlv-tags"><span class="badge dlv-k ' + o.status + '">' + KITCHEN[o.status] + '</span>' + (o.service === 'pickup' ? '<span class="badge dlv-k">Pickup</span>' : trip ? '<span class="badge dlv-k trip">' + (rider ? '<i class="dlv-dot"></i>' : '') + esc(trip) + '</span>' : '') + payWord(o) +
    '<small>' + clock(o.at) + '</small></p>' +
    (o.status === 'placed' ? '<p class="dlv-count" data-until="' + o.acceptBy + '"></p>' : '') +
    o.alerts.filter(function (a) { return a.k !== 'waiting'; }).map(function (a) { return '<p class="dlv-alert">' + esc(a.t) + '</p>'; }).join('') +
    linesHtml(o) + whereHtml(o) + etaHtml(o) + fixHtml(o) + '<div class="dlv-acts">' + actions(o) + '</div></article>';
}
function drawOrders(el) {
  var g = [['New from the website', function (o) { return o.status === 'placed'; }],
    ['Needs a rider', function (o) { return o.status !== 'placed' && o.service === 'delivery' && ['none', 'failed'].indexOf(o.delivery.status) >= 0; }],
    ['With a rider', function (o) { return o.status !== 'placed' && o.service === 'delivery' && ['none', 'failed'].indexOf(o.delivery.status) < 0; }],
    ['Pickup', function (o) { return o.status !== 'placed' && o.service === 'pickup'; }]];
  var h = g.map(function (x) {
    var list = q.orders.filter(x[1]); if (!list.length) return '';
    list.sort(function (a, b) { return b.alerts.length - a.alerts.length || a.at - b.at; });
    return '<h2 class="h">' + x[0] + ' <small>' + list.length + '</small></h2><div class="dlv-cards">' + list.map(card).join('') + '</div>';
  }).join('');
  put(el, h || '<div class="empty-state ok"><span class="empty-state-ico" aria-hidden="true"></span><p class="empty-state-t">No website orders now</p><p class="empty-state-s">New ones ring and show here</p></div>');
}
/* ---- the map: every rider on a bike in their own colour, and the road each one takes ---- */
var COLORS = ['#1F6FEB', '#7B3FE4', '#0E9F6E', '#E8590C', '#D6336C', '#0B7285', '#9C6B00', '#5C5F66'];
var LIVE = ['assigned', 'accepted', 'picked_up', 'on_way', 'arrived'];
var DIRECTIONS = 'https://api.mapbox.com/directions/v5/mapbox/driving/';
var roads = {}, seen = {};   /* order id -> its road on the map; order id -> where its rider was last drawn */
/* a rider keeps one colour: riders in the order they were added */
function colorOf(id) { var i = q.riders.map(function (r) { return r.id; }).sort().indexOf(id); return COLORS[(i < 0 ? 0 : i) % COLORS.length]; }
function withRider(o) { return o.service === 'delivery' && o.status !== 'placed' && !!o.delivery.rider && LIVE.indexOf(o.delivery.status) >= 0; }
function stale(o) { return now() - (q.now - o.fix.age) > 30000; }
function bearing(a, b) { var dx = (b.lng - a.lng) * Math.cos(a.lat * Math.PI / 180), dy = b.lat - a.lat; return (Math.atan2(dx, dy) * 180 / Math.PI + 360) % 360; }
/* the road: from the shop until the rider starts, then from the rider, asked again after 150 m or 90 seconds.
   Mapbox's directions when there is a token, else a straight line. */
function road(o) {
  var st = o.delivery.status, live = st === 'on_way' && !!o.fix;
  if (!withRider(o) || !o.pin || st === 'arrived') { delete roads[o.id]; return null; }
  var from = live ? { lat: o.fix.lat, lng: o.fix.lng } : q.shop.branch; if (!from) return null;
  var key = (live ? 'r' : 'b') + o.delivery.trip, r = roads[o.id];
  if (r && r.key === key && (r.busy || (r.failAt && Date.now() - r.failAt < 30000) || (r.pts && (!live || (MAP.metres(r.from, from) < 150 && Date.now() - r.at < 90000))))) return r;
  var was = r && r.key === key ? r : null;
  r = roads[o.id] = { key: key, live: live, from: from, at: Date.now(), busy: true, pts: was && was.pts, km: was && was.km, mins: was && was.mins };
  function done(pts, km, mins) { if (roads[o.id] !== r) return; r.busy = false; r.pts = pts; r.km = km; r.mins = mins; if (open_() && ui.view === 'orders') paint(); }
  function straight() { r.failAt = Date.now(); done([[from.lat, from.lng], [o.pin.lat, o.pin.lng]], MAP.metres(from, o.pin) / 1000, 0); }
  if (!q.mapbox) { straight(); return r; }
  fetch(DIRECTIONS + from.lng + ',' + from.lat + ';' + o.pin.lng + ',' + o.pin.lat + '?geometries=geojson&overview=full&access_token=' + encodeURIComponent(q.mapbox), { cache: 'no-store' })
    .then(function (x) { return x.json(); })
    .then(function (d) {
      var w = d && d.routes && d.routes[0]; if (!w) { straight(); return; }
      done(w.geometry.coordinates.map(function (c) { return [c[1], c[0]]; }), w.distance / 1000, Math.max(1, Math.round(w.duration / 60)));
    })
    .catch(straight);
  return r;
}
/* the way the bike faces: from where it was to where it is; before it has moved, the way its road leaves */
function heading(o) {
  var p = o.fix, s = seen[o.id];
  if (!s || s.trip !== o.delivery.trip) s = seen[o.id] = { trip: o.delivery.trip, lat: p.lat, lng: p.lng, h: null };
  if (MAP.metres(s, p) > 10) { s.h = bearing(s, p); s.lat = p.lat; s.lng = p.lng; }
  if (s.h != null) return s.h;
  var r = roads[o.id];
  if (r && r.live && r.pts) for (var i = 1; i < r.pts.length; i++) { var c = { lat: r.pts[i][0], lng: r.pts[i][1] }; if (MAP.metres(p, c) > 25) return bearing(p, c); }
  return null;
}
function etaHtml(o) {
  var r = roads[o.id]; if (!r || !r.pts) return '';
  if (r.live) return '<p class="dlv-eta">' + (r.mins ? 'About ' + r.mins + ' min away, ' + r.km.toFixed(1) + ' km by road' : r.km.toFixed(1) + ' km away in a straight line') + '</p>';
  return '<p class="dlv-eta plan">' + r.km.toFixed(1) + ' km from the shop' + (r.mins ? ', about ' + r.mins + ' min by road' : '') + '</p>';
}
function badge(old) { return '<svg class="dlv-bike" viewBox="-18 -18 36 36" aria-hidden="true"><circle r="16" style="fill:' + (old ? '#8C877B' : 'var(--rc)') + '" stroke="#141414" stroke-width="2.5"/>' + MAP.bike + '</svg>'; }
var DOING = { assigned: 'Asked to take ', accepted: 'Taking ', picked_up: 'Has ', on_way: 'Riding to ', arrived: 'At the door of ' };
/* who is where, above the map; a tap shows the rider */
function fleetHtml() {
  if (!q.riders.length) return '';
  var on = q.riders.filter(function (r) { return r.active && (r.duty || r.jobs); }), off = q.riders.filter(function (r) { return r.active && !r.duty && !r.jobs; }).length;
  return '<div class="dlv-fleet-h"><b>Riders</b><small>' + on.length + ' on duty' + (off ? ' · ' + off + ' off duty' : '') + '</small></div><div class="dlv-rides">' + (on.map(function (r) {
    var mine = q.orders.filter(function (o) { return withRider(o) && o.delivery.rider === r.id; }).sort(function (a, b) { return LIVE.indexOf(b.delivery.status) - LIVE.indexOf(a.delivery.status); });
    var o = mine[0], st = o && o.delivery.status, rd = o && roads[o.id], live = !!(o && o.fix && (st === 'on_way' || st === 'arrived'));
    var line = !o ? 'Free, no order' : DOING[st] + name(o) +
      (st === 'on_way' ? (!o.fix ? ', no location yet' : rd && rd.live && rd.mins ? ' · ' + rd.mins + ' min · ' + rd.km.toFixed(1) + ' km' : '') : st === 'assigned' || st === 'accepted' ? ', at the shop' : '') +
      (mine.length > 1 ? ' (+' + (mine.length - 1) + ' more)' : '');
    return '<button type="button" class="dlv-ride' + (live ? ' live' : '') + (o ? '' : ' free') + '" data-act="dlv-follow" data-v="' + esc(r.id) + '" style="--rc:' + colorOf(r.id) + '" title="' + esc(r.name + ': ' + line) + '">' +
      badge(live && stale(o)) + '<span><b>' + esc(r.name) + '</b><small>' + esc(line) + '</small></span></button>';
  }).join('') || '<p class="dlv-none">No rider is on duty. A rider taps Off duty in the rider app to start.</p>') + '</div>';
}
/* the map fills the screen under the riders, with its key below it; on a narrow screen it is the CSS's height */
function sizeMap(root) {
  var side = root.querySelector('.dlv-side'), el = root.querySelector('.dlv-map'), list = root.querySelector('.dlv-orders');
  if (!el || list.classList.contains('hidden')) return;
  if (getComputedStyle(side).position !== 'sticky') { if (el._px) { el._px = 0; el.style.height = ''; } return; }
  var fleet = root.querySelector('.dlv-fleet'), key = root.querySelector('.dlv-mapkey');
  var top = list.getBoundingClientRect().top + window.scrollY + (fleet.offsetHeight ? fleet.offsetHeight + 10 : 0);
  var h = Math.max(420, Math.round(window.innerHeight - top - key.offsetHeight - 36));
  if (el._px !== h) { el._px = h; el.style.height = h + 'px'; }
}
window.addEventListener('resize', function () { var r = q && open_() && ui.view === 'orders' && box().querySelector('.dlv'); if (r) sizeMap(r); });
function drawMap(root) {
  var el = root.querySelector('.dlv-map');
  put(root.querySelector('.dlv-fleet'), fleetHtml());
  put(root.querySelector('.dlv-mapkey'), '<span class="k-shop">Branch</span><span class="k-home">Customer, red until a rider has it</span><span class="k-bike" style="--rc:#1F6FEB">' + badge(false) + 'Rider on the way</span>' +
    '<span class="k-road">Road they are taking</span><span class="k-plan">Road from the shop, before they start</span><span class="k-old">Grey: no new location for 30 s</span>');
  sizeMap(root);
  if (!ui.map) { ui.map = MAP.make(el, { key: q.mapsKey, mapbox: q.mapbox, onPin: tapPin }); ui.fit = ''; }
  var keep = [], m = ui.map, lines = {}, here = {};
  m.area(q.shop.area);
  if (q.shop.branch) { m.pin('shop', { lat: q.shop.branch.lat, lng: q.shop.branch.lng, kind: 'shop', text: 'FatMan' }); keep.push('shop'); }
  q.orders.forEach(function (o) {
    if (o.service !== 'delivery' || o.status === 'placed') return;
    here[o.id] = 1;
    var c = withRider(o) ? colorOf(o.delivery.rider) : null, r = road(o);
    if (o.pin) { m.pin('h' + o.id, { lat: o.pin.lat, lng: o.pin.lng, kind: 'home', color: c, text: name(o) }); keep.push('h' + o.id); }
    if (r && r.pts) lines['l' + o.id] = { pts: r.pts, color: c, dash: !r.live };
    if (o.fix && c && ['on_way', 'arrived'].indexOf(o.delivery.status) >= 0) {
      m.pin('b' + o.id, { lat: o.fix.lat, lng: o.fix.lng, kind: 'bike', color: c, heading: heading(o), text: o.delivery.riderName.split(' ')[0], old: stale(o), glide: true });
      keep.push('b' + o.id);
    }
  });
  Object.keys(roads).forEach(function (id) { if (!here[id]) delete roads[id]; });
  Object.keys(seen).forEach(function (id) { if (!here[id]) delete seen[id]; });
  m.lines(lines); m.keep(keep);
  var sig = keep.join(); if (ui.fit !== sig) { ui.fit = sig; m.fit(); }
}
/* a rider's chip or pin shows their order in the list */
function follow(riderId) {
  var mine = q.orders.filter(function (o) { return withRider(o) && o.delivery.rider === riderId; }), o = mine.filter(function (x) { return x.fix; })[0] || mine[0];
  if (!o) { T.toast('Free, with no order. A rider is on the map only during a delivery.', 4000); return; }
  if (o.fix && ui.map) ui.map.focus('b' + o.id); else T.toast('On the map once they tap Start delivery', 4000);
  flash(o.id);
}
function tapPin(id) { var oid = id.slice(1); if ((id.charAt(0) === 'b' || id.charAt(0) === 'h') && byId(oid)) flash(oid); }
function flash(id) {
  var c = box().querySelector('.dlv-card[data-id="' + id + '"]'); if (!c) return;
  c.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  c.classList.remove('flash'); void c.offsetWidth; c.classList.add('flash');
}
/* what counts by the second */
function seconds() {
  [].forEach.call(document.querySelectorAll('.dlv [data-until]'), function (el) {
    var s = Math.round((+el.getAttribute('data-until') - now()) / 1000);
    el.textContent = s > 0 ? 'Accept within ' + Math.floor(s / 60) + ':' + ('0' + s % 60).slice(-2) : 'Time is up';
    el.classList.toggle('late', s < 120);
  });
  [].forEach.call(document.querySelectorAll('.dlv [data-fix]'), function (el) {
    var a = now() - +el.getAttribute('data-fix');
    el.textContent = (a > 30000 ? 'Last known location, ' : 'Location ') + ago(a) + ' ago'; el.classList.toggle('old', a > 30000);
  });
}

/* ---- the cash the riders carry ---- */
function drawCash(el) {
  var by = {}, h = '';
  q.cash.forEach(function (c) { (by[c.rider] = by[c.rider] || []).push(c); });
  Object.keys(by).forEach(function (id) {
    var l = by[id], ready = l.filter(function (c) { return c.done; }), sum = l.reduce(function (t, c) { return t + c.amount; }, 0);
    h += '<section class="card pad dlv-cash" data-rider="' + esc(id) + '"><div class="h-row"><h2 class="h">' + esc(l[0].riderName) + '</h2><span class="dlv-amt num">' + n0(sum) + '</span></div><div class="pick">' + l.map(function (c) {
      return '<label><input type="checkbox"' + (c.done ? ' checked' : ' disabled') + ' data-id="' + c.id + '" data-amt="' + c.amount + '"><span>#' + pad(c.no) + ', ' + (c.done ? 'taken at ' + clock(c.at) : 'still at the door') + '</span><b class="num">' + n0(c.amount) + '</b></label>';
    }).join('') + '</div>' + (ready.length && may('cash') ? '<button type="button" class="btn primary" data-act="dlv-cash" data-id="' + esc(id) + '">Receive the ticked cash</button><p class="hint">Count it first. It goes into the drawer as today’s cash.</p>' : '') + '</section>';
  });
  put(el, h || S.none('No rider is holding cash.'));
}
function takeCash(btnEl) {
  var ids = [], sum = 0, sec = btnEl.closest('.dlv-cash');
  [].forEach.call(sec.querySelectorAll('input:checked'), function (c) { ids.push(c.getAttribute('data-id')); sum += num(c.getAttribute('data-amt')); });
  if (!ids.length) { T.toast('Tick the orders whose cash is here'); return; }
  ask('cash', { ids: ids }, function (r) { T.toast(n0(r.sum) + ' PKR received for ' + r.n + (r.n === 1 ? ' order' : ' orders'), 4000); T.sync(); }, btnEl);
}

/* ---- finished ---- */
var END = { completed: 'Delivered', rejected: 'Rejected', expired: 'Expired', cancelled: 'Cancelled' };
function drawDone(el) {
  put(el, q.done.length ? '<div class="rows">' + q.done.map(function (o) {
    return '<div class="row' + (o.status === 'completed' ? '' : ' void') + '"><div class="row-main"><h3><span class="num">' + esc(name(o)) + '</span> ' + esc(o.name) + ' <span class="badge">' + (o.status === 'completed' && o.service === 'pickup' ? 'Collected' : END[o.status]) + '</span>' + (o.status === 'completed' ? payWord(o) : '') + '</h3><p>' +
      esc(clock(o.at) + (o.delivery.riderName ? ', ' + o.delivery.riderName : '') + (o.reason ? '. ' + o.reason : '')) + '</p></div><div class="row-side"><span class="row-amt">' + n0(o.total) + '</span>' + btn('more', o, 'Details', 'quiet') + '</div></div>';
  }).join('') + '</div>' : S.none('Nothing finished in the last 20 hours.'));
}

/* ---- the riders ---- */
function drawRiders(el) {
  var edit = owner() && may('riders');
  put(el, (edit ? '<div class="btn-row dlv-add"><button type="button" class="btn primary" data-act="dlv-rider">Add a rider</button></div>' : '') +
    (q.riders.length ? '<div class="rows">' + q.riders.map(function (r) {
      var st = !r.active ? 'Switched off' : r.away ? 'On a delivery' : r.jobs ? r.jobs + (r.jobs === 1 ? ' order' : ' orders') : r.duty ? 'Available' : 'Off duty';
      return '<div class="row' + (r.active ? '' : ' off') + '"><div class="row-main"><h3>' + esc(r.name) + ' <span class="badge ' + (r.duty ? 'Cash' : '') + '">' + st + '</span></h3><p><a href="tel:' + esc(r.phone) + '">' + esc(r.phone) + '</a>' + (r.seen ? ' · app open ' + ago(now() - r.seen) + ' ago' : ' · never signed in') + '</p></div>' +
        (edit ? '<div class="row-side"><button type="button" class="btn sm secondary" data-act="dlv-rider" data-id="' + r.id + '">Edit</button></div>' : '') + '</div>';
    }).join('') + '</div>' : S.none('No riders yet.' + (edit ? '' : ' The owner adds them in POS Admin, Delivery.'))) +
    '<p class="hint dlv-hint">Riders sign in on their phone at <b>' + esc(location.host) + '/rider/</b> with their number and PIN.</p>');
}
function askRider(id) {
  var r = id ? q.riders.filter(function (x) { return x.id === id; })[0] : null;
  T.openModal('<h2 id="modalTitle">' + (r ? esc(r.name) : 'Add a rider') + '</h2>' +
    '<label for="dlvRName">Name</label><input type="text" id="dlvRName" maxlength="40" value="' + esc(r ? r.name : '') + '">' +
    '<label for="dlvRPhone">Mobile number</label><input type="tel" id="dlvRPhone" maxlength="16" placeholder="0300 1234567" value="' + esc(r ? r.phone : '') + '">' +
    '<label for="dlvRPin">' + (r ? 'New PIN, only to change it' : 'PIN, 6 digits') + '</label><input type="text" id="dlvRPin" inputmode="numeric" maxlength="6" autocomplete="off">' +
    (r ? '<label class="dlv-check"><input type="checkbox" id="dlvROn"' + (r.active ? ' checked' : '') + '> May sign in and deliver</label>' : '') +
    '<div class="modal-actions"><button type="button" class="btn secondary" data-act="close-modal">Cancel</button><button type="button" class="btn primary" data-act="dlv-rider-save" data-id="' + (id || '') + '">Save</button></div>');
}
function saveRider(id, b) {
  var p = { name: $('dlvRName').value, phone: $('dlvRPhone').value, pin: $('dlvRPin').value.trim() };
  if (id) { p.id = id; p.active = $('dlvROn').checked; }
  ask('rider', p, function () { T.closeModal(); T.toast('Saved'); }, b);
}

/* ====== QUESTIONS ====== */
function reasons(list, id) {
  return '<div class="chips" id="dlvWhy" role="group" aria-label="Reason">' + list.map(function (r) { return '<button type="button" data-act="dlv-why" data-v="' + esc(r) + '">' + esc(r) + '</button>'; }).join('') + '</div>' +
    '<input type="text" id="dlvWhyT" maxlength="80" placeholder="Or write it" aria-label="Reason">';
}
function why() { return $('dlvWhyT') ? $('dlvWhyT').value.trim() : ''; }
function askWhy(o, act, title, text, list, go) {
  T.openModal('<h2 id="modalTitle">' + title + '</h2><p>' + text + '</p>' + reasons(list) +
    '<div class="modal-actions"><button type="button" class="btn secondary" data-act="close-modal">Go back</button><button type="button" class="btn dark" data-act="dlv-' + act + '" data-v="go" data-id="' + o.id + '">' + go + '</button></div>');
}
function askAssign(o) {
  var away = ['picked_up', 'on_way', 'arrived'].indexOf(o.delivery.status) >= 0;
  var list = q.riders.filter(function (r) { return r.active && (r.id !== o.delivery.rider || o.delivery.status === 'failed'); }).sort(function (a, b) { return (b.duty - a.duty) || (a.jobs - b.jobs); });
  T.openModal('<h2 id="modalTitle">' + (away ? 'Hand ' + esc(name(o)) + ' over' : 'Who takes ' + esc(name(o)) + '?') + '</h2>' +
    (away ? '<p>' + esc(o.delivery.riderName) + ' has the food. Their part of this delivery ends, and their location is no longer shown to the customer.</p>' + reasons(['Bike broke down', 'Accident', 'Rider cannot continue']) : '') +
    '<div class="dlv-pick">' + (list.map(function (r) {
      return '<button type="button" class="dlv-rider" data-act="dlv-assign" data-v="' + r.id + '" data-id="' + o.id + '"' + (r.duty ? '' : ' disabled') + '><b>' + esc(r.name) + '</b><small>' + (!r.duty ? 'Off duty' : r.jobs ? r.jobs + (r.jobs === 1 ? ' order' : ' orders') + (r.away ? ', on the road' : '') : 'Free') + '</small></button>';
    }).join('') || '<p>No other rider is on the list.</p>') + '</div>' +
    '<div class="modal-actions">' + (['assigned', 'accepted'].indexOf(o.delivery.status) >= 0 ? '<button type="button" class="btn danger" data-act="dlv-unassign" data-id="' + o.id + '">Take it off ' + esc(o.delivery.riderName) + '</button>' : '') +
    '<button type="button" class="btn secondary" data-act="close-modal">Go back</button></div>');
}
function askSettle(o) {
  T.openModal('<h2 id="modalTitle">' + esc(name(o)) + ' with ' + esc(o.delivery.riderName) + '</h2>' + (o.issue ? '<p class="dlv-alert">Rider reports: ' + esc(o.issue.kind.replace('_', ' ') + (o.issue.note ? '. ' + o.issue.note : '')) + '</p>' : '') +
    '<p>What happened?</p>' + reasons(['Customer not answering', 'Wrong address', 'Customer refused it', 'Rider’s phone is off']) +
    (o.pay.state === 'due' ? '<label class="dlv-check"><input type="checkbox" id="dlvGotCash"> The rider took the ' + n0(Math.round(o.total)) + ' PKR</label>' : '') +
    '<div class="dlv-ways">' + (o.issue ? '<button type="button" class="btn secondary" data-act="dlv-settle" data-v="carry_on" data-id="' + o.id + '">Sorted, carry on</button>' : '') +
    '<button type="button" class="btn secondary" data-act="dlv-settle" data-v="delivered" data-id="' + o.id + '">It was delivered</button>' +
    (o.pay.state === 'collected' ? '' : '<button type="button" class="btn dark" data-act="dlv-settle" data-v="failed" data-id="' + o.id + '">Could not be delivered</button>') +
    '<button type="button" class="btn quiet" data-act="close-modal">Go back</button></div>');
}
var LOG = { placed: 'Order placed', confirmed: 'Accepted', preparing: 'Being made', ready: 'Food ready', back_to_kitchen: 'Back to the kitchen', assigned: 'Given to', reassigned: 'Handed over to', unassigned: 'Taken off the rider', declined: 'Rider declined', accepted: 'Rider accepted', picked_up: 'Picked up', on_way: 'On the way', arrived: 'At the door',
  delivered: 'Delivered', failed: 'Not delivered', cash_collected: 'Cash taken', cash_undone: 'Cash taken back', cash_handed_in: 'Cash received', prepaid: 'Paid', issue: 'Problem reported', issue_closed: 'Problem settled', changed: 'Items changed', cancelled: 'Cancelled', rejected: 'Rejected', expired: 'Expired', completed: 'Collected', voided: 'Voided' };
function showMore(o) {
  var line = function (a, b) { return '<div class="close-line"><span>' + a + '</span><b class="num">' + b + '</b></div>'; };
  T.openModal('<h2 id="modalTitle">' + esc(name(o)) + ' <small>' + esc(o.ref) + '</small></h2><p>' + esc(o.name) + ', <a href="tel:' + esc(o.phone) + '">' + esc(o.phone) + '</a></p>' + linesHtml(o) + whereHtml(o) +
    line('Food', n0(o.food)) + (o.discount ? line('Discount', '−' + n0(o.discount)) : '') + line('Tax ' + o.rate + '%', o.tax.toFixed(2)) + (o.fee ? line('Delivery', n0(o.fee)) : '') + line('Total', n0(o.total) + ' PKR') +
    '<ol class="dlv-log">' + o.log.map(function (e) { return '<li><time>' + clock(e.at) + '</time><span>' + esc(LOG[e.what] || e.what) + (e.why ? ' ' + esc(e.why) : '') + ' <small>' + esc(e.by) + '</small></span></li>'; }).join('') + '</ol>' +
    '<div class="modal-actions">' + (o.posId ? '<button type="button" class="btn secondary" data-act="dlv-bill" data-id="' + o.id + '">Print bill</button>' : '') + '<button type="button" class="btn quiet" data-act="close-modal">Close</button></div>');
}

/* ====== THE OWNER: SETUP ====== */
function loadSetup() {
  T.api('pos_dlv_setup', { token: T.token() }, function (err, r) {
    if (err || !r.ok) { T.toast((r && (r.message || WORDS[r.error])) || 'Could not reach the server'); return; }
    gotSetup(r); paint();
  });
}
function gotSetup(r) { ui.set = r.setup; ui.phases = r.phases; ui.links = r.links; ui.draft = JSON.parse(JSON.stringify(r.setup)); }
function drawSetup(el) {
  if (!ui.set) { if (!el.firstChild) { el.innerHTML = '<p class="hint">Loading…</p>'; loadSetup(); } return; }
  if (el.querySelector('#dlvSetup')) return;   /* the owner may be typing: drawn once, and again after a save */
  var d = ui.draft, chk = function (id, on, t, hint) { return '<label class="dlv-check"><input type="checkbox" id="' + id + '"' + (on ? ' checked' : '') + '> <span>' + t + (hint ? '<small>' + hint + '</small>' : '') + '</span></label>'; };
  el.innerHTML = '<form id="dlvSetup" class="dlv-setup" novalidate>' +
    '<section class="card pad"><h2 class="h">Website orders</h2>' + chk('dsOpen', d.open, 'Take orders from the website', 'Also needs the hours below and a till with the counter signed in') + chk('dsDel', d.delivery, 'Delivery') + chk('dsPick', d.pickup, 'Pickup') +
      '<div class="dlv-f"><div><label for="dsFrom">From</label><input type="time" id="dsFrom" value="' + (d.hours ? d.hours.from : '') + '"></div><div><label for="dsTo">Until</label><input type="time" id="dsTo" value="' + (d.hours ? d.hours.to : '') + '"></div></div><p class="hint">Until may be after midnight.</p>' +
      '<div class="dlv-f"><div><label for="dsAcc">Minutes to accept</label><input type="number" id="dsAcc" min="2" max="60" value="' + d.acceptMins + '"></div><div><label for="dsTill">Close after minutes without a till</label><input type="number" id="dsTill" min="1" max="30" value="' + d.tillMins + '"></div><div><label for="dsMax">Orders waiting, at most</label><input type="number" id="dsMax" min="1" max="100" value="' + d.maxWaiting + '"></div></div>' +
      '<label for="dsPhone">Phone number customers can call</label><input type="tel" id="dsPhone" maxlength="20" value="' + esc(d.phone) + '"></section>' +
    '<section class="card pad"><h2 class="h">Phases and fees</h2><div class="dlv-ph"><span></span><span>Fee, PKR</span><span>Smallest order</span>' + ui.phases.map(function (p) {
      return '<label class="dlv-check"><input type="checkbox" data-ph="' + p.id + '" data-f="on"' + (p.on ? ' checked' : '') + '> ' + esc(p.label) + '</label><input type="number" min="0" step="1" data-ph="' + p.id + '" data-f="fee" aria-label="Fee for ' + esc(p.label) + '" value="' + (p.fee == null ? '' : p.fee) + '"><input type="number" min="0" step="1" data-ph="' + p.id + '" data-f="min" aria-label="Smallest order for ' + esc(p.label) + '" value="' + (p.min || '') + '">';
    }).join('') + '</div></section>' +
    '<section class="card pad dlv-wide"><h2 class="h">Branch and delivery area</h2><div class="dlv-maprow"><div class="dlv-setmap" id="dsMap"></div><div class="dlv-mapside">' +
      '<div class="seg small" id="dsMode"><button type="button" data-act="dlv-mode" data-v="look" class="on">Look</button><button type="button" data-act="dlv-mode" data-v="branch">Set branch</button><button type="button" data-act="dlv-mode" data-v="area">Draw area</button></div><p class="hint" id="dsModeT"></p>' +
      '<label for="dsBranch">Branch: latitude, longitude</label><input type="text" id="dsBranch" placeholder="Copy it from Google Maps" value="' + (d.branch ? d.branch.lat + ', ' + d.branch.lng : '') + '">' +
      '<div class="btn-row"><button type="button" class="btn sm secondary" data-act="dlv-undo">Remove last corner</button><button type="button" class="btn sm danger" data-act="dlv-clear">Clear area</button></div>' +
      '<label class="btn sm secondary dlv-file">Load the area from a GeoJSON file<input type="file" id="dsFile" accept=".json,.geojson,application/geo+json,application/json"></label><p class="hint" id="dsAreaT"></p>' +
      chk('dsAreaOn', d.areaOn, 'The customer’s pin must be inside the area') + '<label for="dsKm">Farthest from the branch, km <small>(0: no limit)</small></label><input type="number" id="dsKm" min="0" max="50" step="0.1" value="' + d.radiusKm + '"></div></div></section>' +
    '<div class="dlv-save"><button type="submit" class="btn primary big" id="dsGo">Save</button></div></form>';
  $('dlvSetup').addEventListener('submit', function (ev) { ev.preventDefault(); saveSetup(); });
  $('dsBranch').addEventListener('change', function () { ui.draft.branch = readPlace(this.value); if (!ui.draft.branch && this.value.trim()) T.toast('Write it like 24.8000, 67.0600'); drawSetMap(true); });
  $('dsFile').addEventListener('change', function () { readFile(this); });
  ui.setMap = MAP.make($('dsMap'), { key: q.mapsKey, mapbox: q.mapbox, onClick: function (p) {
    if (ui.mode === 'branch') { ui.draft.branch = p; $('dsBranch').value = p.lat + ', ' + p.lng; mode('look'); }
    else if (ui.mode === 'area') ui.draft.area.push([p.lat, p.lng]);
    drawSetMap();
  } });
  mode('look'); drawSetMap(true);
}
function readPlace(t) { var m = /^\s*(-?\d+(?:\.\d+)?)\s*[, ]\s*(-?\d+(?:\.\d+)?)\s*$/.exec(t); return m && Math.abs(+m[1]) <= 90 && Math.abs(+m[2]) <= 180 ? { lat: +m[1], lng: +m[2] } : null; }
function mode(v) {
  ui.mode = v; [].forEach.call($('dsMode').children, function (b) { b.classList.toggle('on', b.getAttribute('data-v') === v); });
  $('dsModeT').textContent = v === 'branch' ? 'Tap the map where the branch is.' : v === 'area' ? 'Tap the corners of the area one after the other. Drag a corner to move it.' : 'Nothing is guessed: put in the real branch and area yourself.';
  drawSetMap();
}
function drawSetMap(fit) {
  var m = ui.setMap, d = ui.draft; if (!m) return;
  m.area(d.area, ui.mode === 'area' ? function (a) { d.area = a; } : null);
  if (d.branch) m.pin('shop', { lat: d.branch.lat, lng: d.branch.lng, kind: 'shop', text: 'Branch', drag: function (p) { d.branch = p; $('dsBranch').value = p.lat + ', ' + p.lng; } }); else m.keep([]);
  $('dsAreaT').textContent = d.area.length ? d.area.length + ' corners' : 'No area yet';
  if (fit) m.fit();
}
/* the file goes to the server as it is; it checks the shape when saving */
function readFile(inp) {
  var f = inp.files[0]; if (!f) return;
  var r = new FileReader();
  r.onload = function () {
    var j = null; try { j = JSON.parse(r.result); } catch (e) {}
    var g = j && j.type === 'FeatureCollection' && j.features && j.features.length === 1 ? j.features[0] : j; g = g && g.type === 'Feature' ? g.geometry : g;
    if (!g || g.type !== 'Polygon' || !g.coordinates || g.coordinates.length !== 1) { T.toast('The file must hold one GeoJSON Polygon without holes', 4000); return; }
    var a = g.coordinates[0].map(function (c) { return [num(c[1]), num(c[0])]; }), l = a[a.length - 1];
    if (a.length > 3 && a[0][0] === l[0] && a[0][1] === l[1]) a.pop();
    ui.draft.area = a; drawSetMap(true); T.toast('Check it on the map, then save');
  };
  r.readAsText(f); inp.value = '';
}
function saveSetup() {
  var v = function (id) { return $(id).value; }, d = ui.draft, ph = {}, blank = '';
  [].forEach.call(document.querySelectorAll('#dlvSetup [data-ph]'), function (i) {
    var p = ph[i.getAttribute('data-ph')] = ph[i.getAttribute('data-ph')] || {}, f = i.getAttribute('data-f');
    if (f === 'on') p.on = i.checked; else if (i.value !== '') p[f] = Number(i.value); else if (i.validity && i.validity.badInput) blank = 'A fee is not a number';
  });
  if (blank) { T.toast(blank); return; }
  if (!!v('dsFrom') !== !!v('dsTo')) { T.toast('Fill in both hours'); return; }
  ask('setup', { save: { open: $('dsOpen').checked, delivery: $('dsDel').checked, pickup: $('dsPick').checked, hours: v('dsFrom') ? { from: v('dsFrom'), to: v('dsTo') } : null,
    acceptMins: Number(v('dsAcc')), tillMins: Number(v('dsTill')), maxWaiting: Number(v('dsMax')), phone: v('dsPhone'), phases: ph, branch: d.branch, area: d.area, areaOn: $('dsAreaOn').checked, radiusKm: Number(v('dsKm')) } },
    function (r) { gotSetup(r); var f = $('dlvSetup'); if (f) f.parentNode.innerHTML = ''; T.toast(r.missing.length ? 'Saved. Still to fill in: ' + r.missing.map(function (m) { return m.t; }).join('; ') : 'Saved', 5000); }, $('dsGo'));
}

/* ---- which POS item each thing on the website is ---- */
var LINK = { ok: ['On sale', 'Cash'], out: ['Out today', 'Unpaid'], off: ['Off the POS menu', 'Unpaid'], unmapped: ['Not linked: not on sale', 'Unpaid'] };
function drawMenu(el) {
  if (!ui.links) { if (!el.firstChild) { el.innerHTML = '<p class="hint">Loading…</p>'; loadSetup(); } return; }
  if (el.contains(document.activeElement) && document.activeElement.tagName === 'SELECT') return;
  var cats = {}, left = ui.links.items.filter(function (i) { return i.state === 'unmapped'; }).length;
  ui.links.pos.forEach(function (p) { (cats[p.c] = cats[p.c] || []).push(p); });
  put(el, '<p class="hint">The website sells these. The price, and whether it can be ordered, come from the POS item it is linked to. A new item needs its own page on the website first.</p>' +
    (left ? '<div class="banner dlv-left"><span>' + left + ' not linked, so customers cannot order ' + (left === 1 ? 'it' : 'them') + '.</span><button type="button" class="btn sm primary" data-act="dlv-usual">Match the usual items</button></div>' : '') +
    '<div class="rows">' + ui.links.items.map(function (i) {
      var p = ui.links.pos.filter(function (x) { return x.id === i.item; })[0];
      return '<div class="row"><div class="row-main"><h3>' + esc(i.label) + (i.extra ? ' <small>extra</small>' : '') + ' <span class="badge ' + LINK[i.state][1] + '">' + LINK[i.state][0] + '</span></h3></div><div class="row-side"><span class="row-amt">' + (p ? n0(p.p) : '—') + '</span>' +
        '<select data-link="' + esc(i.key) + '" aria-label="POS item for ' + esc(i.label) + '"><option value="">Not linked</option>' + Object.keys(cats).map(function (c) {
          return '<optgroup label="' + esc(c) + '">' + cats[c].map(function (x) { return '<option value="' + x.id + '"' + (x.id === i.item ? ' selected' : '') + '>' + esc(x.n) + (x.active ? '' : ' (off)') + '</option>'; }).join('') + '</optgroup>';
        }).join('') + '</select></div></div>';
    }).join('') + '</div>');
}
document.addEventListener('change', function (ev) {
  var k = ev.target.getAttribute && ev.target.getAttribute('data-link'); if (!k) return;
  ev.target.blur();
  ask('link', { key: k, item: ev.target.value }, function (r) { ui.links = r.links; T.toast('Saved'); paint(); });
});

/* ====== TAPS ====== */
function act(a, el) {
  a = a.slice(4);
  var id = el.getAttribute('data-id'), v = el.getAttribute('data-v'), o = id ? byId(id) : null;
  var close = function (text) { return function () { T.closeModal(); T.toast(text); T.sync(); }; };
  if (a === 'open') { if (owner()) T.showOTab('delivery'); else T.showTab('delivery'); return; }
  if (a === 'view') { ui.view = v; if (v === 'setup' || v === 'menu') { ui.set = null; ui.links = null; } paint(); return; }
  if (a === 'why') { [].forEach.call($('dlvWhy').children, function (b) { b.classList.toggle('on', b === el); }); $('dlvWhyT').value = v; return; }
  if (a === 'mode') { mode(v); return; }
  if (a === 'undo') { ui.draft.area.pop(); drawSetMap(); return; }
  if (a === 'clear') { ui.draft.area = []; drawSetMap(); return; }
  if (a === 'usual') { ask('link', { usual: true }, function (r) { ui.links = r.links; T.toast(r.made + ' linked' + (r.left.length ? '. Not found on the POS menu: ' + r.left.join(', ') : ''), 6000); paint(); }, el); return; }
  if (a === 'rider') { askRider(id); return; }
  if (a === 'rider-save') { saveRider(id, el); return; }
  if (a === 'cash') { takeCash(el); return; }
  if (a === 'follow') { follow(v); return; }
  if (!o) { T.toast('This order changed a moment ago'); return; }
  if (a === 'accept') ask('accept', { id: id }, function (r) { bellAt = Date.now(); T.toast('Order #' + pad(r.no) + ' accepted'); T.sync(); }, el);
  else if (a === 'more') showMore(o);
  else if (a === 'bill') T.printBill(o.posId);
  else if (a === 'making') ask('kitchen', { id: id, to: 'preparing' }, null, el);
  else if (a === 'ready') ask('kitchen', { id: id, to: 'ready' }, function () { T.sync(); }, el);
  else if (a === 'prepaid') {
    if (v !== 'go') T.openModal('<h2 id="modalTitle">Is the transfer in the bank?</h2><p>' + n0(Math.round(o.total)) + ' PKR for ' + esc(name(o)) + '. Look at the bank’s own app, not at a screenshot. The rider then takes no cash.</p><div class="modal-actions"><button type="button" class="btn secondary" data-act="close-modal">Not yet</button><button type="button" class="btn primary" data-act="dlv-prepaid" data-v="go" data-id="' + id + '">Yes, it is there</button></div>');
    else ask('prepaid', { id: id }, close('Paid by transfer'), el);
  } else if (a === 'reject') {
    if (v !== 'go') askWhy(o, 'reject', 'Reject this order?', 'The customer sees the reason on their page.', ['An item has run out', 'Too busy right now', 'We cannot deliver there', 'Closing soon'], 'Reject');
    else if (!why()) T.toast('Say why, the customer reads it'); else ask('reject', { id: id, why: why() }, close('Rejected'), el);
  } else if (a === 'cancel') {
    if (v !== 'go') askWhy(o, 'cancel', 'Cancel ' + esc(name(o)) + '?', 'It is voided on the POS and the customer sees the reason.' + (o.pay.state === 'paid' ? ' They have paid already: send the money back.' : ''), ['Customer cancelled', 'An item has run out', 'Could not deliver', 'Wrong order'], 'Cancel the order');
    else if (!why()) T.toast('Say why, the customer reads it'); else ask('cancel', { id: id, why: why() }, close('Cancelled'), el);
  } else if (a === 'assign') {
    if (!v) { askAssign(o); return; }
    var away = !!$('dlvWhyT');
    if (away && !why()) { T.toast('Say why it changes hands'); return; }
    ask('assign', { id: id, rider: v, trip: o.delivery.trip, handover: away, why: why() }, close('Sent to the rider'), el);
  } else if (a === 'unassign') ask('unassign', { id: id, trip: o.delivery.trip }, close('Taken off the rider'), el);
  else if (a === 'settle') {
    if (!v) { askSettle(o); return; }
    if (v !== 'carry_on' && !why()) { T.toast('Say what happened'); return; }
    ask('resolve', { id: id, trip: o.delivery.trip, how: v, why: why(), cash: !!($('dlvGotCash') && $('dlvGotCash').checked) }, close('Saved'), el);
  }
}
function show(t) {
  if (!owner()) $('tabDelivery').classList.toggle('hidden', t !== 'delivery');
  if (t === 'delivery') { if (Date.now() - asked > 1500) load(); setTimeout(paint, 0); }
}
window.FATMAN_DLV = { show: show, refresh: function () { if (!T.token()) { q = null; heard = null; setShown(false); } paint(); }, act: act };
setInterval(function () { tick(); if (open_()) seconds(); }, 1000);
/* a hidden tab's own timers are slowed down by the browser; a worker's are not, and an order must still ring */
try { new Worker(URL.createObjectURL(new Blob(['setInterval(function(){postMessage(1)},4000)'], { type: 'text/javascript' }))).onmessage = function () { if (document.hidden) tick(); }; } catch (e) {}
})();
