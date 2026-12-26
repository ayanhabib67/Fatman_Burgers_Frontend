/* FATMAN — the map on the till's Delivery tab and on the riders' page (26 Dec 2026).
   Google Maps when the server has a browser key for it (GOOGLE_MAPS_BROWSER_KEY); without one, or when Google cannot be
   reached, a plain drawing: the delivery area, the branch, the pins and the distances are right, there are just no streets.

     var m = FATMAN_MAP.make(element, { key: '...' , onClick: function (place) {} });
     m.area([[lat, lng], ...], onChange)   the delivery area; with onChange its corners can be dragged
     m.pin('rider:1', { lat, lng, kind: 'rider'|'home'|'shop'|'corner', text, old, acc, drag: function (place) {} })
     m.keep(['rider:1', ...])              takes every other pin away
     m.fit()                               shows everything */
(function () {
'use strict';
var SVG = 'http://www.w3.org/2000/svg';
var google_ = null;   /* the one load of Google's script: [waiting callbacks], true or false */

function loadGoogle(key, cb) {
  if (!key) { cb(false); return; }
  if (window.google && window.google.maps && window.google.maps.Map) { cb(true); return; }
  if (google_ === false) { cb(false); return; }
  if (Array.isArray(google_)) { google_.push(cb); return; }
  google_ = [cb];
  function done(ok) { if (!Array.isArray(google_)) return; var w = google_; google_ = ok; w.forEach(function (f) { f(ok); }); }
  window.fatmanMapReady = function () { done(true); };
  window.gm_authFailure = function () { done(false); [].forEach.call(document.querySelectorAll('.fmap'), function (el) { if (el._fmap) el._fmap.plain(); }); };   /* a wrong or restricted key */
  var s = document.createElement('script');
  s.async = true; s.onerror = function () { done(false); };
  s.src = 'https://maps.googleapis.com/maps/api/js?key=' + encodeURIComponent(key) + '&v=weekly&loading=async&callback=fatmanMapReady';
  document.head.appendChild(s);
  setTimeout(function () { done(false); }, 12000);
}
function el(name, attrs, parent) {
  var n = document.createElementNS(SVG, name);
  Object.keys(attrs || {}).forEach(function (k) { n.setAttribute(k, attrs[k]); });
  if (parent) parent.appendChild(n);
  return n;
}
var LOOK = { shop: '#F5C538', home: '#D62E38', rider: '#141414', corner: '#fff' };

/* ---- the plain drawing ---- */
function Plain(box, st) {
  var svg = el('svg', { 'class': 'fmap-svg', role: 'img', 'aria-label': 'Map of the delivery area' }), view = null, down = null;
  box.innerHTML = ''; box.appendChild(svg);
  var note = document.createElement('p'); note.className = 'fmap-note'; note.textContent = 'Plain map without streets'; box.appendChild(note);
  var zoom = document.createElement('div'); zoom.className = 'fmap-zoom';
  zoom.innerHTML = '<button type="button" aria-label="Zoom in">+</button><button type="button" aria-label="Zoom out">−</button><button type="button" aria-label="Show everything">⤢</button>';
  box.appendChild(zoom);
  var zb = zoom.querySelectorAll('button');
  zb[0].onclick = function () { scale(1.5); }; zb[1].onclick = function () { scale(1 / 1.5); }; zb[2].onclick = function () { fit(); };
  function size() { return [box.clientWidth || 300, box.clientHeight || 220]; }
  function kx() { return Math.cos(view.lat * Math.PI / 180); }
  function xy(p) { var s = size(); return [s[0] / 2 + (p.lng - view.lng) * kx() * view.z, s[1] / 2 - (p.lat - view.lat) * view.z]; }
  function place(x, y) { var s = size(); return { lat: +(view.lat - (y - s[1] / 2) / view.z).toFixed(6), lng: +(view.lng + (x - s[0] / 2) / (view.z * kx())).toFixed(6) }; }
  function scale(f) { if (view) { view.z = Math.min(4e6, Math.max(200, view.z * f)); draw(); } }
  function fit() {
    var pts = st.points(); if (!pts.length) { view = null; draw(); return; }
    var la = pts.map(function (p) { return p.lat; }), ln = pts.map(function (p) { return p.lng; });
    var a = Math.min.apply(null, la), b = Math.max.apply(null, la), c = Math.min.apply(null, ln), d = Math.max.apply(null, ln), s = size();
    view = { lat: (a + b) / 2, lng: (c + d) / 2, z: 1 };
    view.z = Math.min((s[0] - 70) / Math.max((d - c) * kx(), 0.002), (s[1] - 80) / Math.max(b - a, 0.002));
    draw();
  }
  function draw() {
    svg.innerHTML = '';
    var s = size(); svg.setAttribute('viewBox', '0 0 ' + s[0] + ' ' + s[1]);
    if (!view) { if (st.points().length) { fit(); return; } var t = el('text', { x: s[0] / 2, y: s[1] / 2, 'text-anchor': 'middle', 'class': 'fmap-empty' }, svg); t.textContent = 'Nothing to show yet'; return; }
    /* a grid of 500 m, so distances can be judged */
    var step = 500 / 111320 * view.z; while (step < 34) step *= 2;
    for (var x = s[0] / 2 % step; x < s[0]; x += step) el('path', { d: 'M' + x + ' 0V' + s[1], 'class': 'fmap-grid' }, svg);
    for (var y = s[1] / 2 % step; y < s[1]; y += step) el('path', { d: 'M0 ' + y + 'H' + s[0], 'class': 'fmap-grid' }, svg);
    if (st.area.length > 1) el('path', { d: 'M' + st.area.map(function (c) { return xy({ lat: c[0], lng: c[1] }).join(' '); }).join('L') + 'Z', 'class': 'fmap-area' }, svg);
    if (st.edit) st.area.forEach(function (c, i) { var p = xy({ lat: c[0], lng: c[1] }); el('circle', { cx: p[0], cy: p[1], r: 9, 'class': 'fmap-corner', 'data-c': i }, svg); });
    Object.keys(st.pins).forEach(function (id) {
      var o = st.pins[id], p = xy(o), g = el('g', { 'class': 'fmap-pin ' + o.kind + (o.old ? ' old' : '') + (o.drag ? ' drag' : ''), transform: 'translate(' + p[0] + ' ' + p[1] + ')', 'data-p': id }, svg);
      if (o.acc) el('circle', { r: Math.max(0, o.acc / 111320 * view.z), 'class': 'fmap-acc' }, g);
      el('path', { d: 'M0 0C-5 -9 -13 -14 -13 -23A13 13 0 0 1 13 -23C13 -14 5 -9 0 0Z', fill: LOOK[o.kind] || '#fff' }, g);
      el('circle', { cy: -23, r: 4.5, fill: o.kind === 'shop' ? '#141414' : '#fff' }, g);
      if (o.text) { var t2 = el('text', { y: 15, 'text-anchor': 'middle' }, g); t2.textContent = o.text; }
    });
  }
  function at(ev) { var r = svg.getBoundingClientRect(); return [ev.clientX - r.left, ev.clientY - r.top]; }
  svg.addEventListener('pointerdown', function (ev) {
    if (!view) return;
    var p = at(ev), pin = ev.target.closest && ev.target.closest('[data-p]'), c = ev.target.getAttribute('data-c');
    down = { x: p[0], y: p[1], moved: false, lat: view.lat, lng: view.lng };
    if (pin && st.pins[pin.getAttribute('data-p')].drag) down.pin = pin.getAttribute('data-p'); else if (c != null && st.edit) down.corner = +c;
    svg.setPointerCapture(ev.pointerId);
  });
  svg.addEventListener('pointermove', function (ev) {
    if (!down) return;
    var p = at(ev), dx = p[0] - down.x, dy = p[1] - down.y;
    if (!down.moved && Math.abs(dx) + Math.abs(dy) < 5) return;
    down.moved = true;
    if (down.pin) { var q = place(p[0], p[1]); st.pins[down.pin].lat = q.lat; st.pins[down.pin].lng = q.lng; }
    else if (down.corner != null) { var k = place(p[0], p[1]); st.area[down.corner] = [k.lat, k.lng]; }
    else { view.lat = down.lat + dy / view.z; view.lng = down.lng - dx / (view.z * kx()); }
    draw();
  });
  svg.addEventListener('pointerup', function (ev) {
    var d = down; down = null; if (!d || !view) return;
    if (d.pin && d.moved) { var o = st.pins[d.pin]; o.drag({ lat: o.lat, lng: o.lng }); }
    else if (d.corner != null && d.moved) st.edit(st.area.slice());
    else if (!d.moved && st.onClick) { var p = at(ev); st.onClick(place(p[0], p[1])); }
  });
  svg.addEventListener('pointercancel', function () { down = null; });
  svg.addEventListener('wheel', function (ev) { ev.preventDefault(); scale(ev.deltaY < 0 ? 1.2 : 1 / 1.2); }, { passive: false });
  return { draw: draw, fit: fit };
}

/* ---- Google Maps ---- */
function Real(box, st) {
  var G = window.google.maps, first = st.points()[0] || { lat: 30.3, lng: 69.3 };   /* the whole of Pakistan until something is set */
  box.innerHTML = '<div class="fmap-g"></div>';
  var map = new G.Map(box.firstChild, { center: first, zoom: st.points().length ? 14 : 5, streetViewControl: false, mapTypeControl: false, fullscreenControl: true, gestureHandling: 'greedy' });
  var poly = null, pins = {}, areaNow = '';
  map.addListener('click', function (ev) { if (st.onClick) st.onClick({ lat: +ev.latLng.lat().toFixed(6), lng: +ev.latLng.lng().toFixed(6) }); });
  function icon(o) { return { path: 'M0 0C-5 -9 -13 -14 -13 -23A13 13 0 0 1 13 -23C13 -14 5 -9 0 0Z', fillColor: LOOK[o.kind] || '#fff', fillOpacity: o.old ? 0.45 : 1, strokeColor: '#141414', strokeWeight: 2, labelOrigin: new G.Point(0, 12) }; }
  function draw() {
    var sig = JSON.stringify(st.area) + !!st.edit;
    if (sig !== areaNow) {
      areaNow = sig; if (poly) poly.setMap(null); poly = null;
      if (st.area.length > 1) {
        poly = new G.Polygon({ map: map, paths: st.area.map(function (c) { return { lat: c[0], lng: c[1] }; }), editable: !!st.edit, clickable: !!st.edit, strokeColor: '#D62E38', strokeWeight: 3, fillColor: '#F5C538', fillOpacity: 0.18 });
        if (st.edit) {
          var changed = function () { st.area = poly.getPath().getArray().map(function (p) { return [+p.lat().toFixed(6), +p.lng().toFixed(6)]; }); areaNow = JSON.stringify(st.area) + true; st.edit(st.area.slice()); };
          ['set_at', 'insert_at', 'remove_at'].forEach(function (e) { poly.getPath().addListener(e, changed); });
        }
      }
    }
    Object.keys(pins).forEach(function (id) { if (!st.pins[id]) { pins[id].m.setMap(null); if (pins[id].c) pins[id].c.setMap(null); delete pins[id]; } });
    Object.keys(st.pins).forEach(function (id) {
      var o = st.pins[id], p = pins[id], label = o.text ? { text: o.text, color: '#141414', fontWeight: '700', fontSize: '13px' } : null;
      if (!p) {
        p = pins[id] = { m: new G.Marker({ map: map, position: o, draggable: !!o.drag }) };
        p.m.addListener('dragend', function (ev) { var q = st.pins[id]; if (!q) return; q.lat = +ev.latLng.lat().toFixed(6); q.lng = +ev.latLng.lng().toFixed(6); if (q.drag) q.drag({ lat: q.lat, lng: q.lng }); });
      } else p.m.setPosition(o);
      p.m.setIcon(icon(o)); p.m.setLabel(label);
      if (o.acc) { if (!p.c) p.c = new G.Circle({ map: map, strokeWeight: 1, strokeColor: '#141414', strokeOpacity: 0.4, fillColor: '#141414', fillOpacity: 0.08, clickable: false }); p.c.setCenter(o); p.c.setRadius(o.acc); }
    });
  }
  function fit() {
    var pts = st.points(); if (!pts.length) return;
    if (pts.length === 1) { map.setCenter(pts[0]); map.setZoom(16); return; }
    var b = new G.LatLngBounds(); pts.forEach(function (p) { b.extend(p); }); map.fitBounds(b, 40);
  }
  return { draw: draw, fit: fit };
}

function make(box, opt) {
  var st = { area: [], edit: null, pins: {}, onClick: opt.onClick || null };
  st.points = function () {
    return st.area.map(function (c) { return { lat: c[0], lng: c[1] }; }).concat(Object.keys(st.pins).map(function (id) { return { lat: st.pins[id].lat, lng: st.pins[id].lng }; }));
  };
  box.classList.add('fmap');
  var how = opt.key ? null : Plain(box, st), fitted = false, gone = false;
  if (opt.key) box.innerHTML = '<p class="fmap-note">Loading the map…</p>';
  function show(H) { how = H; how.draw(); if (fitted) how.fit(); }
  if (opt.key) loadGoogle(opt.key, function (ok) {
    if (gone) return;
    var H = null; if (ok) try { H = Real(box, st); } catch (e) { H = null; }
    show(H || Plain(box, st));
  });
  var me = {
    area: function (pts, onChange) { st.area = (pts || []).map(function (c) { return [c[0], c[1]]; }); st.edit = onChange || null; if (how) how.draw(); },
    pin: function (id, o) { st.pins[id] = o; if (how) how.draw(); },
    keep: function (ids) { Object.keys(st.pins).forEach(function (id) { if (ids.indexOf(id) < 0) delete st.pins[id]; }); if (how) how.draw(); },
    fit: function () { fitted = true; if (how) how.fit(); },
    draw: function () { if (how) how.draw(); },
    plain: function () { gone = true; show(Plain(box, st)); }
  };
  box._fmap = me;
  return me;
}
/* metres between two places */
function metres(a, b) {
  var r = Math.PI / 180, h = Math.pow(Math.sin((b.lat - a.lat) * r / 2), 2) + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.pow(Math.sin((b.lng - a.lng) * r / 2), 2);
  return 12742000 * Math.asin(Math.sqrt(h));
}
window.FATMAN_MAP = { make: make, metres: metres };
})();
