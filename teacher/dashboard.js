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

  function pad2(n) {
    return n < 10 ? '0' + n : String(n);
  }

  var currentSessionId = '';
  var currentSession = null;
  var currentState = null;
  var optimisticState = null;
  var controlPendingCount = 0;
  var currentParticipants = [];
  var currentConflicts = [];
  var answersBySession = {}; // { [sessionId]: { cursor: 0, list: [], seen: {} } }
  var lastStats = null;
  var lastQMetaMap = {};
  var pollTimer = null;

  var allSessions = [];
  var showAllSessions = false;
  var storageStats = null;
  var sectionFilter = 'ALL'; // 'ALL' | 'OPEN' | secId
  var studentFilter = 'ALL'; // 'ALL' | 'WRONG' | 'INCOMPLETE' | 'OFFLINE'
  var wrongScope = 'ALL'; // 'ALL' | 'OPEN' | secId
  var wrongMode = 'ALL_WRONG'; // 'ALL_WRONG' | 'CURRENT_WRONG'
  var wrongSort = 'MOST_WRONG'; // 'MOST_WRONG' | 'ORDER'
  var hideStandardAnswer = false;
  var expandedWrongCards = Object.create(null);
  var lastWrongSummaryIds = [];
  var anonymousMode = false;
  var selectedDetail = null; // { type: 'cell', participantId, questionId } | { type: 'question', questionId }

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
  var showAllSessionsWrap = document.getElementById('show-all-sessions-wrap');
  var showAllSessionsChk = document.getElementById('show-all-sessions');
  var showAllSessionsLabel = document.getElementById('show-all-sessions-label');

  var infoClass = document.getElementById('info-class');
  var infoActivity = document.getElementById('info-activity');
  var infoJoinCode = document.getElementById('info-join-code');
  var projectJoinBtn = document.getElementById('project-join-btn');
  var infoJoinLink = document.getElementById('info-join-link');
  var copyLinkBtn = document.getElementById('copy-link-btn');
  var infoJoinedCount = document.getElementById('info-joined-count');
  var infoStatus = document.getElementById('info-status');
  var infoUpdatedAt = document.getElementById('info-updated-at');

  var storageSummary = document.getElementById('storage-summary');
  var storageWarnBadge = document.getElementById('storage-warn-badge');
  var archiveSessionsBtn = document.getElementById('archive-sessions-btn');
  var archiveConfirmBar = document.getElementById('archive-confirm-bar');
  var confirmArchiveBtn = document.getElementById('confirm-archive-btn');
  var cancelArchiveBtn = document.getElementById('cancel-archive-btn');
  var archiveResultEl = document.getElementById('archive-result');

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
  var toggleOnlineTakeoverChk = document.getElementById('toggle-online-takeover');
  var conflictAlertBox = document.getElementById('conflict-alert-box');
  var conflictAlertCount = document.getElementById('conflict-alert-count');
  var conflictAlertList = document.getElementById('conflict-alert-list');

  var ackSummary = document.getElementById('ack-summary');
  var ackUnconfirmed = document.getElementById('ack-unconfirmed');
  var ackOffline = document.getElementById('ack-offline');

  var jumpWrongSummaryBtn = document.getElementById('jump-wrong-summary-btn');
  var toggleAnonBtn = document.getElementById('toggle-anon-btn');
  var sectionFilterBar = document.getElementById('section-filter-bar');
  var studentFilterBar = document.getElementById('student-filter-bar');
  var matrixHead = document.getElementById('matrix-head');
  var matrixBody = document.getElementById('matrix-body');
  var cellDetailPanel = document.getElementById('cell-detail-panel');

  var areaWrongSummary = document.getElementById('area-wrong-summary');
  var wrongSummaryMeta = document.getElementById('wrong-summary-meta');
  var toggleHideAnsBtn = document.getElementById('toggle-hide-ans-btn');
  var copyWrongSummaryBtn = document.getElementById('copy-wrong-summary-btn');
  var wrongScopeBar = document.getElementById('wrong-scope-bar');
  var wrongModeBar = document.getElementById('wrong-mode-bar');
  var wrongSortBar = document.getElementById('wrong-sort-bar');
  var wrongSummaryEmpty = document.getElementById('wrong-summary-empty');
  var wrongSummaryGrid = document.getElementById('wrong-summary-grid');

  var kpiJoined = document.getElementById('kpi-joined');
  var kpiAnswered = document.getElementById('kpi-answered');
  var kpiCompleted = document.getElementById('kpi-completed');
  var kpiAvgComp = document.getElementById('kpi-avg-comp');
  var kpiMostMissed = document.getElementById('kpi-most-missed');
  var qStatsBody = document.getElementById('question-stats-body');

  var qrModal = document.getElementById('qr-modal');
  var qrModalBackdrop = document.getElementById('qr-modal-backdrop');
  var qrModalClose = document.getElementById('qr-modal-close');
  var qrModalMeta = document.getElementById('qr-modal-meta');
  var qrModalCode = document.getElementById('qr-modal-code');
  var qrModalSvg = document.getElementById('qr-modal-svg');
  var qrModalUrl = document.getElementById('qr-modal-url');
  var qrModalCopy = document.getElementById('qr-modal-copy');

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

  function renderStorageBar() {
    if (!storageStats) {
      storageSummary.textContent = '儲存狀態：—';
      storageWarnBadge.hidden = true;
      archiveSessionsBtn.disabled = true;
      return;
    }
    var s = storageStats;
    storageSummary.textContent = '儲存狀態：課堂 ' + s.sessions + ' 堂（進行中 ' + s.activeSessions + ' · 已結束 ' + s.endedSessions +
      '）｜學生 ' + s.participants + ' 列｜作答 ' + s.answers + ' 列';
    storageWarnBadge.hidden = !(s.answers >= 5000 || s.endedSessions >= 5);

    var canArchive = s.endedSessions > 0 && s.activeSessions === 0;
    archiveSessionsBtn.disabled = !canArchive;
    if (s.activeSessions > 0 && s.endedSessions > 0) {
      archiveSessionsBtn.title = '請先結束所有進行中的課堂，再封存歷史資料';
    } else if (s.endedSessions === 0) {
      archiveSessionsBtn.title = '目前沒有已結束課堂可封存';
    } else {
      archiveSessionsBtn.title = '將已結束課堂搬移至獨立的歷史封存試算表';
    }
  }

  function refreshStorageStats() {
    return callTeacherApi('getStorageStats', {}).then(function (res) {
      if (res && res.ok && res.data) {
        storageStats = res.data;
        renderStorageBar();
      }
    }).catch(function () {
      // ignore non-critical storage stats error
    });
  }

  var renderedConflictsKey = '';
  var conflictRowNodes = {}; // { [pid]: { idStrong, badgeEl, descSpan, relCBtn, rstCBtn } }

  var renderedSectionsKey = '';
  var secControlNodes = {}; // { [secId]: { badge, btn } }
  var quickActionBtns = [];
  var renderedMatrixHeadKey = '';
  var headNodes = { qThById: {}, accThById: {}, wrongThById: {}, qMetaMap: {} };
  var renderedMatrixBodyKey = '';
  var bodyRowNodes = [];

  matrixHead.addEventListener('click', function (ev) {
    var btn = ev.target && ev.target.closest ? ev.target.closest('button.q-head-btn[data-qid], button.q-wrong-btn[data-qid]') : null;
    if (!btn) return;
    var qId = btn.getAttribute('data-qid');
    if (!qId) return;
    selectedDetail = { type: 'question', questionId: qId };
    renderDashboard();
  });

  function handleReleaseAction(ev) {
    var relBtn = ev.target && ev.target.closest ? ev.target.closest('button[data-release-pid]') : null;
    if (relBtn) {
      var relPid = relBtn.getAttribute('data-release-pid');
      if (relPid && !relBtn.disabled) {
        mutateControl('releaseStudent', {
          sessionId: currentSessionId,
          participantId: relPid,
          resetProgress: false
        }).then(function () {
          return refreshDashboard();
        });
      }
      return true;
    }
    var rstBtn = ev.target && ev.target.closest ? ev.target.closest('button[data-reset-pid]') : null;
    if (rstBtn) {
      var rstPid = rstBtn.getAttribute('data-reset-pid');
      if (rstPid && !rstBtn.disabled) {
        mutateControl('releaseStudent', {
          sessionId: currentSessionId,
          participantId: rstPid,
          resetProgress: true
        }).then(function () {
          return refreshDashboard();
        });
      }
      return true;
    }
    return false;
  }

  if (conflictAlertList) {
    conflictAlertList.addEventListener('click', function (ev) {
      handleReleaseAction(ev);
    });
  }

  matrixBody.addEventListener('click', function (ev) {
    if (handleReleaseAction(ev)) return;
    var td = ev.target && ev.target.closest ? ev.target.closest('td[data-qid][data-pid]') : null;
    if (!td || td.getAttribute('data-has-data') !== '1') return;
    selectedDetail = {
      type: 'cell',
      participantId: td.getAttribute('data-pid'),
      questionId: td.getAttribute('data-qid')
    };
    renderDashboard();
  });

  function findSectionTitle(act, secId) {
    var secs = (act && act.sections) || [];
    for (var i = 0; i < secs.length; i++) {
      if (secs[i].id === secId && secs[i].title) {
        return secs[i].title;
      }
    }
    return 'Section ' + secId;
  }

  function ensureSectionControls(secKeys, act) {
    var key = (act ? act.id : '') + ':' + secKeys.join(',');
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
        label.textContent = findSectionTitle(act, secId);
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

  var renderedFilterKey = '';
  var secFilterBtns = {};
  var stuFilterBtns = {};

  function renderFilterBars(secKeys, act) {
    var secOpts = [{ id: 'ALL', label: '全部' }, { id: 'OPEN', label: '只看開放中' }];
    for (var i = 0; i < secKeys.length; i++) {
      secOpts.push({ id: secKeys[i], label: 'Section ' + secKeys[i], title: findSectionTitle(act, secKeys[i]) });
    }
    if (!secOpts.some(function (o) { return o.id === sectionFilter; })) {
      sectionFilter = 'ALL';
    }

    var stuOpts = [
      { id: 'ALL', label: '全部學生' },
      { id: 'WRONG', label: '有錯題' },
      { id: 'INCOMPLETE', label: '未完成' },
      { id: 'OFFLINE', label: '離線' }
    ];

    var fKey = (act ? act.id : '') + ':' + secKeys.join(',');
    if (fKey !== renderedFilterKey) {
      renderedFilterKey = fKey;
      secFilterBtns = {};
      stuFilterBtns = {};
      sectionFilterBar.textContent = '';
      studentFilterBar.textContent = '';

      for (var si = 0; si < secOpts.length; si++) {
        (function (opt) {
          var btn = document.createElement('button');
          btn.type = 'button';
          btn.textContent = opt.label;
          if (opt.title) btn.title = opt.title;
          btn.setAttribute('data-sec-filter', opt.id);
          btn.addEventListener('click', function () {
            sectionFilter = opt.id;
            renderDashboard();
          });
          sectionFilterBar.appendChild(btn);
          secFilterBtns[opt.id] = btn;
        })(secOpts[si]);
      }

      for (var fi = 0; fi < stuOpts.length; fi++) {
        (function (opt) {
          var btn = document.createElement('button');
          btn.type = 'button';
          btn.textContent = opt.label;
          btn.setAttribute('data-stu-filter', opt.id);
          btn.addEventListener('click', function () {
            studentFilter = opt.id;
            renderDashboard();
          });
          studentFilterBar.appendChild(btn);
          stuFilterBtns[opt.id] = btn;
        })(stuOpts[fi]);
      }
    }

    for (var usi = 0; usi < secOpts.length; usi++) {
      var sId = secOpts[usi].id;
      if (secFilterBtns[sId]) {
        secFilterBtns[sId].className = 'pill-btn' + (sectionFilter === sId ? ' active' : '');
      }
    }
    for (var ufi = 0; ufi < stuOpts.length; ufi++) {
      var stId = stuOpts[ufi].id;
      if (stuFilterBtns[stId]) {
        stuFilterBtns[stId].className = 'pill-btn' + (studentFilter === stId ? ' active' : '');
      }
    }

    toggleAnonBtn.className = 'btn btn-sm' + (anonymousMode ? ' btn-toggle-active' : '');
    toggleAnonBtn.setAttribute('aria-pressed', anonymousMode ? 'true' : 'false');
    toggleAnonBtn.textContent = anonymousMode ? '匿名投影：開啟中' : '匿名投影模式';
  }

  function getVisibleQuestionIds(qIds, viewState) {
    if (sectionFilter === 'ALL') return qIds;
    if (sectionFilter === 'OPEN') {
      var secs = (viewState && viewState.sections) || {};
      return qIds.filter(function (qid) {
        return secs[qid.charAt(0)] === 'OPEN';
      });
    }
    return qIds.filter(function (qid) {
      return qid.charAt(0) === sectionFilter;
    });
  }

  function getVisibleRows(rows, qIds) {
    if (studentFilter === 'ALL') return rows;
    return rows.filter(function (row) {
      if (studentFilter === 'OFFLINE') return row.isOffline;
      if (studentFilter === 'INCOMPLETE') return row.answeredCount < row.totalQuestions;
      if (studentFilter === 'WRONG') {
        for (var i = 0; i < qIds.length; i++) {
          var c = row.cells[qIds[i]];
          if (c && c.status === 'WRONG') return true;
        }
        return false;
      }
      return true;
    });
  }

  function getDisplayStudentName(row, rowIdx) {
    if (anonymousMode) {
      return '學生 #' + pad2(rowIdx + 1);
    }
    return row.participant.student_identifier;
  }

  function closeDetailPanel() {
    selectedDetail = null;
    cellDetailPanel.hidden = true;
    cellDetailPanel.textContent = '';
  }

  function renderDetailPanel(stats, qMetaMap) {
    if (!selectedDetail || !stats) {
      cellDetailPanel.hidden = true;
      return;
    }

    cellDetailPanel.textContent = '';
    var qId = selectedDetail.questionId;
    var qMeta = qMetaMap[qId] || null;
    var qTitleText = qMeta && qMeta.text ? qMeta.text : '（未設定題目說明）';
    var stdAnsLabel = global.CLTStats.formatCorrectAnswer(qMeta);

    var header = document.createElement('div');
    header.className = 'detail-panel-header';
    var titleWrap = document.createElement('div');
    var titleEl = document.createElement('strong');
    var closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.id = 'detail-panel-close';
    closeBtn.className = 'btn btn-sm';
    closeBtn.textContent = '關閉 ✕';
    closeBtn.addEventListener('click', function () {
      closeDetailPanel();
      renderDashboard();
    });

    if (selectedDetail.type === 'cell') {
      var foundRow = null;
      var foundIdx = 0;
      for (var r = 0; r < stats.rows.length; r++) {
        if (stats.rows[r].participant.participant_id === selectedDetail.participantId) {
          foundRow = stats.rows[r];
          foundIdx = r;
          break;
        }
      }
      var cell = foundRow && foundRow.cells[qId];
      if (!foundRow || !cell || !cell.data) {
        closeDetailPanel();
        return;
      }
      var stuLabel = getDisplayStudentName(foundRow, foundIdx);
      titleEl.textContent = stuLabel + ' — 題目 ' + qId + '：' + qTitleText + '（共 ' + cell.data.attempts.length + ' 次作答）';
      titleWrap.appendChild(titleEl);

      var stdDiv = document.createElement('div');
      stdDiv.className = 'detail-std-ans';
      stdDiv.textContent = '標準答案：' + stdAnsLabel;
      titleWrap.appendChild(stdDiv);

      header.appendChild(titleWrap);
      header.appendChild(closeBtn);
      cellDetailPanel.appendChild(header);

      var ul = document.createElement('ul');
      ul.style.margin = '8px 0 0';
      ul.style.paddingLeft = '20px';
      for (var i = 0; i < cell.data.attempts.length; i++) {
        var a = cell.data.attempts[i];
        var li = document.createElement('li');
        var dispAns = global.CLTStats.formatAnswerDisplay(a.answer, qMeta);
        var tsShort = a.server_timestamp ? a.server_timestamp.slice(11, 19) : '';
        li.textContent = '第 ' + a.attempt + ' 次：答案「' + dispAns + '」— ' +
          (a.correct ? '正確' : '錯誤') + '（作答耗時 ' + Math.round((a.duration_ms || 0) / 1000) +
          ' 秒 · 紀錄於 ' + tsShort + '）';
        ul.appendChild(li);
      }
      cellDetailPanel.appendChild(ul);
      cellDetailPanel.hidden = false;
      return;
    }

    if (selectedDetail.type === 'question') {
      var qStat = null;
      for (var qsIdx = 0; qsIdx < stats.questionStats.length; qsIdx++) {
        if (stats.questionStats[qsIdx].questionId === qId) {
          qStat = stats.questionStats[qsIdx];
          break;
        }
      }
      if (!qStat) {
        closeDetailPanel();
        return;
      }
      titleEl.textContent = '題目 ' + qId + '：' + qTitleText;
      titleWrap.appendChild(titleEl);

      var stdDiv2 = document.createElement('div');
      stdDiv2.className = 'detail-std-ans';
      var firstRateText = qStat.firstTryRate === null ? '—' : Math.round(qStat.firstTryRate * 100) + '%';
      var finalRateText = qStat.correctRate === null ? '—' : Math.round(qStat.correctRate * 100) + '%';
      stdDiv2.textContent = '標準答案：' + stdAnsLabel + ' ｜ 已作答 ' + qStat.attemptedCount +
        ' 人 ｜ 首次答對率 ' + firstRateText + ' ｜ 最終答對率 ' + finalRateText;
      titleWrap.appendChild(stdDiv2);

      header.appendChild(titleWrap);
      header.appendChild(closeBtn);
      cellDetailPanel.appendChild(header);

      var dist = qStat.answerDistribution || [];
      if (dist.length === 0) {
        var emptyP = document.createElement('p');
        emptyP.style.margin = '8px 0 0';
        emptyP.style.color = 'var(--muted)';
        emptyP.textContent = '尚無學生作答紀錄。';
        cellDetailPanel.appendChild(emptyP);
      } else {
        if (qStat.topWrongAnswers && qStat.topWrongAnswers.length > 0) {
          var wrongCallout = document.createElement('div');
          wrongCallout.className = 'detail-wrong-callout';
          var topParts = [];
          for (var twi = 0; twi < qStat.topWrongAnswers.length; twi++) {
            var tw = qStat.topWrongAnswers[twi];
            topParts.push((twi + 1) + '. ' + global.CLTStats.formatAnswerDisplay(tw.answer, qMeta) + '（' + tw.studentCount + ' 人）');
          }
          wrongCallout.textContent = '最常見錯答：' + topParts.join('｜');
          cellDetailPanel.appendChild(wrongCallout);
        }

        var distHeader = document.createElement('div');
        distHeader.style.marginTop = '8px';
        distHeader.style.fontWeight = '700';
        distHeader.textContent = '全班答案／選項分布：';
        cellDetailPanel.appendChild(distHeader);

        var maxStu = 1;
        for (var d0 = 0; d0 < dist.length; d0++) {
          if (dist[d0].studentCount > maxStu) maxStu = dist[d0].studentCount;
        }
        var dList = document.createElement('ul');
        dList.className = 'dist-list';
        for (var d1 = 0; d1 < dist.length; d1++) {
          var item = dist[d1];
          var dLi = document.createElement('li');
          dLi.className = 'dist-item';

          var ansSpan = document.createElement('span');
          ansSpan.textContent = (item.correct ? '✓ ' : '× ') + global.CLTStats.formatAnswerDisplay(item.answer, qMeta);
          ansSpan.style.fontWeight = '600';
          ansSpan.style.color = item.correct ? '#15803d' : '#b91c1c';

          var track = document.createElement('div');
          track.className = 'dist-bar-track';
          var fill = document.createElement('div');
          fill.className = 'dist-bar-fill ' + (item.correct ? 'is-correct' : 'is-wrong');
          fill.style.width = Math.round((item.studentCount / maxStu) * 100) + '%';
          track.appendChild(fill);

          var cntSpan = document.createElement('span');
          cntSpan.style.color = 'var(--muted)';
          var cntText = item.studentCount + ' 人（' + item.attemptCount + ' 次）';
          if (!item.correct && item.currentStudentCount > 0) {
            cntText += ' · 仍錯 ' + item.currentStudentCount + ' 人';
          }
          cntSpan.textContent = cntText;

          dLi.appendChild(ansSpan);
          dLi.appendChild(track);
          dLi.appendChild(cntSpan);
          dList.appendChild(dLi);
        }
        cellDetailPanel.appendChild(dList);
      }
      cellDetailPanel.hidden = false;
    }
  }

  function copyTextWithFeedback(text, btn, defaultLabel) {
    if (!text) return;
    function markCopied() {
      if (!btn) return;
      btn.textContent = '已複製';
      setTimeout(function () { btn.textContent = defaultLabel; }, 1500);
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(markCopied).catch(function () {
        markCopied();
      });
      return;
    }
    try {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      markCopied();
    } catch (e) {
      // ignore copy fallback failure
    }
  }

  var renderedWrongFilterKey = '';
  var wrongScopeBtns = {};
  var wrongModeBtns = {};
  var wrongSortBtns = {};

  function renderWrongFilterBars(secKeys, act) {
    var scopeOpts = [{ id: 'ALL', label: '全部' }, { id: 'OPEN', label: '只看開放中' }];
    for (var i = 0; i < secKeys.length; i++) {
      scopeOpts.push({ id: secKeys[i], label: 'Section ' + secKeys[i], title: findSectionTitle(act, secKeys[i]) });
    }
    if (!scopeOpts.some(function (o) { return o.id === wrongScope; })) {
      wrongScope = 'ALL';
    }

    var modeOpts = [
      { id: 'ALL_WRONG', label: '曾犯錯（含已改對）' },
      { id: 'CURRENT_WRONG', label: '僅目前仍錯' }
    ];
    var sortOpts = [
      { id: 'MOST_WRONG', label: '最多人錯優先' },
      { id: 'ORDER', label: '按題號' }
    ];

    var fKey = (act ? act.id : '') + ':' + secKeys.join(',');
    if (fKey !== renderedWrongFilterKey) {
      renderedWrongFilterKey = fKey;
      wrongScopeBtns = {};
      wrongModeBtns = {};
      wrongSortBtns = {};
      if (wrongScopeBar) wrongScopeBar.textContent = '';
      if (wrongModeBar) wrongModeBar.textContent = '';
      if (wrongSortBar) wrongSortBar.textContent = '';

      if (wrongScopeBar) {
        for (var si = 0; si < scopeOpts.length; si++) {
          (function (opt) {
            var btn = document.createElement('button');
            btn.type = 'button';
            btn.textContent = opt.label;
            if (opt.title) btn.title = opt.title;
            btn.setAttribute('data-wrong-scope', opt.id);
            btn.addEventListener('click', function () {
              wrongScope = opt.id;
              renderDashboard();
            });
            wrongScopeBar.appendChild(btn);
            wrongScopeBtns[opt.id] = btn;
          })(scopeOpts[si]);
        }
      }

      if (wrongModeBar) {
        for (var mi = 0; mi < modeOpts.length; mi++) {
          (function (opt) {
            var btn = document.createElement('button');
            btn.type = 'button';
            btn.textContent = opt.label;
            btn.setAttribute('data-wrong-mode', opt.id);
            btn.addEventListener('click', function () {
              wrongMode = opt.id;
              renderDashboard();
            });
            wrongModeBar.appendChild(btn);
            wrongModeBtns[opt.id] = btn;
          })(modeOpts[mi]);
        }
      }

      if (wrongSortBar) {
        for (var soi = 0; soi < sortOpts.length; soi++) {
          (function (opt) {
            var btn = document.createElement('button');
            btn.type = 'button';
            btn.textContent = opt.label;
            btn.setAttribute('data-wrong-sort', opt.id);
            btn.addEventListener('click', function () {
              wrongSort = opt.id;
              renderDashboard();
            });
            wrongSortBar.appendChild(btn);
            wrongSortBtns[opt.id] = btn;
          })(sortOpts[soi]);
        }
      }
    }

    for (var usi = 0; usi < scopeOpts.length; usi++) {
      var scId = scopeOpts[usi].id;
      if (wrongScopeBtns[scId]) {
        wrongScopeBtns[scId].className = 'pill-btn' + (wrongScope === scId ? ' active' : '');
      }
    }
    for (var umi = 0; umi < modeOpts.length; umi++) {
      var mId = modeOpts[umi].id;
      if (wrongModeBtns[mId]) {
        wrongModeBtns[mId].className = 'pill-btn' + (wrongMode === mId ? ' active' : '');
      }
    }
    for (var usoi = 0; usoi < sortOpts.length; usoi++) {
      var soId = sortOpts[usoi].id;
      if (wrongSortBtns[soId]) {
        wrongSortBtns[soId].className = 'pill-btn' + (wrongSort === soId ? ' active' : '');
      }
    }

    if (toggleHideAnsBtn) {
      toggleHideAnsBtn.className = 'btn btn-sm' + (hideStandardAnswer ? ' btn-toggle-active' : '');
      toggleHideAnsBtn.setAttribute('aria-pressed', hideStandardAnswer ? 'true' : 'false');
      toggleHideAnsBtn.textContent = hideStandardAnswer ? '已隱藏標準答案' : '隱藏標準答案';
    }
  }

  function renderWrongSummary(stats, qMetaMap, viewState, secKeys, act, displayNameByPid) {
    if (!areaWrongSummary) return;
    renderWrongFilterBars(secKeys, act);

    var secs = (viewState && viewState.sections) || {};
    var totalWrongQuestions = 0;
    var filtered = [];

    for (var i = 0; i < stats.questionStats.length; i++) {
      var qSt = stats.questionStats[i];
      var summary = global.CLTStats.summarizeQuestionWrongAnswers(qSt, qMetaMap[qSt.questionId], {
        mode: wrongMode,
        limit: 3
      });
      if (summary.items.length > 0) {
        totalWrongQuestions += 1;
      } else {
        continue;
      }

      var qSec = qSt.questionId.charAt(0);
      if (wrongScope === 'OPEN' && secs[qSec] !== 'OPEN') continue;
      if (wrongScope !== 'ALL' && wrongScope !== 'OPEN' && qSec !== wrongScope) continue;

      filtered.push({ summary: summary, orderIdx: i });
    }

    if (jumpWrongSummaryBtn) {
      jumpWrongSummaryBtn.textContent = '錯答總結（' + totalWrongQuestions + ' 題有錯）';
    }

    if (wrongSort === 'MOST_WRONG') {
      filtered.sort(function (a, b) {
        if (b.summary.wrongStudentCount !== a.summary.wrongStudentCount) {
          return b.summary.wrongStudentCount - a.summary.wrongStudentCount;
        }
        if (b.summary.currentWrongCount !== a.summary.currentWrongCount) {
          return b.summary.currentWrongCount - a.summary.currentWrongCount;
        }
        return a.orderIdx - b.orderIdx;
      });
    }

    lastWrongSummaryIds = filtered.map(function (entry) { return entry.summary.questionId; });

    if (wrongSummaryMeta) {
      if (filtered.length > 0) {
        wrongSummaryMeta.textContent = filtered.length + ' 題有錯答';
        wrongSummaryMeta.className = 'badge badge-danger';
      } else {
        wrongSummaryMeta.textContent = '尚無錯答';
        wrongSummaryMeta.className = 'badge';
      }
    }
    if (copyWrongSummaryBtn) {
      copyWrongSummaryBtn.disabled = filtered.length === 0;
    }

    if (filtered.length === 0) {
      if (wrongSummaryEmpty) {
        wrongSummaryEmpty.textContent = totalWrongQuestions > 0
          ? '目前篩選範圍及統計口徑下沒有錯答紀錄（可切換「範圍」或「統計口徑」查看）。'
          : '目前尚未有學生錯答紀錄，學生提交錯答後會自動即時總結於此。';
        wrongSummaryEmpty.hidden = false;
      }
      if (wrongSummaryGrid) {
        wrongSummaryGrid.hidden = true;
        wrongSummaryGrid.textContent = '';
      }
      return;
    }

    if (wrongSummaryEmpty) wrongSummaryEmpty.hidden = true;
    if (!wrongSummaryGrid) return;
    wrongSummaryGrid.hidden = false;
    wrongSummaryGrid.textContent = '';

    for (var fi = 0; fi < filtered.length; fi++) {
      (function (summary) {
        var card = document.createElement('article');
        var isResolved = wrongMode === 'ALL_WRONG' && summary.currentWrongCount === 0;
        card.className = 'wrong-card' + (isResolved ? ' is-resolved' : '');
        card.setAttribute('data-wrong-qid', summary.questionId);

        var head = document.createElement('div');
        head.className = 'wrong-card-head';

        var titleGroup = document.createElement('div');
        titleGroup.className = 'wrong-card-title-group';
        var qidBtn = document.createElement('button');
        qidBtn.type = 'button';
        qidBtn.className = 'wrong-card-qid';
        qidBtn.textContent = summary.questionId;
        qidBtn.title = '點擊於上方矩陣檢視 ' + summary.questionId + ' 完整分布';
        qidBtn.addEventListener('click', function () {
          selectedDetail = { type: 'question', questionId: summary.questionId };
          renderDashboard();
          cellDetailPanel.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        });
        var qTextSpan = document.createElement('span');
        qTextSpan.className = 'wrong-card-qtext';
        qTextSpan.textContent = summary.questionText || '（未設定題目說明）';
        titleGroup.appendChild(qidBtn);
        titleGroup.appendChild(qTextSpan);

        var badges = document.createElement('div');
        badges.className = 'wrong-card-badges';
        var wrongBadge = document.createElement('span');
        wrongBadge.className = 'badge badge-danger';
        wrongBadge.textContent = summary.wrongStudentCount + '/' + summary.attemptedCount +
          (wrongMode === 'CURRENT_WRONG' ? ' 人仍錯' : ' 人曾錯');
        badges.appendChild(wrongBadge);

        if (wrongMode === 'ALL_WRONG') {
          var statusBadge = document.createElement('span');
          if (summary.currentWrongCount > 0) {
            statusBadge.className = 'badge badge-warn';
            statusBadge.textContent = summary.currentWrongCount + ' 人仍錯';
          } else {
            statusBadge.className = 'badge badge-ok';
            statusBadge.textContent = '已全改對';
          }
          badges.appendChild(statusBadge);
        }

        head.appendChild(titleGroup);
        head.appendChild(badges);
        card.appendChild(head);

        if (!hideStandardAnswer) {
          var stdEl = document.createElement('div');
          stdEl.className = 'wrong-card-std';
          stdEl.textContent = '標準答案：' + summary.standardAnswer;
          card.appendChild(stdEl);
        }

        var isExpanded = Boolean(expandedWrongCards[summary.questionId]);
        var visibleItems = isExpanded ? summary.items.concat(summary.remainingItems) : summary.items;

        var list = document.createElement('ul');
        list.className = 'wrong-rank-list';
        for (var vi = 0; vi < visibleItems.length; vi++) {
          var item = visibleItems[vi];
          var li = document.createElement('li');
          li.className = 'wrong-rank-item';
          if (item.participantIds && item.participantIds.length > 0) {
            var names = [];
            for (var pni = 0; pni < item.participantIds.length; pni++) {
              var nm = displayNameByPid[item.participantIds[pni]];
              if (nm) names.push(nm);
            }
            if (names.length > 0) {
              li.title = '作答學生：' + names.join('、');
            }
          }

          var topRow = document.createElement('div');
          topRow.className = 'wrong-rank-top';

          var labelSpan = document.createElement('span');
          labelSpan.className = 'wrong-rank-label';
          var rankNum = document.createElement('span');
          rankNum.className = 'wrong-rank-num';
          rankNum.textContent = '#' + (vi + 1);
          labelSpan.appendChild(rankNum);
          labelSpan.appendChild(document.createTextNode(item.label));

          var countSpan = document.createElement('span');
          countSpan.className = 'wrong-rank-count';
          var countTxt = item.count + ' 人（' + item.pctOfAttempted + '%）';
          if (wrongMode === 'ALL_WRONG' && item.currentStudentCount > 0) {
            countTxt += ' · 仍錯 ' + item.currentStudentCount;
          }
          countSpan.textContent = countTxt;

          topRow.appendChild(labelSpan);
          topRow.appendChild(countSpan);

          var track = document.createElement('div');
          track.className = 'wrong-rank-bar-track';
          var fill = document.createElement('div');
          fill.className = 'wrong-rank-bar-fill';
          fill.style.width = Math.min(100, Math.max(4, item.pctOfAttempted)) + '%';
          track.appendChild(fill);

          li.appendChild(topRow);
          li.appendChild(track);
          list.appendChild(li);
        }
        card.appendChild(list);

        if (summary.remainingDistinctCount > 0) {
          var expandBtn = document.createElement('button');
          expandBtn.type = 'button';
          expandBtn.className = 'btn btn-sm';
          expandBtn.style.alignSelf = 'flex-start';
          expandBtn.textContent = isExpanded
            ? '收合其餘錯答'
            : '展開其餘 ' + summary.remainingDistinctCount + ' 種錯答';
          expandBtn.addEventListener('click', function () {
            expandedWrongCards[summary.questionId] = !expandedWrongCards[summary.questionId];
            renderDashboard();
          });
          card.appendChild(expandBtn);
        }

        var footer = document.createElement('div');
        footer.className = 'wrong-card-footer';

        var distBtn = document.createElement('button');
        distBtn.type = 'button';
        distBtn.className = 'btn btn-sm';
        distBtn.textContent = '查看完整分布';
        distBtn.addEventListener('click', function () {
          selectedDetail = { type: 'question', questionId: summary.questionId };
          renderDashboard();
          cellDetailPanel.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        });

        var copyBtn = document.createElement('button');
        copyBtn.type = 'button';
        copyBtn.className = 'btn btn-sm';
        copyBtn.textContent = '複製此題摘要';
        copyBtn.addEventListener('click', function () {
          var txt = global.CLTStats.buildWrongSummaryText(stats, qMetaMap, {
            questionId: summary.questionId,
            mode: wrongMode,
            hideStandardAnswer: hideStandardAnswer
          });
          copyTextWithFeedback(txt, copyBtn, '複製此題摘要');
        });

        footer.appendChild(distBtn);
        footer.appendChild(copyBtn);
        card.appendChild(footer);

        wrongSummaryGrid.appendChild(card);
      })(filtered[fi].summary);
    }
  }

  function renderDashboard() {
    var viewState = getEffectiveState();
    if (!currentSession || !viewState) {
      infoClass.textContent = '—';
      infoActivity.textContent = '—';
      infoJoinCode.textContent = '—';
      projectJoinBtn.disabled = true;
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
      if (toggleOnlineTakeoverChk) {
        toggleOnlineTakeoverChk.disabled = true;
        toggleOnlineTakeoverChk.checked = true;
      }
      if (conflictAlertBox) conflictAlertBox.hidden = true;
      renderedSectionsKey = '';
      renderedFilterKey = '';
      secFilterBtns = {};
      stuFilterBtns = {};
      renderedMatrixHeadKey = '';
      renderedMatrixBodyKey = '';
      renderedWrongFilterKey = '';
      wrongScopeBtns = {};
      wrongModeBtns = {};
      wrongSortBtns = {};
      lastWrongSummaryIds = [];
      headNodes = { qThById: {}, accThById: {}, wrongThById: {}, qMetaMap: {} };
      bodyRowNodes = [];
      sectionControlsEl.textContent = '';
      quickActionsEl.textContent = '';
      sectionFilterBar.textContent = '';
      studentFilterBar.textContent = '';
      if (wrongScopeBar) wrongScopeBar.textContent = '';
      if (wrongModeBar) wrongModeBar.textContent = '';
      if (wrongSortBar) wrongSortBar.textContent = '';
      if (wrongSummaryGrid) {
        wrongSummaryGrid.textContent = '';
        wrongSummaryGrid.hidden = true;
      }
      if (wrongSummaryEmpty) {
        wrongSummaryEmpty.textContent = '請先建立新課堂或選擇現有課堂。';
        wrongSummaryEmpty.hidden = false;
      }
      if (wrongSummaryMeta) {
        wrongSummaryMeta.textContent = '尚無錯答';
        wrongSummaryMeta.className = 'badge';
      }
      if (copyWrongSummaryBtn) copyWrongSummaryBtn.disabled = true;
      if (jumpWrongSummaryBtn) jumpWrongSummaryBtn.textContent = '錯答總結（0 題有錯）';
      matrixHead.textContent = '';
      matrixBody.textContent = '';
      qStatsBody.textContent = '';
      closeDetailPanel();
      ackSummary.textContent = '請先建立新課堂或選擇現有課堂';
      ackUnconfirmed.textContent = '';
      ackOffline.textContent = '';
      return;
    }

    var act = findActivity(currentSession.activity_id);
    var qMetaMap = global.CLTStats.buildQuestionMetaMap(act);
    lastQMetaMap = qMetaMap;
    var ansBucket = answersBySession[currentSessionId] || { cursor: 0, list: [] };
    var qIds = getQuestionIdsForActivity(act, ansBucket.list);
    var isEnded = currentSession.status === 'ENDED' || viewState.sessionStatus === 'ENDED';
    var joinUrl = buildJoinUrl(currentSession);

    infoClass.textContent = currentSession.class_name;
    infoActivity.textContent = act.title;
    infoJoinCode.textContent = currentSession.join_code;
    projectJoinBtn.disabled = false;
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
    if (toggleOnlineTakeoverChk) {
      toggleOnlineTakeoverChk.disabled = isEnded;
      toggleOnlineTakeoverChk.checked = viewState.allowOnlineTakeover !== false;
    }

    if (document.activeElement !== announcementInput && announcementInput.value === '' && viewState.announcement) {
      announcementInput.value = viewState.announcement;
    }

    // Section controls (updated in-place so buttons keep identity/focus across polls)
    var secKeys = Object.keys(viewState.sections || {});
    ensureSectionControls(secKeys, act);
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

    // Compute stats
    var stats = global.CLTStats.computeDashboardStats({
      participants: currentParticipants,
      answers: ansBucket.list,
      state: viewState,
      questionIds: qIds,
      nowMs: Date.now()
    });
    lastStats = { stats: stats, qIds: qIds };

    var qStatById = Object.create(null);
    for (var qsMapI = 0; qsMapI < stats.questionStats.length; qsMapI++) {
      qStatById[stats.questionStats[qsMapI].questionId] = stats.questionStats[qsMapI];
    }

    var displayNameByPid = Object.create(null);
    for (var dni = 0; dni < stats.rows.length; dni++) {
      displayNameByPid[stats.rows[dni].participant.participant_id] = getDisplayStudentName(stats.rows[dni], dni);
    }

    // Conflict / Takeover alerts (updated in-place by participantId so buttons keep identity across polls)
    if (conflictAlertBox && conflictAlertList && conflictAlertCount) {
      var visibleConflicts = isEnded ? [] : (currentConflicts || []);
      if (visibleConflicts.length === 0) {
        renderedConflictsKey = '';
        conflictRowNodes = {};
        conflictAlertBox.hidden = true;
        conflictAlertList.textContent = '';
      } else {
        conflictAlertBox.hidden = false;
        conflictAlertCount.textContent = String(visibleConflicts.length);
        var nextConflictsKey = visibleConflicts.map(function (c) { return c.participantId; }).join('|');
        if (nextConflictsKey !== renderedConflictsKey) {
          renderedConflictsKey = nextConflictsKey;
          conflictRowNodes = {};
          conflictAlertList.textContent = '';
          for (var ci = 0; ci < visibleConflicts.length; ci++) {
            var cf = visibleConflicts[ci];
            var itemEl = document.createElement('div');
            itemEl.className = 'conflict-item';
            itemEl.setAttribute('data-conflict-pid', cf.participantId);

            var metaEl = document.createElement('div');
            metaEl.className = 'conflict-meta';

            var idStrong = document.createElement('strong');
            metaEl.appendChild(idStrong);

            var badgeEl = document.createElement('span');
            metaEl.appendChild(badgeEl);

            var descSpan = document.createElement('span');
            metaEl.appendChild(descSpan);

            var actEl = document.createElement('div');
            actEl.className = 'conflict-actions';

            var relCBtn = document.createElement('button');
            relCBtn.type = 'button';
            relCBtn.className = 'btn btn-sm btn-primary';
            relCBtn.setAttribute('data-release-pid', cf.participantId);
            relCBtn.textContent = '放行（保留作答）';
            actEl.appendChild(relCBtn);

            var rstCBtn = document.createElement('button');
            rstCBtn.type = 'button';
            rstCBtn.className = 'btn btn-sm btn-danger';
            rstCBtn.setAttribute('data-reset-pid', cf.participantId);
            rstCBtn.textContent = '清空並放行';
            actEl.appendChild(rstCBtn);

            itemEl.appendChild(metaEl);
            itemEl.appendChild(actEl);
            conflictAlertList.appendChild(itemEl);
            conflictRowNodes[cf.participantId] = {
              idStrong: idStrong,
              badgeEl: badgeEl,
              descSpan: descSpan,
              relCBtn: relCBtn,
              rstCBtn: rstCBtn
            };
          }
        }
        for (var uci = 0; uci < visibleConflicts.length; uci++) {
          var ucf = visibleConflicts[uci];
          var cNodes = conflictRowNodes[ucf.participantId];
          if (!cNodes) continue;
          var displayId = anonymousMode
            ? (displayNameByPid[ucf.participantId] || '學生')
            : ucf.studentIdentifier;
          if (cNodes.idStrong.textContent !== displayId) {
            cNodes.idStrong.textContent = displayId;
          }
          var badgeCls = '';
          var badgeTxt = '';
          var reasonText = '';
          if (ucf.status === 'WAITING_RELEASE') {
            badgeCls = 'badge badge-danger';
            badgeTxt = '待處理衝突';
            if (ucf.reason === 'TAKEOVER_LOCKED') {
              reasonText = '已達接管上限，需老師點擊放行';
            } else if (ucf.reason === 'TEACHER_APPROVAL_ONLY') {
              reasonText = '已設為僅限老師放行，等待你操作';
            } else {
              reasonText = '在線學號衝突：等待學生確認接管或老師放行';
            }
          } else {
            badgeCls = 'badge badge-warn';
            badgeTxt = '已接管';
            reasonText = '已由學生確認接管 ' + (ucf.takeoverCount || 1) + ' 次';
          }
          if (cNodes.badgeEl.className !== badgeCls) cNodes.badgeEl.className = badgeCls;
          if (cNodes.badgeEl.textContent !== badgeTxt) cNodes.badgeEl.textContent = badgeTxt;
          var fullDesc = reasonText + (ucf.lastEventAt ? '（' + ucf.lastEventAt.slice(11, 19) + '）' : '');
          if (cNodes.descSpan.textContent !== fullDesc) cNodes.descSpan.textContent = fullDesc;
        }
      }
    }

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

    // Toolbars & Filters
    renderFilterBars(secKeys, act);
    var visibleQIds = getVisibleQuestionIds(qIds, viewState);
    var visibleRows = getVisibleRows(stats.rows, qIds);

    // Group visible questions by Section
    var secGroups = [];
    var secTintById = Object.create(null);
    for (var gi = 0; gi < visibleQIds.length; gi++) {
      var gQid = visibleQIds[gi];
      var gSec = gQid.charAt(0);
      if (!secGroups.length || secGroups[secGroups.length - 1].secId !== gSec) {
        var tIdx = secGroups.length % 2;
        secTintById[gSec] = tIdx;
        secGroups.push({ secId: gSec, title: findSectionTitle(act, gSec), count: 1, tintIdx: tIdx });
      } else {
        secGroups[secGroups.length - 1].count += 1;
      }
    }

    // Matrix Header (4 rows: Section groups, Question IDs, Class accuracy summary, Top wrong answer; rebuilt only on structural change)
    var hasQCols = visibleQIds.length > 0;
    var headStructKey = act.id + '|' + visibleQIds.join(',') + '|' +
      secGroups.map(function (g) { return g.secId + ':' + g.title; }).join(',');
    if (headStructKey !== renderedMatrixHeadKey) {
      renderedMatrixHeadKey = headStructKey;
      headNodes = { qThById: {}, accThById: {}, wrongThById: {}, secTintById: secTintById };
      matrixHead.textContent = '';
      var rowSpanAll = hasQCols ? 4 : 1;

      var hr1 = document.createElement('tr');
      var thStu = document.createElement('th');
      thStu.className = 'col-student';
      thStu.rowSpan = rowSpanAll;
      thStu.textContent = '學生';
      hr1.appendChild(thStu);

      for (var sgi = 0; sgi < secGroups.length; sgi++) {
        var grp = secGroups[sgi];
        var thGrp = document.createElement('th');
        thGrp.colSpan = grp.count;
        thGrp.className = 'sec-group-th sec-tint-' + grp.tintIdx + ' sec-start';
        thGrp.textContent = grp.title;
        hr1.appendChild(thGrp);
      }

      var rightHeads = ['完成題數', '首次答對率', '最終答對率', '最後同步', '已確認版本', '操作'];
      for (var rhi = 0; rhi < rightHeads.length; rhi++) {
        var thRight = document.createElement('th');
        thRight.rowSpan = rowSpanAll;
        if (rhi === 0) thRight.className = 'sec-start';
        thRight.textContent = rightHeads[rhi];
        hr1.appendChild(thRight);
      }
      matrixHead.appendChild(hr1);

      if (hasQCols) {
        var hr2 = document.createElement('tr');
        var hr3 = document.createElement('tr');
        hr3.className = 'matrix-acc-row';
        var hr4 = document.createElement('tr');
        hr4.className = 'matrix-wrong-row';

        for (var vqi = 0; vqi < visibleQIds.length; vqi++) {
          var qId = visibleQIds[vqi];
          var sId = qId.charAt(0);
          var isSecStartH = vqi === 0 || visibleQIds[vqi - 1].charAt(0) !== sId;
          var tint = secTintById[sId] || 0;

          var thQ = document.createElement('th');
          var qBtn = document.createElement('button');
          qBtn.type = 'button';
          qBtn.className = 'q-head-btn';
          qBtn.setAttribute('data-qid', qId);
          qBtn.textContent = qId;
          thQ.appendChild(qBtn);
          hr2.appendChild(thQ);

          var thAcc = document.createElement('th');
          hr3.appendChild(thAcc);

          var thWrong = document.createElement('th');
          var wBtn = document.createElement('button');
          wBtn.type = 'button';
          wBtn.className = 'q-wrong-btn';
          wBtn.setAttribute('data-qid', qId);
          thWrong.appendChild(wBtn);
          hr4.appendChild(thWrong);

          headNodes.qThById[qId] = { th: thQ, btn: qBtn, tint: tint, isSecStart: isSecStartH };
          headNodes.accThById[qId] = { th: thAcc, isSecStart: isSecStartH };
          headNodes.wrongThById[qId] = { th: thWrong, btn: wBtn, isSecStart: isSecStartH };
        }

        matrixHead.appendChild(hr2);
        matrixHead.appendChild(hr3);
        matrixHead.appendChild(hr4);
      }
    }

    // Update header tooltips, selection highlight, accuracy row, and top-wrong row in-place
    for (var uqi = 0; uqi < visibleQIds.length; uqi++) {
      var uQid = visibleQIds[uqi];
      var hRef = headNodes.qThById[uQid];
      var aRef = headNodes.accThById[uQid];
      var wRef = headNodes.wrongThById[uQid];
      var qMetaH = qMetaMap[uQid];
      var stdLabelH = global.CLTStats.formatCorrectAnswer(qMetaH);
      var isQSelected = selectedDetail && selectedDetail.type === 'question' && selectedDetail.questionId === uQid;
      if (hRef) {
        hRef.th.className = 'q-head-th sec-tint-' + hRef.tint + (hRef.isSecStart ? ' sec-start' : '') + (isQSelected ? ' cell-selected' : '');
        hRef.btn.title = uQid + (qMetaH && qMetaH.text ? '：' + qMetaH.text : '') + '｜標準答案：' + stdLabelH + '（點擊查看詳情）';
      }
      var qSt = qStatById[uQid];
      if (aRef) {
        var accCls = aRef.isSecStart ? 'sec-start' : '';
        if (!qSt || qSt.correctRate === null) {
          aRef.th.textContent = '—';
          aRef.th.className = accCls;
          aRef.th.title = '';
        } else {
          var pct = Math.round(qSt.correctRate * 100);
          aRef.th.textContent = pct + '%';
          aRef.th.className = (accCls ? accCls + ' ' : '') + (pct >= 80 ? 'acc-high' : (pct >= 50 ? 'acc-mid' : 'acc-low'));
          aRef.th.title = uQid + ' 最終答對率 ' + pct + '%（' + qSt.finalCorrectCount + '/' + qSt.attemptedCount + ' 人）';
        }
      }
      if (wRef) {
        var wSummary = qSt ? global.CLTStats.summarizeQuestionWrongAnswers(qSt, qMetaH, { mode: wrongMode, limit: 3 }) : null;
        var wBaseCls = wRef.isSecStart ? 'sec-start ' : '';
        if (wSummary && wSummary.items.length > 0) {
          var wTop = wSummary.items[0];
          wRef.th.className = wBaseCls + 'has-wrong';
          wRef.btn.className = 'q-wrong-btn';
          wRef.btn.textContent = wTop.label + ' (' + wTop.count + ')';
          var wTipLines = [uQid + ' 最常見錯答：'];
          for (var wti = 0; wti < wSummary.items.length; wti++) {
            wTipLines.push((wti + 1) + '. ' + wSummary.items[wti].label + '（' + wSummary.items[wti].count + ' 人）');
          }
          wTipLines.push('（點擊查看完整分布）');
          wRef.btn.title = wTipLines.join('\n');
        } else {
          wRef.th.className = wBaseCls.trim();
          wRef.btn.className = 'q-wrong-btn q-wrong-empty';
          wRef.btn.textContent = '—';
          wRef.btn.title = uQid + ' 暫無錯答（點擊查看題目分布）';
        }
      }
    }

    // Matrix Rows (rebuilt only when visible participant order or visible question columns change)
    var bodyStructKey = visibleQIds.join(',') + '|' + visibleRows.map(function (r) { return r.participant.participant_id; }).join(',');
    if (bodyStructKey !== renderedMatrixBodyKey) {
      renderedMatrixBodyKey = bodyStructKey;
      bodyRowNodes = [];
      matrixBody.textContent = '';

      for (var bri = 0; bri < visibleRows.length; bri++) {
        var bRow = visibleRows[bri];
        var tr = document.createElement('tr');
        var tdId = document.createElement('td');
        tdId.className = 'col-student';
        tr.appendChild(tdId);

        var qTds = {};
        for (var bqk = 0; bqk < visibleQIds.length; bqk++) {
          var bQid = visibleQIds[bqk];
          var td = document.createElement('td');
          td.setAttribute('data-pid', bRow.participant.participant_id);
          td.setAttribute('data-qid', bQid);
          tr.appendChild(td);
          qTds[bQid] = td;
        }

        var tdComp = document.createElement('td');
        tdComp.className = 'sec-start';
        tr.appendChild(tdComp);

        var tdFirst = document.createElement('td');
        tr.appendChild(tdFirst);

        var tdFinal = document.createElement('td');
        tr.appendChild(tdFinal);

        var tdSeen = document.createElement('td');
        tr.appendChild(tdSeen);

        var tdAck = document.createElement('td');
        tr.appendChild(tdAck);

        var tdAct = document.createElement('td');
        var actWrap = document.createElement('div');
        actWrap.className = 'matrix-act-group';
        var relBtn = document.createElement('button');
        relBtn.type = 'button';
        relBtn.className = 'btn btn-sm';
        relBtn.setAttribute('data-release-pid', bRow.participant.participant_id);
        var rstBtn = document.createElement('button');
        rstBtn.type = 'button';
        rstBtn.className = 'btn btn-sm';
        rstBtn.setAttribute('data-reset-pid', bRow.participant.participant_id);
        rstBtn.textContent = '清空';
        rstBtn.title = '清空此學號誤佔紀錄並讓真本人重新作答';
        actWrap.appendChild(relBtn);
        actWrap.appendChild(rstBtn);
        tdAct.appendChild(actWrap);
        tr.appendChild(tdAct);

        matrixBody.appendChild(tr);
        bodyRowNodes.push({
          tdId: tdId,
          qTds: qTds,
          tdComp: tdComp,
          tdFirst: tdFirst,
          tdFinal: tdFinal,
          tdSeen: tdSeen,
          tdAck: tdAck,
          relBtn: relBtn,
          rstBtn: rstBtn
        });
      }
    }

    // Update matrix row cells in-place
    for (var ri = 0; ri < visibleRows.length; ri++) {
      var row = visibleRows[ri];
      var rNodes = bodyRowNodes[ri];
      if (!rNodes) continue;

      rNodes.tdId.textContent = getDisplayStudentName(row, ri) + (row.isOffline ? ' (離線?)' : '');

      for (var qk = 0; qk < visibleQIds.length; qk++) {
        var cQid = visibleQIds[qk];
        var cell = row.cells[cQid];
        var tdCell = rNodes.qTds[cQid];
        if (!tdCell) continue;
        var isSecStartC = qk === 0 || visibleQIds[qk - 1].charAt(0) !== cQid.charAt(0);
        var lockMark = cell.locked && cell.data ? ' 🔒' : '';
        var cls = '';
        var txt = '';
        if (cell.status === 'FIRST_CORRECT') {
          cls = 'cell-first-correct';
          txt = '✓' + lockMark;
        } else if (cell.status === 'RETRY_CORRECT') {
          cls = 'cell-retry-correct';
          txt = '重試✓' + lockMark;
        } else if (cell.status === 'WRONG') {
          cls = 'cell-wrong';
          txt = '×' + lockMark;
        } else if (cell.status === 'LOCKED') {
          cls = 'cell-locked';
          txt = '🔒';
        } else {
          cls = 'cell-unanswered';
          txt = '未答';
        }
        if (isSecStartC) cls += ' sec-start';
        if (selectedDetail && selectedDetail.type === 'cell' &&
            selectedDetail.participantId === row.participant.participant_id &&
            selectedDetail.questionId === cQid) {
          cls += ' cell-selected';
        }
        if (tdCell.className !== cls) tdCell.className = cls;
        if (tdCell.textContent !== txt) tdCell.textContent = txt;

        if (cell.data) {
          var qMetaCell = qMetaMap[cQid];
          var latestDisp = global.CLTStats.formatAnswerDisplay(cell.data.latestAnswer, qMetaCell);
          var tip = cQid + '（作答 ' + cell.data.attemptCount + ' 次）最後答案：' + latestDisp + '（點擊查看詳情）';
          if (tdCell.title !== tip) tdCell.title = tip;
          tdCell.setAttribute('data-has-data', '1');
        } else {
          if (tdCell.title !== '') tdCell.title = '';
          tdCell.setAttribute('data-has-data', '0');
        }
      }

      rNodes.tdComp.textContent = row.answeredCount + ' / ' + row.totalQuestions;
      rNodes.tdFirst.textContent = row.firstTryAccuracy === null ? '—' : Math.round(row.firstTryAccuracy * 100) + '%';
      rNodes.tdFinal.textContent = row.finalAccuracy === null ? '—' : Math.round(row.finalAccuracy * 100) + '%';
      rNodes.tdSeen.textContent = row.participant.last_seen_at ? row.participant.last_seen_at.slice(11, 19) : '—';
      rNodes.tdAck.textContent = 'v' + (row.participant.last_acknowledged_state_version || 0);
      rNodes.relBtn.textContent = row.participant.is_released ? '已重設' : '重設裝置';
      rNodes.relBtn.disabled = isEnded || row.participant.is_released;
      if (rNodes.rstBtn) {
        rNodes.rstBtn.disabled = isEnded;
      }
    }

    // Live-update open detail panel & live wrong-answer summary cards
    renderDetailPanel(stats, qMetaMap);
    renderWrongSummary(stats, qMetaMap, viewState, secKeys, act, displayNameByPid);

    // Overall KPIs
    kpiJoined.textContent = String(stats.totalJoined);
    kpiAnswered.textContent = String(stats.answeredStudentCount);
    kpiCompleted.textContent = String(stats.completedAllCount);
    kpiAvgComp.textContent = Math.round(stats.avgCompletionRate * 100) + '%';
    if (stats.mostMissed) {
      var mmMeta = qMetaMap[stats.mostMissed.questionId];
      kpiMostMissed.textContent = stats.mostMissed.questionId + '（' + Math.round(stats.mostMissed.correctRate * 100) + '% 對）';
      kpiMostMissed.title = mmMeta && mmMeta.text ? (stats.mostMissed.questionId + '：' + mmMeta.text) : '';
    } else {
      kpiMostMissed.textContent = '暫無';
      kpiMostMissed.title = '';
    }

    // Per-question stats (Area D)
    function makeRateCell(rate) {
      var td = document.createElement('td');
      if (rate === null) {
        td.textContent = '—';
        return td;
      }
      var pct = Math.round(rate * 100);
      var wrap = document.createElement('div');
      wrap.className = 'rate-cell';
      var bar = document.createElement('span');
      bar.className = 'rate-bar';
      var fill = document.createElement('span');
      fill.className = 'rate-bar-fill' + (pct < 50 ? ' is-low' : (pct < 80 ? ' is-mid' : ''));
      fill.style.width = pct + '%';
      bar.appendChild(fill);
      var txt = document.createElement('span');
      txt.textContent = pct + '%';
      if (pct < 50) {
        txt.style.color = '#b91c1c';
        txt.style.fontWeight = '700';
      }
      wrap.appendChild(bar);
      wrap.appendChild(txt);
      td.appendChild(wrap);
      return td;
    }

    qStatsBody.textContent = '';
    for (var qsi = 0; qsi < stats.questionStats.length; qsi++) {
      (function (qsItem) {
        var qMetaRow = qMetaMap[qsItem.questionId];
        var qtr = document.createElement('tr');

        var c1 = document.createElement('td');
        var c1Btn = document.createElement('button');
        c1Btn.type = 'button';
        c1Btn.className = 'q-head-btn';
        c1Btn.textContent = qsItem.questionId;
        c1Btn.addEventListener('click', function () {
          selectedDetail = { type: 'question', questionId: qsItem.questionId };
          renderDashboard();
          cellDetailPanel.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        });
        c1.appendChild(c1Btn);

        var cText = document.createElement('td');
        cText.className = 'q-text-cell';
        cText.textContent = qMetaRow && qMetaRow.text ? qMetaRow.text : '—';

        var cAns = document.createElement('td');
        cAns.className = 'q-ans-cell';
        cAns.textContent = global.CLTStats.formatCorrectAnswer(qMetaRow);

        var c2 = document.createElement('td');
        c2.textContent = String(qsItem.attemptedCount);

        var c3 = makeRateCell(qsItem.firstTryRate);
        var c4 = makeRateCell(qsItem.correctRate);

        var cWrong = document.createElement('td');
        cWrong.className = 'q-ans-cell';
        if (qsItem.topWrongAnswers && qsItem.topWrongAnswers.length > 0) {
          var wUl = document.createElement('ul');
          wUl.className = 'q-wrong-list';
          for (var wli = 0; wli < qsItem.topWrongAnswers.length; wli++) {
            var wItem = qsItem.topWrongAnswers[wli];
            var wLi = document.createElement('li');
            wLi.className = 'q-wrong-item' + (wli === 0 ? ' is-primary' : '');
            var wLabel = global.CLTStats.formatAnswerDisplay(wItem.answer, qMetaRow) + '（' + wItem.studentCount + ' 人）';
            wLi.textContent = wli === 0 ? wLabel : ('#' + (wli + 1) + ' ' + wLabel);
            wUl.appendChild(wLi);
          }
          if (qsItem.otherWrongAnswerCount > 0) {
            var wMore = document.createElement('li');
            wMore.className = 'q-wrong-more';
            wMore.textContent = '另有 ' + qsItem.otherWrongAnswerCount + ' 種錯答';
            wUl.appendChild(wMore);
          }
          cWrong.appendChild(wUl);
        } else {
          cWrong.textContent = '—';
          cWrong.style.color = 'var(--muted)';
        }

        qtr.appendChild(c1);
        qtr.appendChild(cText);
        qtr.appendChild(cAns);
        qtr.appendChild(c2);
        qtr.appendChild(c3);
        qtr.appendChild(c4);
        qtr.appendChild(cWrong);
        qStatsBody.appendChild(qtr);
      })(stats.questionStats[qsi]);
    }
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

  function renderSessionOptions(list) {
    allSessions = list || [];
    sessionSelect.textContent = '';
    if (allSessions.length === 0) {
      var emptyOpt = document.createElement('option');
      emptyOpt.value = '';
      emptyOpt.textContent = '（尚無課堂，請先建立）';
      sessionSelect.appendChild(emptyOpt);
      showAllSessionsWrap.hidden = true;
      currentSessionId = '';
      currentSession = null;
      currentState = null;
      renderDashboard();
      return [];
    }

    var endedCount = 0;
    for (var ei = 0; ei < allSessions.length; ei++) {
      if (allSessions[ei].status === 'ENDED') endedCount += 1;
    }
    showAllSessionsWrap.hidden = endedCount <= 10;
    if (showAllSessionsLabel) {
      showAllSessionsLabel.textContent = '顯示全部歷史課堂（共 ' + allSessions.length + ' 堂）';
    }

    var visibleList = [];
    var keptEnded = 0;
    for (var i = 0; i < allSessions.length; i++) {
      var s = allSessions[i];
      if (showAllSessions || s.status !== 'ENDED' || s.session_id === currentSessionId || keptEnded < 10) {
        visibleList.push(s);
        if (s.status === 'ENDED') keptEnded += 1;
      }
    }

    for (var vi = 0; vi < visibleList.length; vi++) {
      var item = visibleList[vi];
      var opt = document.createElement('option');
      opt.value = item.session_id;
      opt.textContent = item.class_name + ' | ' + item.join_code + ' | ' + item.activity_id + ' (' + item.status + ')';
      sessionSelect.appendChild(opt);
    }
    return visibleList;
  }

  function loadSessionsList(selectId) {
    return callTeacherApi('listSessions', {}).then(function (res) {
      if (!res || !res.ok) return;
      var list = res.data.sessions || [];
      if (selectId) {
        currentSessionId = selectId;
      } else if (!currentSessionId || !list.some(function (x) { return x.session_id === currentSessionId; })) {
        currentSessionId = list.length > 0 ? list[0].session_id : '';
      }
      renderSessionOptions(list);
      if (!currentSessionId) return;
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
      currentConflicts = res.data.conflicts || [];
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
      archiveResultEl.hidden = true;
      currentSessionId = res.data.session.session_id;
      currentSession = res.data.session;
      currentState = res.data.state;
      currentParticipants = [];
      currentConflicts = [];
      answersBySession[currentSessionId] = { cursor: 0, list: [] };
      sectionFilter = 'ALL';
      wrongScope = 'ALL';
      expandedWrongCards = Object.create(null);
      selectedDetail = null;
      announcementInput.value = '';
      return Promise.all([loadSessionsList(currentSessionId), refreshStorageStats()]);
    });
  });

  sessionSelect.addEventListener('change', function () {
    currentSessionId = sessionSelect.value;
    currentState = null;
    sectionFilter = 'ALL';
    wrongScope = 'ALL';
    expandedWrongCards = Object.create(null);
    closeDetailPanel();
    announcementInput.value = '';
    refreshDashboard();
  });

  if (showAllSessionsChk) {
    showAllSessionsChk.addEventListener('change', function () {
      showAllSessions = Boolean(showAllSessionsChk.checked);
      renderSessionOptions(allSessions);
      if (currentSessionId) sessionSelect.value = currentSessionId;
    });
  }

  toggleAnonBtn.addEventListener('click', function () {
    anonymousMode = !anonymousMode;
    renderDashboard();
  });

  if (jumpWrongSummaryBtn && areaWrongSummary) {
    jumpWrongSummaryBtn.addEventListener('click', function () {
      areaWrongSummary.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }

  if (toggleHideAnsBtn) {
    toggleHideAnsBtn.addEventListener('click', function () {
      hideStandardAnswer = !hideStandardAnswer;
      renderDashboard();
    });
  }

  if (copyWrongSummaryBtn) {
    copyWrongSummaryBtn.addEventListener('click', function () {
      if (!lastStats || lastWrongSummaryIds.length === 0) return;
      var txt = global.CLTStats.buildWrongSummaryText(lastStats.stats, lastQMetaMap, {
        questionIds: lastWrongSummaryIds,
        mode: wrongMode,
        hideStandardAnswer: hideStandardAnswer
      });
      copyTextWithFeedback(txt, copyWrongSummaryBtn, '複製錯答摘要');
    });
  }

  if (toggleOnlineTakeoverChk) {
    toggleOnlineTakeoverChk.addEventListener('change', function () {
      var checked = Boolean(toggleOnlineTakeoverChk.checked);
      mutateControl('setJoinPolicy', { sessionId: currentSessionId, allowOnlineTakeover: checked }, function (draft) {
        draft.allowOnlineTakeover = checked;
      });
    });
  }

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
    }).then(function () {
      return Promise.all([loadSessionsList(currentSessionId), refreshStorageStats()]);
    });
  });

  archiveSessionsBtn.addEventListener('click', function () {
    archiveResultEl.hidden = true;
    archiveConfirmBar.hidden = false;
  });
  cancelArchiveBtn.addEventListener('click', function () {
    archiveConfirmBar.hidden = true;
  });
  confirmArchiveBtn.addEventListener('click', function () {
    archiveConfirmBar.hidden = true;
    confirmArchiveBtn.disabled = true;
    archiveSessionsBtn.disabled = true;
    showError('');
    callTeacherApi('archiveEndedSessions', {}).then(function (res) {
      if (!res || !res.ok) {
        showError((res && res.error && res.error.message) || '封存失敗');
        return;
      }
      var d = res.data || {};
      answersBySession = {};
      currentParticipants = [];
      currentConflicts = [];
      closeDetailPanel();
      archiveResultEl.textContent = '';
      var msg = document.createElement('span');
      msg.textContent = '已封存 ' + (d.archivedSessions || 0) + ' 堂課（' + (d.archivedAnswers || 0) + ' 筆作答紀錄）。';
      archiveResultEl.appendChild(msg);
      if (d.archiveSpreadsheetUrl) {
        var link = document.createElement('a');
        link.href = d.archiveSpreadsheetUrl;
        link.target = '_blank';
        link.rel = 'noopener';
        link.style.marginLeft = '6px';
        link.textContent = '開啟歷史封存試算表';
        archiveResultEl.appendChild(link);
      }
      archiveResultEl.hidden = false;
      return Promise.all([loadSessionsList(), refreshStorageStats()]);
    }).catch(function (err) {
      showError(err.message || '封存失敗');
    }).then(function () {
      confirmArchiveBtn.disabled = false;
      renderStorageBar();
    });
  });

  function openQrModal() {
    if (!currentSession) return;
    var act = findActivity(currentSession.activity_id);
    var joinUrl = buildJoinUrl(currentSession);
    qrModalMeta.textContent = currentSession.class_name + ' ｜ ' + act.title;
    qrModalCode.textContent = currentSession.join_code;
    qrModalUrl.textContent = joinUrl;
    qrModalUrl.href = joinUrl;
    qrModalSvg.innerHTML = '';
    if (global.CLTQrCode && typeof global.CLTQrCode.toSvg === 'function') {
      try {
        qrModalSvg.innerHTML = global.CLTQrCode.toSvg(joinUrl, 260);
      } catch (eQr) {
        qrModalSvg.textContent = '無法產生 QR Code：' + eQr.message;
      }
    }
    qrModal.hidden = false;
  }

  function closeQrModal() {
    qrModal.hidden = true;
  }

  projectJoinBtn.addEventListener('click', openQrModal);
  qrModalClose.addEventListener('click', closeQrModal);
  qrModalBackdrop.addEventListener('click', closeQrModal);
  document.addEventListener('keydown', function (ev) {
    if (ev.key === 'Escape' && !qrModal.hidden) {
      closeQrModal();
    }
  });
  qrModalCopy.addEventListener('click', function () {
    var url = qrModalUrl.href;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(url).then(function () {
        qrModalCopy.textContent = '已複製';
        setTimeout(function () { qrModalCopy.textContent = '複製連結'; }, 1500);
      });
    }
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
    var csv = global.CLTStats.buildSessionCsv(lastStats.stats, lastStats.qIds, lastQMetaMap);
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
    Promise.all([loadActivityRegistry(), refreshDashboard(), refreshStorageStats()]);
  });

  if (resetDemoBtn) {
    resetDemoBtn.addEventListener('click', function () {
      global.CLTMockBackend.reset().then(function () {
        answersBySession = {};
        currentSessionId = '';
        currentSession = null;
        currentState = null;
        currentParticipants = [];
        currentConflicts = [];
        sectionFilter = 'ALL';
        studentFilter = 'ALL';
        wrongScope = 'ALL';
        expandedWrongCards = Object.create(null);
        archiveResultEl.hidden = true;
        closeDetailPanel();
        return Promise.all([loadSessionsList(), refreshStorageStats()]);
      });
    });
  }

  Promise.all([loadActivityRegistry(), loadSessionsList(), refreshStorageStats()]).then(function () {
    pollTimer = setInterval(function () {
      if (controlPendingCount === 0) {
        refreshDashboard();
      }
    }, pollIntervalMs);
  });
})(typeof window !== 'undefined' ? window : globalThis);
