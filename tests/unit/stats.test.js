'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const CLTStats = require('../../teacher/stats.js');

test('computeDashboardStats computes statuses, accuracy, ack, offline, and mostMissed', () => {
  const nowMs = Date.parse('2026-12-06T14:10:00.000+08:00');
  const participants = [
    {
      participant_id: 'P1',
      student_identifier: '2A01',
      last_seen_at: '2026-12-06T14:09:55.000+08:00',
      last_acknowledged_state_version: 3
    },
    {
      participant_id: 'P2',
      student_identifier: '2A02',
      last_seen_at: '2026-12-06T14:09:00.000+08:00', // >20s ago -> offline
      last_acknowledged_state_version: 2
    }
  ];
  const answers = [
    { participant_id: 'P1', question_id: 'A1', answer: '8', correct: true, attempt: 1, server_timestamp: '2026-12-06T14:08:00.000+08:00' },
    { participant_id: 'P1', question_id: 'A2', answer: '4', correct: false, attempt: 1, server_timestamp: '2026-12-06T14:08:10.000+08:00' },
    { participant_id: 'P1', question_id: 'A2', answer: '5', correct: true, attempt: 2, server_timestamp: '2026-12-06T14:08:20.000+08:00' },
    // History in locked section B preserved
    { participant_id: 'P1', question_id: 'B1', answer: '4', correct: true, attempt: 1, server_timestamp: '2026-12-06T14:08:30.000+08:00' },
    { participant_id: 'P2', question_id: 'A1', answer: '8', correct: true, attempt: 1, server_timestamp: '2026-12-06T14:08:00.000+08:00' },
    { participant_id: 'P2', question_id: 'A2', answer: '3', correct: false, attempt: 1, server_timestamp: '2026-12-06T14:08:15.000+08:00' },
    { participant_id: 'P2', question_id: 'A3', answer: '1', correct: false, attempt: 1, server_timestamp: '2026-12-06T14:08:25.000+08:00' }
  ];
  const state = {
    stateVersion: 3,
    sections: { A: 'OPEN', B: 'LOCKED', C: 'LOCKED' }
  };

  const stats = CLTStats.computeDashboardStats({ participants, answers, state, nowMs });
  assert.equal(stats.totalJoined, 2);
  assert.equal(stats.answeredStudentCount, 2);
  assert.equal(stats.completedAllCount, 0);
  assert.equal(stats.ackCount, 1);
  assert.equal(stats.unconfirmed.length, 1);
  assert.equal(stats.unconfirmed[0].student_identifier, '2A02');
  assert.equal(stats.possiblyOffline.length, 1);
  assert.equal(stats.possiblyOffline[0].student_identifier, '2A02');

  const p1 = stats.rows[0];
  assert.equal(p1.cells.A1.status, 'FIRST_CORRECT');
  assert.equal(p1.cells.A2.status, 'RETRY_CORRECT');
  assert.equal(p1.cells.B1.status, 'FIRST_CORRECT');
  assert.equal(p1.cells.B1.locked, true);
  assert.equal(p1.cells.B2.status, 'LOCKED');
  assert.equal(p1.cells.A3.status, 'UNANSWERED');

  // A3 has 1 wrongOnly, A2 has 1 wrongOnly + 1 retry -> both 1 wrongOnly, A2 has higher wrongOrRetry=2
  assert.equal(stats.mostMissed.questionId, 'A2');

  const csv = CLTStats.buildSessionCsv(stats);
  assert.ok(csv.startsWith('\uFEFF'));
  assert.ok(csv.includes('2A01'));
  assert.ok(csv.includes('RETRY_CORRECT'));
});

test('escapeCsvCell guards formula injection, leading whitespace bypass, and quotes', () => {
  assert.equal(CLTStats.escapeCsvCell('=CMD()'), "'=CMD()");
  assert.equal(CLTStats.escapeCsvCell(' =CMD()'), "' =CMD()");
  assert.equal(CLTStats.escapeCsvCell('\n=1+1'), '"\'\n=1+1"');
  assert.equal(CLTStats.escapeCsvCell('-3'), '-3');
  assert.equal(CLTStats.escapeCsvCell('a,b'), '"a,b"');
});

test('answer formatting, option distribution, topWrongAnswer, and readable CSV export', () => {
  const activities = require('../../activities/registry.json');
  const circle = activities.find((a) => a.id === 'MATH-CIRCLE-001');
  const metaMap = CLTStats.buildQuestionMetaMap(circle);

  assert.equal(metaMap.A3.text, '證明 3. 鉛垂邊 QP 的長是？');
  assert.equal(CLTStats.formatAnswerDisplay('yk', metaMap.A3), 'y − k');
  assert.equal(CLTStats.formatAnswerDisplay('sum', metaMap.A3), 'y + k');
  assert.equal(CLTStats.formatAnswerDisplay('(-6,9),r2=170', metaMap.E1), '圓心 (-6, 9)，r² = 170');
  assert.equal(CLTStats.formatAnswerDisplay('y=1,-5', metaMap.B4), 'y = 1, -5');
  assert.equal(CLTStats.formatCorrectAnswer(metaMap.A3), 'y − k');

  const participants = [
    { participant_id: 'P1', student_identifier: '2A01', last_seen_at: '2026-12-06T14:09:55.000+08:00', last_acknowledged_state_version: 1 },
    { participant_id: 'P2', student_identifier: '2A02', last_seen_at: '2026-12-06T14:09:55.000+08:00', last_acknowledged_state_version: 1 }
  ];
  const answers = [
    { participant_id: 'P1', question_id: 'A3', answer: 'sum', correct: false, attempt: 1, server_timestamp: '2026-12-06T14:08:00.000+08:00' },
    { participant_id: 'P1', question_id: 'A3', answer: 'yk', correct: true, attempt: 2, server_timestamp: '2026-12-06T14:08:10.000+08:00' },
    { participant_id: 'P2', question_id: 'A3', answer: 'sum', correct: false, attempt: 1, server_timestamp: '2026-12-06T14:08:20.000+08:00' }
  ];
  const stats = CLTStats.computeDashboardStats({
    participants,
    answers,
    state: { stateVersion: 1, sections: { A: 'OPEN', B: 'LOCKED' } },
    questionIds: ['A3', 'B1'],
    nowMs: Date.parse('2026-12-06T14:10:00.000+08:00')
  });

  const a3Stat = stats.questionStats.find((q) => q.questionId === 'A3');
  assert.equal(a3Stat.topWrongAnswer.answer, 'sum');
  assert.equal(a3Stat.topWrongAnswer.studentCount, 2);
  assert.equal(a3Stat.answerDistribution.length, 2);
  assert.equal(a3Stat.answerDistribution[0].answer, 'sum');

  const csvReadable = CLTStats.buildSessionCsv(stats, ['A3', 'B1'], metaMap);
  assert.ok(csvReadable.includes('y − k'));
  assert.ok(csvReadable.includes('y + k'));
});
