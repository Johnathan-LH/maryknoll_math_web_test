/* Classroom Live Tracker V0.1 — Google Apps Script Student Web App */
/* global CLTCommon, CLTStudentCore, CLTSheetsStore, PropertiesService, CacheService, LockService, ContentService, HtmlService, Utilities */

function getStudentSpreadsheetId_() {
  var id = PropertiesService.getScriptProperties().getProperty('SPREADSHEET_ID');
  if (!id) {
    throw new Error('尚未設定 Script Property: SPREADSHEET_ID');
  }
  return id;
}

function makeGasCacheAdapter_() {
  var sc = CacheService.getScriptCache();
  return {
    get: function (k) {
      if (typeof k !== 'string' || k.length > 250) return null;
      try {
        return sc.get(k);
      } catch (e) {
        return null;
      }
    },
    put: function (k, v, ttlSec) {
      if (typeof k !== 'string' || k.length > 250) return;
      try {
        sc.put(k, String(v), ttlSec || 60);
      } catch (e) {
        // ignore cache quota/key errors
      }
    },
    remove: function (k) {
      if (typeof k !== 'string' || k.length > 250) return;
      try {
        sc.remove(k);
      } catch (e) {
        // ignore
      }
    }
  };
}

function makeGasLockAdapter_() {
  return {
    withLock: function (fn, timeoutMs) {
      var lock = LockService.getScriptLock();
      if (!lock.tryLock(timeoutMs || 5000)) {
        throw CLTCommon.AppError(CLTCommon.ERROR_CODES.BUSY, '系統繁忙，請稍後再試');
      }
      try {
        return fn();
      } finally {
        lock.releaseLock();
      }
    }
  };
}

function makeStudentAdapters_() {
  var cache = makeGasCacheAdapter_();
  var store = CLTSheetsStore.create({
    spreadsheetId: getStudentSpreadsheetId_(),
    cache: cache
  });
  return {
    store: store,
    cache: cache,
    lock: makeGasLockAdapter_(),
    clock: { now: function () { return Date.now(); } },
    crypto: {
      sha256Hex: CLTCommon.sha256Hex,
      randomHex: function (bytes) {
        var out = '';
        while (out.length < bytes * 2) {
          out += Utilities.getUuid().replace(/-/g, '');
        }
        return out.slice(0, bytes * 2);
      }
    }
  };
}

function jsonOutput_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function doGet(e) {
  try {
    var params = (e && e.parameter) || {};
    if (params.action === 'ping') {
      return jsonOutput_(CLTCommon.ok({ service: 'clt-student' }, Date.now()));
    }
    if (params.page === 'math-demo') {
      return HtmlService.createHtmlOutputFromFile('MathDemo')
        .setTitle('Math Classroom Lab — 數學互動課堂');
    }
    if (params.page === 'second-demo') {
      return HtmlService.createHtmlOutputFromFile('SecondDemo')
        .setTitle('極簡數學練習（SDK 跨教材驗證）');
    }
    return jsonOutput_(CLTCommon.ok({ service: 'clt-student', hint: 'Use POST or ?page=math-demo' }, Date.now()));
  } catch (err) {
    var msg = err && err.message ? String(err.message) : '';
    var code = /too many|quota/i.test(msg) ? CLTCommon.ERROR_CODES.QUOTA : CLTCommon.ERROR_CODES.SERVER_ERROR;
    return jsonOutput_(CLTCommon.fail(code, msg || '伺服器發生錯誤', Date.now()));
  }
}

function doPost(e) {
  try {
    if (!e || !e.postData || typeof e.postData.contents !== 'string') {
      return jsonOutput_(CLTCommon.fail(CLTCommon.ERROR_CODES.INVALID_REQUEST, '缺少請求內容', Date.now()));
    }
    var rawLen = e.postData.length || e.postData.contents.length;
    if (rawLen > CLTCommon.MAX_PAYLOAD_BYTES) {
      return jsonOutput_(CLTCommon.fail(CLTCommon.ERROR_CODES.PAYLOAD_TOO_LARGE, '請求資料過大（上限 16 KB）', Date.now()));
    }
    var body;
    try {
      body = JSON.parse(e.postData.contents);
    } catch (parseErr) {
      return jsonOutput_(CLTCommon.fail(CLTCommon.ERROR_CODES.INVALID_REQUEST, 'JSON 格式無效', Date.now()));
    }
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return jsonOutput_(CLTCommon.fail(CLTCommon.ERROR_CODES.INVALID_REQUEST, '請求主體必須為 JSON 物件', Date.now()));
    }
    var res = CLTStudentCore.handle(body.action, body.payload, makeStudentAdapters_(), { rawBytes: rawLen });
    return jsonOutput_(res);
  } catch (err) {
    var msg = err && err.message ? String(err.message) : '';
    var code = /too many|quota|limit exceeded|rate limit/i.test(msg) ? CLTCommon.ERROR_CODES.QUOTA : CLTCommon.ERROR_CODES.SERVER_ERROR;
    return jsonOutput_(CLTCommon.fail(code, msg || '伺服器發生錯誤', Date.now()));
  }
}

// Mode B fallback entry via google.script.run
function studentApi(action, payloadJson) {
  try {
    var raw = typeof payloadJson === 'string' ? payloadJson : JSON.stringify(payloadJson || {});
    if (raw.length > CLTCommon.MAX_PAYLOAD_BYTES) {
      return JSON.stringify(CLTCommon.fail(CLTCommon.ERROR_CODES.PAYLOAD_TOO_LARGE, '請求資料過大（上限 16 KB）', Date.now()));
    }
    var payload = raw ? JSON.parse(raw) : {};
    var res = CLTStudentCore.handle(action, payload, makeStudentAdapters_(), { rawBytes: raw.length });
    return JSON.stringify(res);
  } catch (err) {
    var msg = err && err.message ? String(err.message) : '';
    var code = /too many|quota|limit exceeded|rate limit/i.test(msg) ? CLTCommon.ERROR_CODES.QUOTA : CLTCommon.ERROR_CODES.SERVER_ERROR;
    return JSON.stringify(CLTCommon.fail(code, msg || '伺服器發生錯誤', Date.now()));
  }
}
