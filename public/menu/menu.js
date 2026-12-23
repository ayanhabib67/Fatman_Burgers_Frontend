/* The page behind the QR code on the tables. The menu comes from the server, so a price, a deal or an item changed there
   is changed here too. First screen: FatMan with a full tray, and the parts of the menu on the table in front of him. */
(function () {
'use strict';
var ART = window.FM_ART, esc = ART.esc;
var $ = function (id) { return document.getElementById(id); };
var still = window.matchMedia('(prefers-reduced-motion: reduce)');
/* pictures cut out of their background, by the menu's photo key; any other photo is shown in a frame */
var CUT = ('og-single og-double ok-single ok-double sp-single sp-double fries-salted fries-masala fries-peri fries-loaded chicken-strips ' +
  'addon-pickles addon-patty addon-bacon addon-cheese addon-jalapeno drink-soft drink-water drink-slush dessert-cheesecake dessert-brownie').split(' ');
/* what is in it, from the recipe list; an item that is not here just has no line */
var INSIDE = {
  'OG Smash': 'Smashed beef, cheese, onions, tomato, pickles and house sauce.',
  'Oklahoma Smash': 'Smashed beef, cheese, plenty of onions and house sauce.',
  'FatMan Special': 'Smashed beef, cheese, onions, mushroom sauce and house sauce.',
  'FatMan Loaded Fries': 'Beef mince, cheese sauce, jalapenos and house sauce on fries.'
};
var LAYOUT = { Deals: 'deals', Burgers: 'big', Chicken: 'big', 'Add-ons': 'list', Drinks: 'small' };
/* the picture of each part on the first screen; without it, or if the item is gone, the part's first picture */
var FACE = { Burgers: 'sp-double', Fries: 'fries-loaded', Chicken: 'chicken-strips', 'Add-ons': 'addon-bacon', Drinks: 'drink-slush', Dessert: 'dessert-brownie' };
var NOTE = { 'Add-ons': 'Goes on any burger or chicken.' };

function money(n) { return Number(n || 0).toLocaleString('en-US', { maximumFractionDigits: 0 }); }
function slug(s) { return 'm-' + String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-'); }
/* "Chicken Strips, 4 pcs + fries": the part after the comma is a note */
function names(n) { var i = n.indexOf(','); return i < 0 ? [n, ''] : [n.slice(0, i), n.slice(i + 1).trim()]; }

function shake(n) {
  var c = /choc/i.test(n) ? ['#7A4630', '#8F563C'] : /straw/i.test(n) ? ['#F59AB0', '#FBC0CE'] : ['#FFF1CC', '#FFFAEA'];
  var cup = 'M22 76H98L88 182Q87 190 79 190H41Q33 190 32 182Z', top = 'M18 76Q14 60 30 56 28 38 48 38 54 24 70 34 90 32 88 52 106 58 102 76Z', straw = 'M68 40L80 8 90 11 80 44Z';
  var all = '<path d="' + cup + '"/><path d="' + top + '"/><path d="' + straw + '"/>';
  return '<svg class="cut" viewBox="0 0 120 200" aria-hidden="true" stroke-linejoin="round"><g fill="#161616" stroke="#161616" stroke-width="17">' + all + '</g><g fill="#fff" stroke="#fff" stroke-width="12">' + all + '</g>' +
    '<g stroke="#161616" stroke-width="3.5"><path fill="#E8242B" d="' + straw + '"/><path fill="' + c[0] + '" d="' + cup + '"/><path fill="' + c[1] + '" d="' + top + '"/></g><path fill="none" stroke="#fff" stroke-opacity=".6" stroke-width="5" stroke-linecap="round" d="M37 92L43 158"/></svg>';
}
function pic(m) {
  if (/^https:\/\//.test(m.img || '')) return '<img class="framed" src="' + esc(m.img) + '" alt="" loading="lazy">';
  if (!m.i) return /shake/i.test(m.n) ? shake(m.n) : '';
  var key = encodeURIComponent(m.i), cut = CUT.indexOf(m.i) >= 0;
  return '<img class="' + (cut ? 'cut' : 'framed') + '" src="' + (cut ? '/menu/food/' + key + '.webp' : '/img/' + key + '.jpg') + '"' + (cut ? ' data-plain="/img/' + key + '.jpg"' : '') + ' alt="" loading="lazy">';
}
/* a Single and a Double of the same burger are one dish with two sizes */
function dishes(items) {
  var out = [], by = {};
  items.forEach(function (m) {
    var s = /^(.+) (Single|Double|Triple)$/.exec(m.n), base = s ? s[1] : m.n;
    if (!s || !by[base]) { out.push(by[base] = { n: base, sizes: [] }); }
    by[base].sizes.push({ l: s ? s[2] : '', m: m });
  });
  return out;
}
function holds(m) {
  return (m.parts || []).map(function (p) {
    var alt = (p.alt || []).length ? ' (or ' + p.alt.join(' or ') + ')' : '';
    return p.q + ' × ' + names(p.n).join(', ').replace(/, $/, '') + alt;
  });
}
function dish(d, kind, i) {
  var first = d.sizes[0].m, nm = names(d.n), many = d.sizes.length > 1, line = INSIDE[nm[0]] || nm[1], pc = pic(first), id = slug(first.c + ' ' + d.n);
  if (kind === 'deals') return '<li class="deal">' + pc + '<div class="row"><h3>' + esc(nm[0]) + '</h3><b class="price">' + money(first.p) + '</b></div><ul>' +
    holds(first).map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul></li>';
  if (kind === 'list') return '<li>' + '<span class="pic">' + pc + '</span><h3>' + esc(nm[0]) + '</h3><i></i><b class="price">+' + money(first.p) + '</b></li>';
  var price = many
    ? '<fieldset class="sizes"><legend>Size of ' + esc(nm[0]) + '</legend>' + d.sizes.map(function (s, j) {
        return '<label><input type="radio" name="' + id + '" value="' + j + '"' + (j ? '' : ' checked') + '><span>' + s.l + ' <b>' + money(s.m.p) + '</b></span></label>'; }).join('') + '</fieldset>'
    : '<b class="price">' + money(first.p) + '</b>';
  return '<li data-dish="' + id + '"' + (i % 2 ? ' class="flip"' : '') + '><span class="pic">' + pc + '</span><div class="txt"><h3>' + esc(nm[0]) + '</h3>' + (line ? '<p>' + esc(line) + '</p>' : '') + price + '</div></li>';
}

/* one part of the menu, lying on the table: its picture, its name and where its prices start. Deals show what is in one. */
function tile(c, mine, items, i) {
  var low = Math.min.apply(null, mine.map(function (m) { return Number(m.p) || 0; })), pics = [], deals = mine.some(function (m) { return (m.parts || []).length; });
  if (deals) {
    mine.forEach(function (m) {
      var got = (m.parts || []).map(function (p) { return items.filter(function (x) { return x.c === p.c && x.n === p.n && CUT.indexOf(x.i) >= 0; })[0]; }).filter(Boolean).slice(0, 3);
      if (got.length > pics.length) pics = got;
    });
  } else pics = [mine.filter(function (m) { return m.i && m.i === FACE[c]; })[0] || mine.filter(pic)[0]].filter(Boolean);
  var art = pics.map(function (m) { return pic(m).replace(' loading="lazy"', ''); }).join('');
  if (deals) art = '<span>' + art + '</span>';
  return '<a href="#' + slug(c) + '" data-to="' + slug(c) + '" style="--i:' + i + '"' + (deals ? ' class="wide"' : '') + '>' + art + '<b>' + esc(c) + '</b><small>' + (mine.length > 1 ? 'from ' : '') + money(low) + '</small></a>';
}

var spots = [], bigOnes = {};
function draw(items) {
  var cats = [];
  items.forEach(function (m) { if (m && m.n && m.c && cats.indexOf(m.c) < 0) cats.push(m.c); });
  var kinds = ART.kinds(cats), tiles = '', bar = '', html = '';
  cats.forEach(function (c, i) {
    var L = ART.LAYERS[kinds[i]], id = slug(c), mine = items.filter(function (m) { return m.c === c; });
    var kind = LAYOUT[c] || 'pair', list = dishes(mine);
    tiles += tile(c, mine, items, i);
    bar += '<a href="#' + id + '" data-to="' + id + '">' + esc(c) + '</a>';
    list.forEach(function (d) { if (d.sizes.length > 1) bigOnes[slug(c + ' ' + d.n)] = d; });
    html += '<section class="part" id="' + id + '"><h2><span>' + esc(c) + '</span><svg viewBox="0 -4 400 ' + (L.h + 6) + '" aria-hidden="true">' + ART.layer(kinds[i], c) + '</svg></h2>' +
      (NOTE[c] ? '<p class="note">' + NOTE[c] + '</p>' : '') + '<ul class="' + kind + '">' + list.map(function (d, j) { return dish(d, kind, j); }).join('') + '</ul></section>';
  });
  $('tiles').innerHTML = tiles;
  $('top').classList.add('ready');
  $('bar').innerHTML = '<div><a href="#top" data-to="top" class="up" aria-label="Back to the top"><svg viewBox="0 0 34 30" aria-hidden="true"><path fill="#F7C246" d="M3 13Q3 2 17 2T31 13Z"/><path fill="#4A2A1C" d="M2 16H32V20H2Z"/><path fill="#F7C246" d="M3 23H31V25Q31 28 27 28H7Q3 28 3 25Z"/></svg></a>' + bar + '</div>';
  $('menu').innerHTML = html;
  $('hint').hidden = $('again').hidden = true;
  $('tax').hidden = $('end').hidden = false;
  spots = [].slice.call(document.querySelectorAll('.part'));
  if (location.hash && $(location.hash.slice(1))) $(location.hash.slice(1)).scrollIntoView();
  spy();
}
/* the bar shows where in the menu the customer is */
var now = '';
function spy() {
  var id = 'top', line = window.innerHeight * .35;
  $('bar').classList.toggle('show', spots.length > 0 && $('top').getBoundingClientRect().bottom < 60);
  spots.forEach(function (s) { if (s.getBoundingClientRect().top < line) id = s.id; });
  if (id === now) return; now = id;
  [].forEach.call($('bar').querySelectorAll('a'), function (a) {
    var on = a.dataset.to === id && id !== 'top';
    a.classList.toggle('on', on); if (on) a.setAttribute('aria-current', 'true'); else a.removeAttribute('aria-current');
    if (on) { var b = $('bar').firstChild; b.scrollTo({ left: a.offsetLeft - (b.clientWidth - a.offsetWidth) / 2, behavior: still.matches ? 'auto' : 'smooth' }); }
  });
}
var ask = 0;
window.addEventListener('scroll', function () { if (!ask) ask = requestAnimationFrame(function () { ask = 0; spy(); }); }, { passive: true });

document.addEventListener('click', function (e) {
  var a = e.target.closest('a[data-to]'), to = a && $(a.dataset.to); if (!to) return;
  e.preventDefault();
  var go = function () { to.scrollIntoView({ behavior: still.matches ? 'auto' : 'smooth' }); history.replaceState(null, '', a.dataset.to === 'top' ? location.pathname + location.search : '#' + a.dataset.to); };
  if (!$('tiles').contains(a) || still.matches) { go(); return; }
  a.classList.add('go'); setTimeout(go, 190); setTimeout(function () { a.classList.remove('go'); }, 700);
});
document.addEventListener('change', function (e) {
  var li = e.target.closest('[data-dish]'), d = li && bigOnes[li.dataset.dish]; if (!d) return;
  var p = li.querySelector('.pic'); p.innerHTML = pic(d.sizes[Number(e.target.value)].m).replace(' loading="lazy"', '');
  p.classList.remove('hit'); void p.offsetWidth; p.classList.add('hit');
});
/* a cut-out that is missing: the plain photo in a frame */
document.addEventListener('error', function (e) {
  var t = e.target; if (t.tagName !== 'IMG' || !t.closest('#menu,#tiles')) return;
  if (t.dataset.plain) { t.src = t.dataset.plain; delete t.dataset.plain; t.className = 'framed'; } else t.remove();
}, true);

function load() {
  $('again').hidden = true;
  fetch('/api/v1/menu/table', { headers: { Accept: 'application/json' } })
    .then(function (r) { return r.ok ? r.json() : Promise.reject(); })
    .then(function (d) { if (!d.items || !d.items.length) throw 0; draw(d.items); })
    .catch(function () { if (spots.length) return; $('hint').hidden = false; $('hint').textContent = 'The menu did not load. Check your internet, or ask your waiter for it.'; $('again').hidden = false; });
}
$('again').addEventListener('click', function () { $('hint').textContent = 'One second, your menu is coming.'; load(); });
load();
})();
