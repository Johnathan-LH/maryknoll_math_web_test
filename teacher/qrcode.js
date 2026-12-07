/* Classroom Live Tracker V0.1 — Zero-dependency QR Code SVG Generator (ISO/IEC 18004, Level L, V1-V14) */
var CLTQrCode = (function () {
  'use strict';

  // GF(256) with primitive polynomial 0x11d (285)
  var GF_EXP = new Array(512);
  var GF_LOG = new Array(256);
  (function initGf() {
    var x = 1;
    for (var i = 0; i < 255; i++) {
      GF_EXP[i] = x;
      GF_LOG[x] = i;
      x <<= 1;
      if (x & 0x100) x ^= 0x11d;
    }
    for (var j = 255; j < 512; j++) {
      GF_EXP[j] = GF_EXP[j - 255];
    }
    GF_LOG[0] = 0;
  })();

  function gfMul(a, b) {
    if (a === 0 || b === 0) return 0;
    return GF_EXP[GF_LOG[a] + GF_LOG[b]];
  }

  function polyMul(p, q) {
    var res = new Array(p.length + q.length - 1);
    for (var i = 0; i < res.length; i++) res[i] = 0;
    for (var j = 0; j < p.length; j++) {
      for (var k = 0; k < q.length; k++) {
        res[j + k] ^= gfMul(p[j], q[k]);
      }
    }
    return res;
  }

  function rsGeneratorPoly(ecLen) {
    var poly = [1];
    for (var i = 0; i < ecLen; i++) {
      poly = polyMul(poly, [1, GF_EXP[i]]);
    }
    return poly;
  }

  function rsComputeEc(dataBytes, ecLen) {
    var gen = rsGeneratorPoly(ecLen);
    var buf = dataBytes.slice();
    for (var i = 0; i < ecLen; i++) buf.push(0);
    for (var j = 0; j < dataBytes.length; j++) {
      var coef = buf[j];
      if (coef !== 0) {
        for (var k = 0; k < gen.length; k++) {
          buf[j + k] ^= gfMul(gen[k], coef);
        }
      }
    }
    return buf.slice(dataBytes.length);
  }

  // Error Correction Level L specs for Versions 1..14
  // [version, dataCapBytes, ecPerBlock, g1Count, g1DataBytes, g2Count, g2DataBytes]
  var L_SPECS = [
    null,
    [1, 19, 7, 1, 19, 0, 0],
    [2, 34, 10, 1, 34, 0, 0],
    [3, 55, 15, 1, 55, 0, 0],
    [4, 80, 20, 1, 80, 0, 0],
    [5, 108, 26, 1, 108, 0, 0],
    [6, 136, 18, 2, 68, 0, 0],
    [7, 156, 20, 2, 78, 0, 0],
    [8, 194, 24, 2, 97, 0, 0],
    [9, 232, 30, 2, 116, 0, 0],
    [10, 274, 18, 2, 68, 2, 69],
    [11, 324, 20, 4, 81, 0, 0],
    [12, 370, 24, 2, 92, 2, 93],
    [13, 428, 26, 4, 107, 0, 0],
    [14, 461, 30, 3, 115, 1, 116]
  ];

  var ALIGN_POS = [
    null,
    [],
    [6, 18],
    [6, 22],
    [6, 26],
    [6, 30],
    [6, 34],
    [6, 22, 38],
    [6, 24, 42],
    [6, 26, 46],
    [6, 28, 50],
    [6, 30, 54],
    [6, 32, 58],
    [6, 34, 62],
    [6, 26, 46, 66]
  ];

  function toUtf8Bytes(str) {
    var s = String(str === undefined || str === null ? '' : str);
    var out = [];
    for (var i = 0; i < s.length; i++) {
      var c = s.charCodeAt(i);
      if (c < 0x80) {
        out.push(c);
      } else if (c < 0x800) {
        out.push(0xc0 | (c >> 6), 0x80 | (c & 0x3f));
      } else if (c >= 0xd800 && c <= 0xdbff && i + 1 < s.length) {
        var c2 = s.charCodeAt(++i);
        var cp = 0x10000 + (((c & 0x3ff) << 10) | (c2 & 0x3ff));
        out.push(
          0xf0 | (cp >> 18),
          0x80 | ((cp >> 12) & 0x3f),
          0x80 | ((cp >> 6) & 0x3f),
          0x80 | (cp & 0x3f)
        );
      } else {
        out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
      }
    }
    return out;
  }

  function pickVersion(byteLen) {
    for (var v = 1; v < L_SPECS.length; v++) {
      var ccBits = v <= 9 ? 8 : 16;
      var headerBits = 4 + ccBits;
      var neededBytes = Math.ceil((headerBits + byteLen * 8) / 8);
      if (neededBytes <= L_SPECS[v][1]) {
        return v;
      }
    }
    throw new Error('QR 資料過長，超過 V14 上限');
  }

  function buildDataCodewords(bytes, version) {
    var spec = L_SPECS[version];
    var cap = spec[1];
    var ccBits = version <= 9 ? 8 : 16;
    var bits = [];

    function pushBits(val, len) {
      for (var i = len - 1; i >= 0; i--) {
        bits.push((val >>> i) & 1);
      }
    }

    // Byte mode = 0100
    pushBits(4, 4);
    pushBits(bytes.length, ccBits);
    for (var i = 0; i < bytes.length; i++) {
      pushBits(bytes[i], 8);
    }

    var maxBits = cap * 8;
    var term = Math.min(4, maxBits - bits.length);
    pushBits(0, term);
    while (bits.length % 8 !== 0) bits.push(0);

    var codewords = [];
    for (var b = 0; b < bits.length; b += 8) {
      var byteVal = 0;
      for (var k = 0; k < 8; k++) {
        byteVal = (byteVal << 1) | bits[b + k];
      }
      codewords.push(byteVal);
    }

    var pads = [0xec, 0x11];
    var pIdx = 0;
    while (codewords.length < cap) {
      codewords.push(pads[pIdx % 2]);
      pIdx += 1;
    }
    return codewords;
  }

  function buildFinalBits(dataCw, version) {
    var spec = L_SPECS[version];
    var ecLen = spec[2];
    var g1Count = spec[3];
    var g1Len = spec[4];
    var g2Count = spec[5];
    var g2Len = spec[6];

    var dataBlocks = [];
    var ecBlocks = [];
    var offset = 0;
    var i;
    for (i = 0; i < g1Count; i++) {
      var blk1 = dataCw.slice(offset, offset + g1Len);
      offset += g1Len;
      dataBlocks.push(blk1);
      ecBlocks.push(rsComputeEc(blk1, ecLen));
    }
    for (i = 0; i < g2Count; i++) {
      var blk2 = dataCw.slice(offset, offset + g2Len);
      offset += g2Len;
      dataBlocks.push(blk2);
      ecBlocks.push(rsComputeEc(blk2, ecLen));
    }

    var out = [];
    var maxDataLen = Math.max(g1Len, g2Len);
    for (i = 0; i < maxDataLen; i++) {
      for (var b = 0; b < dataBlocks.length; b++) {
        if (i < dataBlocks[b].length) out.push(dataBlocks[b][i]);
      }
    }
    for (i = 0; i < ecLen; i++) {
      for (var e = 0; e < ecBlocks.length; e++) {
        out.push(ecBlocks[e][i]);
      }
    }

    var bitStream = [];
    for (i = 0; i < out.length; i++) {
      for (var bit = 7; bit >= 0; bit--) {
        bitStream.push((out[i] >>> bit) & 1);
      }
    }
    // Remainder bits for V2..V6: 7, V14..V20: 3, V7..V13: 0
    var rem = (version >= 2 && version <= 6) ? 7 : (version >= 14 ? 3 : 0);
    for (i = 0; i < rem; i++) bitStream.push(0);
    return bitStream;
  }

  function createEmptyMatrix(size) {
    var m = [];
    var f = [];
    for (var r = 0; r < size; r++) {
      var rowM = [];
      var rowF = [];
      for (var c = 0; c < size; c++) {
        rowM.push(0);
        rowF.push(false);
      }
      m.push(rowM);
      f.push(rowF);
    }
    return { modules: m, isFunc: f, size: size };
  }

  function setFunc(grid, r, c, val) {
    if (r >= 0 && r < grid.size && c >= 0 && c < grid.size) {
      grid.modules[r][c] = val ? 1 : 0;
      grid.isFunc[r][c] = true;
    }
  }

  function drawFinder(grid, topR, leftC) {
    for (var dr = -1; dr <= 7; dr++) {
      for (var dc = -1; dc <= 7; dc++) {
        var r = topR + dr;
        var c = leftC + dc;
        if (r < 0 || r >= grid.size || c < 0 || c >= grid.size) continue;
        var inBox = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
        var val = 0;
        if (inBox) {
          var dist = Math.max(Math.abs(dr - 3), Math.abs(dc - 3));
          val = (dist !== 2) ? 1 : 0;
        }
        setFunc(grid, r, c, val);
      }
    }
  }

  function drawAlignment(grid, centerR, centerC) {
    for (var dr = -2; dr <= 2; dr++) {
      for (var dc = -2; dc <= 2; dc++) {
        var dist = Math.max(Math.abs(dr), Math.abs(dc));
        setFunc(grid, centerR + dr, centerC + dc, dist !== 1 ? 1 : 0);
      }
    }
  }

  function bch15Format(data5) {
    var d = data5 << 10;
    var gen = 0x537;
    for (var i = 4; i >= 0; i--) {
      if (d & (1 << (i + 10))) {
        d ^= (gen << i);
      }
    }
    return ((data5 << 10) | d) ^ 0x5412;
  }

  function bch18Version(ver) {
    var d = ver << 12;
    var gen = 0x1f25;
    for (var i = 5; i >= 0; i--) {
      if (d & (1 << (i + 12))) {
        d ^= (gen << i);
      }
    }
    return (ver << 12) | d;
  }

  function drawFunctionPatterns(grid, version) {
    var sz = grid.size;
    drawFinder(grid, 0, 0);
    drawFinder(grid, 0, sz - 7);
    drawFinder(grid, sz - 7, 0);

    // Timing patterns
    for (var i = 8; i < sz - 8; i++) {
      var bit = (i % 2 === 0) ? 1 : 0;
      setFunc(grid, 6, i, bit);
      setFunc(grid, i, 6, bit);
    }

    // Alignment patterns
    var pos = ALIGN_POS[version];
    for (var rIdx = 0; rIdx < pos.length; rIdx++) {
      for (var cIdx = 0; cIdx < pos.length; cIdx++) {
        var r = pos[rIdx];
        var c = pos[cIdx];
        if ((r === 6 && c === 6) || (r === 6 && c === sz - 7) || (r === sz - 7 && c === 6)) {
          continue;
        }
        drawAlignment(grid, r, c);
      }
    }

    // Dark module
    setFunc(grid, 4 * version + 9, 8, 1);

    // Reserve format info cells
    for (var k = 0; k < 9; k++) {
      if (k !== 6) {
        setFunc(grid, 8, k, 0);
        setFunc(grid, k, 8, 0);
      }
    }
    for (var m = 0; m < 8; m++) {
      setFunc(grid, 8, sz - 1 - m, 0);
      if (m < 7) setFunc(grid, sz - 1 - m, 8, 0);
    }

    // Version info for V >= 7
    if (version >= 7) {
      var vBits = bch18Version(version);
      for (var vi = 0; vi < 18; vi++) {
        var bVal = (vBits >>> vi) & 1;
        var a = Math.floor(vi / 3);
        var b = vi % 3;
        setFunc(grid, a, sz - 11 + b, bVal);
        setFunc(grid, sz - 11 + b, a, bVal);
      }
    }
  }

  function placeDataBits(grid, bits) {
    var sz = grid.size;
    var bitIdx = 0;
    var up = true;
    for (var right = sz - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5;
      for (var step = 0; step < sz; step++) {
        var r = up ? (sz - 1 - step) : step;
        for (var dx = 0; dx < 2; dx++) {
          var c = right - dx;
          if (!grid.isFunc[r][c]) {
            grid.modules[r][c] = bitIdx < bits.length ? bits[bitIdx++] : 0;
          }
        }
      }
      up = !up;
    }
  }

  function maskBit(maskId, r, c) {
    if (maskId === 0) return ((r + c) % 2) === 0;
    if (maskId === 1) return (r % 2) === 0;
    if (maskId === 2) return (c % 3) === 0;
    if (maskId === 3) return ((r + c) % 3) === 0;
    if (maskId === 4) return ((Math.floor(r / 2) + Math.floor(c / 3)) % 2) === 0;
    if (maskId === 5) return (((r * c) % 2) + ((r * c) % 3)) === 0;
    if (maskId === 6) return ((((r * c) % 2) + ((r * c) % 3)) % 2) === 0;
    return ((((r + c) % 2) + ((r * c) % 3)) % 2) === 0;
  }

  function applyFormatInfo(grid, maskId) {
    // EC Level L = 01
    var fmt = bch15Format((1 << 3) | maskId);
    var sz = grid.size;
    for (var i = 0; i <= 5; i++) setFunc(grid, 8, i, (fmt >>> i) & 1);
    setFunc(grid, 8, 7, (fmt >>> 6) & 1);
    setFunc(grid, 8, 8, (fmt >>> 7) & 1);
    setFunc(grid, 7, 8, (fmt >>> 8) & 1);
    for (var j = 9; j < 15; j++) setFunc(grid, 14 - j, 8, (fmt >>> j) & 1);

    for (var k = 0; k < 8; k++) setFunc(grid, 8, sz - 1 - k, (fmt >>> k) & 1);
    for (var m = 8; m < 15; m++) setFunc(grid, sz - 15 + m, 8, (fmt >>> m) & 1);
    setFunc(grid, sz - 8, 8, 1);
  }

  function cloneModules(grid) {
    var out = [];
    for (var r = 0; r < grid.size; r++) out.push(grid.modules[r].slice());
    return out;
  }

  function scoreMask(mods) {
    var sz = mods.length;
    var penalty = 0;
    var r, c;

    // Rule 1: 5+ consecutive same-color modules
    for (r = 0; r < sz; r++) {
      var runR = 1;
      var runC = 1;
      for (c = 1; c < sz; c++) {
        if (mods[r][c] === mods[r][c - 1]) runR++;
        else {
          if (runR >= 5) penalty += 3 + (runR - 5);
          runR = 1;
        }
        if (mods[c][r] === mods[c - 1][r]) runC++;
        else {
          if (runC >= 5) penalty += 3 + (runC - 5);
          runC = 1;
        }
      }
      if (runR >= 5) penalty += 3 + (runR - 5);
      if (runC >= 5) penalty += 3 + (runC - 5);
    }

    // Rule 2: 2x2 blocks
    for (r = 0; r < sz - 1; r++) {
      for (c = 0; c < sz - 1; c++) {
        var v = mods[r][c];
        if (v === mods[r][c + 1] && v === mods[r + 1][c] && v === mods[r + 1][c + 1]) {
          penalty += 3;
        }
      }
    }

    // Rule 3: 1:1:3:1:1 finder-like patterns
    function hasPattern(arr, idx) {
      if (idx + 10 >= arr.length) return false;
      var p1 = arr[idx] === 1 && arr[idx + 1] === 0 && arr[idx + 2] === 1 && arr[idx + 3] === 1 &&
        arr[idx + 4] === 1 && arr[idx + 5] === 0 && arr[idx + 6] === 1 &&
        arr[idx + 7] === 0 && arr[idx + 8] === 0 && arr[idx + 9] === 0 && arr[idx + 10] === 0;
      var p2 = arr[idx] === 0 && arr[idx + 1] === 0 && arr[idx + 2] === 0 && arr[idx + 3] === 0 &&
        arr[idx + 4] === 1 && arr[idx + 5] === 0 && arr[idx + 6] === 1 &&
        arr[idx + 7] === 1 && arr[idx + 8] === 1 && arr[idx + 9] === 0 && arr[idx + 10] === 1;
      return p1 || p2;
    }
    var colArr = new Array(sz);
    for (r = 0; r < sz; r++) {
      for (c = 0; c < sz; c++) colArr[c] = mods[c][r];
      for (c = 0; c <= sz - 11; c++) {
        if (hasPattern(mods[r], c)) penalty += 40;
        if (hasPattern(colArr, c)) penalty += 40;
      }
    }

    // Rule 4: dark ratio
    var dark = 0;
    for (r = 0; r < sz; r++) {
      for (c = 0; c < sz; c++) dark += mods[r][c];
    }
    var pct = (dark * 100) / (sz * sz);
    var k5 = Math.floor(Math.abs(pct - 50) / 5);
    penalty += k5 * 10;

    return penalty;
  }

  function encode(text) {
    var bytes = toUtf8Bytes(text);
    var version = pickVersion(bytes.length);
    var dataCw = buildDataCodewords(bytes, version);
    var finalBits = buildFinalBits(dataCw, version);
    var size = 17 + 4 * version;

    var baseGrid = createEmptyMatrix(size);
    drawFunctionPatterns(baseGrid, version);
    placeDataBits(baseGrid, finalBits);

    var bestModules = null;
    var bestScore = Infinity;

    for (var maskId = 0; maskId < 8; maskId++) {
      var candidate = {
        size: size,
        isFunc: baseGrid.isFunc,
        modules: cloneModules(baseGrid)
      };
      for (var r = 0; r < size; r++) {
        for (var c = 0; c < size; c++) {
          if (!candidate.isFunc[r][c] && maskBit(maskId, r, c)) {
            candidate.modules[r][c] ^= 1;
          }
        }
      }
      applyFormatInfo(candidate, maskId);
      var s = scoreMask(candidate.modules);
      if (s < bestScore) {
        bestScore = s;
        bestModules = candidate.modules;
      }
    }

    return {
      version: version,
      size: size,
      modules: bestModules
    };
  }

  function toSvg(text, sizePx) {
    var qr = encode(text);
    var quiet = 4;
    var viewSize = qr.size + quiet * 2;
    var px = typeof sizePx === 'number' && sizePx > 0 ? sizePx : 260;
    var dParts = [];
    for (var r = 0; r < qr.size; r++) {
      for (var c = 0; c < qr.size; c++) {
        if (qr.modules[r][c]) {
          dParts.push('M' + (c + quiet) + ',' + (r + quiet) + 'h1v1h-1z');
        }
      }
    }
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + viewSize + ' ' + viewSize +
      '" width="' + px + '" height="' + px + '" role="img" aria-label="課堂加入 QR Code" shape-rendering="crispEdges">' +
      '<rect width="' + viewSize + '" height="' + viewSize + '" fill="#ffffff"/>' +
      '<path d="' + dParts.join('') + '" fill="#111827"/>' +
      '</svg>';
  }

  return {
    encode: encode,
    toSvg: toSvg
  };
})();

if (typeof module !== 'undefined' && module.exports) {
  module.exports = CLTQrCode;
}
