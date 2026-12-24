/* Classroom Live Tracker V0.1 — Shared Common Utilities & Contract Helpers
 * Runs unchanged in Node.js, Browser, and Google Apps Script (V8).
 */
var CLTCommon = (function () {
  'use strict';

  var ERROR_CODES = {
    INVALID_REQUEST: 'INVALID_REQUEST',
    PAYLOAD_TOO_LARGE: 'PAYLOAD_TOO_LARGE',
    UNKNOWN_ACTION: 'UNKNOWN_ACTION',
    SESSION_NOT_FOUND: 'SESSION_NOT_FOUND',
    SESSION_ENDED: 'SESSION_ENDED',
    ACTIVITY_MISMATCH: 'ACTIVITY_MISMATCH',
    INVALID_STUDENT: 'INVALID_STUDENT',
    STUDENT_ALREADY_JOINED: 'STUDENT_ALREADY_JOINED',
    INVALID_TOKEN: 'INVALID_TOKEN',
    RATE_LIMITED: 'RATE_LIMITED',
    BUSY: 'BUSY',
    QUOTA: 'QUOTA',
    SERVER_ERROR: 'SERVER_ERROR',
    FORBIDDEN: 'FORBIDDEN'
  };

  var MAX_PAYLOAD_BYTES = 16384;
  var MAX_ANSWERS_PER_SYNC = 30;
  var GRACE_WINDOW_MS = 10000;
  var DEFAULT_POLL_MS = 3000;
  var IDLE_TAKEOVER_MS = 45000;
  var TAKEOVER_WINDOW_MS = 120000;
  var MAX_ONLINE_TAKEOVERS_PER_WINDOW = 2;

  function ok(data, serverTime) {
    return {
      ok: true,
      data: data === undefined ? {} : data,
      serverTime: typeof serverTime === 'number' ? serverTime : Date.now()
    };
  }

  function fail(code, message, serverTime, details) {
    var errObj = {
      code: code || ERROR_CODES.SERVER_ERROR,
      message: message || '系統發生錯誤，請稍後再試'
    };
    if (details && typeof details === 'object' && !Array.isArray(details)) {
      var keys = Object.keys(details);
      for (var i = 0; i < keys.length; i++) {
        var k = keys[i];
        if (k !== 'code' && k !== 'message') {
          errObj[k] = details[k];
        }
      }
    }
    return {
      ok: false,
      error: errObj,
      serverTime: typeof serverTime === 'number' ? serverTime : Date.now()
    };
  }

  function AppError(code, message, details) {
    var err = new Error(message);
    err.code = code;
    err.isAppError = true;
    err.details = (details && typeof details === 'object' && !Array.isArray(details)) ? details : null;
    return err;
  }

  function formatHkTime(ms) {
    var t = typeof ms === 'number' ? ms : Date.now();
    return new Date(t + 8 * 3600000).toISOString().replace('Z', '+08:00');
  }

  function formatHkCompact(ms) {
    var s = formatHkTime(ms);
    return s.slice(0, 10).replace(/-/g, '') + '-' + s.slice(11, 19).replace(/:/g, '');
  }

  function pad2(n) {
    return n < 10 ? '0' + n : String(n);
  }

  // Pure-JS SHA-256 (UTF-8 aware) for identical behavior in GAS, Browser, Node.
  function sha256Hex(str) {
    var input = String(str === undefined || str === null ? '' : str);
    var bytes = [];
    for (var i = 0; i < input.length; i++) {
      var c = input.charCodeAt(i);
      if (c < 0x80) {
        bytes.push(c);
      } else if (c < 0x800) {
        bytes.push(0xc0 | (c >> 6), 0x80 | (c & 0x3f));
      } else if (c >= 0xd800 && c <= 0xdbff && i + 1 < input.length) {
        var c2 = input.charCodeAt(++i);
        var cp = 0x10000 + (((c & 0x3ff) << 10) | (c2 & 0x3ff));
        bytes.push(
          0xf0 | (cp >> 18),
          0x80 | ((cp >> 12) & 0x3f),
          0x80 | ((cp >> 6) & 0x3f),
          0x80 | (cp & 0x3f)
        );
      } else {
        bytes.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
      }
    }

    var K = [
      0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
      0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
      0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
      0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
      0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
      0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
      0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
      0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
    ];
    var H = [
      0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
      0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19
    ];

    var bitLen = bytes.length * 8;
    bytes.push(0x80);
    while ((bytes.length % 64) !== 56) bytes.push(0);
    var hi = Math.floor(bitLen / 0x100000000);
    var lo = bitLen >>> 0;
    bytes.push((hi >>> 24) & 0xff, (hi >>> 16) & 0xff, (hi >>> 8) & 0xff, hi & 0xff);
    bytes.push((lo >>> 24) & 0xff, (lo >>> 16) & 0xff, (lo >>> 8) & 0xff, lo & 0xff);

    function rotr(x, n) {
      return (x >>> n) | (x << (32 - n));
    }

    var w = new Array(64);
    for (var offset = 0; offset < bytes.length; offset += 64) {
      for (var t = 0; t < 16; t++) {
        var j = offset + t * 4;
        w[t] = ((bytes[j] << 24) | (bytes[j + 1] << 16) | (bytes[j + 2] << 8) | bytes[j + 3]) >>> 0;
      }
      for (t = 16; t < 64; t++) {
        var s0 = rotr(w[t - 15], 7) ^ rotr(w[t - 15], 18) ^ (w[t - 15] >>> 3);
        var s1 = rotr(w[t - 2], 17) ^ rotr(w[t - 2], 19) ^ (w[t - 2] >>> 10);
        w[t] = (w[t - 16] + s0 + w[t - 7] + s1) >>> 0;
      }
      var a = H[0], b = H[1], c0 = H[2], d = H[3], e = H[4], f = H[5], g = H[6], h = H[7];
      for (t = 0; t < 64; t++) {
        var S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
        var ch = (e & f) ^ ((~e) & g);
        var temp1 = (h + S1 + ch + K[t] + w[t]) >>> 0;
        var S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
        var maj = (a & b) ^ (a & c0) ^ (b & c0);
        var temp2 = (S0 + maj) >>> 0;
        h = g;
        g = f;
        f = e;
        e = (d + temp1) >>> 0;
        d = c0;
        c0 = b;
        b = a;
        a = (temp1 + temp2) >>> 0;
      }
      H[0] = (H[0] + a) >>> 0;
      H[1] = (H[1] + b) >>> 0;
      H[2] = (H[2] + c0) >>> 0;
      H[3] = (H[3] + d) >>> 0;
      H[4] = (H[4] + e) >>> 0;
      H[5] = (H[5] + f) >>> 0;
      H[6] = (H[6] + g) >>> 0;
      H[7] = (H[7] + h) >>> 0;
    }

    var out = '';
    for (i = 0; i < 8; i++) {
      out += ('00000000' + H[i].toString(16)).slice(-8);
    }
    return out;
  }

  function defaultRandomHex(byteCount) {
    var n = byteCount || 16;
    if (typeof crypto !== 'undefined' && crypto && typeof crypto.getRandomValues === 'function') {
      var arr = new Uint8Array(n);
      crypto.getRandomValues(arr);
      var hex = '';
      for (var i = 0; i < arr.length; i++) {
        hex += ('0' + arr[i].toString(16)).slice(-2);
      }
      return hex;
    }
    var out = '';
    for (var k = 0; k < n; k++) {
      out += ('0' + Math.floor(Math.random() * 256).toString(16)).slice(-2);
    }
    return out;
  }

  function defaultCrypto() {
    return {
      sha256Hex: sha256Hex,
      randomHex: defaultRandomHex
    };
  }

  function escapeFormula(val) {
    var s = String(val === undefined || val === null ? '' : val);
    var trimmed = s.replace(/^\s+|\s+$/g, '');
    if (!trimmed) return s;
    if (/^[=+\-@]/.test(trimmed) && !/^[+-]?\d+(\.\d+)?$/.test(trimmed)) {
      return "'" + s;
    }
    if (/^[\t\r\n]/.test(s)) {
      return "'" + s;
    }
    return s;
  }

  function normalizeClassName(name) {
    if (typeof name !== 'string') return '';
    return name.trim().toUpperCase();
  }

  function parseStudentNo(val) {
    var n;
    if (typeof val === 'number') {
      n = val;
    } else if (typeof val === 'string' && /^\d{1,2}$/.test(val.trim())) {
      n = parseInt(val.trim(), 10);
    } else {
      return null;
    }
    if (!Number.isInteger(n) || n < 1 || n > 40) return null;
    return n;
  }

  function formatStudentIdentifier(className, studentNo) {
    return normalizeClassName(className) + pad2(studentNo);
  }

  function parseInternalState(jsonStr) {
    var parsed;
    try {
      parsed = typeof jsonStr === 'string' ? JSON.parse(jsonStr) : (jsonStr || {});
    } catch (e) {
      parsed = {};
    }
    return {
      sections: parsed.sections && typeof parsed.sections === 'object' ? parsed.sections : { A: 'OPEN', B: 'LOCKED', C: 'LOCKED' },
      changed: parsed.changed && typeof parsed.changed === 'object' ? parsed.changed : {},
      pause: parsed.pause && typeof parsed.pause === 'object' ? parsed.pause : { v: 0, t: 0 },
      end: parsed.end && typeof parsed.end === 'object' ? parsed.end : { v: 0, t: 0 },
      allowOnlineTakeover: parsed.allowOnlineTakeover !== false
    };
  }

  function toPublicState(sessionRow, stateRow, pollMs) {
    var internal = parseInternalState(stateRow.section_states_json);
    var sectionsCopy = {};
    var keys = Object.keys(internal.sections);
    for (var i = 0; i < keys.length; i++) {
      sectionsCopy[keys[i]] = internal.sections[keys[i]];
    }
    return {
      sessionId: sessionRow.session_id,
      sessionStatus: sessionRow.status,
      globalPaused: Boolean(stateRow.global_paused),
      sections: sectionsCopy,
      announcement: stateRow.announcement || '',
      stateVersion: Number(stateRow.state_version) || 1,
      updatedAt: stateRow.updated_at,
      pollMs: typeof pollMs === 'number' ? pollMs : DEFAULT_POLL_MS,
      allowOnlineTakeover: internal.allowOnlineTakeover !== false
    };
  }

  function validateJoinCode(code) {
    return typeof code === 'string' && /^\d{6}$/.test(code.trim());
  }

  function validateClassName(name) {
    return typeof name === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,15}$/.test(name.trim());
  }

  function validateEventId(id) {
    return typeof id === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{7,63}$/.test(id);
  }

  function validateId(id) {
    return typeof id === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(id);
  }

  function validateIsoTimestamp(ts) {
    return typeof ts === 'string' &&
      ts.length <= 40 &&
      /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?(Z|[+-]\d{2}:\d{2})$/.test(ts);
  }

  function validateAnswerRecord(ans, validSections) {
    if (!ans || typeof ans !== 'object') {
      return '作答項目必須為物件';
    }
    if (!validateEventId(ans.eventId)) {
      return '無效的 eventId';
    }
    if (typeof ans.sectionId !== 'string' || !validSections || !Object.prototype.hasOwnProperty.call(validSections, ans.sectionId)) {
      return '無效的 sectionId';
    }
    if (typeof ans.questionId !== 'string' || !/^[A-Z][0-9]{1,2}$/.test(ans.questionId) || ans.questionId.indexOf(ans.sectionId) !== 0) {
      return '無效的 questionId';
    }
    if (ans.answer === undefined || ans.answer === null) {
      return '缺少答案內容';
    }
    var ansStr = String(ans.answer);
    if (ansStr.length === 0 || ansStr.length > 40) {
      return '答案長度須為 1 至 40 字元';
    }
    if (typeof ans.correct !== 'boolean') {
      return 'correct 必須為布林值';
    }
    if (typeof ans.attempt !== 'number' || !Number.isInteger(ans.attempt) || ans.attempt < 1 || ans.attempt > 99) {
      return 'attempt 必須為 1 至 99 的整數';
    }
    if (typeof ans.durationMs !== 'number' || !isFinite(ans.durationMs) || ans.durationMs < 0 || ans.durationMs > 3600000) {
      return 'durationMs 必須為 0 至 3,600,000';
    }
    if (!validateIsoTimestamp(ans.clientTimestamp)) {
      return 'clientTimestamp 格式無效';
    }
    if (typeof ans.observedStateVersion !== 'number' || !Number.isInteger(ans.observedStateVersion) || ans.observedStateVersion < 1) {
      return 'observedStateVersion 無效';
    }
    return null;
  }

  function clone(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  function checkPayloadSize(payload, rawBytes) {
    if (typeof rawBytes === 'number' && rawBytes > MAX_PAYLOAD_BYTES) {
      return false;
    }
    try {
      var serialized = JSON.stringify(payload || {});
      if (serialized.length > MAX_PAYLOAD_BYTES) return false;
    } catch (e) {
      return false;
    }
    return true;
  }

  function createMemoryCache() {
    var map = Object.create(null);
    return {
      get: function (key) {
        var entry = map[key];
        if (!entry) return null;
        if (entry.expiresAt && Date.now() > entry.expiresAt) {
          delete map[key];
          return null;
        }
        return entry.value;
      },
      put: function (key, value, ttlSec) {
        map[key] = {
          value: value,
          expiresAt: ttlSec ? Date.now() + ttlSec * 1000 : 0
        };
      },
      remove: function (key) {
        delete map[key];
      }
    };
  }

  return {
    ERROR_CODES: ERROR_CODES,
    MAX_PAYLOAD_BYTES: MAX_PAYLOAD_BYTES,
    MAX_ANSWERS_PER_SYNC: MAX_ANSWERS_PER_SYNC,
    GRACE_WINDOW_MS: GRACE_WINDOW_MS,
    DEFAULT_POLL_MS: DEFAULT_POLL_MS,
    IDLE_TAKEOVER_MS: IDLE_TAKEOVER_MS,
    TAKEOVER_WINDOW_MS: TAKEOVER_WINDOW_MS,
    MAX_ONLINE_TAKEOVERS_PER_WINDOW: MAX_ONLINE_TAKEOVERS_PER_WINDOW,
    ok: ok,
    fail: fail,
    AppError: AppError,
    formatHkTime: formatHkTime,
    formatHkCompact: formatHkCompact,
    pad2: pad2,
    sha256Hex: sha256Hex,
    defaultRandomHex: defaultRandomHex,
    defaultCrypto: defaultCrypto,
    escapeFormula: escapeFormula,
    normalizeClassName: normalizeClassName,
    parseStudentNo: parseStudentNo,
    formatStudentIdentifier: formatStudentIdentifier,
    parseInternalState: parseInternalState,
    toPublicState: toPublicState,
    validateJoinCode: validateJoinCode,
    validateClassName: validateClassName,
    validateEventId: validateEventId,
    validateId: validateId,
    validateIsoTimestamp: validateIsoTimestamp,
    validateAnswerRecord: validateAnswerRecord,
    clone: clone,
    checkPayloadSize: checkPayloadSize,
    createMemoryCache: createMemoryCache
  };
})();

if (typeof module !== 'undefined' && module.exports) {
  module.exports = CLTCommon;
}
