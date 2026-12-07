/* Classroom Live Tracker V0.1 — Google Apps Script Teacher Web App */
/* global CLTCommon, CLTTeacherCore, CLTSheetsStore, PropertiesService, CacheService, LockService, SpreadsheetApp, HtmlService, Session, Utilities */

function getTeacherSpreadsheetId_() {
  var id = PropertiesService.getScriptProperties().getProperty('SPREADSHEET_ID');
  if (!id) {
    throw new Error('尚未設定 Script Property: SPREADSHEET_ID');
  }
  return id;
}

function assertTeacherAuthorized_() {
  var activeEmail = (Session.getActiveUser().getEmail() || '').trim().toLowerCase();
  var expected = (PropertiesService.getScriptProperties().getProperty('TEACHER_EMAIL') || '').trim().toLowerCase();
  if (!expected) {
    expected = (Session.getEffectiveUser().getEmail() || '').trim().toLowerCase();
  }
  if (!activeEmail || !expected || activeEmail !== expected) {
    throw CLTCommon.AppError(CLTCommon.ERROR_CODES.FORBIDDEN, '未獲授權的教師帳戶存取');
  }
}

function makeTeacherAdapters_() {
  var sc = CacheService.getScriptCache();
  var cache = {
    get: function (k) {
      if (typeof k !== 'string' || k.length > 250) return null;
      try { return sc.get(k); } catch (e) { return null; }
    },
    put: function (k, v, ttlSec) {
      if (typeof k !== 'string' || k.length > 250) return;
      try { sc.put(k, String(v), ttlSec || 60); } catch (e) {}
    },
    remove: function (k) {
      if (typeof k !== 'string' || k.length > 250) return;
      try { sc.remove(k); } catch (e) {}
    }
  };
  var store = CLTSheetsStore.create({
    spreadsheetId: getTeacherSpreadsheetId_(),
    cache: cache,
    teacherSingleWriter: true,
    getArchiveInfo: function () {
      var aid = PropertiesService.getScriptProperties().getProperty('ARCHIVE_SPREADSHEET_ID') || '';
      return {
        configured: Boolean(aid),
        url: aid ? ('https://docs.google.com/spreadsheets/d/' + aid + '/edit') : ''
      };
    },
    getOrCreateArchiveSpreadsheet: function () {
      var sp = PropertiesService.getScriptProperties();
      var aid = sp.getProperty('ARCHIVE_SPREADSHEET_ID');
      if (aid) {
        return SpreadsheetApp.openById(aid);
      }
      var newSs = SpreadsheetApp.create('Classroom Live Tracker — 歷史封存');
      sp.setProperty('ARCHIVE_SPREADSHEET_ID', newSs.getId());
      CLTSheetsStore.setupSheets(newSs);
      return newSs;
    }
  });
  return {
    store: store,
    cache: cache,
    lock: {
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
    },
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

function doGet() {
  try {
    assertTeacherAuthorized_();
    return HtmlService.createHtmlOutputFromFile('Dashboard')
      .setTitle('教師課堂控制 Dashboard — Classroom Live Tracker V0.1');
  } catch (err) {
    return HtmlService.createHtmlOutput('<h2>存取被拒絕</h2><p>只限教師帳戶使用此 Dashboard。</p>')
      .setTitle('存取被拒絕');
  }
}

function teacherApi(action, payloadJson) {
  try {
    assertTeacherAuthorized_();
    var raw = (payloadJson === undefined || payloadJson === null) ? '{}' : payloadJson;
    if (typeof raw !== 'string') {
      return JSON.stringify(CLTCommon.fail(CLTCommon.ERROR_CODES.INVALID_REQUEST, 'payload 必須為 JSON 字串', Date.now()));
    }
    if (raw.length > CLTCommon.MAX_PAYLOAD_BYTES) {
      return JSON.stringify(CLTCommon.fail(CLTCommon.ERROR_CODES.PAYLOAD_TOO_LARGE, '請求資料過大（上限 16 KB）', Date.now()));
    }
    var payload = raw ? JSON.parse(raw) : {};
    var res = CLTTeacherCore.handle(action, payload, makeTeacherAdapters_());
    return JSON.stringify(res);
  } catch (err) {
    if (err && err.isAppError) {
      return JSON.stringify(CLTCommon.fail(err.code, err.message, Date.now()));
    }
    var msg = err && err.message ? String(err.message) : '';
    var code = /too many|quota|limit exceeded|rate limit/i.test(msg) ? CLTCommon.ERROR_CODES.QUOTA : CLTCommon.ERROR_CODES.SERVER_ERROR;
    return JSON.stringify(CLTCommon.fail(code, msg || '伺服器發生錯誤', Date.now()));
  }
}

// Run once from Apps Script editor (safe & idempotent to re-run)
function setupSheets() {
  assertTeacherAuthorized_();
  var id = PropertiesService.getScriptProperties().getProperty('SPREADSHEET_ID');
  var ss = id ? SpreadsheetApp.openById(id) : SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) {
    throw new Error('請先設定 Script Property SPREADSHEET_ID 或綁定 Google Sheets');
  }
  return CLTSheetsStore.setupSheets(ss);
}

// Run manually from Apps Script editor to archive ended sessions
function archiveEndedSessions() {
  assertTeacherAuthorized_();
  return CLTTeacherCore.handle('archiveEndedSessions', {}, makeTeacherAdapters_());
}

// Optional time-driven trigger entrypoint (runs under deployer authority without active web session)
function archiveEndedSessionsTrigger() {
  return CLTTeacherCore.handle('archiveEndedSessions', {}, makeTeacherAdapters_());
}
