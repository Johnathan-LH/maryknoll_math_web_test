/* Classroom Live Tracker V0.1 — Teacher Core Business Logic
 * Runs unchanged in Node.js, Browser (Demo Mode), and Google Apps Script.
 */
var CLTTeacherCore = (function () {
  'use strict';

  function getCommon() {
    if (typeof CLTCommon !== 'undefined') return CLTCommon;
    return require('./common.js');
  }

  function withOptionalLock(lock, fn, timeoutMs) {
    if (lock && typeof lock.withLock === 'function') {
      return lock.withLock(fn, timeoutMs || 5000);
    }
    return fn();
  }

  function sanitizeParticipant(p) {
    return {
      participant_id: p.participant_id,
      session_id: p.session_id,
      student_identifier: p.student_identifier,
      joined_at: p.joined_at,
      last_seen_at: p.last_seen_at,
      last_acknowledged_state_version: Number(p.last_acknowledged_state_version) || 0,
      is_released: p.token_hash === 'RELEASED'
    };
  }

  function generateUniqueJoinCode(store, cryptoApi) {
    for (var attempt = 0; attempt < 30; attempt++) {
      var hex = cryptoApi.randomHex(4);
      var num = parseInt(hex, 16) % 900000 + 100000;
      var code = String(num);
      var existing = store.getSessionByJoinCode(code);
      if (!existing || existing.status === 'ENDED') {
        return code;
      }
    }
    throw getCommon().AppError(getCommon().ERROR_CODES.SERVER_ERROR, '無法產生不重複的課堂代碼');
  }

  function createSession(payload, adapters) {
    var C = getCommon();
    var store = adapters.store;
    var clock = adapters.clock || { now: function () { return Date.now(); } };
    var cryptoApi = adapters.crypto || C.defaultCrypto();
    var lock = adapters.lock || null;

    var p = payload || {};
    var className = p.className === undefined ? '2A' : p.className;
    if (!C.validateClassName(className)) {
      throw C.AppError(C.ERROR_CODES.INVALID_REQUEST, '班別格式無效');
    }
    className = C.normalizeClassName(className);

    var activityId = typeof p.activityId === 'string' && p.activityId.trim() ? p.activityId.trim() : 'MATH-POC-001';
    var activityVersion = typeof p.activityVersion === 'string' && p.activityVersion.trim() ? p.activityVersion.trim() : '0.1.0';
    var sectionsArr = Array.isArray(p.sections) && p.sections.length > 0 ? p.sections : ['A', 'B', 'C'];

    for (var i = 0; i < sectionsArr.length; i++) {
      if (typeof sectionsArr[i] !== 'string' || !/^[A-Z]$/.test(sectionsArr[i])) {
        throw C.AppError(C.ERROR_CODES.INVALID_REQUEST, 'Section 代碼必須為單一大寫英文字母');
      }
    }

    return withOptionalLock(lock, function () {
      var nowMs = clock.now();
      var nowIso = C.formatHkTime(nowMs);
      var sessionId = 'S-' + C.formatHkCompact(nowMs) + '-' + cryptoApi.randomHex(2);
      var joinCode = generateUniqueJoinCode(store, cryptoApi);

      var sectionsObj = {};
      var changedObj = {};
      for (var k = 0; k < sectionsArr.length; k++) {
        var sec = sectionsArr[k];
        if (k === 0) {
          sectionsObj[sec] = 'OPEN';
        } else {
          sectionsObj[sec] = 'LOCKED';
          changedObj[sec] = { v: 1, t: nowMs };
        }
      }

      var internal = {
        sections: sectionsObj,
        changed: changedObj,
        pause: { v: 0, t: 0 },
        end: { v: 0, t: 0 },
        allowOnlineTakeover: p.allowOnlineTakeover !== false
      };

      var sessionRow = {
        session_id: sessionId,
        join_code: joinCode,
        class_name: className,
        activity_id: activityId,
        activity_version: activityVersion,
        created_at: nowIso,
        ended_at: '',
        status: 'ACTIVE'
      };
      var stateRow = {
        session_id: sessionId,
        global_paused: false,
        section_states_json: JSON.stringify(internal),
        announcement: '',
        state_version: 1,
        updated_at: nowIso
      };

      store.insertSession(sessionRow);
      store.putStateRow(stateRow);
      var publicState = C.toPublicState(sessionRow, stateRow, C.DEFAULT_POLL_MS);

      store.appendControlLog({
        event_id: 'CL-' + cryptoApi.randomHex(8),
        session_id: sessionId,
        action: 'CREATE_SESSION',
        target_section: '',
        previous_state: '',
        new_state: JSON.stringify(publicState),
        state_version: 1,
        timestamp: nowIso
      });

      return {
        session: sessionRow,
        state: publicState
      };
    }, 5000);
  }

  function listSessions(adapters) {
    return {
      sessions: adapters.store.listSessions()
    };
  }

  function computeActiveConflicts(participants, controlLogs) {
    var byPid = Object.create(null);
    for (var i = 0; i < participants.length; i++) {
      var p = participants[i];
      if (!p || p.is_released) continue;
      byPid[p.participant_id] = p;
    }
    var map = Object.create(null);
    var logs = Array.isArray(controlLogs) ? controlLogs : [];
    for (var j = 0; j < logs.length; j++) {
      var log = logs[j];
      if (!log) continue;
      var pid = log.target_section;
      if (!pid || !byPid[pid]) continue;

      if (log.action === 'RELEASE_STUDENT' || log.action === 'STUDENT_LEAVE') {
        delete map[pid];
        continue;
      }

      if (log.action === 'ONLINE_CONFLICT') {
        var meta = {};
        try { meta = JSON.parse(log.new_state || '{}') || {}; } catch (e1) { meta = {}; }
        var entryC = map[pid] || {
          participantId: pid,
          studentIdentifier: byPid[pid].student_identifier,
          status: 'WAITING_RELEASE',
          reason: 'ONLINE_CONFLICT',
          conflictCount: 0,
          takeoverCount: 0,
          lastEventAt: '',
          isReleased: false
        };
        entryC.status = 'WAITING_RELEASE';
        entryC.reason = meta.reason || 'ONLINE_CONFLICT';
        entryC.conflictCount += 1;
        entryC.lastEventAt = log.timestamp || entryC.lastEventAt;
        map[pid] = entryC;
      } else if (log.action === 'STUDENT_TAKEOVER') {
        var metaT = {};
        try { metaT = JSON.parse(log.new_state || '{}') || {}; } catch (e2) { metaT = {}; }
        var entryT = map[pid] || {
          participantId: pid,
          studentIdentifier: byPid[pid].student_identifier,
          status: 'TAKEN_OVER',
          reason: 'STUDENT_TAKEOVER',
          conflictCount: 0,
          takeoverCount: 0,
          lastEventAt: '',
          isReleased: false
        };
        entryT.status = 'TAKEN_OVER';
        entryT.reason = 'STUDENT_TAKEOVER';
        entryT.takeoverCount = Math.max(entryT.takeoverCount + 1, Number(metaT.count) || 0);
        entryT.lastEventAt = log.timestamp || entryT.lastEventAt;
        map[pid] = entryT;
      }
    }
    var keys = Object.keys(map);
    var out = [];
    for (var k = 0; k < keys.length; k++) {
      out.push(map[keys[k]]);
    }
    out.sort(function (a, b) {
      if (a.status !== b.status) {
        return a.status === 'WAITING_RELEASE' ? -1 : 1;
      }
      return String(b.lastEventAt || '').localeCompare(String(a.lastEventAt || ''));
    });
    return out;
  }

  function getDashboard(payload, adapters) {
    var C = getCommon();
    var store = adapters.store;
    if (!payload || !C.validateId(payload.sessionId)) {
      throw C.AppError(C.ERROR_CODES.INVALID_REQUEST, '無效的課堂編號');
    }
    var session = store.getSession(payload.sessionId);
    if (!session) {
      throw C.AppError(C.ERROR_CODES.SESSION_NOT_FOUND, '找不到指定課堂');
    }
    var stateRow = store.getStateRow(payload.sessionId);
    if (!stateRow) {
      throw C.AppError(C.ERROR_CODES.SERVER_ERROR, '找不到課堂控制狀態');
    }
    var participantsRaw = store.listParticipants(payload.sessionId);
    var participants = [];
    for (var i = 0; i < participantsRaw.length; i++) {
      if (participantsRaw[i].token_hash !== 'RESET') {
        participants.push(sanitizeParticipant(participantsRaw[i]));
      }
    }
    var cursor = typeof payload.answersCursor === 'number' && payload.answersCursor >= 0 ? payload.answersCursor : 0;
    var ansPage = store.listAnswers(payload.sessionId, cursor);
    var controlLogs = typeof store.listControlLogs === 'function' ? store.listControlLogs(payload.sessionId) : [];

    return {
      session: session,
      state: C.toPublicState(session, stateRow, C.DEFAULT_POLL_MS),
      participants: participants,
      answers: ansPage.rows,
      cursor: ansPage.cursor,
      conflicts: computeActiveConflicts(participants, controlLogs)
    };
  }

  function setSectionState(payload, adapters) {
    var C = getCommon();
    var store = adapters.store;
    var clock = adapters.clock || { now: function () { return Date.now(); } };
    var cryptoApi = adapters.crypto || C.defaultCrypto();
    var lock = adapters.lock || null;

    if (!payload || !C.validateId(payload.sessionId) || !payload.sections || typeof payload.sections !== 'object') {
      throw C.AppError(C.ERROR_CODES.INVALID_REQUEST, '請提供有效的課堂編號與 Section 狀態');
    }

    return withOptionalLock(lock, function () {
      var session = store.getSession(payload.sessionId);
      if (!session) throw C.AppError(C.ERROR_CODES.SESSION_NOT_FOUND, '找不到指定課堂');
      if (session.status === 'ENDED') throw C.AppError(C.ERROR_CODES.SESSION_ENDED, '課堂已結束，無法更改設定');
      var stateRow = store.getStateRow(payload.sessionId);
      var internal = C.parseInternalState(stateRow.section_states_json);
      var prevPublic = C.toPublicState(session, stateRow, C.DEFAULT_POLL_MS);

      var keys = Object.keys(payload.sections);
      var changedKeys = [];
      var nowMs = clock.now();
      var nextVersion = (Number(stateRow.state_version) || 1) + 1;

      for (var i = 0; i < keys.length; i++) {
        var sec = keys[i];
        var nextVal = payload.sections[sec];
        if (!Object.prototype.hasOwnProperty.call(internal.sections, sec)) {
          throw C.AppError(C.ERROR_CODES.INVALID_REQUEST, '未知的 Section：' + sec);
        }
        if (nextVal !== 'OPEN' && nextVal !== 'LOCKED') {
          throw C.AppError(C.ERROR_CODES.INVALID_REQUEST, 'Section 狀態必須為 OPEN 或 LOCKED');
        }
        if (internal.sections[sec] !== nextVal) {
          internal.sections[sec] = nextVal;
          changedKeys.push(sec);
          if (nextVal === 'LOCKED') {
            internal.changed[sec] = { v: nextVersion, t: nowMs };
          }
        }
      }

      if (changedKeys.length === 0) {
        return { state: prevPublic };
      }

      var nowIso = C.formatHkTime(nowMs);
      var newStateRow = {
        session_id: payload.sessionId,
        global_paused: Boolean(stateRow.global_paused),
        section_states_json: JSON.stringify(internal),
        announcement: stateRow.announcement || '',
        state_version: nextVersion,
        updated_at: nowIso
      };
      store.putStateRow(newStateRow);
      var newPublic = C.toPublicState(session, newStateRow, C.DEFAULT_POLL_MS);

      store.appendControlLog({
        event_id: 'CL-' + cryptoApi.randomHex(8),
        session_id: payload.sessionId,
        action: 'SET_SECTION_STATE',
        target_section: changedKeys.join(','),
        previous_state: JSON.stringify(prevPublic),
        new_state: JSON.stringify(newPublic),
        state_version: nextVersion,
        timestamp: nowIso
      });

      return { state: newPublic };
    }, 5000);
  }

  function setGlobalPause(payload, adapters) {
    var C = getCommon();
    var store = adapters.store;
    var clock = adapters.clock || { now: function () { return Date.now(); } };
    var cryptoApi = adapters.crypto || C.defaultCrypto();
    var lock = adapters.lock || null;

    if (!payload || !C.validateId(payload.sessionId) || typeof payload.paused !== 'boolean') {
      throw C.AppError(C.ERROR_CODES.INVALID_REQUEST, '請提供有效的課堂編號與暫停狀態');
    }

    return withOptionalLock(lock, function () {
      var session = store.getSession(payload.sessionId);
      if (!session) throw C.AppError(C.ERROR_CODES.SESSION_NOT_FOUND, '找不到指定課堂');
      if (session.status === 'ENDED') throw C.AppError(C.ERROR_CODES.SESSION_ENDED, '課堂已結束');
      var stateRow = store.getStateRow(payload.sessionId);
      var prevPublic = C.toPublicState(session, stateRow, C.DEFAULT_POLL_MS);

      if (Boolean(stateRow.global_paused) === payload.paused) {
        return { state: prevPublic };
      }

      var nowMs = clock.now();
      var nowIso = C.formatHkTime(nowMs);
      var nextVersion = (Number(stateRow.state_version) || 1) + 1;
      var internal = C.parseInternalState(stateRow.section_states_json);
      if (payload.paused) {
        internal.pause = { v: nextVersion, t: nowMs };
      }

      var newStateRow = {
        session_id: payload.sessionId,
        global_paused: payload.paused,
        section_states_json: JSON.stringify(internal),
        announcement: stateRow.announcement || '',
        state_version: nextVersion,
        updated_at: nowIso
      };
      store.putStateRow(newStateRow);
      var newPublic = C.toPublicState(session, newStateRow, C.DEFAULT_POLL_MS);

      store.appendControlLog({
        event_id: 'CL-' + cryptoApi.randomHex(8),
        session_id: payload.sessionId,
        action: payload.paused ? 'PAUSE_ALL' : 'RESUME_ALL',
        target_section: 'ALL',
        previous_state: JSON.stringify(prevPublic),
        new_state: JSON.stringify(newPublic),
        state_version: nextVersion,
        timestamp: nowIso
      });

      return { state: newPublic };
    }, 5000);
  }

  function setAnnouncement(payload, adapters) {
    var C = getCommon();
    var store = adapters.store;
    var clock = adapters.clock || { now: function () { return Date.now(); } };
    var cryptoApi = adapters.crypto || C.defaultCrypto();
    var lock = adapters.lock || null;

    if (!payload || !C.validateId(payload.sessionId) || typeof payload.text !== 'string') {
      throw C.AppError(C.ERROR_CODES.INVALID_REQUEST, '請提供有效的課堂編號與公告內容');
    }
    var text = payload.text.trim();
    if (text.length > 200) {
      throw C.AppError(C.ERROR_CODES.INVALID_REQUEST, '教師公告不可超過 200 字');
    }

    return withOptionalLock(lock, function () {
      var session = store.getSession(payload.sessionId);
      if (!session) throw C.AppError(C.ERROR_CODES.SESSION_NOT_FOUND, '找不到指定課堂');
      if (session.status === 'ENDED') throw C.AppError(C.ERROR_CODES.SESSION_ENDED, '課堂已結束');
      var stateRow = store.getStateRow(payload.sessionId);
      var prevPublic = C.toPublicState(session, stateRow, C.DEFAULT_POLL_MS);

      if ((stateRow.announcement || '') === text) {
        return { state: prevPublic };
      }

      var nowMs = clock.now();
      var nowIso = C.formatHkTime(nowMs);
      var nextVersion = (Number(stateRow.state_version) || 1) + 1;

      var newStateRow = {
        session_id: payload.sessionId,
        global_paused: Boolean(stateRow.global_paused),
        section_states_json: stateRow.section_states_json,
        announcement: text,
        state_version: nextVersion,
        updated_at: nowIso
      };
      store.putStateRow(newStateRow);
      var newPublic = C.toPublicState(session, newStateRow, C.DEFAULT_POLL_MS);

      store.appendControlLog({
        event_id: 'CL-' + cryptoApi.randomHex(8),
        session_id: payload.sessionId,
        action: 'SET_ANNOUNCEMENT',
        target_section: '',
        previous_state: JSON.stringify(prevPublic),
        new_state: JSON.stringify(newPublic),
        state_version: nextVersion,
        timestamp: nowIso
      });

      return { state: newPublic };
    }, 5000);
  }

  function endSession(payload, adapters) {
    var C = getCommon();
    var store = adapters.store;
    var clock = adapters.clock || { now: function () { return Date.now(); } };
    var cryptoApi = adapters.crypto || C.defaultCrypto();
    var lock = adapters.lock || null;

    if (!payload || !C.validateId(payload.sessionId)) {
      throw C.AppError(C.ERROR_CODES.INVALID_REQUEST, '請提供有效的課堂編號');
    }

    return withOptionalLock(lock, function () {
      var session = store.getSession(payload.sessionId);
      if (!session) throw C.AppError(C.ERROR_CODES.SESSION_NOT_FOUND, '找不到指定課堂');
      var stateRow = store.getStateRow(payload.sessionId);
      var prevPublic = C.toPublicState(session, stateRow, C.DEFAULT_POLL_MS);

      if (session.status === 'ENDED') {
        return { session: session, state: prevPublic };
      }

      var nowMs = clock.now();
      var nowIso = C.formatHkTime(nowMs);
      var nextVersion = (Number(stateRow.state_version) || 1) + 1;
      var internal = C.parseInternalState(stateRow.section_states_json);
      internal.end = { v: nextVersion, t: nowMs };

      var updatedSession = store.updateSession(payload.sessionId, {
        status: 'ENDED',
        ended_at: nowIso
      });
      var newStateRow = {
        session_id: payload.sessionId,
        global_paused: Boolean(stateRow.global_paused),
        section_states_json: JSON.stringify(internal),
        announcement: stateRow.announcement || '',
        state_version: nextVersion,
        updated_at: nowIso
      };
      store.putStateRow(newStateRow);
      var newPublic = C.toPublicState(updatedSession, newStateRow, C.DEFAULT_POLL_MS);

      store.appendControlLog({
        event_id: 'CL-' + cryptoApi.randomHex(8),
        session_id: payload.sessionId,
        action: 'END_SESSION',
        target_section: 'ALL',
        previous_state: JSON.stringify(prevPublic),
        new_state: JSON.stringify(newPublic),
        state_version: nextVersion,
        timestamp: nowIso
      });

      return {
        session: updatedSession,
        state: newPublic
      };
    }, 5000);
  }

  function setJoinPolicy(payload, adapters) {
    var C = getCommon();
    var store = adapters.store;
    var clock = adapters.clock || { now: function () { return Date.now(); } };
    var cryptoApi = adapters.crypto || C.defaultCrypto();
    var lock = adapters.lock || null;

    if (!payload || !C.validateId(payload.sessionId) || typeof payload.allowOnlineTakeover !== 'boolean') {
      throw C.AppError(C.ERROR_CODES.INVALID_REQUEST, '請提供有效的課堂編號與接管政策設定');
    }

    return withOptionalLock(lock, function () {
      var session = store.getSession(payload.sessionId);
      if (!session) throw C.AppError(C.ERROR_CODES.SESSION_NOT_FOUND, '找不到指定課堂');
      if (session.status === 'ENDED') throw C.AppError(C.ERROR_CODES.SESSION_ENDED, '課堂已結束');
      var stateRow = store.getStateRow(payload.sessionId);
      var internal = C.parseInternalState(stateRow.section_states_json);
      var prevPublic = C.toPublicState(session, stateRow, C.DEFAULT_POLL_MS);

      if (Boolean(internal.allowOnlineTakeover) === payload.allowOnlineTakeover) {
        return { state: prevPublic };
      }

      internal.allowOnlineTakeover = payload.allowOnlineTakeover;
      var nowMs = clock.now();
      var nowIso = C.formatHkTime(nowMs);
      var nextVersion = (Number(stateRow.state_version) || 1) + 1;

      var newStateRow = {
        session_id: payload.sessionId,
        global_paused: Boolean(stateRow.global_paused),
        section_states_json: JSON.stringify(internal),
        announcement: stateRow.announcement || '',
        state_version: nextVersion,
        updated_at: nowIso
      };
      store.putStateRow(newStateRow);
      var newPublic = C.toPublicState(session, newStateRow, C.DEFAULT_POLL_MS);

      store.appendControlLog({
        event_id: 'CL-' + cryptoApi.randomHex(8),
        session_id: payload.sessionId,
        action: 'SET_JOIN_POLICY',
        target_section: 'JOIN_POLICY',
        previous_state: JSON.stringify({ allowOnlineTakeover: prevPublic.allowOnlineTakeover }),
        new_state: JSON.stringify({ allowOnlineTakeover: newPublic.allowOnlineTakeover }),
        state_version: nextVersion,
        timestamp: nowIso
      });

      return { state: newPublic };
    }, 5000);
  }

  function releaseStudent(payload, adapters) {
    var C = getCommon();
    var store = adapters.store;
    var clock = adapters.clock || { now: function () { return Date.now(); } };
    var cryptoApi = adapters.crypto || C.defaultCrypto();
    var cache = adapters.cache || null;
    var lock = adapters.lock || null;

    if (!payload || !C.validateId(payload.sessionId) || !C.validateId(payload.participantId)) {
      throw C.AppError(C.ERROR_CODES.INVALID_REQUEST, '請提供有效的課堂編號與學生識別碼');
    }
    var resetProgress = Boolean(payload.resetProgress);
    var newHash = resetProgress ? 'RESET' : 'RELEASED';

    return withOptionalLock(lock, function () {
      var session = store.getSession(payload.sessionId);
      if (!session) throw C.AppError(C.ERROR_CODES.SESSION_NOT_FOUND, '找不到指定課堂');
      var prevParticipant = typeof store.getParticipantById === 'function'
        ? store.getParticipantById(payload.sessionId, payload.participantId)
        : null;
      var oldHash = prevParticipant ? prevParticipant.token_hash : '';
      var ok = store.setParticipantTokenHash(payload.sessionId, payload.participantId, newHash);
      if (!ok) {
        throw C.AppError(C.ERROR_CODES.INVALID_STUDENT, '找不到該學生紀錄');
      }
      if (cache) {
        if (oldHash && oldHash !== 'RELEASED' && oldHash !== 'RESET') {
          cache.remove('tok:' + oldHash);
        }
        cache.remove('seen:' + payload.participantId);
        cache.remove('conflog:' + payload.sessionId + ':' + payload.participantId);
      }
      var stateRow = store.getStateRow(payload.sessionId);
      store.appendControlLog({
        event_id: 'CL-' + cryptoApi.randomHex(8),
        session_id: payload.sessionId,
        action: 'RELEASE_STUDENT',
        target_section: payload.participantId,
        previous_state: prevParticipant ? prevParticipant.student_identifier : '',
        new_state: newHash,
        state_version: stateRow ? Number(stateRow.state_version) || 1 : 1,
        timestamp: C.formatHkTime(clock.now())
      });
      return { released: true, participantId: payload.participantId, resetProgress: resetProgress };
    }, 5000);
  }

  function getSessionReport(payload, adapters) {
    var C = getCommon();
    var store = adapters.store;
    if (!payload || !C.validateId(payload.sessionId)) {
      throw C.AppError(C.ERROR_CODES.INVALID_REQUEST, '無效的課堂編號');
    }
    var session = store.getSession(payload.sessionId);
    if (!session) throw C.AppError(C.ERROR_CODES.SESSION_NOT_FOUND, '找不到指定課堂');
    var stateRow = store.getStateRow(payload.sessionId);
    var participantsRaw = store.listParticipants(payload.sessionId);
    var participants = [];
    for (var i = 0; i < participantsRaw.length; i++) {
      if (participantsRaw[i].token_hash !== 'RESET') {
        participants.push(sanitizeParticipant(participantsRaw[i]));
      }
    }
    var answers = store.listAnswers(payload.sessionId, 0).rows;
    return {
      session: session,
      state: C.toPublicState(session, stateRow, C.DEFAULT_POLL_MS),
      participants: participants,
      answers: answers
    };
  }

  function getStorageStats(adapters) {
    var store = adapters.store;
    if (typeof store.getStorageStats === 'function') {
      return store.getStorageStats();
    }
    var sessions = store.listSessions();
    var active = 0;
    var ended = 0;
    for (var i = 0; i < sessions.length; i++) {
      if (sessions[i].status === 'ENDED') ended += 1;
      else active += 1;
    }
    return {
      sessions: sessions.length,
      activeSessions: active,
      endedSessions: ended,
      participants: 0,
      answers: 0,
      controlLogs: 0,
      archiveConfigured: false,
      archiveSpreadsheetUrl: ''
    };
  }

  function archiveEndedSessions(payload, adapters) {
    var C = getCommon();
    var store = adapters.store;
    var lock = adapters.lock || null;
    if (typeof store.archiveEndedSessions !== 'function') {
      throw C.AppError(C.ERROR_CODES.SERVER_ERROR, '目前儲存引擎不支援封存功能');
    }
    return withOptionalLock(lock, function () {
      var sessions = store.listSessions();
      var endedIds = [];
      for (var i = 0; i < sessions.length; i++) {
        if (sessions[i].status !== 'ENDED') {
          throw C.AppError(C.ERROR_CODES.INVALID_REQUEST, '目前尚有進行中的課堂，請先結束所有進行中課堂後再封存歷史資料。');
        }
        endedIds.push(sessions[i].session_id);
      }
      if (payload && Array.isArray(payload.sessionIds) && payload.sessionIds.length > 0) {
        var wanted = Object.create(null);
        for (var j = 0; j < payload.sessionIds.length; j++) {
          wanted[String(payload.sessionIds[j])] = true;
        }
        endedIds = endedIds.filter(function (id) { return Boolean(wanted[id]); });
      }
      if (endedIds.length === 0) {
        throw C.AppError(C.ERROR_CODES.INVALID_REQUEST, '目前沒有可封存的已結束課堂');
      }
      return store.archiveEndedSessions(endedIds);
    }, 10000);
  }

  function handle(action, payload, adapters) {
    var C = getCommon();
    var clock = (adapters && adapters.clock) || { now: function () { return Date.now(); } };
    var nowMs = clock.now();
    try {
      if (action === 'createSession') {
        return C.ok(createSession(payload, adapters), clock.now());
      }
      if (action === 'listSessions') {
        return C.ok(listSessions(adapters), clock.now());
      }
      if (action === 'getDashboard') {
        return C.ok(getDashboard(payload, adapters), clock.now());
      }
      if (action === 'setSectionState') {
        return C.ok(setSectionState(payload, adapters), clock.now());
      }
      if (action === 'setGlobalPause') {
        return C.ok(setGlobalPause(payload, adapters), clock.now());
      }
      if (action === 'setAnnouncement') {
        return C.ok(setAnnouncement(payload, adapters), clock.now());
      }
      if (action === 'endSession') {
        return C.ok(endSession(payload, adapters), clock.now());
      }
      if (action === 'setJoinPolicy') {
        return C.ok(setJoinPolicy(payload, adapters), clock.now());
      }
      if (action === 'releaseStudent') {
        return C.ok(releaseStudent(payload, adapters), clock.now());
      }
      if (action === 'getSessionReport') {
        return C.ok(getSessionReport(payload, adapters), clock.now());
      }
      if (action === 'getStorageStats') {
        return C.ok(getStorageStats(adapters), clock.now());
      }
      if (action === 'archiveEndedSessions') {
        return C.ok(archiveEndedSessions(payload, adapters), clock.now());
      }
      return C.fail(C.ERROR_CODES.UNKNOWN_ACTION, '不支援的教師操作：' + String(action), nowMs);
    } catch (err) {
      if (err && err.isAppError) {
        return C.fail(err.code, err.message, clock.now());
      }
      var msg = err && err.message ? String(err.message) : '';
      if (/too many|quota|limit exceeded|rate limit/i.test(msg)) {
        return C.fail(C.ERROR_CODES.QUOTA, 'Google 服務使用量暫時達上限，請稍後再試', clock.now());
      }
      return C.fail(C.ERROR_CODES.SERVER_ERROR, '伺服器發生錯誤：' + msg, clock.now());
    }
  }

  return {
    handle: handle
  };
})();

if (typeof module !== 'undefined' && module.exports) {
  module.exports = CLTTeacherCore;
}
