/* Classroom Live Tracker V0.1 — Shared Student Activity Controller */
(function (global) {
  'use strict';

  function normalizeNumericInput(raw) {
    var s = String(raw === undefined || raw === null ? '' : raw).trim();
    // Convert full-width ASCII digits/minus/dot to half-width
    var out = '';
    for (var i = 0; i < s.length; i++) {
      var code = s.charCodeAt(i);
      if (code >= 0xff10 && code <= 0xff19) {
        out += String.fromCharCode(code - 0xfee0);
      } else if (code === 0x2212 || code === 0xff0d) {
        out += '-';
      } else if (code === 0xff0e) {
        out += '.';
      } else if (code === 0xff0b) {
        out += '+';
      } else {
        out += s.charAt(i);
      }
    }
    return out.trim();
  }

  function isNumericAnswerCorrect(rawInput, expectedNumber) {
    var norm = normalizeNumericInput(rawInput);
    if (!norm || !/^[+-]?\d+(\.\d+)?$/.test(norm)) {
      return false;
    }
    var val = Number(norm);
    return isFinite(val) && val === Number(expectedNumber);
  }

  function translateConnStatus(conn) {
    var st = conn.status;
    if (st === 'OK') return { text: '已連線同步', cls: 'badge-ok' };
    if (st === 'SYNCING') return { text: '同步中…', cls: 'badge-primary' };
    if (st === 'PENDING') return { text: '待同步（' + conn.pending + '）', cls: 'badge-warn' };
    if (st === 'OFFLINE') return { text: '網絡異常（待重試）', cls: 'badge-danger' };
    if (st === 'STALE') return { text: '連線逾時（已暫停作答）', cls: 'badge-danger' };
    if (st === 'BUSY') return { text: '伺服器繁忙（自動重試中）', cls: 'badge-warn' };
    if (st === 'QUOTA') return { text: '服務配額受限（降級等待）', cls: 'badge-danger' };
    if (st === 'AUTH_ERROR') return { text: '身份已失效，請重新加入', cls: 'badge-danger' };
    if (st === 'ENDED') return { text: '課堂已結束', cls: 'badge' };
    return { text: st, cls: 'badge' };
  }

  function translateRejectReason(reason) {
    if (reason === 'PAUSED') return '老師已暫停全班';
    if (reason === 'SECTION_LOCKED') return '此部分尚未開放';
    if (reason === 'SESSION_ENDED') return '課堂已結束';
    return reason || '伺服器拒絕';
  }

  function findActivityInList(list, activityId) {
    for (var i = 0; i < (list || []).length; i++) {
      if (list[i].id === activityId) return list[i];
    }
    return null;
  }

  function initActivityPage(activityId) {
    var activity = findActivityInList(global.CLT_ACTIVITIES, activityId);

    var titleEl = document.getElementById('activity-title');
    var joinCard = document.getElementById('join-card');
    var workArea = document.getElementById('work-area');
    var joinForm = document.getElementById('join-form');
    var joinCodeInput = document.getElementById('join-code');
    var classInput = document.getElementById('class-name');
    var noSelect = document.getElementById('student-no');
    var joinError = document.getElementById('join-error');
    var resumeBanner = document.getElementById('resume-banner');
    var resumeText = document.getElementById('resume-text');
    var resumeBtn = document.getElementById('resume-btn');
    var takeoverBox = document.getElementById('takeover-box');
    var takeoverMsg = document.getElementById('takeover-msg');
    var confirmTakeoverBtn = document.getElementById('confirm-takeover-btn');
    var cancelTakeoverBtn = document.getElementById('cancel-takeover-btn');
    var studentBadge = document.getElementById('student-badge');
    var syncBadge = document.getElementById('sync-badge');
    var versionBadge = document.getElementById('version-badge');
    var announcementBox = document.getElementById('announcement-box');
    var rejectedBox = document.getElementById('rejected-box');
    var authErrorBox = document.getElementById('auth-error-box');
    var rejoinBtn = document.getElementById('rejoin-btn');
    var tabsNav = document.getElementById('section-tabs');
    var sectionsHost = document.getElementById('sections-host');
    var finishBtn = document.getElementById('finish-btn');
    var finishResult = document.getElementById('finish-result');
    var leaveBtn = document.getElementById('leave-btn');
    var demoBar = document.getElementById('demo-bar');
    var offlineToggle = document.getElementById('toggle-offline');
    var serverErrToggle = document.getElementById('toggle-server-error');

    if (activity) {
      titleEl.textContent = activity.title;
      document.title = activity.title;
    }

    // Populate student numbers 01..40 synchronously with empty placeholder to prevent accidental 01 selection
    var placeholderOpt = document.createElement('option');
    placeholderOpt.value = '';
    placeholderOpt.textContent = '請選擇學號';
    placeholderOpt.disabled = true;
    placeholderOpt.selected = true;
    noSelect.appendChild(placeholderOpt);
    noSelect.required = true;
    for (var n = 1; n <= 40; n++) {
      var opt = document.createElement('option');
      var pad = n < 10 ? '0' + n : String(n);
      opt.value = pad;
      opt.textContent = pad;
      noSelect.appendChild(opt);
    }

    // Prefill ?code= synchronously
    var urlParams = new URLSearchParams(global.location.search || '');
    var preCode = urlParams.get('code');
    if (preCode) {
      joinCodeInput.value = preCode.trim();
    }

    var mode = (global.CLT_CONFIG && global.CLT_CONFIG.mode) || 'demo';
    if (!joinCodeInput.value && mode === 'gas' && global.google && google.script && google.script.url && typeof google.script.url.getLocation === 'function') {
      google.script.url.getLocation(function (loc) {
        if (loc && loc.parameter && loc.parameter.code) {
          joinCodeInput.value = String(loc.parameter.code).trim();
        }
      });
    }
    if (demoBar && mode !== 'demo') {
      demoBar.hidden = true;
    }

    var activeSectionId = 'A';
    var qDom = {}; // { [qid]: { input, btn, feedback, attemptsEl, secId, expected } }
    var tabDom = {}; // { [secId]: { btn, badge, panel } }
    var secProgressDom = {}; // { [secId]: el }

    function selectSection(secId, updateHash) {
      if (!activity) return;
      activeSectionId = secId;
      for (var k = 0; k < activity.sections.length; k++) {
        var s = activity.sections[k];
        var td = tabDom[s.id];
        if (!td) continue;
        var active = s.id === secId;
        td.btn.classList.toggle('active', active);
        td.panel.hidden = !active;
        if (active && global.Classroom.canInteract(s.id)) {
          for (var qi = 0; qi < s.questions.length; qi++) {
            global.Classroom.timer.start(s.questions[qi].id);
          }
        }
      }
      if (updateHash) {
        global.location.hash = 'section-' + secId;
      }
    }

    function readHashSection() {
      if (!activity) return null;
      var h = (global.location.hash || '').replace(/^#/, '');
      if (h.indexOf('section-') === 0) {
        var id = h.slice(8);
        for (var i = 0; i < activity.sections.length; i++) {
          if (activity.sections[i].id === id) return id;
        }
      }
      return null;
    }

    function buildSectionsDom() {
      tabsNav.textContent = '';
      sectionsHost.textContent = '';
      qDom = {};
      tabDom = {};
      secProgressDom = {};
      if (!activity) return;
      titleEl.textContent = activity.title;
      document.title = activity.title;
      activeSectionId = activity.sections[0] ? activity.sections[0].id : 'A';

      for (var si = 0; si < activity.sections.length; si++) {
        (function (sec) {
          var tabBtn = document.createElement('button');
          tabBtn.type = 'button';
          tabBtn.className = 'sec-tab';
          tabBtn.dataset.sectionId = sec.id;

          var tabTitle = document.createElement('span');
          tabTitle.textContent = sec.title + ' ';
          var tabBadge = document.createElement('span');
          tabBadge.className = 'badge';
          tabBadge.textContent = '鎖定';
          tabBtn.appendChild(tabTitle);
          tabBtn.appendChild(tabBadge);
          tabBtn.addEventListener('click', function () {
            selectSection(sec.id, true);
          });
          tabsNav.appendChild(tabBtn);

          var panel = document.createElement('section');
          panel.className = 'card section-panel';
          panel.id = 'panel-' + sec.id;

          var head = document.createElement('div');
          head.className = 'sec-head';
          var h2 = document.createElement('h2');
          h2.textContent = sec.title;
          var progEl = document.createElement('span');
          progEl.className = 'badge';
          progEl.textContent = '完成：0 / ' + sec.questions.length;
          head.appendChild(h2);
          head.appendChild(progEl);
          panel.appendChild(head);
          secProgressDom[sec.id] = progEl;

          var bindWrap = document.createElement('div');
          bindWrap.id = 'section-body-' + sec.id;
          panel.appendChild(bindWrap);

          for (var qi = 0; qi < sec.questions.length; qi++) {
            (function (q) {
              var qCard = document.createElement('div');
              qCard.className = 'question-item';
              qCard.id = 'q-' + q.id;

              var qText = document.createElement('div');
              qText.className = 'question-text';
              qText.textContent = q.text;
              qCard.appendChild(qText);

              var row = document.createElement('div');
              row.className = 'question-row';

              var input = document.createElement('input');
              input.type = 'text';
              input.inputMode = 'decimal';
              input.placeholder = '輸入數字答案';
              input.setAttribute('aria-label', q.text);
              input.id = 'input-' + q.id;

              var submitBtn = document.createElement('button');
              submitBtn.type = 'button';
              submitBtn.className = 'btn btn-primary';
              submitBtn.textContent = '提交';
              submitBtn.id = 'submit-' + q.id;

              row.appendChild(input);
              row.appendChild(submitBtn);
              qCard.appendChild(row);

              var metaRow = document.createElement('div');
              metaRow.className = 'question-meta';
              var fb = document.createElement('span');
              fb.className = 'q-feedback';
              fb.id = 'feedback-' + q.id;
              var att = document.createElement('span');
              att.className = 'q-attempts';
              att.textContent = '嘗試次數：0';
              metaRow.appendChild(fb);
              metaRow.appendChild(att);
              qCard.appendChild(metaRow);

              input.addEventListener('input', function () {
                global.Classroom.saveDraft(q.id, input.value);
              });
              input.addEventListener('keydown', function (e) {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  submitBtn.click();
                }
              });

              submitBtn.addEventListener('click', function () {
                if (!global.Classroom.canInteract(sec.id)) return;
                var raw = input.value;
                if (!normalizeNumericInput(raw)) {
                  fb.textContent = '請輸入有效數字答案';
                  fb.className = 'q-feedback wrong';
                  return;
                }
                var correct = isNumericAnswerCorrect(raw, q.answer);
                var progNow = global.Classroom.getProgress().progress[q.id];
                var attemptNo = (progNow && progNow.attemptCount ? progNow.attemptCount : 0) + 1;
                var durationMs = global.Classroom.timer.stop(q.id);
                if (!correct) {
                  global.Classroom.timer.start(q.id);
                }
                global.Classroom.recordAnswer({
                  sectionId: sec.id,
                  questionId: q.id,
                  answer: normalizeNumericInput(raw),
                  correct: correct,
                  attempt: attemptNo,
                  durationMs: durationMs
                }).then(function (res) {
                  if (!res.ok) {
                    fb.textContent = '未能提交（' + translateRejectReason(res.reason) + '）';
                    fb.className = 'q-feedback wrong';
                  }
                });
              });

              bindWrap.appendChild(qCard);
              qDom[q.id] = {
                input: input,
                btn: submitBtn,
                feedback: fb,
                attemptsEl: att,
                secId: sec.id,
                expected: q.answer
              };
            })(sec.questions[qi]);
          }

          sectionsHost.appendChild(panel);
          global.Classroom.bindSection(sec.id, bindWrap);
          tabDom[sec.id] = { btn: tabBtn, badge: tabBadge, panel: panel };
        })(activity.sections[si]);
      }
    }

    function renderUI(ev) {
      var id = global.Classroom.getIdentity();
      if (!id) {
        joinCard.hidden = false;
        workArea.hidden = true;
        return;
      }
      joinCard.hidden = true;
      workArea.hidden = false;
      studentBadge.textContent = '學生：' + id.studentIdentifier + '（代碼 ' + id.joinCode + '）';

      var connInfo = translateConnStatus(ev.connection);
      syncBadge.textContent = connInfo.text;
      syncBadge.className = 'badge ' + connInfo.cls;
      versionBadge.textContent = '控制版本 v' + (ev.stateVersion || 0);

      if (ev.announcement) {
        announcementBox.textContent = '老師公告：' + ev.announcement;
        announcementBox.hidden = false;
      } else {
        announcementBox.hidden = true;
      }

      if (ev.connection.status === 'AUTH_ERROR') {
        authErrorBox.hidden = false;
      } else {
        authErrorBox.hidden = true;
      }

      var rej = ev.connection.rejected || [];
      if (rej.length > 0) {
        var reasons = [];
        for (var ri = 0; ri < rej.length; ri++) {
          var rt = translateRejectReason(rej[ri].reason);
          if (reasons.indexOf(rt) === -1) reasons.push(rt);
        }
        rejectedBox.textContent =
          '有 ' + rej.length + ' 個答案未被伺服器接受（' + reasons.join('、') + '），請於開放後重新提交。';
        rejectedBox.hidden = false;
      } else {
        rejectedBox.hidden = true;
      }

      var progState = global.Classroom.getProgress();
      var prog = progState.progress || {};

      for (var si = 0; si < activity.sections.length; si++) {
        var sec = activity.sections[si];
        var isOpen = ev.sections && ev.sections[sec.id] === 'OPEN';
        var td = tabDom[sec.id];
        if (td) {
          td.badge.textContent = isOpen ? '開放' : '鎖定';
          td.badge.className = 'badge ' + (isOpen ? 'badge-ok' : 'badge-warn');
        }
        var doneCount = 0;
        for (var qi = 0; qi < sec.questions.length; qi++) {
          var q = sec.questions[qi];
          var d = qDom[q.id];
          var p = prog[q.id];
          var canEdit = global.Classroom.canInteract(sec.id);

          if (p) {
            d.attemptsEl.textContent = '嘗試次數：' + (p.attemptCount || 0);
            if (p.syncStatus === 'REJECTED' && !p.finalCorrect) {
              d.feedback.textContent = '✗ 未獲伺服器接受（' + translateRejectReason(p.rejectedReason) + '），請重試';
              d.feedback.className = 'q-feedback wrong';
              d.input.disabled = !canEdit;
              d.btn.disabled = !canEdit;
            } else if (p.finalCorrect) {
              doneCount += 1;
              d.feedback.textContent = p.syncStatus === 'PENDING' ? '✓ 答對了（等待同步）' : '✓ 答對了！';
              d.feedback.className = 'q-feedback ok';
              if (!d.input.value) d.input.value = p.answer || '';
              d.input.disabled = true;
              d.btn.disabled = true;
            } else {
              d.feedback.textContent = '× 答錯了，請再試一次';
              d.feedback.className = 'q-feedback wrong';
              d.input.disabled = !canEdit;
              d.btn.disabled = !canEdit;
            }
          } else {
            d.attemptsEl.textContent = '嘗試次數：0';
            d.feedback.textContent = '';
            d.feedback.className = 'q-feedback';
            if (document.activeElement !== d.input) {
              var draft = global.Classroom.getDraft(q.id);
              if (draft && !d.input.value) d.input.value = draft;
            }
            d.input.disabled = !canEdit;
            d.btn.disabled = !canEdit;
          }
        }
        secProgressDom[sec.id].textContent = '完成：' + doneCount + ' / ' + sec.questions.length;
      }

      if (finishBtn) {
        finishBtn.disabled = !ev.canInteract;
      }
    }

    function hideTakeoverAndError() {
      joinError.hidden = true;
      if (takeoverBox) takeoverBox.hidden = true;
    }

    function submitJoin(code, cls, no, forceTakeover) {
      hideTakeoverAndError();
      if (!no) {
        joinError.textContent = '請先選擇學號（01–40）';
        joinError.hidden = false;
        return;
      }
      if (confirmTakeoverBtn) confirmTakeoverBtn.disabled = Boolean(forceTakeover);
      readyPromise.then(function () {
        return global.Classroom.joinSession({
          joinCode: code,
          className: cls,
          studentNo: no,
          forceTakeover: Boolean(forceTakeover)
        });
      })
        .then(function () {
          if (resumeBanner) resumeBanner.hidden = true;
          var hashSec = readHashSection() || (activity && activity.sections[0].id) || 'A';
          selectSection(hashSec, false);
        })
        .catch(function (err) {
          joinError.textContent = err.message || '加入課堂失敗';
          joinError.hidden = false;
          if (err && err.canTakeover && takeoverBox) {
            if (takeoverMsg) {
              var remainTxt = typeof err.remainingTakeovers === 'number'
                ? '（短時間內尚餘 ' + err.remainingTakeovers + ' 次自助接管機會）'
                : '';
              takeoverMsg.textContent = '確認要接管「' + cls.toUpperCase() + (String(no).length === 1 ? '0' + no : no) + '」嗎？原裝置將被自動登出。' + remainTxt;
            }
            takeoverBox.hidden = false;
          }
        })
        .then(function () {
          if (confirmTakeoverBtn) confirmTakeoverBtn.disabled = false;
        });
    }

    joinForm.addEventListener('submit', function (e) {
      e.preventDefault();
      submitJoin(joinCodeInput.value.trim(), classInput.value.trim(), noSelect.value, false);
    });

    [joinCodeInput, classInput, noSelect].forEach(function (el) {
      if (!el) return;
      el.addEventListener('input', hideTakeoverAndError);
      el.addEventListener('change', hideTakeoverAndError);
    });

    if (confirmTakeoverBtn) {
      confirmTakeoverBtn.addEventListener('click', function () {
        submitJoin(joinCodeInput.value.trim(), classInput.value.trim(), noSelect.value, true);
      });
    }

    if (cancelTakeoverBtn) {
      cancelTakeoverBtn.addEventListener('click', function () {
        hideTakeoverAndError();
        noSelect.focus();
      });
    }

    if (rejoinBtn) {
      rejoinBtn.addEventListener('click', function () {
        hideTakeoverAndError();
        global.Classroom.leave({ skipServerRelease: true });
      });
    }

    if (leaveBtn) {
      leaveBtn.addEventListener('click', function () {
        hideTakeoverAndError();
        global.Classroom.leave();
      });
    }

    if (finishBtn) {
      finishBtn.addEventListener('click', function () {
        global.Classroom.finish().then(function (summary) {
          if (summary) {
            finishResult.textContent = '已提交進度：作答 ' + summary.answered + ' 題，答對 ' + summary.correct + ' 題。';
            finishResult.hidden = false;
          }
        });
      });
    }

    if (offlineToggle) {
      offlineToggle.addEventListener('change', function () {
        global.Classroom.setSimulatedFault({ offline: offlineToggle.checked });
      });
    }
    if (serverErrToggle) {
      serverErrToggle.addEventListener('change', function () {
        global.Classroom.setSimulatedFault({ serverError: serverErrToggle.checked });
      });
    }

    global.addEventListener('hashchange', function () {
      var id = readHashSection();
      if (id) selectSection(id, false);
    });

    global.Classroom.onStateChange(renderUI);

    var fetchReg = (mode !== 'gas' && typeof fetch === 'function')
      ? fetch('../activities/registry.json?t=' + Date.now(), { cache: 'no-store' })
          .then(function (r) { return r.ok ? r.json() : null; })
          .then(function (list) {
            var found = findActivityInList(list, activityId);
            if (found) activity = found;
          })
          .catch(function () {})
      : Promise.resolve();

    var readyPromise = fetchReg.then(function () {
      if (!activity) return null;
      buildSectionsDom();
      return global.Classroom.init({
        activityId: activity.id,
        activityVersion: activity.version,
        sections: activity.sections.map(function (s) { return { id: s.id, title: s.title }; }),
        controlPollInterval: 3000,
        answerSyncInterval: 6000
      }).then(function (ev) {
        var initialSec = readHashSection() || activity.sections[0].id;
        selectSection(initialSec, false);
        renderUI(ev);
        if (!global.Classroom.getIdentity() && preCode && resumeBanner && resumeBtn && resumeText && typeof global.Classroom.getSavedResumeCandidate === 'function') {
          var cand = global.Classroom.getSavedResumeCandidate(preCode);
          if (cand) {
            resumeText.textContent = '偵測到你剛才曾在此裝置使用「' + cand.studentIdentifier + '」進入課堂。';
            resumeBanner.hidden = false;
            resumeBtn.onclick = function () {
              joinCodeInput.value = cand.joinCode;
              classInput.value = cand.className;
              noSelect.value = cand.studentNo;
              submitJoin(cand.joinCode, cand.className, cand.studentNo, false);
            };
          }
        }
      });
    });
  }

  global.CLTActivityRunner = {
    initActivityPage: initActivityPage,
    normalizeNumericInput: normalizeNumericInput,
    isNumericAnswerCorrect: isNumericAnswerCorrect
  };
})(typeof window !== 'undefined' ? window : globalThis);
