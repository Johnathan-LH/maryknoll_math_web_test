/* Classroom Live Tracker V0.1 — Teacher Dashboard Controller */
(function (global) {
  'use strict';

  var mode = (global.CLT_CONFIG && global.CLT_CONFIG.mode) || 'demo';
  var pollIntervalMs = 3000;
  if (mode === 'demo' && global.location && global.location.search) {
    var qs = new URLSearchParams(global.location.search);
    var pMs = parseInt(qs.get('pollMs') || '', 10);
    if (isFinite(pMs) && pMs >= 200 && pMs <= 30000) {
      pollIntervalMs = pMs;
    }
  }

  function callTeacherApi(action, payload) {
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
            reject(err || new Error('GAS 教師介面呼叫失敗'));
          })
          .teacherApi(action, JSON.stringify(payload || {}));
      });
    }
    if (!global.CLTMockBackend) {
      return Promise.reject(new Error('找不到 CLTMockBackend'));
    }
    return global.CLTMockBackend.teacher(action, payload || {});
  }

  var activities = (global.CLT_ACTIVITIES || []).slice();
  function findActivity(activityId) {
    for (var i = 0; i < activities.length; i++) {
      if (activities[i].id === activityId) return activities[i];
    }
    return {
      id: activityId || 'UNKNOWN',
      version: '0.1.0',
      title: activityId || '未命名教材',
      url: 'activities/math-demo.html',
      gasPage: 'math-demo',
      sections: []
    };
  }

  function getQuestionIdsForActivity(activity, answers) {
    var ids = [];
    for (var i = 0; i < (activity.sections || []).length; i++) {
      var qs = activity.sections[i].questions || [];
      for (var j = 0; j < qs.length; j++) {
        ids.push(qs[j].id);
      }
    }
    if (ids.length === 0 && Array.isArray(answers) && answers.length > 0) {
      var seen = Object.create(null);
      for (var k = 0; k < answers.length; k++) {
        var qid = answers[k].question_id;
        if (qid && !seen[qid]) {
          seen[qid] = true;
          ids.push(qid);
        }
      }
      ids.sort();
    }
    return ids;
  }

  var currentSessionId = '';
  var currentSession = null;
  var currentState = null;
  var optimisticState = null;
  var controlPendingCount = 0;
  var currentParticipants = [];
  var answersBySession = {}; // { [sessionId]: { cursor: 0, list: [] } }
  var lastStats = null;
  var pollTimer = null;

  var ctrlSyncBadge = document.getElementById('ctrl-sync-badge');

  function getEffectiveState() {
    return optimisticState || currentState;
  }

  var modeIndicator = document.getElementById('mode-indicator');
  var dashError = document.getElementById('dash-error');
  var refreshBtn = document.getElementById('refresh-btn');
  var resetDemoBtn = document.getElementById('reset-demo-btn');
  var createForm = document.getElementById('create-session-form');
  var newClassInput = document.getElementById('new-class-name');
  var newActSelect = document.getElementById('new-activity-id');
  var sessionSelect = document.getElementById('session-select');

  var infoClass = document.getElementById('info-class');
  var infoActivity = document.getElementById('info-activity');
  var infoJoinCode = document.getElementById('info-join-code');
  var infoJoinLink = document.getElementById('info-join-link');
  var copyLinkBtn = document.getElementById('copy-link-btn');
  var infoJoinedCount = document.getElementById('info-joined-count');
  var infoStatus = document.getElementById('info-status');
  var infoUpdatedAt = document.getElementById('info-updated-at');

  var pauseAllBtn = document.getElementById('pause-all-btn');
  var resumeAllBtn = document.getElementById('resume-all-btn');
  var sectionControlsEl = document.getElementById('section-controls');
  var quickActionsEl = document.getElementById('quick-actions');
  var announcementInput = document.getElementById('announcement-input');
  var sendAnnBtn = document.getElementById('send-announcement-btn');
  var clearAnnBtn = document.getElementById('clear-announcement-btn');
  var endSessionBtn = document.getElementById('end-session-btn');
  var endConfirmBar = document.getElementById('end-confirm-bar');
  var confirmEndBtn = document.getElementById('confirm-end-btn');
  var cancelEndBtn = document.getElementById('cancel-end-btn');
  var exportCsvBtn = document.getElementById('export-csv-btn');

  var ackSummary = document.getElementById('ack-summary');
  var ackUnconfirmed = document.getElementById('ack-unconfirmed');
  var ackOffline = document.getElementById('ack-offline');

  var matrixHead = document.getElementById('matrix-head');
  var matrixBody = document.getElementById('matrix-body');
  var cellDetailPanel = document.getElementById('cell-detail-panel');

  var kpiJoined = document.getElementById('kpi-joined');
  var kpiAnswered = document.getElementById('kpi-answered');
  var kpiCompleted = document.getElementById('kpi-completed');
  var kpiAvgComp = document.getElementById('kpi-avg-comp');
  var kpiMostMissed = document.getElementById('kpi-most-missed');
  var qStatsBody = document.getElementById('question-stats-body');

  modeIndicator.textContent = mode === 'gas'
    ? '模式：Google Apps Script 教師專用 Web App'
    : '模式：本機 Demo Mode（僅供同瀏覽器分頁模擬測試）';

  if (mode === 'gas') {
    var demoNodes = document.querySelectorAll('[data-demo-only]');
    for (var di = 0; di < demoNodes.length; di++) {
      demoNodes[di].hidden = true;
    }
  } else {
    var hostName = (global.location && global.location.hostname) || '';
    var pubWarn = document.getElementById('demo-public-warning');
    if (pubWarn && hostName && hostName !== '127.0.0.1' && hostName !== 'localhost') {
      pubWarn.hidden = false;
    }
  }

  function populateActivitySelect() {
    var prev = newActSelect.value;
    newActSelect.textContent = '';
    for (var ai = 0; ai < activities.length; ai++) {
      var opt = document.createElement('option');
      opt.value = activities[ai].id;
      opt.textContent = activities[ai].title + ' (' + activities[ai].id + ')';
      newActSelect.appendChild(opt);
    }
    if (prev && activities.some(function (a) { return a.id === prev; })) {
      newActSelect.value = prev;
    }
  }

  function loadActivityRegistry() {
    if (typeof fetch !== 'function') return Promise.resolve();
    var cfg = global.CLT_CONFIG || {};
    var url = '';
    if (mode === 'gas') {
      if (!cfg.studentSiteBase) return Promise.resolve();
      url = cfg.studentSiteBase.replace(/\/+$/, '') + '/activities/registry.json?t=' + Date.now();
    } else {
      url = '../activities/registry.json?t=' + Date.now();
    }
    var ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, 4000) : null;
    return fetch(url, { cache: 'no-store', signal: ctrl ? ctrl.signal : undefined })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (list) {
        if (Array.isArray(list) && list.length > 0 && list[0] && list[0].id) {
          activities = list;
          populateActivitySelect();
          if (currentSession && currentState) renderDashboard();
        }
      })
      .catch(function () {
        // Keep embedded window.CLT_ACTIVITIES fallback silently
      })
      .then(function () {
        if (timer) clearTimeout(timer);
      });
  }

  populateActivitySelect();

  function showError(msg) {
    if (!msg) {
      dashError.hidden = true;
      return;
    }
    dashError.textContent = msg;
    dashError.hidden = false;
  }

  function buildJoinUrl(session) {
    if (!session) return '';
    var act = findActivity(session.activity_id);
    var cfg = global.CLT_CONFIG || {};
    if (cfg.studentSiteBase) {
      var base = cfg.studentSiteBase.replace(/\/+$/, '');
      return base + '/' + act.url + '?code=' + encodeURIComponent(session.join_code);
    }
    if (cfg.studentEndpoint) {
      return cfg.studentEndpoint + '?page=' + encodeURIComponent(act.gasPage || 'math-demo') + '&code=' + encodeURIComponent(session.join_code);
    }
    var loc = global.location;
    var rootPath = loc.pathname.replace(/\/teacher\/.*$/, '/');
    return loc.origin + rootPath + act.url + '?code=' + encodeURIComponent(session.join_code);
  }

  function applyStateIfNewer(newState) {
    if (!newState) return;
    if (!currentState || newState.stateVersion >= currentState.stateVersion) {
      currentState = newState;
    }
  }

  var renderedSectionsKey = '';
  var secControlNodes = {}; // { [secId]: { badge, btn } }
  var quickActionBtns = [];
  var renderedMatrixHeadKey = '';

  function ensureSectionControls(secKeys) {
    var key = secKeys.join(',');
    if (key === renderedSectionsKey) return;
    renderedSectionsKey = key;
    secControlNodes = {};
    quickActionBtns = [];
    sectionControlsEl.textContent = '';
    quickActionsEl.textContent = '';

    for (var si = 0; si < secKeys.length; si++) {
      (function (secId) {
        var card = document.createElement('div');
        card.className = 'sec-ctrl-card';

        var label = document.createElement('strong');
        label.textContent = 'Section ' + secId;
        var badge = document.createElement('span');
        badge.className = 'badge';

        var btn = document.createElement('button');
        btn.type = 'button';
        btn.id = 'toggle-sec-' + secId;
        btn.addEventListener('click', function () {
          var eff = getEffectiveState();
          var currentlyOpen = eff && eff.sections && eff.sections[secId] === 'OPEN';
          var nextVal = currentlyOpen ? 'LOCKED' : 'OPEN';
          var patch = {};
          patch[secId] = nextVal;
          mutateControl('setSectionState', { sessionId: currentSessionId, sections: patch }, function (draft) {
            if (!draft.sections) draft.sections = {};
            draft.sections[secId] = nextVal;
          });
        });

        card.appendChild(label);
        card.appendChild(badge);
        card.appendChild(btn);
        sectionControlsEl.appendChild(card);
        secControlNodes[secId] = { badge: badge, btn: btn };
      })(secKeys[si]);
    }

    function addQuickBtn(label, id, mapFn) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'btn';
      b.id = id;
      b.textContent = label;
      b.addEventListener('click', function () {
        var eff = getEffectiveState();
        var keysNow = Object.keys((eff && eff.sections) || {});
        var next = {};
        for (var i = 0; i < keysNow.length; i++) {
          next[keysNow[i]] = mapFn(keysNow[i]);
        }
        mutateControl('setSectionState', { sessionId: currentSessionId, sections: next }, function (draft) {
          draft.sections = JSON.parse(JSON.stringify(next));
        });
      });
      quickActionsEl.appendChild(b);
      quickActionBtns.push(b);
    }

    addQuickBtn('全部開放', 'quick-open-all', function () { return 'OPEN'; });
    addQuickBtn('全部鎖定', 'quick-lock-all', function () { return 'LOCKED'; });
    for (var qi = 0; qi < secKeys.length; qi++) {
      (function (targetSec) {
        addQuickBtn('只開放 Section ' + targetSec, 'quick-only-' + targetSec, function (s) {
          return s === targetSec ? 'OPEN' : 'LOCKED';
        });
      })(secKeys[qi]);
    }
  }

  function renderDashboard() {
    var viewState = getEffectiveState();
    if (!currentSession || !viewState) {
      infoClass.textContent = '—';
      infoActivity.textContent = '—';
      infoJoinCode.textContent = '—';
      infoJoinLink.textContent = '—';
      infoJoinLink.href = '#';
      copyLinkBtn.disabled = true;
      infoJoinedCount.textContent = '0';
      infoStatus.textContent = '尚未選擇課堂';
      infoStatus.className = 'badge';
      infoUpdatedAt.textContent = '—';
      pauseAllBtn.disabled = true;
      resumeAllBtn.disabled = true;
      sendAnnBtn.disabled = true;
      clearAnnBtn.disabled = true;
      endSessionBtn.disabled = true;
      exportCsvBtn.disabled = true;
      renderedSectionsKey = '';
      renderedMatrixHeadKey = '';
      sectionControlsEl.textContent = '';
      quickActionsEl.textContent = '';
      matrixHead.textContent = '';
      matrixBody.textContent = '';
      qStatsBody.textContent = '';
      ackSummary.textContent = '請先建立新課堂或選擇現有課堂';
      ackUnconfirmed.textContent = '';
      ackOffline.textContent = '';
      return;
    }

    var act = findActivity(currentSession.activity_id);
    var ansBucket = answersBySession[currentSessionId] || { cursor: 0, list: [] };
    var qIds = getQuestionIdsForActivity(act, ansBucket.list);
    var isEnded = currentSession.status === 'ENDED' || viewState.sessionStatus === 'ENDED';
    var joinUrl = buildJoinUrl(currentSession);

    infoClass.textContent = currentSession.class_name;
    infoActivity.textContent = act.title;
    infoJoinCode.textContent = currentSession.join_code;
    infoJoinLink.textContent = joinUrl;
    infoJoinLink.href = joinUrl;
    copyLinkBtn.disabled = false;
    infoJoinedCount.textContent = String(currentParticipants.length);
    infoStatus.textContent = isEnded ? '已結束 (ENDED)' : (viewState.globalPaused ? '全班暫停中' : '進行中 (ACTIVE)');
    infoStatus.className = 'badge ' + (isEnded ? 'badge-danger' : (viewState.globalPaused ? 'badge-warn' : 'badge-ok'));
    infoUpdatedAt.textContent = viewState.updatedAt || currentSession.created_at;

    pauseAllBtn.disabled = isEnded || viewState.globalPaused;
    resumeAllBtn.disabled = isEnded || !viewState.globalPaused;
    sendAnnBtn.disabled = isEnded;
    clearAnnBtn.disabled = isEnded;
    endSessionBtn.disabled = isEnded;
    exportCsvBtn.disabled = false;

    if (document.activeElement !== announcementInput && announcementInput.value === '' && viewState.announcement) {
      announcementInput.value = viewState.announcement;
    }

    // Section controls (updated in-place so buttons keep identity/focus across polls)
    var secKeys = Object.keys(viewState.sections || {});
    ensureSectionControls(secKeys);
    for (var si = 0; si < secKeys.length; si++) {
      var secId = secKeys[si];
      var isOpen = viewState.sections[secId] === 'OPEN';
      var nodes = secControlNodes[secId];
      if (nodes) {
        nodes.badge.className = 'badge ' + (isOpen ? 'badge-ok' : 'badge-warn');
        nodes.badge.textContent = isOpen ? '開放中' : '已鎖定';
        nodes.btn.className = 'btn ' + (isOpen ? 'btn-warn' : 'btn-primary');
        nodes.btn.textContent = isOpen ? '鎖定 ' + secId : '解鎖 ' + secId;
        nodes.btn.disabled = isEnded;
      }
    }
    for (var qbi = 0; qbi < quickActionBtns.length; qbi++) {
      quickActionBtns[qbi].disabled = isEnded;
    }

    // Compute stats (ansBucket loaded above for dynamic question ID inference)
    var stats = global.CLTStats.computeDashboardStats({
      participants: currentParticipants,
      answers: ansBucket.list,
      state: viewState,
      questionIds: qIds,
      nowMs: Date.now()
    });
    lastStats = { stats: stats, qIds: qIds };

    // Ack summary
    if (viewState.globalPaused) {
      ackSummary.textContent = '全班已暫停：' + stats.ackCount + '/' + stats.totalJoined + ' 名學生已確認（狀態 v' + viewState.stateVersion + '）';
    } else {
      ackSummary.textContent = '最新控制狀態 v' + viewState.stateVersion + '：' + stats.ackCount + '/' + stats.totalJoined + ' 名學生已確認';
    }
    ackUnconfirmed.textContent = stats.unconfirmed.length > 0
      ? '尚未確認最新狀態：' + stats.unconfirmed.map(function (p) { return p.student_identifier; }).join('、')
      : (stats.totalJoined > 0 ? '所有已加入學生已確認最新狀態。' : '');
    ackOffline.textContent = stats.possiblyOffline.length > 0
      ? '可能離線（超過 20 秒未同步）：' + stats.possiblyOffline.map(function (p) { return p.student_identifier; }).join('、')
      : '';

    // Matrix header
    matrixHead.textContent = '';
    var hr = document.createElement('tr');
    var fixedHeads = ['學生'].concat(qIds).concat(['完成題數', '首次答對率', '最終答對率', '最後同步', '已確認版本', '操作']);
    for (var hi = 0; hi < fixedHeads.length; hi++) {
      var th = document.createElement('th');
      th.textContent = fixedHeads[hi];
      hr.appendChild(th);
    }
    matrixHead.appendChild(hr);

    // Matrix rows
    matrixBody.textContent = '';
    for (var ri = 0; ri < stats.rows.length; ri++) {
      (function (row) {
        var tr = document.createElement('tr');
        var tdId = document.createElement('td');
        tdId.style.fontWeight = '700';
        tdId.textContent = row.participant.student_identifier + (row.isOffline ? ' (離線?)' : '');
        tr.appendChild(tdId);

        for (var qk = 0; qk < qIds.length; qk++) {
          (function (qId) {
            var cell = row.cells[qId];
            var td = document.createElement('td');
            var lockMark = cell.locked && cell.data ? ' 🔒' : '';
            if (cell.status === 'FIRST_CORRECT') {
              td.className = 'cell-first-correct';
              td.textContent = '✓' + lockMark;
            } else if (cell.status === 'RETRY_CORRECT') {
              td.className = 'cell-retry-correct';
              td.textContent = '重試✓' + lockMark;
            } else if (cell.status === 'WRONG') {
              td.className = 'cell-wrong';
              td.textContent = '×' + lockMark;
            } else if (cell.status === 'LOCKED') {
              td.className = 'cell-locked';
              td.textContent = '🔒';
            } else {
              td.className = 'cell-unanswered';
              td.textContent = '未答';
            }
            if (cell.data) {
              td.addEventListener('click', function () {
                showCellDetail(row.participant.student_identifier, qId, cell.data);
              });
            }
            tr.appendChild(td);
          })(qIds[qk]);
        }

        var tdComp = document.createElement('td');
        tdComp.textContent = row.answeredCount + ' / ' + row.totalQuestions;
        tr.appendChild(tdComp);

        var tdFirst = document.createElement('td');
        tdFirst.textContent = row.firstTryAccuracy === null ? '—' : Math.round(row.firstTryAccuracy * 100) + '%';
        tr.appendChild(tdFirst);

        var tdFinal = document.createElement('td');
        tdFinal.textContent = row.finalAccuracy === null ? '—' : Math.round(row.finalAccuracy * 100) + '%';
        tr.appendChild(tdFinal);

        var tdSeen = document.createElement('td');
        tdSeen.textContent = row.participant.last_seen_at ? row.participant.last_seen_at.slice(11, 19) : '—';
        tr.appendChild(tdSeen);

        var tdAck = document.createElement('td');
        tdAck.textContent = 'v' + (row.participant.last_acknowledged_state_version || 0);
        tr.appendChild(tdAck);

        var tdAct = document.createElement('td');
        var relBtn = document.createElement('button');
        relBtn.type = 'button';
        relBtn.className = 'btn';
        relBtn.style.padding = '3px 8px';
        relBtn.style.fontSize = '12px';
        relBtn.textContent = row.participant.is_released ? '已重設' : '重設裝置';
        relBtn.disabled = isEnded || row.participant.is_released;
        relBtn.addEventListener('click', function () {
          mutateControl('releaseStudent', {
            sessionId: currentSessionId,
            participantId: row.participant.participant_id
          }).then(function () {
            return refreshDashboard();
          });
        });
        tdAct.appendChild(relBtn);
        tr.appendChild(tdAct);

        matrixBody.appendChild(tr);
      })(stats.rows[ri]);
    }

    // Overall KPIs
    kpiJoined.textContent = String(stats.totalJoined);
    kpiAnswered.textContent = String(stats.answeredStudentCount);
    kpiCompleted.textContent = String(stats.completedAllCount);
    kpiAvgComp.textContent = Math.round(stats.avgCompletionRate * 100) + '%';
    kpiMostMissed.textContent = stats.mostMissed
      ? stats.mostMissed.questionId + '（' + Math.round(stats.mostMissed.correctRate * 100) + '% 對）'
      : '暫無';

    // Per-question stats
    qStatsBody.textContent = '';
    for (var qsi = 0; qsi < stats.questionStats.length; qsi++) {
      var qs = stats.questionStats[qsi];
      var qtr = document.createElement('tr');
      var c1 = document.createElement('td'); c1.textContent = qs.questionId;
      var c2 = document.createElement('td'); c2.textContent = String(qs.attemptedCount);
      var c3 = document.createElement('td'); c3.textContent = qs.firstTryRate === null ? '—' : Math.round(qs.firstTryRate * 100) + '%';
      var c4 = document.createElement('td'); c4.textContent = qs.correctRate === null ? '—' : Math.round(qs.correctRate * 100) + '%';
      qtr.appendChild(c1); qtr.appendChild(c2); qtr.appendChild(c3); qtr.appendChild(c4);
      qStatsBody.appendChild(qtr);
    }
  }

  function showCellDetail(studentId, qId, cellData) {
    cellDetailPanel.textContent = '';
    var title = document.createElement('strong');
    title.textContent = studentId + ' — 題目 ' + qId + ' 作答紀錄（共 ' + cellData.attempts.length + ' 次）：';
    cellDetailPanel.appendChild(title);

    var ul = document.createElement('ul');
    ul.style.margin = '6px 0 0';
    for (var i = 0; i < cellData.attempts.length; i++) {
      var a = cellData.attempts[i];
      var li = document.createElement('li');
      li.textContent = '第 ' + a.attempt + ' 次：答案「' + a.answer + '」— ' +
        (a.correct ? '正確' : '錯誤') + '（耗時 ' + Math.round((a.duration_ms || 0) / 1000) + ' 秒，伺服器時間 ' +
        (a.server_timestamp ? a.server_timestamp.slice(11, 19) : '') + '）';
      ul.appendChild(li);
    }
    cellDetailPanel.appendChild(ul);
    cellDetailPanel.hidden = false;
  }

  var controlChain = Promise.resolve();

  function setCtrlSyncBadge(active) {
    if (ctrlSyncBadge) {
      ctrlSyncBadge.hidden = !active;
    }
  }

  function mutateControl(action, payloadOrBuilder, optimisticUpdater) {
    showError('');
    controlPendingCount += 1;
    setCtrlSyncBadge(true);

    if (typeof optimisticUpdater === 'function' && (optimisticState || currentState)) {
      if (!optimisticState) {
        optimisticState = JSON.parse(JSON.stringify(currentState));
      }
      optimisticUpdater(optimisticState);
      renderDashboard();
    }

    controlChain = controlChain.then(function () {
      var payload = typeof payloadOrBuilder === 'function' ? payloadOrBuilder() : payloadOrBuilder;
      return callTeacherApi(action, payload).then(function (res) {
        if (!res || !res.ok) {
          showError((res && res.error && res.error.message) || '操作失敗');
          return;
        }
        if (res.data && res.data.session) {
          currentSession = res.data.session;
        }
        if (res.data && res.data.state) {
          applyStateIfNewer(res.data.state);
        }
      }).catch(function (err) {
        showError(err.message || '操作失敗');
      }).then(function () {
        controlPendingCount = Math.max(0, controlPendingCount - 1);
        if (controlPendingCount === 0) {
          optimisticState = null;
          setCtrlSyncBadge(false);
        }
        renderDashboard();
      });
    });
    return controlChain;
  }

  function loadSessionsList(selectId) {
    return callTeacherApi('listSessions', {}).then(function (res) {
      if (!res || !res.ok) return;
      var list = res.data.sessions || [];
      sessionSelect.textContent = '';
      if (list.length === 0) {
        var emptyOpt = document.createElement('option');
        emptyOpt.value = '';
        emptyOpt.textContent = '（尚無課堂，請先建立）';
        sessionSelect.appendChild(emptyOpt);
        currentSessionId = '';
        currentSession = null;
        currentState = null;
        renderDashboard();
        return;
      }
      for (var i = 0; i < list.length; i++) {
        var s = list[i];
        var opt = document.createElement('option');
        opt.value = s.session_id;
        opt.textContent = s.class_name + ' | ' + s.join_code + ' | ' + s.activity_id + ' (' + s.status + ')';
        sessionSelect.appendChild(opt);
      }
      if (selectId) {
        currentSessionId = selectId;
      } else if (!currentSessionId || !list.some(function (x) { return x.session_id === currentSessionId; })) {
        currentSessionId = list[0].session_id;
      }
      sessionSelect.value = currentSessionId;
      return refreshDashboard();
    });
  }

  var refreshInFlight = null;
  var refreshQueued = false;

  function refreshDashboard() {
    if (!currentSessionId) return Promise.resolve();
    if (refreshInFlight) {
      refreshQueued = true;
      return refreshInFlight;
    }
    var reqSessionId = currentSessionId;
    if (!answersBySession[reqSessionId]) {
      answersBySession[reqSessionId] = { cursor: 0, list: [], seen: Object.create(null) };
    }
    var bucket = answersBySession[reqSessionId];
    refreshInFlight = callTeacherApi('getDashboard', {
      sessionId: reqSessionId,
      answersCursor: bucket.cursor
    }).then(function (res) {
      if (!res || !res.ok) {
        showError((res && res.error && res.error.message) || '載入儀表板失敗');
        return;
      }
      if (reqSessionId !== currentSessionId) {
        return;
      }
      showError('');
      currentSession = res.data.session;
      applyStateIfNewer(res.data.state);
      currentParticipants = res.data.participants || [];
      var newAns = res.data.answers || [];
      if (!bucket.seen) bucket.seen = Object.create(null);
      for (var ai = 0; ai < newAns.length; ai++) {
        var row = newAns[ai];
        if (!row.event_id || !bucket.seen[row.event_id]) {
          if (row.event_id) bucket.seen[row.event_id] = true;
          bucket.list.push(row);
        }
      }
      if (typeof res.data.cursor === 'number') {
        bucket.cursor = res.data.cursor;
      }
      renderDashboard();
    }).catch(function (err) {
      showError(err.message || '刷新失敗');
    }).then(function () {
      refreshInFlight = null;
      if (refreshQueued) {
        refreshQueued = false;
        return refreshDashboard();
      }
    });
    return refreshInFlight;
  }

  createForm.addEventListener('submit', function (e) {
    e.preventDefault();
    var cls = newClassInput.value.trim() || '2A';
    var actId = newActSelect.value;
    var act = findActivity(actId);
    callTeacherApi('createSession', {
      className: cls,
      activityId: act.id,
      activityVersion: act.version,
      sections: act.sections.map(function (s) { return s.id; })
    }).then(function (res) {
      if (!res || !res.ok) {
        showError((res && res.error && res.error.message) || '建立課堂失敗');
        return;
      }
      showError('');
      currentSessionId = res.data.session.session_id;
      currentSession = res.data.session;
      currentState = res.data.state;
      currentParticipants = [];
      answersBySession[currentSessionId] = { cursor: 0, list: [] };
      announcementInput.value = '';
      loadSessionsList(currentSessionId);
    });
  });

  sessionSelect.addEventListener('change', function () {
    currentSessionId = sessionSelect.value;
    currentState = null;
    cellDetailPanel.hidden = true;
    announcementInput.value = '';
    refreshDashboard();
  });

  pauseAllBtn.addEventListener('click', function () {
    mutateControl('setGlobalPause', { sessionId: currentSessionId, paused: true }, function (draft) {
      draft.globalPaused = true;
    });
  });
  resumeAllBtn.addEventListener('click', function () {
    mutateControl('setGlobalPause', { sessionId: currentSessionId, paused: false }, function (draft) {
      draft.globalPaused = false;
    });
  });
  sendAnnBtn.addEventListener('click', function () {
    var txt = announcementInput.value;
    mutateControl('setAnnouncement', { sessionId: currentSessionId, text: txt }, function (draft) {
      draft.announcement = txt.trim();
    });
  });
  clearAnnBtn.addEventListener('click', function () {
    announcementInput.value = '';
    mutateControl('setAnnouncement', { sessionId: currentSessionId, text: '' }, function (draft) {
      draft.announcement = '';
    });
  });

  endSessionBtn.addEventListener('click', function () {
    endConfirmBar.hidden = false;
  });
  cancelEndBtn.addEventListener('click', function () {
    endConfirmBar.hidden = true;
  });
  confirmEndBtn.addEventListener('click', function () {
    endConfirmBar.hidden = true;
    mutateControl('endSession', { sessionId: currentSessionId }, function (draft) {
      draft.sessionStatus = 'ENDED';
    });
  });

  copyLinkBtn.addEventListener('click', function () {
    var url = infoJoinLink.href;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(url).then(function () {
        copyLinkBtn.textContent = '已複製';
        setTimeout(function () { copyLinkBtn.textContent = '複製連結'; }, 1500);
      });
    }
  });

  exportCsvBtn.addEventListener('click', function () {
    if (!lastStats || !currentSession) return;
    var csv = global.CLTStats.buildSessionCsv(lastStats.stats, lastStats.qIds);
    var blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = 'classroom-' + currentSession.class_name + '-' + currentSession.join_code + '.csv';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  });

  refreshBtn.addEventListener('click', function () {
    loadActivityRegistry().then(refreshDashboard);
  });

  if (resetDemoBtn) {
    resetDemoBtn.addEventListener('click', function () {
      global.CLTMockBackend.reset().then(function () {
        answersBySession = {};
        currentSessionId = '';
        currentSession = null;
        currentState = null;
        currentParticipants = [];
        cellDetailPanel.hidden = true;
        loadSessionsList();
      });
    });
  }

  Promise.all([loadActivityRegistry(), loadSessionsList()]).then(function () {
    pollTimer = setInterval(function () {
      if (controlPendingCount === 0) {
        refreshDashboard();
      }
    }, pollIntervalMs);
  });
})(typeof window !== 'undefined' ? window : globalThis);
