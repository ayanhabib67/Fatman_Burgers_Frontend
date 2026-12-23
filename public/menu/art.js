/* The burger that is the menu: each category is one layer of it. Used by the menu page (/menu/) and by the card that
   lies on the tables (/menu/card.html). Every layer is drawn 400 wide from y 0; h is the room it takes, t the text's line. */
(function () {
'use strict';
var INK = '#161616';
var L = {
  bunT: { h: 112, t: 84, s: 36, svg: '<path fill="#F7C246" d="M30 98Q28 6 200 4 372 6 370 98 370 110 356 110H44Q30 110 30 98Z"/><path fill="none" stroke="#FFE9A8" stroke-linecap="round" d="M52 76Q60 44 92 29"/>' +
    '<g fill="#FFF6DC" stroke="none"><ellipse cx="140" cy="30" rx="8" ry="5" transform="rotate(-20 140 30)"/><ellipse cx="182" cy="20" rx="8" ry="5"/><ellipse cx="226" cy="28" rx="8" ry="5" transform="rotate(14 226 28)"/><ellipse cx="268" cy="24" rx="8" ry="5" transform="rotate(24 268 24)"/><ellipse cx="308" cy="42" rx="8" ry="5" transform="rotate(34 308 42)"/><ellipse cx="116" cy="50" rx="8" ry="5" transform="rotate(12 116 50)"/><ellipse cx="348" cy="76" rx="8" ry="5" transform="rotate(62 348 76)"/></g>' },
  patty: { h: 56, t: 40, s: 31, c: '#FFE9B5', svg: '<path fill="#4A2A1C" d="M26 30Q20 12 40 10 60 2 84 7 120 0 160 5 200 0 244 5 290 0 322 6 352 2 366 12 382 20 374 34 376 48 352 48 320 55 280 50 240 56 200 50 150 56 112 50 70 55 46 48 24 46 26 30Z"/><path fill="none" stroke="#7A4A33" stroke-linecap="round" d="M48 22H78M322 36H350M92 38H104M300 18H312"/>' },
  cheese: { h: 60, t: 36, s: 31, svg: '<path fill="#FFDF3D" d="M28 4H372Q380 4 380 12V34Q380 44 368 44H350Q342 44 340 50 336 60 326 60T312 50Q309 44 300 44H134Q126 44 124 48 121 55 112 55T100 48Q98 44 90 44H34Q20 44 20 34V12Q20 4 28 4Z"/><g fill="#F2BE22" stroke="none"><ellipse cx="54" cy="22" rx="11" ry="7"/><ellipse cx="346" cy="26" rx="12" ry="8"/><ellipse cx="318" cy="15" rx="7" ry="4.5"/><ellipse cx="82" cy="32" rx="7" ry="4.5"/></g>' },
  chicken: { h: 54, t: 39, s: 31, svg: '<path fill="#EE9F45" d="M24 32Q12 20 30 14 40 2 60 9 78 0 98 7 122 0 142 7 168 0 190 7 214 0 236 7 262 0 284 7 308 0 326 9 350 2 362 13 386 18 376 31 384 46 362 46 348 56 328 49 306 57 286 49 262 57 240 49 214 57 192 49 166 57 144 49 122 57 100 49 76 57 58 48 32 52 24 32Z"/><path fill="none" stroke="#B9661B" stroke-linecap="round" d="M50 20L58 24M78 36L86 32M66 34L68 40M338 18L346 22M322 36L330 32M348 36L354 40"/>' },
  lettuce: { h: 52, t: 35, s: 28, svg: '<path fill="#8FCB45" d="M18 22Q14 8 34 10 60 2 90 8 130 0 170 7 210 0 250 7 290 0 330 8 366 2 380 12 392 24 378 34 364 46 348 36 330 52 308 38 288 54 266 38 246 54 224 38 202 54 180 38 160 54 138 38 118 54 96 38 76 52 56 36 40 48 26 36 14 32 18 22Z"/>' },
  tomato: { h: 48, t: 37, s: 30, c: '#fff', svg: '<path fill="#E8242B" d="M40 5H360Q382 5 382 25 382 45 360 45H40Q18 45 18 25 18 5 40 5Z"/><path fill="none" stroke="#FF8D7E" stroke-linecap="round" d="M40 17H88M102 17H110M318 34H360M296 34H304"/>' },
  onion: { h: 44, t: 33, s: 28, svg: '<path fill="#F6E4F2" d="M36 4H364Q380 4 380 22 380 40 364 40H36Q20 40 20 22 20 4 36 4Z"/><path fill="none" stroke="#C78FBD" stroke-linecap="round" d="M38 14H76M326 30H362"/>' },
  bunB: { h: 60, t: 42, s: 33, svg: '<path fill="#F7C246" d="M30 5H370V30Q370 56 332 56H68Q30 56 30 30Z"/>' }
};
/* FatMan looking over the bun. The drawing's eyes and shines are see-through, so white goes behind it. */
var HEAD = '<clipPath id="fmHead"><rect width="480" height="164"/></clipPath><g transform="translate(5 0) scale(.8)"><g fill="#fff"><ellipse cx="208" cy="80" rx="22" ry="20"/><ellipse cx="289" cy="80" rx="22" ry="20"/><ellipse cx="244" cy="90" rx="12" ry="8"/></g>' +
  '<image href="/img/empty.png" width="480" height="480" clip-path="url(#fmHead)"/></g>';
function hand(x, y, turn) {
  var o = '', i; for (i = 0; i < 4; i++) o += '<rect x="' + (i * 14 - 28) + '" y="' + [-9, -13, -12, -6][i] + '" width="15" height="33" rx="7.5"/>';
  return '<g fill="#FEBD88" stroke="' + INK + '" stroke-width="4" transform="translate(' + x + ' ' + y + ') rotate(' + turn + ')">' + o + '</g>';
}
var HANDS = hand(92, 22, -31) + hand(308, 22, 31);
function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return '&#' + c.charCodeAt(0) + ';'; }); }
function layer(kind, label) {
  var d = L[kind];
  return '<g stroke="' + INK + '" stroke-width="5" stroke-linejoin="round">' + d.svg + '</g>' +
    (label ? '<text x="200" y="' + d.t + '" text-anchor="middle" font-size="' + d.s + '" fill="' + (d.c || INK) + '">' + esc(label) + '</text>' : '');
}
/* which layer each category gets: the first is the top bun, the last the bottom bun */
var OWN = { Burgers: 'patty', Fries: 'cheese', Chicken: 'chicken', 'Add-ons': 'lettuce', Drinks: 'tomato' }, SPARE = ['onion', 'cheese', 'lettuce', 'tomato'];
function kinds(cats) {
  var spare = 0;
  return cats.map(function (c, i) { return i === 0 ? 'bunT' : i === cats.length - 1 ? 'bunB' : OWN[c] || SPARE[spare++ % SPARE.length]; });
}
window.FM_ART = { LAYERS: L, HEAD: HEAD, HANDS: HANDS, layer: layer, kinds: kinds, esc: esc, HEAD_H: 94, GAP: 5 };
})();
