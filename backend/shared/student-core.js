/* Classroom Live Tracker V0.1 — Student Core Business Logic
 * Runs unchanged in Node.js, Browser (Demo Mode), and Google Apps Script.
 */
var CLTStudentCore = (function () {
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

  function getPublicAndInternalState(store, cache, sessionId, C) {
    var cacheKey = 'state:' + sessionId;
    if (cache) {
      var cached = cache.get(cacheKey);
      if (cached) {
        try {
          return JSON.parse(cached);
        } catch (e) {
          // ignore malformed cache entry
        }
      }
    }
    var session = store.getSession(sessionId);
    if (!session) return null;
    var stateRow = store.getStateRow(sessionId);
    if (!stateRow) return null;
    var internal = C.parseInternalState(stateRow.section_states_json);
    var publicState = C.toPublicState(session, stateRow, C.DEFAULT_POLL_MS);
    var bundle = {
      session: session,
      stateRow: stateRow,
      internal: internal,
      publicState: publicState
    };
    if (cache) {
      try {
        cache.put(cacheKey, JSON.stringify(bundle), 2);
      } catch (e2) {
        // ignore cache failure
      }
    }
    return bundle;
  }

  function getFreshBundle(store, sessionId, C, cache) {
    var session = store.getSession(sessionId);
    if (!session) return null;
    var stateRow = store.getStateRow(sessionId);
    if (!stateRow) return null;
    var bundle = {
      session: session,
      stateRow: stateRow,
      internal: C.parseInternalState(stateRow.section_states_json),
      publicState: C.toPublicState(session, stateRow, C.DEFAULT_POLL_MS)
    };
    if (cache) {
      try {
        cache.put('state:' + sessionId, JSON.stringify(bundle), 2);
      } catch (e) {
        // ignore
      }
    }
    return bundle;
  }

  function authenticateParticipant(store, cache, cryptoApi, token, sessionId, C) {
    if (typeof token !== 'string' || token.length < 16 || token.length > 128) {
      throw C.AppError(C.ERROR_CODES.INVALID_TOKEN, '無效的學生憑證');
    }
    if (!C.validateId(sessionId)) {
      throw C.AppError(C.ERROR_CODES.INVALID_REQUEST, '無效的課堂編號');
    }
    var tokenHash = cryptoApi.sha256Hex(token);
    var tokKey = 'tok:' + tokenHash;
    var participant = null;
    if (cache) {
      var cached = cache.get(tokKey);
      if (cached) {
        try {
          participant = JSON.parse(cached);
        } catch (e) {
          participant = null;
        }
      }
    }
    if (!participant) {
      participant = store.findParticipantByTokenHash(tokenHash);
      if (participant && participant.token_hash !== 'RELEASED' && participant.token_hash !== 'RESET' && cache) {
        try {
          // Short un-refreshed TTL (15s) so releaseStudent revokes active sessions promptly
          cache.put(tokKey, JSON.stringify(participant), 15);
        } catch (e2) {
          // ignore
        }
      }
    }
    if (!participant || participant.token_hash === 'RELEASED' || participant.token_hash === 'RESET') {
      throw C.AppError(C.ERROR_CODES.INVALID_TOKEN, '學生身份已失效，請重新加入課堂');
    }
    if (participant.session_id !== sessionId) {
      throw C.AppError(C.ERROR_CODES.INVALID_TOKEN, '憑證與課堂不符');
    }
    return participant;
  }

  function enforceRateLimit(cache, participantId, nowMs, C) {
    if (!cache) return;
    var rlKey = 'rl:' + participantId;
    var prev = cache.get(rlKey);
    if (prev !== null && prev !== undefined) {
      var prevMs = Number(prev);
      if (isFinite(prevMs) && nowMs - prevMs < 1000) {
        throw C.AppError(C.ERROR_CODES.RATE_LIMITED, '同步請求過於頻密，請稍候');
      }
    }
    cache.put(rlKey, String(nowMs), 5);
  }

  function countRecentOnlineTakeovers(store, sessionId, participantId, nowMs, C) {
    if (typeof store.listControlLogs !== 'function') return 0;
    var logs = store.listControlLogs(sessionId) || [];
    var timestamps = [];
    for (var i = 0; i < logs.length; i++) {
      var log = logs[i];
      if (!log || log.target_section !== participantId) continue;
      if (log.action === 'RELEASE_STUDENT' || log.action === 'STUDENT_LEAVE') {
        timestamps = [];
      } else if (log.action === 'STUDENT_TAKEOVER') {
        var ts = log.timestamp ? Date.parse(log.timestamp) : NaN;
        if (isFinite(ts)) {
          timestamps.push(ts);
        }
      }
    }
    var count = 0;
    for (var j = 0; j < timestamps.length; j++) {
      if (nowMs - timestamps[j] <= C.TAKEOVER_WINDOW_MS) {
        count += 1;
      }
    }
    return count;
  }

  function logOnlineConflict(store, cache, cryptoApi, sessionId, existing, publicState, reason, recentTakeovers, nowMs, C) {
    if (typeof store.appendControlLog !== 'function') return;
    var key = 'conflog:' + sessionId + ':' + existing.participant_id;
    if (cache) {
      var cached = cache.get(key);
      if (cached === reason) {
        return;
      }
      cache.put(key, reason, 10);
    }
    store.appendControlLog({
      event_id: 'CL-' + cryptoApi.randomHex(8),
      session_id: sessionId,
      action: 'ONLINE_CONFLICT',
      target_section: existing.participant_id,
      previous_state: existing.student_identifier,
      new_state: JSON.stringify({ reason: reason, recentTakeovers: recentTakeovers }),
      state_version: publicState.stateVersion,
      timestamp: C.formatHkTime(nowMs)
    });
  }

  function readSeenMetaMs(cache, participantId) {
    if (!cache) return 0;
    var rawSeen = cache.get('seen:' + participantId);
    if (!rawSeen) return 0;
    try {
      var parsedSeen = JSON.parse(rawSeen);
      if (parsedSeen && typeof parsedSeen.ms === 'number' && isFinite(parsedSeen.ms)) {
        return parsedSeen.ms;
      }
    } catch (e) {
      // ignore malformed seen cache entry
    }
    return 0;
  }

  function joinSession(payload, adapters) {
    var C = getCommon();
    var store = adapters.store;
    var clock = adapters.clock || { now: function () { return Date.now(); } };
    var cryptoApi = adapters.crypto || C.defaultCrypto();
    var cache = adapters.cache || null;
    var lock = adapters.lock || null;

    if (!payload || typeof payload !== 'object') {
      throw C.AppError(C.ERROR_CODES.INVALID_REQUEST, '請求格式錯誤');
    }
    var joinCode = typeof payload.joinCode === 'string' ? payload.joinCode.trim() : '';
    if (!C.validateJoinCode(joinCode)) {
      throw C.AppError(C.ERROR_CODES.INVALID_REQUEST, '課堂代碼必須為 6 位數字');
    }
    if (!C.validateClassName(payload.className)) {
      throw C.AppError(C.ERROR_CODES.INVALID_STUDENT, '請輸入有效班別（例如 2A）');
    }
    var className = C.normalizeClassName(payload.className);
    var studentNo = C.parseStudentNo(payload.studentNo);
    if (studentNo === null) {
      throw C.AppError(C.ERROR_CODES.INVALID_STUDENT, '學號必須為 01 至 40');
    }
    var activityId = typeof payload.activityId === 'string' ? payload.activityId.trim() : '';
    if (!activityId || activityId.length > 64) {
      throw C.AppError(C.ERROR_CODES.INVALID_REQUEST, '缺少有效的教材識別碼');
    }
    var studentIdentifier = C.formatStudentIdentifier(className, studentNo);

    // Rate limit join attempts: <= 10 attempts per min per joinCode + identifier
    if (cache) {
      var jKey = 'joinrl:' + joinCode + ':' + studentIdentifier;
      var nowMs = clock.now();
      var raw = cache.get(jKey);
      var bucket = { count: 0, resetAt: nowMs + 60000 };
      if (raw) {
        try {
          var parsedBucket = JSON.parse(raw);
          if (parsedBucket && typeof parsedBucket.count === 'number' && typeof parsedBucket.resetAt === 'number') {
            bucket = parsedBucket;
          }
        } catch (e) {
          // ignore malformed rate-limit entry
        }
      }
      if (nowMs > bucket.resetAt) {
        bucket = { count: 0, resetAt: nowMs + 60000 };
      }
      bucket.count += 1;
      cache.put(jKey, JSON.stringify(bucket), 60);
      if (bucket.count > 10) {
        throw C.AppError(C.ERROR_CODES.RATE_LIMITED, '嘗試加入次數過多，請一分鐘後再試');
      }
    }

    var session = store.getSessionByJoinCode(joinCode);
    if (!session) {
      throw C.AppError(C.ERROR_CODES.SESSION_NOT_FOUND, '找不到對應的課堂代碼');
    }
    if (session.status === 'ENDED') {
      throw C.AppError(C.ERROR_CODES.SESSION_ENDED, '此課堂已經結束');
    }
    if (C.normalizeClassName(session.class_name) !== className) {
      throw C.AppError(C.ERROR_CODES.INVALID_STUDENT, '班別與課堂不符（本課堂班別為 ' + session.class_name + '）');
    }
    if (String(session.activity_id) !== activityId) {
      throw C.AppError(C.ERROR_CODES.ACTIVITY_MISMATCH, '此課堂代碼對應其他教材（' + session.activity_id + '）');
    }

    return withOptionalLock(lock, function () {
      var stateRow = store.getStateRow(session.session_id);
      if (!stateRow) {
        throw C.AppError(C.ERROR_CODES.SERVER_ERROR, '找不到課堂控制狀態');
      }
      var internal = C.parseInternalState(stateRow.section_states_json);
      var publicState = C.toPublicState(session, stateRow, C.DEFAULT_POLL_MS);
      var nowMs = clock.now();
      var nowStr = C.formatHkTime(nowMs);
      var existing = store.findParticipant(session.session_id, studentIdentifier);
      if (existing && existing.token_hash !== 'RELEASED') {
        var existingToken = typeof payload.existingToken === 'string' ? payload.existingToken : '';
        if (existingToken && cryptoApi.sha256Hex(existingToken) === existing.token_hash) {
          var prevSeenMs = readSeenMetaMs(cache, existing.participant_id);
          if (!cache || nowMs - prevSeenMs >= 20000) {
            store.updateParticipantSeen(session.session_id, existing.participant_id, nowStr, publicState.stateVersion);
          }
          if (cache) {
            cache.put('seen:' + existing.participant_id, JSON.stringify({ ms: nowMs, ack: publicState.stateVersion }), 30);
          }
          return {
            token: existingToken,
            participantId: existing.participant_id,
            sessionId: session.session_id,
            studentIdentifier: existing.student_identifier,
            state: publicState,
            isExistingParticipant: true
          };
        }

        var cacheSeenMs = readSeenMetaMs(cache, existing.participant_id);
        var sheetSeenMs = existing.last_seen_at ? Date.parse(existing.last_seen_at) : 0;
        var lastActiveMs = Math.max(cacheSeenMs || 0, isFinite(sheetSeenMs) ? sheetSeenMs : 0);
        var isIdle = !lastActiveMs || (nowMs - lastActiveMs) >= C.IDLE_TAKEOVER_MS;

        if (isIdle) {
          var idleToken = cryptoApi.randomHex(32);
          var idleTokenHash = cryptoApi.sha256Hex(idleToken);
          var oldIdleHash = existing.token_hash;
          store.setParticipantTokenHash(session.session_id, existing.participant_id, idleTokenHash);
          store.updateParticipantSeen(session.session_id, existing.participant_id, nowStr, publicState.stateVersion);
          if (cache) {
            cache.remove('tok:' + oldIdleHash);
            cache.remove('rl:' + existing.participant_id);
            cache.put('seen:' + existing.participant_id, JSON.stringify({ ms: nowMs, ack: publicState.stateVersion }), 30);
          }
          return {
            token: idleToken,
            participantId: existing.participant_id,
            sessionId: session.session_id,
            studentIdentifier: existing.student_identifier,
            state: publicState,
            takeover: 'IDLE',
            isExistingParticipant: true
          };
        }

        var recentTakeovers = countRecentOnlineTakeovers(store, session.session_id, existing.participant_id, nowMs, C);
        if (!internal.allowOnlineTakeover) {
          logOnlineConflict(store, cache, cryptoApi, session.session_id, existing, publicState, 'TEACHER_APPROVAL_ONLY', recentTakeovers, nowMs, C);
          throw C.AppError(
            C.ERROR_CODES.STUDENT_ALREADY_JOINED,
            '此學號已在另一裝置上線中，已通知老師，請等待老師點擊放行後重試',
            { canTakeover: false, reason: 'TEACHER_APPROVAL_ONLY' }
          );
        }
        if (recentTakeovers >= C.MAX_ONLINE_TAKEOVERS_PER_WINDOW) {
          logOnlineConflict(store, cache, cryptoApi, session.session_id, existing, publicState, 'TAKEOVER_LOCKED', recentTakeovers, nowMs, C);
          throw C.AppError(
            C.ERROR_CODES.STUDENT_ALREADY_JOINED,
            '此學號已在另一裝置上線中，且短時間內已多次接管，已暫停自助接管並通知老師，請等待老師點擊放行',
            { canTakeover: false, reason: 'TAKEOVER_LOCKED' }
          );
        }
        if (!payload.forceTakeover) {
          logOnlineConflict(store, cache, cryptoApi, session.session_id, existing, publicState, 'ONLINE_CONFLICT', recentTakeovers, nowMs, C);
          throw C.AppError(
            C.ERROR_CODES.STUDENT_ALREADY_JOINED,
            '此學號已在另一裝置上線中。若確定這是你的學號，請按「確認接管」登入（原裝置將自動登出），或通知老師點擊放行。',
            {
              canTakeover: true,
              reason: 'ONLINE_CONFLICT',
              remainingTakeovers: C.MAX_ONLINE_TAKEOVERS_PER_WINDOW - recentTakeovers
            }
          );
        }

        var takeoverToken = cryptoApi.randomHex(32);
        var takeoverTokenHash = cryptoApi.sha256Hex(takeoverToken);
        var oldHash = existing.token_hash;
        store.setParticipantTokenHash(session.session_id, existing.participant_id, takeoverTokenHash);
        store.updateParticipantSeen(session.session_id, existing.participant_id, nowStr, publicState.stateVersion);
        if (cache) {
          cache.remove('tok:' + oldHash);
          cache.remove('rl:' + existing.participant_id);
          cache.put('seen:' + existing.participant_id, JSON.stringify({ ms: nowMs, ack: publicState.stateVersion }), 30);
          cache.remove('conflog:' + session.session_id + ':' + existing.participant_id);
        }
        if (typeof store.appendControlLog === 'function') {
          store.appendControlLog({
            event_id: 'CL-' + cryptoApi.randomHex(8),
            session_id: session.session_id,
            action: 'STUDENT_TAKEOVER',
            target_section: existing.participant_id,
            previous_state: existing.student_identifier,
            new_state: JSON.stringify({ count: recentTakeovers + 1 }),
            state_version: publicState.stateVersion,
            timestamp: nowStr
          });
        }
        return {
          token: takeoverToken,
          participantId: existing.participant_id,
          sessionId: session.session_id,
          studentIdentifier: existing.student_identifier,
          state: publicState,
          takeover: 'ONLINE',
          isExistingParticipant: true
        };
      }

      var token = cryptoApi.randomHex(32);
      var tokenHash = cryptoApi.sha256Hex(token);
      var participantId = existing ? existing.participant_id : ('P-' + cryptoApi.randomHex(8));
      var isExistingParticipant = Boolean(existing && existing.token_hash === 'RELEASED');

      if (isExistingParticipant) {
        store.setParticipantTokenHash(session.session_id, existing.participant_id, tokenHash);
        store.updateParticipantSeen(session.session_id, existing.participant_id, nowStr, publicState.stateVersion);
        if (cache) {
          cache.remove('rl:' + existing.participant_id);
        }
      } else {
        store.insertParticipant({
          participant_id: participantId,
          session_id: session.session_id,
          student_identifier: studentIdentifier,
          token_hash: tokenHash,
          joined_at: nowStr,
          last_seen_at: nowStr,
          last_acknowledged_state_version: publicState.stateVersion
        });
      }
      if (cache) {
        cache.put('seen:' + participantId, JSON.stringify({ ms: nowMs, ack: publicState.stateVersion }), 30);
      }

      return {
        token: token,
        participantId: participantId,
        sessionId: session.session_id,
        studentIdentifier: studentIdentifier,
        state: publicState,
        isExistingParticipant: isExistingParticipant
      };
    }, 5000);
  }

  function evaluateAnswerBlockers(ans, bundle, serverNowMs, C) {
    var session = bundle.session;
    var stateRow = bundle.stateRow;
    var internal = bundle.internal;

    var blockers = [];
    if (session.status === 'ENDED') {
      blockers.push({
        reason: 'SESSION_ENDED',
        v: (internal.end && internal.end.v) || Number(stateRow.state_version) || 1,
        t: (internal.end && internal.end.t) || 0
      });
    }
    if (stateRow.global_paused === true) {
      blockers.push({
        reason: 'PAUSED',
        v: (internal.pause && internal.pause.v) || Number(stateRow.state_version) || 1,
        t: (internal.pause && internal.pause.t) || 0
      });
    }
    if (internal.sections[ans.sectionId] !== 'OPEN') {
      var ch = internal.changed && internal.changed[ans.sectionId];
      blockers.push({
        reason: 'SECTION_LOCKED',
        v: (ch && ch.v) || Number(stateRow.state_version) || 1,
        t: (ch && ch.t) || 0
      });
    }

    if (blockers.length === 0) {
      return { accepted: true, reason: null };
    }

    var allWithinGrace = true;
    for (var i = 0; i < blockers.length; i++) {
      var b = blockers[i];
      var withinWindow = b.t > 0 && (serverNowMs - b.t) <= C.GRACE_WINDOW_MS;
      var unseenByClient = ans.observedStateVersion < b.v;
      if (!(withinWindow && unseenByClient)) {
        allWithinGrace = false;
        break;
      }
    }

    if (allWithinGrace) {
      return { accepted: true, reason: null };
    }

    return { accepted: false, reason: blockers[0].reason };
  }

  function processSync(payload, adapters) {
    var C = getCommon();
    var store = adapters.store;
    var clock = adapters.clock || { now: function () { return Date.now(); } };
    var cryptoApi = adapters.crypto || C.defaultCrypto();
    var cache = adapters.cache || null;
    var lock = adapters.lock || null;

    if (!payload || typeof payload !== 'object') {
      throw C.AppError(C.ERROR_CODES.INVALID_REQUEST, '請求格式錯誤');
    }
    var nowMs = clock.now();
    var participant = authenticateParticipant(store, cache, cryptoApi, payload.token, payload.sessionId, C);
    enforceRateLimit(cache, participant.participant_id, nowMs, C);

    var answers = payload.answers === undefined ? [] : payload.answers;
    if (!Array.isArray(answers)) {
      throw C.AppError(C.ERROR_CODES.INVALID_REQUEST, 'answers 必須為陣列');
    }
    if (answers.length > C.MAX_ANSWERS_PER_SYNC) {
      throw C.AppError(C.ERROR_CODES.PAYLOAD_TOO_LARGE, '單次最多只可同步 30 筆作答紀錄');
    }

    var bundle = answers.length > 0
      ? getFreshBundle(store, payload.sessionId, C, cache)
      : getPublicAndInternalState(store, cache, payload.sessionId, C);
    if (!bundle) {
      throw C.AppError(C.ERROR_CODES.SESSION_NOT_FOUND, '找不到課堂資料');
    }
    // If student already reports a newer stateVersion than the 3s cached bundle, read fresh state
    if (answers.length === 0 && typeof payload.ackStateVersion === 'number' && payload.ackStateVersion > bundle.publicState.stateVersion) {
      bundle = getFreshBundle(store, payload.sessionId, C, cache) || bundle;
    }

    for (var i = 0; i < answers.length; i++) {
      var vErr = C.validateAnswerRecord(answers[i], bundle.internal.sections);
      if (vErr) {
        throw C.AppError(C.ERROR_CODES.INVALID_REQUEST, '作答格式無效：' + vErr);
      }
    }

    var results = [];
    if (answers.length > 0) {
      results = withOptionalLock(lock, function () {
        // Re-read fresh state inside lock for authoritative server decision
        var freshBundle = getFreshBundle(store, payload.sessionId, C, cache);
        if (!freshBundle) {
          throw C.AppError(C.ERROR_CODES.SESSION_NOT_FOUND, '找不到課堂資料');
        }
        bundle = freshBundle;
        var serverT = clock.now();
        var serverIso = C.formatHkTime(serverT);
        var batchSeen = Object.create(null);
        var toAppend = [];
        var outResults = [];

        for (var k = 0; k < answers.length; k++) {
          var ans = answers[k];
          var evId = ans.eventId;
          var isDup = Boolean(batchSeen[evId]) ||
            Boolean(cache && cache.get('ev:' + evId)) ||
            store.hasEvent(evId);

          if (isDup) {
            batchSeen[evId] = true;
            outResults.push({ eventId: evId, status: 'DUPLICATE' });
            continue;
          }

          var verdict = evaluateAnswerBlockers(ans, freshBundle, serverT, C);
          if (!verdict.accepted) {
            outResults.push({ eventId: evId, status: 'REJECTED', reason: verdict.reason });
            continue;
          }

          batchSeen[evId] = true;
          toAppend.push({
            event_id: evId,
            session_id: freshBundle.session.session_id,
            participant_id: participant.participant_id,
            section_id: ans.sectionId,
            question_id: ans.questionId,
            answer: C.escapeFormula(String(ans.answer)),
            correct: Boolean(ans.correct),
            attempt: ans.attempt,
            duration_ms: Math.round(ans.durationMs),
            client_timestamp: C.escapeFormula(String(ans.clientTimestamp || '')),
            server_timestamp: serverIso,
            observed_state_version: ans.observedStateVersion
          });
          outResults.push({ eventId: evId, status: 'ACCEPTED' });
        }

        if (toAppend.length > 0) {
          store.appendAnswers(toAppend);
          if (cache) {
            for (var m = 0; m < toAppend.length; m++) {
              cache.put('ev:' + toAppend[m].event_id, '1', 21600);
            }
          }
        }
        return outResults;
      }, 5000);
    }

    // Update participant last_seen_at & ack when ack changed or >=20s elapsed,
    // using dedicated seen:<id> cache key (never refreshing tok:<hash> TTL).
    var ackVersion = typeof payload.ackStateVersion === 'number' && Number.isInteger(payload.ackStateVersion)
      ? Math.min(Math.max(0, payload.ackStateVersion), bundle.publicState.stateVersion)
      : 0;
    var seenKey = 'seen:' + participant.participant_id;
    var seenMeta = { ms: 0, ack: Number(participant.last_acknowledged_state_version) || 0 };
    if (cache) {
      var rawSeen = cache.get(seenKey);
      if (rawSeen) {
        try {
          var parsedSeen = JSON.parse(rawSeen);
          if (parsedSeen && typeof parsedSeen.ms === 'number') {
            seenMeta = parsedSeen;
          }
        } catch (eSeen) {
          // ignore
        }
      }
    }
    var prevAck = Math.max(Number(participant.last_acknowledged_state_version) || 0, Number(seenMeta.ack) || 0);
    if (ackVersion > prevAck || !cache || (nowMs - seenMeta.ms >= 20000)) {
      store.updateParticipantSeen(payload.sessionId, participant.participant_id, C.formatHkTime(nowMs), ackVersion);
      if (cache) {
        cache.put(seenKey, JSON.stringify({ ms: nowMs, ack: Math.max(prevAck, ackVersion) }), 30);
      }
    }

    return {
      state: bundle.publicState,
      results: results
    };
  }

  function getOwnProgress(payload, adapters) {
    var C = getCommon();
    var store = adapters.store;
    var clock = adapters.clock || { now: function () { return Date.now(); } };
    var cryptoApi = adapters.crypto || C.defaultCrypto();
    var cache = adapters.cache || null;

    if (!payload || typeof payload !== 'object') {
      throw C.AppError(C.ERROR_CODES.INVALID_REQUEST, '請求格式錯誤');
    }
    var participant = authenticateParticipant(store, cache, cryptoApi, payload.token, payload.sessionId, C);
    enforceRateLimit(cache, participant.participant_id, clock.now(), C);
    var res = store.listAnswers(payload.sessionId, 0, participant.participant_id);
    return {
      participantId: participant.participant_id,
      studentIdentifier: participant.student_identifier,
      answers: res.rows
    };
  }

  function finishActivity(payload, adapters) {
    var C = getCommon();
    var store = adapters.store;
    var syncRes = processSync({
      token: payload && payload.token,
      sessionId: payload && payload.sessionId,
      ackStateVersion: payload && payload.ackStateVersion,
      answers: (payload && payload.answers) || []
    }, adapters);

    var cryptoApi = adapters.crypto || C.defaultCrypto();
    var participant = authenticateParticipant(store, adapters.cache || null, cryptoApi, payload.token, payload.sessionId, C);
    var own = store.listAnswers(payload.sessionId, 0, participant.participant_id).rows;
    var qMap = Object.create(null);
    for (var i = 0; i < own.length; i++) {
      var a = own[i];
      if (!qMap[a.question_id]) {
        qMap[a.question_id] = { correct: Boolean(a.correct) };
      } else if (a.correct) {
        qMap[a.question_id].correct = true;
      }
    }
    var qKeys = Object.keys(qMap);
    var correctCount = 0;
    for (var k = 0; k < qKeys.length; k++) {
      if (qMap[qKeys[k]].correct) correctCount += 1;
    }

    return {
      state: syncRes.state,
      results: syncRes.results,
      summary: {
        answered: qKeys.length,
        correct: correctCount
      }
    };
  }

  function leaveSession(payload, adapters) {
    var C = getCommon();
    var store = adapters.store;
    var clock = adapters.clock || { now: function () { return Date.now(); } };
    var cryptoApi = adapters.crypto || C.defaultCrypto();
    var cache = adapters.cache || null;
    var lock = adapters.lock || null;

    if (!payload || typeof payload !== 'object') {
      throw C.AppError(C.ERROR_CODES.INVALID_REQUEST, '請求格式錯誤');
    }
    var participant = authenticateParticipant(store, cache, cryptoApi, payload.token, payload.sessionId, C);
    var tokenHash = cryptoApi.sha256Hex(payload.token);

    return withOptionalLock(lock, function () {
      var latest = store.findParticipantByTokenHash(tokenHash);
      if (!latest || latest.participant_id !== participant.participant_id || latest.session_id !== payload.sessionId) {
        throw C.AppError(C.ERROR_CODES.INVALID_TOKEN, '學生身份已失效，請重新加入課堂');
      }
      store.setParticipantTokenHash(payload.sessionId, participant.participant_id, 'RELEASED');
      if (cache) {
        cache.remove('tok:' + tokenHash);
        cache.remove('seen:' + participant.participant_id);
        cache.remove('conflog:' + payload.sessionId + ':' + participant.participant_id);
      }
      if (typeof store.appendControlLog === 'function') {
        var stateRow = store.getStateRow(payload.sessionId);
        store.appendControlLog({
          event_id: 'CL-' + cryptoApi.randomHex(8),
          session_id: payload.sessionId,
          action: 'STUDENT_LEAVE',
          target_section: participant.participant_id,
          previous_state: participant.student_identifier,
          new_state: 'RELEASED',
          state_version: stateRow ? Number(stateRow.state_version) || 1 : 1,
          timestamp: C.formatHkTime(clock.now())
        });
      }
      return {
        released: true,
        participantId: participant.participant_id
      };
    }, 5000);
  }

  function handle(action, payload, adapters, meta) {
    var C = getCommon();
    var clock = (adapters && adapters.clock) || { now: function () { return Date.now(); } };
    var nowMs = clock.now();
    try {
      if (!C.checkPayloadSize(payload, meta && meta.rawBytes)) {
        return C.fail(C.ERROR_CODES.PAYLOAD_TOO_LARGE, '請求資料過大（上限 16 KB）', nowMs);
      }
      if (action === 'ping') {
        return C.ok({ service: 'clt-student' }, nowMs);
      }
      if (action === 'joinSession') {
        return C.ok(joinSession(payload, adapters), clock.now());
      }
      if (action === 'leaveSession') {
        return C.ok(leaveSession(payload, adapters), clock.now());
      }
      if (action === 'sync') {
        return C.ok(processSync(payload, adapters), clock.now());
      }
      if (action === 'getOwnProgress') {
        return C.ok(getOwnProgress(payload, adapters), clock.now());
      }
      if (action === 'finishActivity') {
        return C.ok(finishActivity(payload, adapters), clock.now());
      }
      return C.fail(C.ERROR_CODES.UNKNOWN_ACTION, '不支援的操作：' + String(action), nowMs);
    } catch (err) {
      if (err && err.isAppError) {
        return C.fail(err.code, err.message, clock.now(), err.details);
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
  module.exports = CLTStudentCore;
}
