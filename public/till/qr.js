/* QR code for the receipt, drawn by the till itself: no internet and no outside service needed to print one.
   Byte mode, error level M, versions 1 to 10 (up to 213 characters). window.fmQr(text) gives an SVG string,
   or '' when there is nothing to draw or the text is too long. */
(function () {
  'use strict';
  /* per version: check bytes per block, blocks, data bytes per block, blocks that hold one byte more */
  var LEVEL_M = [null, [10, 1, 16, 0], [16, 1, 28, 0], [26, 1, 44, 0], [18, 2, 32, 0], [24, 2, 43, 0],
    [16, 4, 27, 0], [18, 4, 31, 0], [22, 2, 38, 2], [22, 3, 36, 2], [26, 4, 43, 1]];
  var ALIGN = [null, [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]];
  var EXP = [], LOG = [];
  for (var i = 0, x = 1; i < 255; i++) { EXP[i] = x; LOG[x] = i; x <<= 1; if (x & 256) x ^= 0x11D; }
  function mul(a, b) { return a && b ? EXP[(LOG[a] + LOG[b]) % 255] : 0; }
  function checkBytes(data, n) {
    var gen = [1], rem = [], i, j;
    for (i = 0; i < n; i++) {
      gen.push(0);
      for (j = gen.length - 1; j > 0; j--) gen[j] ^= mul(gen[j - 1], EXP[i]);
    }
    for (i = 0; i < n; i++) rem.push(0);
    data.forEach(function (b) {
      var f = b ^ rem.shift(); rem.push(0);
      for (j = 0; j < n; j++) rem[j] ^= mul(gen[j + 1], f);
    });
    return rem;
  }
  function utf8(s) { return unescape(encodeURIComponent(s)).split('').map(function (c) { return c.charCodeAt(0); }); }
  function capacity(v) { var m = LEVEL_M[v]; return m[1] * m[2] + m[3] * (m[2] + 1); }
  function codewords(bytes, v) {
    var m = LEVEL_M[v], cap = capacity(v), bits = [], data = [], blocks = [], out = [], i, at = 0;
    function put(val, n) { while (n--) bits.push(val >> n & 1); }
    put(4, 4); put(bytes.length, v < 10 ? 8 : 16); bytes.forEach(function (b) { put(b, 8); });
    put(0, Math.min(4, cap * 8 - bits.length));
    while (bits.length % 8) bits.push(0);
    for (i = 0; i < bits.length; i += 8) data.push(parseInt(bits.slice(i, i + 8).join(''), 2));
    for (i = 0; data.length < cap; i++) data.push(i % 2 ? 0x11 : 0xEC);
    for (i = 0; i < m[1] + m[3]; i++) {
      var len = m[2] + (i < m[1] ? 0 : 1), d = data.slice(at, at + len); at += len;
      blocks.push({ d: d, c: checkBytes(d, m[0]) });
    }
    for (i = 0; i <= m[2]; i++) blocks.forEach(function (b) { if (i < b.d.length) out.push(b.d[i]); });
    for (i = 0; i < m[0]; i++) blocks.forEach(function (b) { out.push(b.c[i]); });
    return out;
  }
  function bch(val, poly, n) { var r = val << n, top = n + 5; for (; top >= n; top--) if (r >> top & 1) r ^= poly << (top - n); return val << n | r; }
  var MASK = [
    function (r, c) { return (r + c) % 2 === 0; }, function (r) { return r % 2 === 0; }, function (r, c) { return c % 3 === 0; },
    function (r, c) { return (r + c) % 3 === 0; }, function (r, c) { return ((r >> 1) + Math.floor(c / 3)) % 2 === 0; },
    function (r, c) { return r * c % 2 + r * c % 3 === 0; }, function (r, c) { return (r * c % 2 + r * c % 3) % 2 === 0; },
    function (r, c) { return ((r + c) % 2 + r * c % 3) % 2 === 0; }];
  /* the fixed marks: finders, timing, alignment, version. null is still free for data. */
  function frame(v) {
    var n = 17 + 4 * v, g = [], r, c, i;
    for (r = 0; r < n; r++) { g.push([]); for (c = 0; c < n; c++) g[r].push(null); }
    [[0, 0], [0, n - 7], [n - 7, 0]].forEach(function (p) {
      for (r = -1; r < 8; r++) for (c = -1; c < 8; c++) {
        var y = p[0] + r, z = p[1] + c; if (y < 0 || z < 0 || y >= n || z >= n) continue;
        var ring = Math.max(Math.abs(r - 3), Math.abs(c - 3)); g[y][z] = ring !== 2 && ring < 4;
      }
    });
    for (i = 8; i < n - 8; i++) g[6][i] = g[i][6] = i % 2 === 0;
    ALIGN[v].forEach(function (y) { ALIGN[v].forEach(function (z) {
      if (y < 8 && z < 8 || y < 8 && z > n - 9 || y > n - 9 && z < 8) return;
      for (r = -2; r < 3; r++) for (c = -2; c < 3; c++) g[y + r][z + c] = Math.max(Math.abs(r), Math.abs(c)) !== 1;
    }); });
    if (v > 6) {
      var w = bchVersion(v);
      for (i = 0; i < 18; i++) g[Math.floor(i / 3)][n - 11 + i % 3] = g[n - 11 + i % 3][Math.floor(i / 3)] = !!(w >> i & 1);
    }
    format(g, 0);
    return g;
  }
  function bchVersion(v) { var r = v << 12, t; for (t = 17; t >= 12; t--) if (r >> t & 1) r ^= 0x1F25 << (t - 12); return v << 12 | r; }
  function format(g, mask) {
    var n = g.length, w = bch(mask, 0x537, 10) ^ 0x5412, i;   /* level M is 00, so the mask is the whole value */
    for (i = 0; i < 15; i++) {
      var on = !!(w >> i & 1);
      if (i < 6) g[i][8] = on; else if (i < 8) g[i + 1][8] = on; else g[n - 15 + i][8] = on;
      if (i < 8) g[8][n - 1 - i] = on; else g[8][i < 9 ? 7 : 14 - i] = on;
    }
    g[n - 8][8] = true;
  }
  function penalty(g) {
    var n = g.length, p = 0, dark = 0, r, c;
    function line(get) {
      var run = 0, last = null, s = '';
      for (var k = 0; k < n; k++) {
        var on = get(k); s += on ? 1 : 0;
        if (on === last) { run++; if (run === 5) p += 3; else if (run > 5) p++; } else { last = on; run = 1; }
      }
      for (k = 0; k < n - 10; k++) { var t = s.substr(k, 11); if (t === '10111010000' || t === '00001011101') p += 40; }
    }
    for (r = 0; r < n; r++) { line(function (k) { return g[r][k]; }); line(function (k) { return g[k][r]; }); }
    for (r = 0; r < n; r++) for (c = 0; c < n; c++) {
      if (g[r][c]) dark++;
      if (r && c && g[r][c] === g[r - 1][c] && g[r][c] === g[r][c - 1] && g[r][c] === g[r - 1][c - 1]) p += 3;
    }
    return p + Math.floor(Math.abs(dark * 20 / (n * n) - 10)) * 10;
  }
  function matrix(text) {
    var bytes = utf8(text), v = 1, best = null, low = Infinity;
    while (v < 11 && bytes.length + (v < 10 ? 2 : 3) > capacity(v)) v++;
    if (v > 10) return null;
    var words = codewords(bytes, v), base = frame(v), n = base.length;
    MASK.forEach(function (hit, m) {
      var g = base.map(function (row) { return row.slice(); }), k = 0, up = true;
      for (var c = n - 1; c > 0; c -= 2) {
        if (c === 6) c--;
        for (var s = 0; s < n; s++) for (var d = 0; d < 2; d++) {
          var r = up ? n - 1 - s : s, z = c - d; if (base[r][z] !== null) continue;
          var bit = k < words.length * 8 && !!(words[k >> 3] >> (7 - k % 8) & 1); k++;
          g[r][z] = bit !== hit(r, z);
        }
        up = !up;
      }
      format(g, m);
      var p = penalty(g); if (p < low) { low = p; best = g; }
    });
    return best;
  }
  window.fmQr = function (text) {
    var g = text ? matrix(String(text)) : null; if (!g) return '';
    var n = g.length + 8, d = '';   /* 4 clear modules all round, as scanners expect */
    g.forEach(function (row, r) {
      for (var c = 0; c < row.length; c++) {
        if (!row[c]) continue;
        var from = c; while (c + 1 < row.length && row[c + 1]) c++;
        d += 'M' + (from + 4) + ' ' + (r + 4) + 'h' + (c - from + 1) + 'v1H' + (from + 4) + 'z';
      }
    });
    return '<svg class="qr" viewBox="0 0 ' + n + ' ' + n + '" shape-rendering="crispEdges"><path fill="#000" d="' + d + '"/></svg>';
  };
})();
