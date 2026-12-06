/* Classroom Live Tracker V0.1 — Local Demo Mock Backend
 * Runs the EXACT shared backend core (CLTCommon, CLTMemoryStore, CLTStudentCore, CLTTeacherCore)
 * against localStorage, serialized via navigator.locks for same-browser multi-tab safety.
 */
(function (global) {
  'use strict';

  var DB_KEY = 'clt_demo_db_v1';
  var CACHE_KEY = 'clt_demo_cache_v1';

  function loadJson(key) {
    try {
      var raw = global.localStorage.getItem(key);
      return raw ? JSON.parse(raw) : null;
    } catch (e) {
      return null;
    }
  }

  function saveJson(key, obj) {
    global.localStorage.setItem(key, JSON.stringify(obj));
  }

  function createLocalCache() {
    return {
      get: function (key) {
        var bag = loadJson(CACHE_KEY) || {};
        var entry = bag[key];
        if (!entry) return null;
        if (entry.expiresAt && Date.now() > entry.expiresAt) {
          delete bag[key];
          saveJson(CACHE_KEY, bag);
          return null;
        }
        return entry.value;
      },
      put: function (key, value, ttlSec) {
        var bag = loadJson(CACHE_KEY) || {};
        // Prune expired keys opportunistically
        var now = Date.now();
        var keys = Object.keys(bag);
        if (keys.length > 250) {
          for (var i = 0; i < keys.length; i++) {
            if (bag[keys[i]].expiresAt && now > bag[keys[i]].expiresAt) {
              delete bag[keys[i]];
            }
          }
        }
        bag[key] = {
          value: value,
          expiresAt: ttlSec ? now + ttlSec * 1000 : 0
        };
        saveJson(CACHE_KEY, bag);
      },
      remove: function (key) {
        var bag = loadJson(CACHE_KEY) || {};
        delete bag[key];
        saveJson(CACHE_KEY, bag);
      }
    };
  }

  function withDbLock(fn) {
    if (typeof navigator !== 'undefined' && navigator.locks && typeof navigator.locks.request === 'function') {
      return navigator.locks.request('clt-demo-db', function () {
        return fn();
      });
    }
    return Promise.resolve().then(fn);
  }

  function makeAdapters() {
    var store = global.CLTMemoryStore.create({
      load: function () { return loadJson(DB_KEY); },
      save: function (db) { saveJson(DB_KEY, db); }
    });
    return {
      store: store,
      cache: createLocalCache(),
      clock: { now: function () { return Date.now(); } },
      crypto: global.CLTCommon.defaultCrypto()
    };
  }

  function clonePayload(payload) {
    if (payload === undefined || payload === null) return {};
    return JSON.parse(JSON.stringify(payload));
  }

  global.CLTMockBackend = {
    student: function (action, payload) {
      return withDbLock(function () {
        var adapters = makeAdapters();
        var p = clonePayload(payload);
        var rawBytes = JSON.stringify(p).length;
        return global.CLTStudentCore.handle(action, p, adapters, { rawBytes: rawBytes });
      });
    },
    teacher: function (action, payload) {
      return withDbLock(function () {
        var adapters = makeAdapters();
        return global.CLTTeacherCore.handle(action, clonePayload(payload), adapters);
      });
    },
    reset: function () {
      return withDbLock(function () {
        global.localStorage.removeItem(DB_KEY);
        global.localStorage.removeItem(CACHE_KEY);
        return { ok: true };
      });
    },
    dump: function () {
      return withDbLock(function () {
        var adapters = makeAdapters();
        return adapters.store.dump();
      });
    }
  };
})(typeof window !== 'undefined' ? window : globalThis);
