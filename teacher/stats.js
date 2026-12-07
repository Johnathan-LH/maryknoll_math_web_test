/* Classroom Live Tracker V0.1 — Teacher Dashboard Pure Stats & CSV Helpers */
var CLTStats = (function () {
  'use strict';

  function buildQuestionMetaMap(activity) {
    var map = Object.create(null);
    if (!activity || !Array.isArray(activity.sections)) return map;
    for (var i = 0; i < activity.sections.length; i++) {
      var sec = activity.sections[i];
      var qs = (sec && sec.questions) || [];
      for (var j = 0; j < qs.length; j++) {
        var q = qs[j];
        if (!q || !q.id) continue;
        map[q.id] = {
          id: q.id,
          text: q.text || '',
          answer: q.answer,
          answerLabel: q.answerLabel || '',
          options: q.options || null,
          sectionId: sec.id || q.id.charAt(0),
          sectionTitle: sec.title || ('Section ' + (sec.id || q.id.charAt(0)))
        };
      }
    }
    return map;
  }

  function formatAnswerDisplay(rawAnswer, qMeta) {
    var raw = String(rawAnswer === undefined || rawAnswer === null ? '' : rawAnswer);
    if (!raw) return '（空白）';
    if (qMeta && qMeta.options && Object.prototype.hasOwnProperty.call(qMeta.options, raw)) {
      return String(qMeta.options[raw]);
    }
    var disp = raw.replace(/\b_\b/g, '未填').replace(/^_\s*,/g, '未填,').replace(/,\s*_$/g, ',未填');
    var mR = disp.match(/^\(([^,]+),([^)]+)\),r=(.+)$/);
    if (mR) {
      return '圓心 (' + mR[1] + ', ' + mR[2] + ')，r = ' + mR[3];
    }
    var mR2 = disp.match(/^\(([^,]+),([^)]+)\),r2=(.+)$/);
    if (mR2) {
      return '圓心 (' + mR2[1] + ', ' + mR2[2] + ')，r² = ' + mR2[3];
    }
    var mY = disp.match(/^y=([^,]+),(.+)$/);
    if (mY) {
      return 'y = ' + mY[1] + ', ' + mY[2];
    }
    return raw;
  }

  function formatCorrectAnswer(qMeta) {
    if (!qMeta) return '—';
    if (qMeta.answerLabel) return String(qMeta.answerLabel);
    return formatAnswerDisplay(qMeta.answer, qMeta);
  }

  function computeDashboardStats(params) {
    var participants = params.participants || [];
    var answers = params.answers || [];
    var state = params.state || { stateVersion: 1, sections: {} };
    var questionIds = params.questionIds || ['A1', 'A2', 'A3', 'B1', 'B2', 'B3', 'C1', 'C2', 'C3'];
    var nowMs = typeof params.nowMs === 'number' ? params.nowMs : Date.now();
    var offlineThresholdMs = typeof params.offlineThresholdMs === 'number' ? params.offlineThresholdMs : 20000;

    // Sort answers by server_timestamp then attempt ascending for deterministic history
    var sortedAnswers = answers.slice().sort(function (a, b) {
      var tsCmp = String(a.server_timestamp || '').localeCompare(String(b.server_timestamp || ''));
      if (tsCmp !== 0) return tsCmp;
      return (Number(a.attempt) || 0) - (Number(b.attempt) || 0);
    });

    var byParticipant = Object.create(null);
    for (var i = 0; i < participants.length; i++) {
      var p = participants[i];
      byParticipant[p.participant_id] = {
        participant: p,
        cells: Object.create(null)
      };
    }

    var seenEventIds = Object.create(null);
    for (var j = 0; j < sortedAnswers.length; j++) {
      var ans = sortedAnswers[j];
      if (ans.event_id) {
        if (seenEventIds[ans.event_id]) continue;
        seenEventIds[ans.event_id] = true;
      }
      var entry = byParticipant[ans.participant_id];
      if (!entry) continue;
      var qid = ans.question_id;
      if (!entry.cells[qid]) {
        entry.cells[qid] = {
          attempts: [],
          firstCorrect: Boolean(ans.correct),
          finalCorrect: Boolean(ans.correct),
          latestAnswer: ans.answer,
          attemptCount: 0
        };
      }
      var cell = entry.cells[qid];
      cell.attempts.push(ans);
      cell.attemptCount = cell.attempts.length;
      cell.latestAnswer = ans.answer;
      if (ans.correct) {
        cell.finalCorrect = true;
      }
    }

    var stateVersion = Number(state.stateVersion) || 1;
    var sections = state.sections || {};
    var rows = [];
    var ackCount = 0;
    var unconfirmed = [];
    var possiblyOffline = [];
    var answeredStudentCount = 0;
    var completedAllCount = 0;
    var totalCompletionSum = 0;

    var sortedParticipants = participants.slice().sort(function (a, b) {
      return String(a.student_identifier).localeCompare(String(b.student_identifier));
    });

    for (var k = 0; k < sortedParticipants.length; k++) {
      var part = sortedParticipants[k];
      var record = byParticipant[part.participant_id];
      var ackVer = Number(part.last_acknowledged_state_version) || 0;
      var isConfirmed = ackVer >= stateVersion;
      if (isConfirmed) {
        ackCount += 1;
      } else {
        unconfirmed.push(part);
      }

      var lastSeenMs = part.last_seen_at ? Date.parse(part.last_seen_at) : 0;
      var isOffline = !lastSeenMs || (nowMs - lastSeenMs > offlineThresholdMs);
      if (isOffline) {
        possiblyOffline.push(part);
      }

      var cellMap = Object.create(null);
      var answeredQ = 0;
      var firstTryCorrectQ = 0;
      var finalCorrectQ = 0;

      for (var q = 0; q < questionIds.length; q++) {
        var qid2 = questionIds[q];
        var secId = qid2.charAt(0);
        var isLocked = sections[secId] !== 'OPEN';
        var cellData = record.cells[qid2] || null;
        var status;
        if (!cellData) {
          status = isLocked ? 'LOCKED' : 'UNANSWERED';
        } else {
          answeredQ += 1;
          if (cellData.firstCorrect) {
            firstTryCorrectQ += 1;
            finalCorrectQ += 1;
            status = 'FIRST_CORRECT';
          } else if (cellData.finalCorrect) {
            finalCorrectQ += 1;
            status = 'RETRY_CORRECT';
          } else {
            status = 'WRONG';
          }
        }
        cellMap[qid2] = {
          status: status,
          locked: isLocked,
          data: cellData
        };
      }

      if (answeredQ > 0) answeredStudentCount += 1;
      if (questionIds.length > 0 && answeredQ === questionIds.length) completedAllCount += 1;
      totalCompletionSum += questionIds.length > 0 ? (answeredQ / questionIds.length) : 0;

      rows.push({
        participant: part,
        cells: cellMap,
        answeredCount: answeredQ,
        totalQuestions: questionIds.length,
        firstTryAccuracy: answeredQ > 0 ? (firstTryCorrectQ / answeredQ) : null,
        finalAccuracy: answeredQ > 0 ? (finalCorrectQ / answeredQ) : null,
        isConfirmed: isConfirmed,
        isOffline: isOffline
      });
    }

    var questionStats = [];
    var mostMissed = null;
    for (var qi = 0; qi < questionIds.length; qi++) {
      var qId = questionIds[qi];
      var attempted = 0;
      var finalCorrect = 0;
      var firstCorrect = 0;
      var wrongOnly = 0;
      var wrongStudentCount = 0;
      var wrongAttemptTotal = 0;
      var distMap = Object.create(null);
      for (var r = 0; r < rows.length; r++) {
        var c = rows[r].cells[qId];
        if (c && c.data) {
          attempted += 1;
          if (c.data.finalCorrect) finalCorrect += 1;
          else wrongOnly += 1;
          if (c.data.firstCorrect) firstCorrect += 1;

          var pId = rows[r].participant.participant_id;
          var hadWrongAttempt = false;
          var studentSeenAns = Object.create(null);
          var atts = c.data.attempts || [];
          for (var ai = 0; ai < atts.length; ai++) {
            var aRec = atts[ai];
            var ansKey = String(aRec.answer === undefined || aRec.answer === null ? '' : aRec.answer).replace(/^\s+|\s+$/g, '');
            if (!aRec.correct) {
              hadWrongAttempt = true;
              wrongAttemptTotal += 1;
            }
            if (!distMap[ansKey]) {
              distMap[ansKey] = {
                answer: ansKey,
                correct: Boolean(aRec.correct),
                studentCount: 0,
                currentStudentCount: 0,
                attemptCount: 0,
                participantIds: [],
                currentParticipantIds: []
              };
            }
            if (aRec.correct) distMap[ansKey].correct = true;
            distMap[ansKey].attemptCount += 1;
            if (!studentSeenAns[ansKey]) {
              studentSeenAns[ansKey] = true;
              distMap[ansKey].studentCount += 1;
              distMap[ansKey].participantIds.push(pId);
            }
          }
          if (hadWrongAttempt) {
            wrongStudentCount += 1;
          }
          if (!c.data.finalCorrect && atts.length > 0) {
            var latestKey = String(c.data.latestAnswer === undefined || c.data.latestAnswer === null ? '' : c.data.latestAnswer).replace(/^\s+|\s+$/g, '');
            if (distMap[latestKey] && !distMap[latestKey].correct) {
              distMap[latestKey].currentStudentCount += 1;
              distMap[latestKey].currentParticipantIds.push(pId);
            }
          }
        }
      }
      var distKeys = Object.keys(distMap);
      var answerDistribution = [];
      for (var dk = 0; dk < distKeys.length; dk++) {
        answerDistribution.push(distMap[distKeys[dk]]);
      }
      answerDistribution.sort(function (a, b) {
        if (b.studentCount !== a.studentCount) return b.studentCount - a.studentCount;
        if (b.currentStudentCount !== a.currentStudentCount) return b.currentStudentCount - a.currentStudentCount;
        if (b.attemptCount !== a.attemptCount) return b.attemptCount - a.attemptCount;
        return String(a.answer).localeCompare(String(b.answer));
      });
      var wrongDistribution = [];
      for (var wdi = 0; wdi < answerDistribution.length; wdi++) {
        var wdItem = answerDistribution[wdi];
        if (!wdItem.correct) {
          wrongDistribution.push({
            answer: wdItem.answer,
            studentCount: wdItem.studentCount,
            currentStudentCount: wdItem.currentStudentCount,
            attemptCount: wdItem.attemptCount,
            participantIds: wdItem.participantIds.slice(),
            currentParticipantIds: wdItem.currentParticipantIds.slice(),
            shareOfAttempted: attempted > 0 ? (wdItem.studentCount / attempted) : 0,
            shareOfWrong: wrongStudentCount > 0 ? (wdItem.studentCount / wrongStudentCount) : 0
          });
        }
      }
      var topWrongAnswers = wrongDistribution.slice(0, 3);
      var otherWrongAnswerCount = Math.max(0, wrongDistribution.length - 3);
      var topWrongAnswer = wrongDistribution.length > 0 ? {
        answer: wrongDistribution[0].answer,
        studentCount: wrongDistribution[0].studentCount,
        currentStudentCount: wrongDistribution[0].currentStudentCount,
        attemptCount: wrongDistribution[0].attemptCount
      } : null;

      var wrongOrRetry = attempted - firstCorrect;
      var qStat = {
        questionId: qId,
        attemptedCount: attempted,
        finalCorrectCount: finalCorrect,
        firstCorrectCount: firstCorrect,
        wrongOnlyCount: wrongOnly,
        wrongStudentCount: wrongStudentCount,
        wrongAttemptTotal: wrongAttemptTotal,
        correctRate: attempted > 0 ? (finalCorrect / attempted) : null,
        firstTryRate: attempted > 0 ? (firstCorrect / attempted) : null,
        answerDistribution: answerDistribution,
        wrongDistribution: wrongDistribution,
        topWrongAnswers: topWrongAnswers,
        otherWrongAnswerCount: otherWrongAnswerCount,
        topWrongAnswer: topWrongAnswer
      };
      questionStats.push(qStat);
      if (attempted > 0) {
        if (!mostMissed || wrongOnly > mostMissed.wrongOnlyCount ||
            (wrongOnly === mostMissed.wrongOnlyCount && wrongOrRetry > mostMissed.wrongOrRetry)) {
          mostMissed = {
            questionId: qId,
            wrongOnlyCount: wrongOnly,
            wrongOrRetry: wrongOrRetry,
            attemptedCount: attempted,
            correctRate: qStat.correctRate
          };
        }
      }
    }

    return {
      totalJoined: participants.length,
      answeredStudentCount: answeredStudentCount,
      completedAllCount: completedAllCount,
      avgCompletionRate: participants.length > 0 ? (totalCompletionSum / participants.length) : 0,
      ackCount: ackCount,
      unconfirmed: unconfirmed,
      possiblyOffline: possiblyOffline,
      rows: rows,
      questionStats: questionStats,
      mostMissed: mostMissed && (mostMissed.wrongOnlyCount > 0 || mostMissed.wrongOrRetry > 0) ? mostMissed : null
    };
  }

  function escapeCsvCell(val) {
    var s = String(val === undefined || val === null ? '' : val);
    var trimmed = s.replace(/^\s+|\s+$/g, '');
    if (trimmed && /^[=+\-@]/.test(trimmed) && !/^[+-]?\d+(\.\d+)?$/.test(trimmed)) {
      s = "'" + s;
    } else if (/^[\t\r\n]/.test(s)) {
      s = "'" + s;
    }
    if (/[",\n\r]/.test(s)) {
      return '"' + s.replace(/"/g, '""') + '"';
    }
    return s;
  }

  function buildSessionCsv(stats, questionIds, questionMetaMap) {
    var qIds = questionIds || ['A1', 'A2', 'A3', 'B1', 'B2', 'B3', 'C1', 'C2', 'C3'];
    var headers = ['學號', '完成題數', '總題數', '首次答對率', '最終答對率', '最後同步時間', '已確認版本'];
    for (var i = 0; i < qIds.length; i++) {
      headers.push(qIds[i] + '_狀態');
      headers.push(qIds[i] + '_最後答案');
      headers.push(qIds[i] + '_嘗試次數');
    }
    var lines = [headers.map(escapeCsvCell).join(',')];

    for (var r = 0; r < stats.rows.length; r++) {
      var row = stats.rows[r];
      var line = [
        row.participant.student_identifier,
        row.answeredCount,
        row.totalQuestions,
        row.firstTryAccuracy === null ? '' : Math.round(row.firstTryAccuracy * 100) + '%',
        row.finalAccuracy === null ? '' : Math.round(row.finalAccuracy * 100) + '%',
        row.participant.last_seen_at || '',
        row.participant.last_acknowledged_state_version || 0
      ];
      for (var q = 0; q < qIds.length; q++) {
        var qid = qIds[q];
        var c = row.cells[qid];
        var ansCell = '';
        if (c && c.data) {
          ansCell = questionMetaMap
            ? formatAnswerDisplay(c.data.latestAnswer, questionMetaMap[qid])
            : c.data.latestAnswer;
        }
        line.push(c ? c.status : 'UNANSWERED');
        line.push(ansCell);
        line.push(c && c.data ? c.data.attemptCount : 0);
      }
      lines.push(line.map(escapeCsvCell).join(','));
    }

    // UTF-8 BOM for Excel compatibility with Traditional Chinese
    return '\uFEFF' + lines.join('\r\n');
  }

  function summarizeQuestionWrongAnswers(qStat, qMeta, opts) {
    opts = opts || {};
    var mode = opts.mode === 'CURRENT_WRONG' ? 'CURRENT_WRONG' : 'ALL_WRONG';
    var limit = typeof opts.limit === 'number' && opts.limit > 0 ? opts.limit : 3;
    var rawDist = (qStat && qStat.wrongDistribution) || [];
    var filtered = [];
    for (var i = 0; i < rawDist.length; i++) {
      var item = rawDist[i];
      if (mode === 'CURRENT_WRONG') {
        if (item.currentStudentCount > 0) filtered.push(item);
      } else {
        filtered.push(item);
      }
    }
    if (mode === 'CURRENT_WRONG') {
      filtered.sort(function (a, b) {
        if (b.currentStudentCount !== a.currentStudentCount) return b.currentStudentCount - a.currentStudentCount;
        if (b.studentCount !== a.studentCount) return b.studentCount - a.studentCount;
        if (b.attemptCount !== a.attemptCount) return b.attemptCount - a.attemptCount;
        return String(a.answer).localeCompare(String(b.answer));
      });
    }
    var attemptedCount = (qStat && qStat.attemptedCount) || 0;
    var mapped = [];
    for (var j = 0; j < filtered.length; j++) {
      var entry = filtered[j];
      var count = mode === 'CURRENT_WRONG' ? entry.currentStudentCount : entry.studentCount;
      var pIds = mode === 'CURRENT_WRONG' ? (entry.currentParticipantIds || []) : (entry.participantIds || []);
      mapped.push({
        raw: entry.answer,
        label: formatAnswerDisplay(entry.answer, qMeta),
        count: count,
        studentCount: entry.studentCount,
        currentStudentCount: entry.currentStudentCount,
        attemptCount: entry.attemptCount,
        pctOfAttempted: attemptedCount > 0 ? Math.round((count / attemptedCount) * 100) : 0,
        participantIds: pIds.slice()
      });
    }
    var items = mapped.slice(0, limit);
    var remainingItems = mapped.slice(limit);
    var wrongCount = mode === 'CURRENT_WRONG' ? ((qStat && qStat.wrongOnlyCount) || 0) : ((qStat && qStat.wrongStudentCount) || 0);
    return {
      questionId: qStat ? qStat.questionId : '',
      questionText: (qMeta && qMeta.text) || '',
      standardAnswer: formatCorrectAnswer(qMeta),
      attemptedCount: attemptedCount,
      wrongStudentCount: wrongCount,
      everWrongCount: (qStat && qStat.wrongStudentCount) || 0,
      currentWrongCount: (qStat && qStat.wrongOnlyCount) || 0,
      totalDistinctWrong: mapped.length,
      items: items,
      remainingItems: remainingItems,
      remainingDistinctCount: remainingItems.length
    };
  }

  function buildWrongSummaryText(stats, qMetaMap, opts) {
    opts = opts || {};
    if (!stats || !Array.isArray(stats.questionStats)) return '';
    var qMetaById = qMetaMap || {};
    var filterSet = null;
    if (Array.isArray(opts.questionIds)) {
      filterSet = Object.create(null);
      for (var fi = 0; fi < opts.questionIds.length; fi++) {
        filterSet[opts.questionIds[fi]] = true;
      }
    }
    var lines = [];
    for (var i = 0; i < stats.questionStats.length; i++) {
      var qSt = stats.questionStats[i];
      if (opts.questionId && qSt.questionId !== opts.questionId) continue;
      if (filterSet && !filterSet[qSt.questionId]) continue;
      var summary = summarizeQuestionWrongAnswers(qSt, qMetaById[qSt.questionId], {
        mode: opts.mode,
        limit: opts.limit
      });
      if (summary.items.length === 0) continue;

      var parts = ['【' + summary.questionId + '】' + (summary.questionText || '')];
      parts.push('錯答：' + summary.wrongStudentCount + '/' + summary.attemptedCount + ' 人');
      if (!opts.hideStandardAnswer) {
        parts.push('標準答案：' + summary.standardAnswer);
      }
      var itemTexts = [];
      for (var k = 0; k < summary.items.length; k++) {
        itemTexts.push((k + 1) + '. ' + summary.items[k].label + '（' + summary.items[k].count + ' 人）');
      }
      var wrongStr = '常見錯答：' + itemTexts.join('、');
      if (summary.remainingDistinctCount > 0) {
        wrongStr += '（另有 ' + summary.remainingDistinctCount + ' 種錯答）';
      }
      parts.push(wrongStr);
      lines.push(parts.join('｜'));
    }
    return lines.join('\n');
  }

  return {
    buildQuestionMetaMap: buildQuestionMetaMap,
    formatAnswerDisplay: formatAnswerDisplay,
    formatCorrectAnswer: formatCorrectAnswer,
    computeDashboardStats: computeDashboardStats,
    summarizeQuestionWrongAnswers: summarizeQuestionWrongAnswers,
    buildWrongSummaryText: buildWrongSummaryText,
    escapeCsvCell: escapeCsvCell,
    buildSessionCsv: buildSessionCsv
  };
})();

if (typeof module !== 'undefined' && module.exports) {
  module.exports = CLTStats;
}
