/* FATMAN — the map on the till's Delivery tab and on the riders' page (26 Dec 2026).
   Google Maps when the server has a browser key for it (GOOGLE_MAPS_BROWSER_KEY); without one, or when Google cannot be
   reached, our own drawing over Mapbox street and satellite tiles when there is a Mapbox public token ({ mapbox: 'pk...' }),
   else free OpenStreetMap streets and Esri's satellite picture (no key). The credit is always shown.

     var m = FATMAN_MAP.make(element, { key: '...' , onClick: function (place) {} });
     m.area([[lat, lng], ...], onChange)   the delivery area; with onChange its corners can be dragged
     m.pin('rider:1', { lat, lng, kind: 'rider'|'home'|'shop'|'corner', text, old, acc, color, drag: function (place) {} })
     m.pin('b1', { lat, lng, kind: 'bike', color, heading, text, old, glide: true })
                                           a rider on a motorbike, facing the way they go (heading in degrees, 0 is
                                           north); with glide it slides to its new place instead of jumping
     m.keep(['rider:1', ...])              takes every other pin away
     m.lines({ id: { pts: [[lat, lng], ...], color, dash } })   roads drawn as lines; dash for a planned one
     m.route([[lat, lng], ...])            one road, blue
     m.focus(id)                           goes close to one pin
     m.fit()                               shows everything
   opt.onPin(id) is told when a pin is tapped. FATMAN_MAP.bike is the motorbike drawing, for use outside the map. */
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
var ESRI_ = 'https://server.arcgisonline.com/ArcGIS/rest/services/';   /* Esri satellite tiles; credit 'Powered by Esri' is shown */
var LOOK = { shop: '#F5C538', home: '#D62E38', rider: '#141414', corner: '#fff' };
/* a rider on a motorbike with the food box behind them, facing right, in white, about 24 px wide around 0 0 */
var BIKE = '<g transform="translate(-12 -12)" fill="none" stroke="#fff" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round">' +
  '<circle cx="5.2" cy="18.2" r="3.2"/><circle cx="18.8" cy="18.2" r="3.2"/>' +
  '<path d="M2.6 14.8h10.2l2.6-5.6M15.4 9.2l3.4 9M13.8 7.6h3.6"/>' +
  '<rect x="1.4" y="7.6" width="5.8" height="5" rx="1" fill="#fff" stroke="none"/>' +
  '<circle cx="10.6" cy="3.9" r="2.5" fill="#fff" stroke="none"/>' +
  '<path d="M10 7.1l-1 5.2 3.8.7.9 2.2M10.3 8.4l4.8.5" stroke-width="2.3"/></g>';
var GREY = '#8C877B';
function bikeSvg(o, r) {   /* the round badge: the motorbike turned to the way it goes, and a small arrow pointing there */
  var c = o.old ? GREY : (o.color || '#141414'), h = o.heading;
  return (h == null ? '' : '<path d="M0 ' + -(r + 14) + 'L7.5 ' + -(r + 3) + 'L0 ' + -(r + 6.5) + 'L-7.5 ' + -(r + 3) + 'Z" fill="' + c + '" stroke="#141414" stroke-width="2" stroke-linejoin="round" transform="rotate(' + Math.round(h) + ')"/>') +
    '<circle r="' + r + '" fill="' + c + '" stroke="#141414" stroke-width="2.5"/>' +
    '<g transform="scale(' + (h != null && h > 180 ? -1 : 1) * r / 16 + ' ' + r / 16 + ')">' + BIKE + '</g>';
}

/* ---- the plain drawing ---- */
function Plain(box, st) {
  var svg = el('svg', { 'class': 'fmap-svg', role: 'img', 'aria-label': 'Map of the delivery area' }), view = null, down = null;
  box.innerHTML = ''; box.appendChild(svg);
  var note = document.createElement('p'); note.className = 'fmap-note'; box.appendChild(note);
  /* streets or satellite; the choice is kept on this device */
  var sat = false; try { sat = localStorage.getItem('fatman_map_sat') === '1'; } catch (e) {}
  var mode = document.createElement('button'); mode.type = 'button'; mode.className = 'fmap-mode'; box.appendChild(mode);
  function look() {
    mode.textContent = sat ? 'Map' : 'Satellite'; mode.setAttribute('aria-label', sat ? 'Show the street map' : 'Show the satellite picture');
    note.innerHTML = st.mapbox ? '© <a href="https://www.mapbox.com/about/maps/" target="_blank" rel="noopener">Mapbox</a> © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> <a href="https://www.mapbox.com/map-feedback/" target="_blank" rel="noopener">Improve this map</a>' + (sat ? ' © Maxar' : '') : sat ? 'Powered by <a href="https://www.esri.com/" target="_blank" rel="noopener">Esri</a> · Imagery © Esri and its partners' : 'Map © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors';
    box.classList.toggle('fmap-sat', sat);
  }
  mode.onclick = function () { sat = !sat; try { localStorage.setItem('fatman_map_sat', sat ? '1' : '0'); } catch (e) {} look(); draw(); };
  look();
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
    view.z = Math.min((s[0] - 70) / Math.max((d - c) * kx(), 0.002), (s[1] - 130) / Math.max(b - a, 0.002));
    draw();
  }
  function draw() {
    svg.innerHTML = '';
    var s = size(); svg.setAttribute('viewBox', '0 0 ' + s[0] + ' ' + s[1]);
    if (!view) { if (st.points().length) { fit(); return; } var t = el('text', { x: s[0] / 2, y: s[1] / 2, 'text-anchor': 'middle', 'class': 'fmap-empty' }, svg); t.textContent = 'Nothing to show yet'; return; }
    /* the streets: free OpenStreetMap tiles, laid where their corners fall on this drawing */
    tiles(s);
    /* a grid of 500 m, so distances can be judged */
    var step = 500 / 111320 * view.z; while (step < 34) step *= 2;
    for (var x = s[0] / 2 % step; x < s[0]; x += step) el('path', { d: 'M' + x + ' 0V' + s[1], 'class': 'fmap-grid' }, svg);
    for (var y = s[1] / 2 % step; y < s[1]; y += step) el('path', { d: 'M0 ' + y + 'H' + s[0], 'class': 'fmap-grid' }, svg);
    if (st.area.length > 1) el('path', { d: 'M' + st.area.map(function (c) { return xy({ lat: c[0], lng: c[1] }).join(' '); }).join('L') + 'Z', 'class': 'fmap-area' }, svg);
    /* the roads: planned ones dotted under the live ones */
    Object.keys(st.lines).sort(function (a, b) { return !!st.lines[b].dash - !!st.lines[a].dash; }).forEach(function (id) {
      var L = st.lines[id]; if (!L.pts || L.pts.length < 2) return;
      var d = 'M' + L.pts.map(function (c) { return xy({ lat: c[0], lng: c[1] }).map(function (v) { return v.toFixed(1); }).join(' '); }).join('L');
      el('path', { d: d, 'class': 'fmap-line-b' + (L.dash ? ' dash' : '') }, svg);
      el('path', { d: d, 'class': 'fmap-line' + (L.dash ? ' dash' : ''), stroke: L.color || '#1F6FEB' }, svg);
    });
    if (st.edit) st.area.forEach(function (c, i) { var p = xy({ lat: c[0], lng: c[1] }); el('circle', { cx: p[0], cy: p[1], r: 9, 'class': 'fmap-corner', 'data-c': i }, svg); });
    /* the riders on top of everything else */
    var ORDER = { corner: 0, shop: 1, home: 2, rider: 3, bike: 4 };
    Object.keys(st.pins).sort(function (a, b) { return (ORDER[st.pins[a].kind] || 0) - (ORDER[st.pins[b].kind] || 0); }).forEach(function (id) {
      var o = st.pins[id], p = xy(o.cur || o), g = el('g', { 'class': 'fmap-pin ' + o.kind + (o.old ? ' old' : '') + (o.drag ? ' drag' : '') + (st.onPin ? ' tap' : ''), transform: 'translate(' + p[0] + ' ' + p[1] + ')', 'data-p': id }, svg);
      if (o.acc) el('circle', { r: Math.max(0, o.acc / 111320 * view.z), 'class': 'fmap-acc' }, g);
      if (o.kind === 'bike') {
        if (!o.old) el('circle', { r: 17, 'class': 'fmap-pulse', fill: o.color || '#141414' }, g);
        var b = el('g', {}, g); b.innerHTML = bikeSvg(o, 17);
        if (o.text) label(g, o.text, 36);
        return;
      }
      el('path', { d: 'M0 0C-5 -9 -13 -14 -13 -23A13 13 0 0 1 13 -23C13 -14 5 -9 0 0Z', fill: o.old ? GREY : o.color || LOOK[o.kind] || '#fff' }, g);
      el('circle', { cy: -23, r: 4.5, fill: o.kind === 'shop' ? '#141414' : '#fff' }, g);
      if (o.text) { var t2 = el('text', { y: 15, 'text-anchor': 'middle' }, g); t2.textContent = o.text; }
    });
  }
  /* a name on a white tag under a rider */
  function label(g, text, y) {
    var t = el('text', { y: y, 'text-anchor': 'middle', 'class': 'fmap-tag-t' }, g); t.textContent = text;
    var w = 0; try { w = t.getComputedTextLength(); } catch (e) {} w = (w || text.length * 7.5) + 16;
    g.insertBefore(el('rect', { x: -w / 2, y: y - 14, width: w, height: 20, rx: 10, 'class': 'fmap-tag' }), t);
  }
  /* one pin to its in-between place while it slides, without drawing the rest again */
  function move(id) {
    var o = st.pins[id], g = view && svg.querySelector('[data-p="' + (window.CSS && CSS.escape ? CSS.escape(id) : id) + '"]');
    if (!o || !g) return; var p = xy(o.cur || o); g.setAttribute('transform', 'translate(' + p[0] + ' ' + p[1] + ')');
  }
  function focus(id) {
    var o = st.pins[id]; if (!o) return;
    if (!view) fit(); if (!view) return;
    view.lat = o.lat; view.lng = o.lng; view.z = Math.max(view.z, 130000); draw();
  }
  function tiles(s) {
    var z = Math.max(3, Math.min(st.mapbox ? 21 : 19, Math.round(Math.log(view.z * kx() * 360 / 256) / Math.LN2))), n = Math.pow(2, z);
    var tx = function (lng) { return (lng + 180) / 360 * n; };
    var ty = function (lat) { var r = lat * Math.PI / 180; return (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * n; };
    var lng = function (x) { return x / n * 360 - 180; };
    var lat = function (y) { return Math.atan(Math.sinh(Math.PI * (1 - 2 * y / n))) * 180 / Math.PI; };
    var nw = place(0, 0), se = place(s[0], s[1]);
    var x0 = Math.floor(tx(nw.lng)), x1 = Math.floor(tx(se.lng)), y0 = Math.floor(ty(nw.lat)), y1 = Math.floor(ty(se.lat));
    if ((x1 - x0 + 1) * (y1 - y0 + 1) > 80) return;
    var g = el('g', { 'class': 'fmap-tiles' }, svg);
    for (var x = x0; x <= x1; x++) for (var y = y0; y <= y1; y++) {
      if (y < 0 || y >= n) continue;
      var a = xy({ lat: lat(y), lng: lng(x) }), b = xy({ lat: lat(y + 1), lng: lng(x + 1) });
      var img = el('image', { x: a[0], y: a[1], width: b[0] - a[0] + 0.5, height: b[1] - a[1] + 0.5, preserveAspectRatio: 'none' }, g);
      var tx_ = ((x % n) + n) % n;
      if (st.mapbox) { img.setAttribute('href', 'https://api.mapbox.com/styles/v1/mapbox/' + (sat ? 'satellite-streets-v12' : 'streets-v12') + '/tiles/256/' + z + '/' + tx_ + '/' + y + '@2x?access_token=' + encodeURIComponent(st.mapbox)); continue; }
      if (!sat) { img.setAttribute('href', 'https://tile.openstreetmap.org/' + z + '/' + tx_ + '/' + y + '.png'); continue; }
      img.setAttribute('href', ESRI_ + 'World_Imagery/MapServer/tile/' + z + '/' + y + '/' + tx_);
      /* road names over the picture */
      var lab = el('image', { x: a[0], y: a[1], width: b[0] - a[0] + 0.5, height: b[1] - a[1] + 0.5, preserveAspectRatio: 'none' }, g);
      lab.setAttribute('href', ESRI_ + 'Reference/World_Transportation/MapServer/tile/' + z + '/' + y + '/' + tx_);
    }
  }
  function at(ev) { var r = svg.getBoundingClientRect(); return [ev.clientX - r.left, ev.clientY - r.top]; }
  svg.addEventListener('pointerdown', function (ev) {
    if (!view) return;
    var p = at(ev), pin = ev.target.closest && ev.target.closest('[data-p]'), c = ev.target.getAttribute('data-c');
    down = { x: p[0], y: p[1], moved: false, lat: view.lat, lng: view.lng, hit: pin ? pin.getAttribute('data-p') : null };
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
    else if (!d.moved && d.hit && st.onPin) st.onPin(d.hit);
    else if (!d.moved && st.onClick) { var p = at(ev); st.onClick(place(p[0], p[1])); }
  });
  svg.addEventListener('pointercancel', function () { down = null; });
  /* drawn again when the box changes size, so nothing is stretched or shifted */
  if (window.ResizeObserver) { var was = ''; new ResizeObserver(function () { var s = size().join(); if (s !== was) { was = s; if (view) draw(); } }).observe(box); }
  svg.addEventListener('wheel', function (ev) { ev.preventDefault(); scale(ev.deltaY < 0 ? 1.2 : 1 / 1.2); }, { passive: false });
  return { draw: draw, fit: fit, move: move, focus: focus };
}

/* ---- Google Maps ---- */
function Real(box, st) {
  var G = window.google.maps, first = st.points()[0] || { lat: 30.3, lng: 69.3 };   /* the whole of Pakistan until something is set */
  box.innerHTML = '<div class="fmap-g"></div>';
  var map = new G.Map(box.firstChild, { center: first, zoom: st.points().length ? 14 : 5, streetViewControl: false, mapTypeControl: false, fullscreenControl: true, gestureHandling: 'greedy' });
  var poly = null, pins = {}, areaNow = '', lines = {};
  map.addListener('click', function (ev) { if (st.onClick) st.onClick({ lat: +ev.latLng.lat().toFixed(6), lng: +ev.latLng.lng().toFixed(6) }); });
  function icon(o) {
    if (o.kind === 'bike') return { url: 'data:image/svg+xml;charset=UTF-8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="60" height="60" viewBox="-30 -30 60 60">' + bikeSvg(o, 17) + '</svg>'), anchor: new G.Point(30, 30), labelOrigin: new G.Point(30, 64) };
    return { path: 'M0 0C-5 -9 -13 -14 -13 -23A13 13 0 0 1 13 -23C13 -14 5 -9 0 0Z', fillColor: o.old ? GREY : o.color || LOOK[o.kind] || '#fff', fillOpacity: 1, strokeColor: '#141414', strokeWeight: 2, labelOrigin: new G.Point(0, 12) }; }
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
    Object.keys(lines).forEach(function (id) { if (!st.lines[id]) { lines[id].p.setMap(null); delete lines[id]; } });
    Object.keys(st.lines).forEach(function (id) {
      var L = st.lines[id], sig2 = JSON.stringify(L);
      if (lines[id] && lines[id].sig === sig2) return;
      if (lines[id]) lines[id].p.setMap(null);
      var c = L.color || '#1F6FEB';
      lines[id] = { sig: sig2, p: new G.Polyline(Object.assign({ map: map, clickable: false, path: (L.pts || []).map(function (q) { return { lat: q[0], lng: q[1] }; }) },
        L.dash ? { strokeOpacity: 0, icons: [{ icon: { path: 'M 0,-1 0,1', strokeOpacity: 1, strokeColor: c, scale: 3 }, offset: '0', repeat: '12px' }] } : { strokeColor: c, strokeWeight: 5, strokeOpacity: 0.95 })) };
    });
    Object.keys(pins).forEach(function (id) { if (!st.pins[id]) { pins[id].m.setMap(null); if (pins[id].c) pins[id].c.setMap(null); delete pins[id]; } });
    Object.keys(st.pins).forEach(function (id) {
      var o = st.pins[id], p = pins[id], label = o.text ? { text: o.text, color: '#141414', fontWeight: '700', fontSize: '13px' } : null;
      if (!p) {
        p = pins[id] = { m: new G.Marker({ map: map, position: o, draggable: !!o.drag }) };
        p.m.addListener('dragend', function (ev) { var q = st.pins[id]; if (!q) return; q.lat = +ev.latLng.lat().toFixed(6); q.lng = +ev.latLng.lng().toFixed(6); if (q.drag) q.drag({ lat: q.lat, lng: q.lng }); });
      } else p.m.setPosition(o);
      p.m.setPosition(o.cur || o); p.m.setIcon(icon(o)); p.m.setLabel(label); p.m.setZIndex(o.kind === 'bike' ? 30 : o.kind === 'home' ? 20 : 10);
      if (st.onPin && !p.tap) { p.tap = true; p.m.addListener('click', function () { if (st.onPin) st.onPin(id); }); }
      if (o.acc) { if (!p.c) p.c = new G.Circle({ map: map, strokeWeight: 1, strokeColor: '#141414', strokeOpacity: 0.4, fillColor: '#141414', fillOpacity: 0.08, clickable: false }); p.c.setCenter(o); p.c.setRadius(o.acc); }
    });
  }
  function fit() {
    var pts = st.points(); if (!pts.length) return;
    if (pts.length === 1) { map.setCenter(pts[0]); map.setZoom(16); return; }
    var b = new G.LatLngBounds(); pts.forEach(function (p) { b.extend(p); }); map.fitBounds(b, 40);
  }
  function move(id) { var o = st.pins[id]; if (o && pins[id]) pins[id].m.setPosition(o.cur || o); }
  function focus(id) { var o = st.pins[id]; if (!o) return; map.setCenter(o); map.setZoom(Math.max(16, map.getZoom() || 0)); }
  return { draw: draw, fit: fit, move: move, focus: focus };
}

function make(box, opt) {
  var st = { area: [], lines: {}, edit: null, pins: {}, onClick: opt.onClick || null, onPin: opt.onPin || null, mapbox: opt.mapbox || '' };
  st.points = function () {
    var road = []; Object.keys(st.lines).forEach(function (id) { road = road.concat(st.lines[id].pts || []); });
    return st.area.concat(road).map(function (c) { return { lat: c[0], lng: c[1] }; }).concat(Object.keys(st.pins).map(function (id) { return { lat: st.pins[id].lat, lng: st.pins[id].lng }; }));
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
  /* many changes in a row are drawn once, on the next frame; a page the browser gives no frames to (some hidden or
     embedded ones) still gets them from a timer */
  var pend = false;
  function frame(cb) { var done = false; function go() { if (!done) { done = true; cb(performance.now()); } } requestAnimationFrame(go); setTimeout(go, 50); }
  function redraw() { if (!how || pend) return; pend = true; frame(function () { pend = false; if (how) how.draw(); }); }
  /* a rider slides from where they were drawn to where they are now */
  function glide(id, was, o) {
    var from = was.cur || { lat: was.lat, lng: was.lng }, t0 = 0, D = 1500;
    if (Math.abs(from.lat - o.lat) + Math.abs(from.lng - o.lng) > 0.02) return;   /* over about 2 km: a jump, not a ride */
    o.cur = { lat: from.lat, lng: from.lng };
    function step(t) {
      if (st.pins[id] !== o || !o.cur) return;
      if (!t0) t0 = t;
      var k = Math.min(1, (t - t0) / D), e = k < 0.5 ? 2 * k * k : 1 - Math.pow(2 - 2 * k, 2) / 2;
      o.cur = { lat: from.lat + (o.lat - from.lat) * e, lng: from.lng + (o.lng - from.lng) * e };
      if (k >= 1) delete o.cur;
      if (how && how.move) how.move(id);
      if (k < 1) frame(step);
    }
    frame(step);
  }
  var me = {
    area: function (pts, onChange) { st.area = (pts || []).map(function (c) { return [c[0], c[1]]; }); st.edit = onChange || null; redraw(); },
    pin: function (id, o) {
      var was = st.pins[id]; st.pins[id] = o;
      if (o.glide && was && (was.cur || was.lat !== o.lat || was.lng !== o.lng)) glide(id, was, o);
      redraw();
    },
    lines: function (all) { st.lines = all || {}; redraw(); },
    route: function (pts) { st.lines = pts && pts.length > 1 ? { route: { pts: pts.map(function (c) { return [c[0], c[1]]; }), color: '#1F6FEB' } } : {}; redraw(); },
    keep: function (ids) { Object.keys(st.pins).forEach(function (id) { if (ids.indexOf(id) < 0) delete st.pins[id]; }); redraw(); },
    focus: function (id) { if (how && how.focus) how.focus(id); },
    fit: function () { fitted = true; if (how) how.fit(); },
    draw: redraw,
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
window.FATMAN_MAP = { make: make, metres: metres, bike: BIKE };
})();
