'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const CLTQrCode = require('../../teacher/qrcode.js');

function checkFinder(modules, topR, leftC) {
  for (let dr = 0; dr < 7; dr++) {
    for (let dc = 0; dc < 7; dc++) {
      const dist = Math.max(Math.abs(dr - 3), Math.abs(dc - 3));
      const expected = dist === 2 ? 0 : 1;
      assert.equal(modules[topR + dr][leftC + dc], expected, `Finder mismatch at (${topR + dr}, ${leftC + dc})`);
    }
  }
}

test('CLTQrCode generates valid matrices and SVG for short and long URLs', () => {
  const shortQr = CLTQrCode.encode('123456');
  assert.equal(shortQr.version, 1);
  assert.equal(shortQr.size, 21);
  checkFinder(shortQr.modules, 0, 0);
  checkFinder(shortQr.modules, 0, shortQr.size - 7);
  checkFinder(shortQr.modules, shortQr.size - 7, 0);

  const longUrl = 'https://example.github.io/classroom-live-tracker-poc/activities/circle-eq.html?code=987654&extra=abcdefghijklmnopqrstuvwxyz0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  const longQr = CLTQrCode.encode(longUrl);
  assert.ok(longQr.version >= 7, 'Expected V7+ to verify 18-bit version info path');
  assert.equal(longQr.size, 17 + 4 * longQr.version);
  checkFinder(longQr.modules, 0, 0);
  checkFinder(longQr.modules, 0, longQr.size - 7);
  checkFinder(longQr.modules, longQr.size - 7, 0);

  const svg = CLTQrCode.toSvg(longUrl, 260);
  assert.ok(svg.startsWith('<svg '));
  assert.ok(svg.includes('width="260"'));
  assert.ok(svg.includes('<path d="M'));
  assert.ok(svg.endsWith('</svg>'));
});
