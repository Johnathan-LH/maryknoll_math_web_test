/* Classroom Live Tracker V0.1 — Universal Student Tracker SDK */
(function (global) {
  'use strict';

  function formatHkNow() {
    return new Date(Date.now() + 8 * 3600000).toISOString().replace('Z', '+08:00');
  }

  function randomHex(bytes) {
    var n = bytes || 8;
    if (global.crypto && typeof global.crypto.getRandomValues === 'function') {
      var arr = new Uint8Array(n);
      global.crypto.getRandomValues(arr);
      var out = '';
      for (var i = 0; i < arr.length; i++) {
        out += ('0' + arr[i].toString(16)).slice(-2);
      }
      return out;
    }
    var hex = '';
    for (var k = 0; k < n; k++) {
      hex += ('0' + Math.floor(Math.random() * 256).toString(16)).slice(-2);
    }
    return hex;
  }

  function createInstance() {
    var cfg = {
      activityId: '',
      activityVersion: '0.1.0',
      sections: [],
      controlPollInterval: 5000,
      answerSyncInterval: 10000,
      controlStaleMs: 15000,
      storage: 'local',
      ui: true,
      mode: null,
      endpoint: null
    };

    var initialized = false;
    var identityKey = null;
    var activePointerKey = null;
    var memRecord = null;

    var identity = null; // { token, participantId, sessionId, studentIdentifier, joinCode }
    var currentState = null;
    var pending = [];
    var syncedIds = [];
    var rejected = [];
    var progress = {}; // { [questionId]: { answer, correct, attempt, status, reason? } }
    var drafts = {};

    var lastFreshStateAt = 0;
    var freshStateReceived = false;
    var failureCount = 0;
    var connStatus = 'OK'; // OK | SYNCING | PENDING | OFFLINE | STALE | BUSY | QUOTA | AUTH_ERROR | ENDED
    var lastSyncAt = null;
    var lastSyncRequestAt = 0;
    var sessionEpoch = 0;
    var lastErrorMsg = '';
    var simulatedFault = { offline: false, serverError: false };

    var pollTimer = null;
    var answerTimer = null;
    var ackTimer = null;
    var staleCheckTimer = null;
    var inFlightPromise = null;
    var rerunRequested = false;
    var stopped = false;

    var listeners = [];
    var boundSections = {}; // { [sectionId]: { el, contentWrap, placeholder } }
    var overlays = null;
    var timers = {}; // { [qid]: { running, startMs, elapsedMs } }

    function resolveMode() {
      if (cfg.mode) return cfg.mode;
      if (global.CLT_CONFIG && global.CLT_CONFIG.mode) return global.CLT_CONFIG.mode;
      return 'demo';
    }

    function resolveEndpoint() {
      if (cfg.endpoint) return cfg.endpoint;
      if (global.CLT_CONFIG && global.CLT_CONFIG.studentEndpoint) return global.CLT_CONFIG.studentEndpoint;
      return '';
    }

    function storageEnabled() {
      return cfg.storage === 'local' && typeof global.localStorage !== 'undefined';
    }

    function buildIdentityKey(joinCode, identifier) {
      return 'clt:v1:' + cfg.activityId + ':' + joinCode + ':' + identifier;
    }

    function buildLastActiveKey() {
      return 'clt:lastActive:' + cfg.activityId;
    }

    function saveLastActivePointer(joinCode, studentIdentifier, key) {
      if (!storageEnabled() || !key) return;
      try {
        global.localStorage.setItem(buildLastActiveKey(), JSON.stringify({
          key: key,
          joinCode: String(joinCode || ''),
          studentIdentifier: String(studentIdentifier || ''),
          updatedAt: Date.now()
        }));
      } catch (e) {
        // ignore storage quota errors
      }
    }

    function clearLastActivePointerIfMatches(targetKey) {
      if (!storageEnabled()) return;
      try {
        var lastKey = buildLastActiveKey();
        var raw = global.localStorage.getItem(lastKey);
        if (!raw) return;
        var parsed = JSON.parse(raw);
        if (!targetKey || (parsed && parsed.key === targetKey)) {
          global.localStorage.removeItem(lastKey);
        }
      } catch (e) {
        // ignore
      }
    }

    function getSavedResumeCandidate(joinCode) {
      if (!storageEnabled()) return null;
      var code = String(joinCode || '').trim();
      if (!code) return null;
      try {
        var raw = global.localStorage.getItem(buildLastActiveKey());
        if (!raw) return null;
        var ptr = JSON.parse(raw);
        if (!ptr || String(ptr.joinCode) !== code || !ptr.key) return null;
        var rec = loadStoredRecord(ptr.key);
        if (!rec || !rec.identity || !rec.identity.token) return null;
        var sid = String(rec.identity.studentIdentifier || ptr.studentIdentifier || '');
        var m = sid.match(/^([A-Za-z0-9_-]+?)(\d{2})$/);
        if (!m) return null;
        return {
          joinCode: code,
          studentIdentifier: sid,
          className: m[1],
          studentNo: m[2]
        };
      } catch (e) {
        return null;
      }
    }

    function rebuildProgressFromAnswers(answers) {
      var list = Array.isArray(answers) ? answers.slice() : [];
      list.sort(function (a, b) {
        var tsCmp = String(a.server_timestamp || '').localeCompare(String(b.server_timestamp || ''));
        if (tsCmp !== 0) return tsCmp;
        return (Number(a.attempt) || 0) - (Number(b.attempt) || 0);
      });
      var nextProg = {};
      for (var i = 0; i < list.length; i++) {
        var a = list[i];
        var qid = a && a.question_id;
        if (!qid) continue;
        var prev = nextProg[qid];
        var ok = Boolean(a.correct);
        nextProg[qid] = {
          answer: String(a.answer === undefined || a.answer === null ? '' : a.answer),
          correct: ok,
          attemptCount: (prev && prev.attemptCount ? prev.attemptCount : 0) + 1,
          firstCorrect: prev ? prev.firstCorrect : ok,
          acceptedCorrect: (prev ? prev.acceptedCorrect : false) || ok,
          finalCorrect: (prev ? prev.finalCorrect : false) || ok,
          syncStatus: 'SYNCED'
        };
      }
      return nextProg;
    }

    function loadStoredRecord(key) {
      if (!storageEnabled() || !key) return null;
      try {
        var raw = global.localStorage.getItem(key);
        return raw ? JSON.parse(raw) : null;
      } catch (e) {
        return null;
      }
    }

    function persistRecord() {
      var rec = {
        identity: identity,
        pending: pending,
        syncedIds: syncedIds.slice(-300),
        rejected: rejected.slice(-50),
        progress: progress,
        drafts: drafts,
        lastState: currentState
      };
      memRecord = rec;
      if (storageEnabled() && identityKey) {
        try {
          global.localStorage.setItem(identityKey, JSON.stringify(rec));
          if (activePointerKey && typeof global.sessionStorage !== 'undefined') {
            global.sessionStorage.setItem(activePointerKey, identityKey);
          }
        } catch (e) {
          // ignore storage quota errors
        }
      }
    }

    function hydrateFromRecord(rec) {
      if (!rec) return;
      identity = rec.identity || null;
      pending = Array.isArray(rec.pending) ? rec.pending : [];
      syncedIds = Array.isArray(rec.syncedIds) ? rec.syncedIds : [];
      rejected = Array.isArray(rec.rejected) ? rec.rejected : [];
      progress = rec.progress && typeof rec.progress === 'object' ? rec.progress : {};
      drafts = rec.drafts && typeof rec.drafts === 'object' ? rec.drafts : {};
      currentState = rec.lastState || null;
      // After reload, cached state is displayed, NOT fresh until a sync succeeds!
      freshStateReceived = false;
      lastFreshStateAt = 0;
    }

    function callTransport(action, payload) {
      if (simulatedFault.offline) {
        return Promise.reject(new Error('SIMULATED_OFFLINE'));
      }
      if (simulatedFault.serverError) {
        return Promise.resolve({
          ok: false,
          error: { code: 'SERVER_ERROR', message: '模擬伺服器暫時發生錯誤' },
          serverTime: Date.now()
        });
      }

      var mode = resolveMode();
      if (mode === 'demo') {
        if (!global.CLTMockBackend) {
          return Promise.reject(new Error('找不到本機模擬後端 CLTMockBackend'));
        }
        return global.CLTMockBackend.student(action, payload);
      }

      if (mode === 'gas') {
        return new Promise(function (resolve, reject) {
          if (!global.google || !google.script || !google.script.run) {
            reject(new Error('google.script.run 不可用'));
            return;
          }
          google.script.run
            .withSuccessHandler(function (res) {
              resolve(typeof res === 'string' ? JSON.parse(res) : res);
            })
            .withFailureHandler(function (err) {
              reject(err || new Error('GAS 呼叫失敗'));
            })
            .studentApi(action, JSON.stringify(payload || {}));
        });
      }

      // Connected Mode A: HTTP POST text/plain simple request
      var endpoint = resolveEndpoint();
      if (!endpoint) {
        return Promise.reject(new Error('尚未設定 Student Web App 端點'));
      }
      return fetch(endpoint, {
        method: 'POST',
        redirect: 'follow',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ action: action, payload: payload || {} })
      }).then(function (res) {
        if (!res.ok) {
          throw new Error('HTTP ' + res.status);
        }
        return res.json();
      });
    }

    function isStale() {
      if (!identity) return false;
      if (currentState && currentState.sessionStatus === 'ENDED') return false;
      if (!freshStateReceived) return true;
      return (Date.now() - lastFreshStateAt) > cfg.controlStaleMs;
    }

    function pauseTimersIfNeeded() {
      var keys = Object.keys(timers);
      var interact = canInteract();
      var now = Date.now();
      for (var i = 0; i < keys.length; i++) {
        var t = timers[keys[i]];
        if (!interact && t.running) {
          t.elapsedMs += Math.max(0, now - t.startMs);
          t.running = false;
        }
      }
    }

    function canInteract(sectionId) {
      if (!identity || !currentState) return false;
      if (currentState.sessionStatus !== 'ACTIVE') return false;
      if (currentState.globalPaused) return false;
      if (connStatus === 'AUTH_ERROR') return false;
      if (isStale()) return false;
      if (sectionId) {
        return Boolean(currentState.sections && currentState.sections[sectionId] === 'OPEN');
      }
      return true;
    }

    function getConnectionStatus() {
      return {
        status: connStatus,
        lastSyncAt: lastSyncAt,
        pending: pending.length,
        rejected: rejected.slice(),
        errorMessage: lastErrorMsg
      };
    }

    function buildEventPayload() {
      var st = currentState ? JSON.parse(JSON.stringify(currentState)) : null;
      return {
        sessionId: st ? st.sessionId : (identity ? identity.sessionId : ''),
        sessionStatus: st ? st.sessionStatus : 'UNKNOWN',
        globalPaused: st ? Boolean(st.globalPaused) : false,
        sections: st ? st.sections : {},
        announcement: st ? (st.announcement || '') : '',
        stateVersion: st ? st.stateVersion : 0,
        updatedAt: st ? st.updatedAt : '',
        pollMs: st ? st.pollMs : cfg.controlPollInterval,
        connection: getConnectionStatus(),
        canInteract: canInteract()
      };
    }

    function notifyListeners() {
      pauseTimersIfNeeded();
      updateBoundSections();
      updateOverlays();
      var ev = buildEventPayload();
      for (var i = 0; i < listeners.length; i++) {
        try {
          listeners[i](ev);
        } catch (e) {
          // ignore listener error
        }
      }
    }

    function ensureOverlays() {
      if (!cfg.ui || typeof document === 'undefined' || overlays) return;

      function makeOverlay(id, titleText, lines) {
        var wrap = document.createElement('div');
        wrap.id = id;
        wrap.className = 'clt-overlay';
        wrap.hidden = true;
        wrap.setAttribute('role', 'dialog');
        wrap.setAttribute('aria-modal', 'true');

        var box = document.createElement('div');
        box.className = 'clt-overlay-box';

        var h2 = document.createElement('h2');
        h2.textContent = titleText;
        box.appendChild(h2);

        var pNodes = [];
        for (var i = 0; i < lines.length; i++) {
          var p = document.createElement('p');
          p.textContent = lines[i];
          box.appendChild(p);
          pNodes.push(p);
        }

        wrap.appendChild(box);
        document.body.appendChild(wrap);
        return { wrap: wrap, box: box, lines: pNodes };
      }

      var pauseOv = makeOverlay('clt-pause-overlay', '請望向老師', [
        '老師正在講解，請暫停操作網站。',
        '等待老師恢復課堂後繼續作答。'
      ]);

      var staleOv = makeOverlay('clt-stale-overlay', '等待重新連線', [
        '網絡連接異常，正在等待重新連線…',
        '已保留你的作答內容，連線恢復後將自動同步。'
      ]);

      var endedOv = makeOverlay('clt-ended-overlay', '課堂已結束', [
        '本節課堂已經結束，現已停止新的作答。',
        ''
      ]);
      var dismissBtn = document.createElement('button');
      dismissBtn.type = 'button';
      dismissBtn.className = 'btn btn-primary';
      dismissBtn.textContent = '查看本機作答紀錄';
      dismissBtn.style.marginTop = '16px';
      dismissBtn.addEventListener('click', function () {
        endedOv.dismissed = true;
        updateOverlays();
      });
      endedOv.box.appendChild(dismissBtn);

      overlays = {
        pause: pauseOv,
        stale: staleOv,
        ended: endedOv
      };
    }

    function setPageInert(shouldInert) {
      if (typeof document === 'undefined' || !overlays) return;
      var exemptNodes = document.querySelectorAll('[data-clt-overlay-exempt]');
      for (var e = 0; e < exemptNodes.length; e++) {
        exemptNodes[e].classList.toggle('clt-demo-bar-raised', shouldInert);
      }
      var children = document.body.children;
      for (var i = 0; i < children.length; i++) {
        var ch = children[i];
        if (ch === overlays.pause.wrap || ch === overlays.stale.wrap || ch === overlays.ended.wrap) {
          continue;
        }
        if (ch.hasAttribute && ch.hasAttribute('data-clt-overlay-exempt')) {
          continue;
        }
        if (ch.querySelector && ch.querySelector('[data-clt-overlay-exempt]')) {
          // Keep container non-inert when exempt demo bar lives inside .container;
          // instead mark its non-exempt sibling children inert individually.
          var sub = ch.children;
          for (var s = 0; s < sub.length; s++) {
            if (!sub[s].hasAttribute('data-clt-overlay-exempt')) {
              try { sub[s].inert = shouldInert; } catch (errSub) {}
            }
          }
          continue;
        }
        try {
          ch.inert = shouldInert;
        } catch (err) {
          // fallback if browser lacks inert
        }
      }
    }

    function updateOverlays() {
      if (!cfg.ui || !overlays) return;
      var showEnded = Boolean(identity && currentState && currentState.sessionStatus === 'ENDED' && !overlays.ended.dismissed);
      var showPause = Boolean(!showEnded && identity && currentState && currentState.globalPaused && freshStateReceived);
      var showStale = Boolean(!showEnded && !showPause && identity && isStale() && connStatus !== 'AUTH_ERROR');

      overlays.ended.wrap.hidden = !showEnded;
      overlays.pause.wrap.hidden = !showPause;
      overlays.stale.wrap.hidden = !showStale;

      if (showEnded) {
        overlays.ended.lines[1].textContent =
          '未同步答案：' + pending.length + ' 題；被伺服器拒絕：' + rejected.length + ' 題。';
      }
      setPageInert(showEnded || showPause || showStale);
    }

    function updateBoundSections() {
      var ids = Object.keys(boundSections);
      for (var i = 0; i < ids.length; i++) {
        var secId = ids[i];
        var entry = boundSections[secId];
        var isOpen = Boolean(currentState && currentState.sections && currentState.sections[secId] === 'OPEN');
        if (isOpen) {
          entry.contentWrap.hidden = false;
          entry.placeholder.hidden = true;
        } else {
          entry.contentWrap.hidden = true;
          entry.placeholder.hidden = false;
        }
      }
    }

    function bindSection(sectionId, el) {
      if (!el || typeof document === 'undefined') return;
      if (boundSections[sectionId]) {
        updateBoundSections();
        return;
      }
      var contentWrap = document.createElement('div');
      contentWrap.className = 'clt-section-content';
      while (el.firstChild) {
        contentWrap.appendChild(el.firstChild);
      }
      var placeholder = document.createElement('div');
      placeholder.className = 'clt-locked-placeholder';
      placeholder.textContent = '此部分尚未開放，請等待老師指示';
      el.appendChild(contentWrap);
      el.appendChild(placeholder);
      boundSections[sectionId] = { el: el, contentWrap: contentWrap, placeholder: placeholder };
      updateBoundSections();
    }

    function clearTimers() {
      if (pollTimer) { clearTimeout(pollTimer); pollTimer = null; }
      if (answerTimer) { clearTimeout(answerTimer); answerTimer = null; }
      if (ackTimer) { clearTimeout(ackTimer); ackTimer = null; }
      if (staleCheckTimer) { clearInterval(staleCheckTimer); staleCheckTimer = null; }
    }

    function computeNextDelayMs() {
      var mode = resolveMode();
      var base = mode === 'demo'
        ? cfg.controlPollInterval
        : ((currentState && currentState.pollMs) ? currentState.pollMs : cfg.controlPollInterval);
      if (failureCount > 0) {
        var exp = Math.min(60000, 2000 * Math.pow(2, failureCount - 1));
        base = Math.max(base, exp);
      }
      var jitter = 0.8 + Math.random() * 0.4;
      return Math.round(base * jitter);
    }

    function scheduleNextPoll(delayOverrideMs) {
      if (stopped || !identity) return;
      if (currentState && currentState.sessionStatus === 'ENDED' && pending.length === 0) return;
      if (pollTimer) clearTimeout(pollTimer);
      var rawDelay = typeof delayOverrideMs === 'number' ? delayOverrideMs : computeNextDelayMs();
      var minWait = Math.max(0, 1150 - (Date.now() - lastSyncRequestAt));
      var delay = Math.max(rawDelay, minWait);
      pollTimer = setTimeout(function () {
        pollTimer = null;
        sync();
      }, delay);
    }

    function startPollingLoop() {
      stopped = false;
      if (staleCheckTimer) clearInterval(staleCheckTimer);
      staleCheckTimer = setInterval(function () {
        if (identity && isStale() && connStatus !== 'STALE' && connStatus !== 'OFFLINE' && connStatus !== 'AUTH_ERROR') {
          connStatus = 'STALE';
          notifyListeners();
        } else {
          updateOverlays();
        }
      }, 1000);
      var initialDelay = 1150 + Math.round(Math.random() * Math.min(2000, cfg.controlPollInterval));
      scheduleNextPoll(initialDelay);
    }

    function init(userConfig) {
      var c = userConfig || {};
      cfg.activityId = c.activityId || cfg.activityId;
      cfg.activityVersion = c.activityVersion || cfg.activityVersion;
      cfg.sections = Array.isArray(c.sections) ? c.sections : cfg.sections;
      cfg.controlPollInterval = typeof c.controlPollInterval === 'number' ? c.controlPollInterval : 5000;
      cfg.answerSyncInterval = typeof c.answerSyncInterval === 'number' ? c.answerSyncInterval : 10000;
      cfg.controlStaleMs = typeof c.controlStaleMs === 'number' ? c.controlStaleMs : 15000;
      cfg.storage = c.storage || 'local';
      cfg.ui = c.ui !== false;
      cfg.mode = c.mode || null;
      cfg.endpoint = c.endpoint || null;

      // In Demo Mode, allow ?pollMs= override for practical testing
      if (resolveMode() === 'demo' && typeof global.location !== 'undefined' && global.location.search) {
        var params = new URLSearchParams(global.location.search);
        var pMs = parseInt(params.get('pollMs') || '', 10);
        if (isFinite(pMs) && pMs >= 200 && pMs <= 30000) {
          cfg.controlPollInterval = pMs;
          cfg.answerSyncInterval = Math.max(pMs, Math.min(cfg.answerSyncInterval, pMs * 2));
        }
        var staleOverride = parseInt(params.get('staleMs') || '', 10);
        if (isFinite(staleOverride) && staleOverride >= 1000 && staleOverride <= 60000) {
          cfg.controlStaleMs = staleOverride;
        }
      }

      activePointerKey = 'clt:active:' + cfg.activityId;
      ensureOverlays();

      if (storageEnabled() && typeof global.sessionStorage !== 'undefined') {
        var savedIdKey = global.sessionStorage.getItem(activePointerKey);
        if (savedIdKey) {
          var rec = loadStoredRecord(savedIdKey);
          if (rec && rec.identity) {
            identityKey = savedIdKey;
            hydrateFromRecord(rec);
            startPollingLoop();
            // Trigger immediate fresh check after reload
            setTimeout(function () { sync(); }, 50);
          }
        }
      }

      initialized = true;
      if (typeof global.addEventListener === 'function') {
        global.addEventListener('online', function () {
          if (identity && !stopped) {
            failureCount = 0;
            sync();
          }
        });
      }
      notifyListeners();
      return Promise.resolve(buildEventPayload());
    }

    function joinSession(params) {
      if (!initialized) {
        return Promise.reject(new Error('請先呼叫 Classroom.init()'));
      }
      var joinCode = String((params && params.joinCode) || '').trim();
      var className = String((params && params.className) || '').trim().toUpperCase();
      var studentNo = params && params.studentNo;
      var num = typeof studentNo === 'number' ? studentNo : parseInt(String(studentNo || ''), 10);
      var pad = num < 10 ? '0' + num : String(num);
      var candidateKey = buildIdentityKey(joinCode, className + pad);
      var isForceTakeover = Boolean(params && params.forceTakeover);
      var existingRec = isForceTakeover ? null : loadStoredRecord(candidateKey);
      var existingToken = existingRec && existingRec.identity ? existingRec.identity.token : '';

      return callTransport('joinSession', {
        joinCode: joinCode,
        className: className,
        studentNo: num,
        activityId: cfg.activityId,
        activityVersion: cfg.activityVersion,
        existingToken: existingToken,
        forceTakeover: isForceTakeover
      }).then(function (res) {
        if (!res || !res.ok) {
          var errObj = (res && res.error) || {};
          var msg = errObj.message || '加入課堂失敗';
          var err = new Error(msg);
          err.code = errObj.code || 'SERVER_ERROR';
          err.canTakeover = Boolean(errObj.canTakeover);
          err.reason = errObj.reason || '';
          if (typeof errObj.remainingTakeovers === 'number') {
            err.remainingTakeovers = errObj.remainingTakeovers;
          }
          throw err;
        }
        var d = res.data;
        sessionEpoch += 1;
        clearTimers();
        identityKey = buildIdentityKey(joinCode, d.studentIdentifier);
        if (existingRec && existingRec.identity && existingRec.identity.participantId === d.participantId) {
          hydrateFromRecord(existingRec);
        } else {
          pending = [];
          syncedIds = [];
          rejected = [];
          progress = {};
          drafts = {};
        }
        identity = {
          token: d.token,
          participantId: d.participantId,
          sessionId: d.sessionId,
          studentIdentifier: d.studentIdentifier,
          joinCode: joinCode
        };
        currentState = d.state;
        freshStateReceived = true;
        lastFreshStateAt = Date.now();
        lastSyncAt = formatHkNow();
        failureCount = 0;
        connStatus = currentState.sessionStatus === 'ENDED' ? 'ENDED' : 'OK';
        lastErrorMsg = '';
        if (overlays && overlays.ended) overlays.ended.dismissed = false;

        persistRecord();
        saveLastActivePointer(joinCode, d.studentIdentifier, identityKey);
        startPollingLoop();
        notifyListeners();

        if (d.isExistingParticipant && Object.keys(progress).length === 0) {
          var reqEpoch = sessionEpoch;
          var applyOwnProgress = function (progRes) {
            if (reqEpoch !== sessionEpoch || !identity) return d;
            if (progRes && progRes.ok && progRes.data && Array.isArray(progRes.data.answers) && progRes.data.answers.length > 0) {
              var rebuilt = rebuildProgressFromAnswers(progRes.data.answers);
              if (Object.keys(progress).length === 0) {
                progress = rebuilt;
                persistRecord();
                notifyListeners();
              }
            }
            return d;
          };
          return callTransport('getOwnProgress', {
            token: d.token,
            sessionId: d.sessionId
          }).then(function (progRes) {
            if (progRes && !progRes.ok && progRes.error && progRes.error.code === 'RATE_LIMITED') {
              return new Promise(function (resolve) {
                setTimeout(function () {
                  if (reqEpoch !== sessionEpoch || !identity) {
                    resolve(d);
                    return;
                  }
                  callTransport('getOwnProgress', {
                    token: d.token,
                    sessionId: d.sessionId
                  }).then(applyOwnProgress).catch(function () { return d; }).then(resolve);
                }, 1200);
              });
            }
            return applyOwnProgress(progRes);
          }).catch(function () {
            return d;
          });
        }
        return d;
      });
    }

    function recordAnswer(rec) {
      if (!identity) {
        return Promise.resolve({ ok: false, reason: 'NOT_JOINED' });
      }
      if (!canInteract(rec && rec.sectionId)) {
        var rsn = currentState && currentState.sessionStatus === 'ENDED' ? 'SESSION_ENDED'
          : (currentState && currentState.globalPaused ? 'PAUSED'
            : (isStale() ? 'STALE' : 'SECTION_LOCKED'));
        return Promise.resolve({ ok: false, reason: rsn });
      }

      var eventId = 'ev_' + randomHex(8);
      var qid = rec.questionId;
      var item = {
        eventId: eventId,
        sectionId: rec.sectionId,
        questionId: qid,
        answer: String(rec.answer),
        correct: Boolean(rec.correct),
        attempt: rec.attempt || 1,
        durationMs: typeof rec.durationMs === 'number' ? rec.durationMs : 0,
        clientTimestamp: formatHkNow(),
        observedStateVersion: currentState ? currentState.stateVersion : 1
      };
      pending.push(item);

      var prevProg = progress[qid];
      var attemptCount = (prevProg && prevProg.attemptCount ? prevProg.attemptCount : 0) + 1;
      var acceptedCorrect = prevProg ? Boolean(prevProg.acceptedCorrect) : false;
      progress[qid] = {
        answer: item.answer,
        correct: item.correct,
        attemptCount: attemptCount,
        firstCorrect: prevProg ? prevProg.firstCorrect : item.correct,
        acceptedCorrect: acceptedCorrect,
        finalCorrect: acceptedCorrect || item.correct,
        syncStatus: 'PENDING'
      };
      delete drafts[qid];
      if (connStatus === 'OK') connStatus = 'PENDING';

      persistRecord();
      notifyListeners();

      // Ensure answer sync runs within answerSyncInterval while respecting 1000ms rate limit
      if (!answerTimer && !stopped) {
        var desiredDelay = Math.min(cfg.answerSyncInterval, Math.max(1150, Math.round(cfg.controlPollInterval * 0.4)));
        var minGap = Math.max(0, 1150 - (Date.now() - lastSyncRequestAt));
        answerTimer = setTimeout(function () {
          answerTimer = null;
          sync();
        }, Math.max(desiredDelay, minGap));
      }

      return Promise.resolve({ ok: true, eventId: eventId, status: 'PENDING' });
    }

    function applySyncResult(res, reqEpoch) {
      if (typeof reqEpoch === 'number' && reqEpoch !== sessionEpoch) {
        return;
      }
      if (!res || !res.ok) {
        var code = (res && res.error && res.error.code) || 'SERVER_ERROR';
        var msg = (res && res.error && res.error.message) || '同步失敗';
        lastErrorMsg = msg;

        if (code === 'INVALID_TOKEN' || code === 'FORBIDDEN') {
          connStatus = 'AUTH_ERROR';
          stopped = true;
          clearTimers();
          notifyListeners();
          return;
        }
        failureCount += 1;
        if (code === 'QUOTA') connStatus = 'QUOTA';
        else if (code === 'BUSY' || code === 'RATE_LIMITED') connStatus = 'BUSY';
        else connStatus = isStale() ? 'STALE' : 'OFFLINE';

        notifyListeners();
        return;
      }

      var data = res.data;
      failureCount = 0;
      lastErrorMsg = '';
      lastFreshStateAt = Date.now();
      freshStateReceived = true;
      lastSyncAt = formatHkNow();

      var results = data.results || [];
      var byId = {};
      for (var i = 0; i < results.length; i++) {
        byId[results[i].eventId] = results[i];
      }

      var remaining = [];
      for (var j = 0; j < pending.length; j++) {
        var pItem = pending[j];
        var r = byId[pItem.eventId];
        if (!r) {
          remaining.push(pItem);
          continue;
        }
        if (r.status === 'ACCEPTED' || r.status === 'DUPLICATE') {
          if (syncedIds.indexOf(pItem.eventId) === -1) syncedIds.push(pItem.eventId);
          if (progress[pItem.questionId]) {
            if (pItem.correct) {
              progress[pItem.questionId].acceptedCorrect = true;
              progress[pItem.questionId].finalCorrect = true;
            }
            if (progress[pItem.questionId].syncStatus === 'PENDING') {
              progress[pItem.questionId].syncStatus = 'SYNCED';
            }
          }
        } else if (r.status === 'REJECTED') {
          rejected.push({
            eventId: pItem.eventId,
            questionId: pItem.questionId,
            sectionId: pItem.sectionId,
            answer: pItem.answer,
            reason: r.reason || 'REJECTED'
          });
          // Make question re-submittable unless an earlier accepted attempt already passed
          if (progress[pItem.questionId]) {
            progress[pItem.questionId].syncStatus = 'REJECTED';
            progress[pItem.questionId].rejectedReason = r.reason || 'REJECTED';
            progress[pItem.questionId].finalCorrect = Boolean(progress[pItem.questionId].acceptedCorrect);
          }
        } else {
          remaining.push(pItem);
        }
      }
      pending = remaining;

      var incomingState = data.state;
      var prevVersion = currentState ? currentState.stateVersion : 0;
      if (incomingState && (!currentState || incomingState.stateVersion >= prevVersion)) {
        currentState = incomingState;
        if (incomingState.stateVersion > prevVersion && incomingState.sessionStatus !== 'ENDED') {
          // Trigger one quick ack sync while respecting server 1000ms rate limit
          if (ackTimer) clearTimeout(ackTimer);
          var ackDelay = 1150 + Math.round(Math.random() * 850);
          ackTimer = setTimeout(function () {
            ackTimer = null;
            sync();
          }, ackDelay);
        }
      }

      if (currentState && currentState.sessionStatus === 'ENDED') {
        connStatus = 'ENDED';
        if (pending.length === 0) {
          stopped = true;
          clearTimers();
        }
      } else {
        connStatus = pending.length > 0 ? 'PENDING' : 'OK';
      }

      persistRecord();
      notifyListeners();
    }

    function sync() {
      if (!identity || stopped) {
        return Promise.resolve(null);
      }
      if (connStatus === 'AUTH_ERROR') {
        return Promise.resolve(null);
      }
      if (inFlightPromise) {
        rerunRequested = true;
        return inFlightPromise;
      }

      var reqEpoch = sessionEpoch;
      var batch = pending.slice(0, 30);
      var prevConn = connStatus;
      if (connStatus === 'OK' || connStatus === 'PENDING') {
        connStatus = 'SYNCING';
      }
      lastSyncRequestAt = Date.now();

      inFlightPromise = callTransport('sync', {
        token: identity.token,
        sessionId: identity.sessionId,
        ackStateVersion: currentState ? currentState.stateVersion : 0,
        answers: batch
      })
        .then(function (res) {
          applySyncResult(res, reqEpoch);
          return res;
        })
        .catch(function (err) {
          if (reqEpoch !== sessionEpoch) return null;
          failureCount += 1;
          lastErrorMsg = (err && err.message) || '網絡連線失敗';
          connStatus = isStale() ? 'STALE' : 'OFFLINE';
          notifyListeners();
          return null;
        })
        .then(function (out) {
          inFlightPromise = null;
          if (reqEpoch !== sessionEpoch || stopped) {
            rerunRequested = false;
            return out;
          }
          if (rerunRequested) {
            rerunRequested = false;
            var gap = Math.max(0, 1150 - (Date.now() - lastSyncRequestAt));
            if (gap > 0) {
              scheduleNextPoll(gap);
              return out;
            }
            return sync();
          }
          if (prevConn === 'SYNCING' && connStatus === 'SYNCING') {
            connStatus = pending.length > 0 ? 'PENDING' : 'OK';
          }
          scheduleNextPoll();
          return out;
        });

      return inFlightPromise;
    }

    function finish() {
      if (!identity) return Promise.resolve(null);
      var reqEpoch = sessionEpoch;
      var runFinish = function () {
        if (!identity || reqEpoch !== sessionEpoch) return Promise.resolve(null);
        var batch = pending.slice(0, 30);
        lastSyncRequestAt = Date.now();
        return callTransport('finishActivity', {
          token: identity.token,
          sessionId: identity.sessionId,
          ackStateVersion: currentState ? currentState.stateVersion : 0,
          answers: batch
        }).then(function (res) {
          applySyncResult(res, reqEpoch);
          return res && res.ok ? res.data.summary : null;
        }).catch(function () {
          return null;
        });
      };
      if (inFlightPromise) {
        return inFlightPromise.then(runFinish);
      }
      return runFinish();
    }

    function getProgress() {
      return JSON.parse(JSON.stringify({
        progress: progress,
        pendingCount: pending.length,
        syncedCount: syncedIds.length,
        rejected: rejected
      }));
    }

    function getSectionState(sectionId) {
      if (!currentState || !currentState.sections) return sectionId ? 'LOCKED' : {};
      if (sectionId) return currentState.sections[sectionId] || 'LOCKED';
      return JSON.parse(JSON.stringify(currentState.sections));
    }

    function onStateChange(cb) {
      if (typeof cb !== 'function') return function () {};
      listeners.push(cb);
      return function () {
        var idx = listeners.indexOf(cb);
        if (idx >= 0) listeners.splice(idx, 1);
      };
    }

    function saveDraft(qid, val) {
      drafts[qid] = String(val === undefined || val === null ? '' : val);
      persistRecord();
    }

    function getDraft(qid) {
      return Object.prototype.hasOwnProperty.call(drafts, qid) ? drafts[qid] : '';
    }

    var timerApi = {
      start: function (qid) {
        if (!timers[qid]) timers[qid] = { running: false, startMs: 0, elapsedMs: 0 };
        if (!timers[qid].running && canInteract()) {
          timers[qid].running = true;
          timers[qid].startMs = Date.now();
        }
      },
      stop: function (qid) {
        var t = timers[qid];
        if (!t) return 0;
        if (t.running) {
          t.elapsedMs += Math.max(0, Date.now() - t.startMs);
          t.running = false;
        }
        return t.elapsedMs;
      },
      elapsed: function (qid) {
        var t = timers[qid];
        if (!t) return 0;
        return t.elapsedMs + (t.running ? Math.max(0, Date.now() - t.startMs) : 0);
      }
    };

    function leave(opts) {
      var prevIdentity = identity;
      var prevStatus = connStatus;
      var prevKey = identityKey;
      var skipServerRelease = Boolean(opts && opts.skipServerRelease);

      sessionEpoch += 1;
      stopped = true;
      clearTimers();
      if (activePointerKey && typeof global.sessionStorage !== 'undefined') {
        global.sessionStorage.removeItem(activePointerKey);
      }
      if (storageEnabled()) {
        if (prevKey) {
          try { global.localStorage.removeItem(prevKey); } catch (e) {}
        }
        clearLastActivePointerIfMatches(prevKey);
      }
      identity = null;
      identityKey = null;
      currentState = null;
      pending = [];
      syncedIds = [];
      rejected = [];
      progress = {};
      drafts = {};
      freshStateReceived = false;
      lastFreshStateAt = 0;
      connStatus = 'OK';
      lastErrorMsg = '';
      notifyListeners();

      if (prevIdentity && prevIdentity.token && prevStatus !== 'AUTH_ERROR' && !skipServerRelease) {
        return callTransport('leaveSession', {
          token: prevIdentity.token,
          sessionId: prevIdentity.sessionId
        }).catch(function () {
          return null;
        });
      }
      return Promise.resolve(null);
    }

    function setSimulatedFault(opts) {
      if (resolveMode() !== 'demo') return;
      var o = opts || {};
      var turnedOff = false;
      if (typeof o.offline === 'boolean') {
        if (simulatedFault.offline && !o.offline) turnedOff = true;
        simulatedFault.offline = o.offline;
      }
      if (typeof o.serverError === 'boolean') {
        if (simulatedFault.serverError && !o.serverError) turnedOff = true;
        simulatedFault.serverError = o.serverError;
      }
      if (turnedOff && !simulatedFault.offline && !simulatedFault.serverError && identity && !stopped) {
        failureCount = 0;
        sync();
      }
    }

    return {
      init: init,
      joinSession: joinSession,
      recordAnswer: recordAnswer,
      sync: sync,
      getProgress: getProgress,
      getSectionState: getSectionState,
      onStateChange: onStateChange,
      canInteract: canInteract,
      finish: finish,
      getConnectionStatus: getConnectionStatus,
      saveDraft: saveDraft,
      getDraft: getDraft,
      timer: timerApi,
      bindSection: bindSection,
      getIdentity: function () { return identity ? JSON.parse(JSON.stringify(identity)) : null; },
      getSavedResumeCandidate: getSavedResumeCandidate,
      leave: leave,
      setSimulatedFault: setSimulatedFault
    };
  }

  var defaultInstance = createInstance();
  defaultInstance.create = createInstance;
  global.Classroom = defaultInstance;
})(typeof window !== 'undefined' ? window : globalThis);
