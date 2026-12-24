'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const CLTCommon = require('../../backend/shared/common.js');
const CLTMemoryStore = require('../../backend/shared/memory-store.js');
const CLTStudentCore = require('../../backend/shared/student-core.js');
const CLTTeacherCore = require('../../backend/shared/teacher-core.js');

function makeEnv(startMs = 1765000000000) {
  let now = startMs;
  const store = CLTMemoryStore.create();
  const cache = CLTCommon.createMemoryCache();
  let seq = 0;
  const adapters = {
    store,
    cache,
    clock: { now: () => now },
    crypto: {
      sha256Hex: CLTCommon.sha256Hex,
      randomHex: (bytes) => {
        seq += 1;
        const hex = seq.toString(16).padStart(bytes * 2, '0');
        return hex.slice(-(bytes * 2));
      }
    }
  };
  return {
    store,
    cache,
    adapters,
    advance: (ms) => { now += ms; },
    setTime: (ms) => { now = ms; },
    now: () => now
  };
}

function makeAns(overrides = {}) {
  return {
    eventId: 'ev_' + Math.random().toString(36).slice(2, 12),
    sectionId: 'A',
    questionId: 'A1',
    answer: '8',
    correct: true,
    attempt: 1,
    durationMs: 1200,
    clientTimestamp: '2026-12-06T14:00:00.000+08:00',
    observedStateVersion: 1,
    ...overrides
  };
}

test('join, rejoin with same token, duplicate device rejection, and releaseStudent', () => {
  const env = makeEnv();
  const created = CLTTeacherCore.handle('createSession', { className: '2A', activityId: 'MATH-POC-001' }, env.adapters);
  assert.equal(created.ok, true);
  const { session } = created.data;
  assert.match(session.join_code, /^\d{6}$/);
  assert.equal(created.data.state.sections.A, 'OPEN');
  assert.equal(created.data.state.sections.B, 'LOCKED');
  assert.equal(created.data.state.sections.C, 'LOCKED');

  const j1 = CLTStudentCore.handle('joinSession', {
    joinCode: session.join_code,
    className: '2a',
    studentNo: '01',
    activityId: 'MATH-POC-001'
  }, env.adapters);
  assert.equal(j1.ok, true);
  assert.equal(j1.data.studentIdentifier, '2A01');

  // Rejoin with same token succeeds without creating a duplicate participant row
  const jRejoin = CLTStudentCore.handle('joinSession', {
    joinCode: session.join_code,
    className: '2A',
    studentNo: 1,
    activityId: 'MATH-POC-001',
    existingToken: j1.data.token
  }, env.adapters);
  assert.equal(jRejoin.ok, true);
  assert.equal(jRejoin.data.participantId, j1.data.participantId);
  assert.equal(env.store.listParticipants(session.session_id).length, 1);

  // Another device without token is rejected
  const jDup = CLTStudentCore.handle('joinSession', {
    joinCode: session.join_code,
    className: '2A',
    studentNo: '01',
    activityId: 'MATH-POC-001'
  }, env.adapters);
  assert.equal(jDup.ok, false);
  assert.equal(jDup.error.code, 'STUDENT_ALREADY_JOINED');

  // Teacher releases student -> old token becomes invalid (after cache expiry or miss), new device can join
  const rel = CLTTeacherCore.handle('releaseStudent', {
    sessionId: session.session_id,
    participantId: j1.data.participantId
  }, env.adapters);
  assert.equal(rel.ok, true);

  const jNew = CLTStudentCore.handle('joinSession', {
    joinCode: session.join_code,
    className: '2A',
    studentNo: '01',
    activityId: 'MATH-POC-001'
  }, env.adapters);
  assert.equal(jNew.ok, true);
  assert.notEqual(jNew.data.token, j1.data.token);

  // Old token fails on sync once tok cache expires (>15s), even if it polled before
  env.advance(16000);
  // Force memory cache TTL expiry by removing or checking time-based cache;
  // in unit test createMemoryCache uses real Date.now(), so remove simulates 15s TTL expiry:
  env.cache.remove('tok:' + CLTCommon.sha256Hex(j1.data.token));
  const oldSync = CLTStudentCore.handle('sync', {
    token: j1.data.token,
    sessionId: session.session_id,
    ackStateVersion: 1,
    answers: []
  }, env.adapters);
  assert.equal(oldSync.ok, false);
  assert.equal(oldSync.error.code, 'INVALID_TOKEN');
});

test('forged token and cross-session token are rejected', () => {
  const env = makeEnv();
  const s1 = CLTTeacherCore.handle('createSession', { className: '2A', activityId: 'MATH-POC-001' }, env.adapters).data.session;
  const s2 = CLTTeacherCore.handle('createSession', { className: '2B', activityId: 'MATH-POC-001' }, env.adapters).data.session;

  const j1 = CLTStudentCore.handle('joinSession', {
    joinCode: s1.join_code, className: '2A', studentNo: 1, activityId: 'MATH-POC-001'
  }, env.adapters).data;

  const forged = CLTStudentCore.handle('sync', {
    token: 'f'.repeat(64), sessionId: s1.session_id, ackStateVersion: 1, answers: []
  }, env.adapters);
  assert.equal(forged.ok, false);
  assert.equal(forged.error.code, 'INVALID_TOKEN');

  const cross = CLTStudentCore.handle('sync', {
    token: j1.token, sessionId: s2.session_id, ackStateVersion: 1, answers: []
  }, env.adapters);
  assert.equal(cross.ok, false);
  assert.equal(cross.error.code, 'INVALID_TOKEN');
});

test('locked, paused, ended rejection and 10s grace rule with version check', () => {
  const env = makeEnv();
  const { session } = CLTTeacherCore.handle('createSession', { className: '2A', activityId: 'MATH-POC-001' }, env.adapters).data;
  const stu = CLTStudentCore.handle('joinSession', {
    joinCode: session.join_code, className: '2A', studentNo: 2, activityId: 'MATH-POC-001'
  }, env.adapters).data;

  // Section B locked from creation (t=startMs, v=1) -> student observed v=1 -> NOT unseen -> REJECTED
  const lockedRes = CLTStudentCore.handle('sync', {
    token: stu.token,
    sessionId: session.session_id,
    ackStateVersion: 1,
    answers: [makeAns({ eventId: 'ev_locked_001', sectionId: 'B', questionId: 'B1', answer: '4', observedStateVersion: 1 })]
  }, env.adapters);
  assert.equal(lockedRes.ok, true);
  assert.equal(lockedRes.data.results[0].status, 'REJECTED');
  assert.equal(lockedRes.data.results[0].reason, 'SECTION_LOCKED');

  // Teacher pauses at T + 2000ms (stateVersion becomes 2)
  env.advance(2000);
  const pauseRes = CLTTeacherCore.handle('setGlobalPause', { sessionId: session.session_id, paused: true }, env.adapters);
  assert.equal(pauseRes.data.state.stateVersion, 2);

  // Within 10s (T + 8000ms after pause) AND observedStateVersion=1 (<2) -> ACCEPTED via grace window
  env.advance(8000);
  const graceOk = CLTStudentCore.handle('sync', {
    token: stu.token,
    sessionId: session.session_id,
    ackStateVersion: 1,
    answers: [makeAns({ eventId: 'ev_grace_ok1', sectionId: 'A', questionId: 'A1', observedStateVersion: 1 })]
  }, env.adapters);
  assert.equal(graceOk.ok, true);
  assert.equal(graceOk.data.results[0].status, 'ACCEPTED');

  // Within 10s BUT observedStateVersion=2 (>=2) -> REJECTED (client already knew it was paused!)
  env.advance(1200);
  const graceKnowsPause = CLTStudentCore.handle('sync', {
    token: stu.token,
    sessionId: session.session_id,
    ackStateVersion: 2,
    answers: [makeAns({ eventId: 'ev_grace_badv', sectionId: 'A', questionId: 'A2', observedStateVersion: 2 })]
  }, env.adapters);
  assert.equal(graceKnowsPause.ok, true);
  assert.equal(graceKnowsPause.data.results[0].status, 'REJECTED');
  assert.equal(graceKnowsPause.data.results[0].reason, 'PAUSED');

  // Past 10s (now 11000ms since pause) even with observedStateVersion=1 -> REJECTED
  env.advance(2000);
  const graceExpired = CLTStudentCore.handle('sync', {
    token: stu.token,
    sessionId: session.session_id,
    ackStateVersion: 1,
    answers: [makeAns({ eventId: 'ev_grace_exp1', sectionId: 'A', questionId: 'A2', observedStateVersion: 1 })]
  }, env.adapters);
  assert.equal(graceExpired.ok, true);
  assert.equal(graceExpired.data.results[0].status, 'REJECTED');
  assert.equal(graceExpired.data.results[0].reason, 'PAUSED');

  // End session -> past grace rejected with SESSION_ENDED; further teacher mutations fail
  CLTTeacherCore.handle('setGlobalPause', { sessionId: session.session_id, paused: false }, env.adapters);
  CLTTeacherCore.handle('endSession', { sessionId: session.session_id }, env.adapters);
  env.advance(12000);
  const afterEnd = CLTStudentCore.handle('sync', {
    token: stu.token,
    sessionId: session.session_id,
    ackStateVersion: 1,
    answers: [makeAns({ eventId: 'ev_after_end1', sectionId: 'A', questionId: 'A3', observedStateVersion: 1 })]
  }, env.adapters);
  assert.equal(afterEnd.data.results[0].status, 'REJECTED');
  assert.equal(afterEnd.data.results[0].reason, 'SESSION_ENDED');

  const mutateEnded = CLTTeacherCore.handle('setSectionState', {
    sessionId: session.session_id, sections: { B: 'OPEN' }
  }, env.adapters);
  assert.equal(mutateEnded.ok, false);
  assert.equal(mutateEnded.error.code, 'SESSION_ENDED');
});

test('idempotency, rate limit, formula escape, validation limits', () => {
  const env = makeEnv();
  const { session } = CLTTeacherCore.handle('createSession', { className: '2A', activityId: 'MATH-POC-001' }, env.adapters).data;
  const stu = CLTStudentCore.handle('joinSession', {
    joinCode: session.join_code, className: '2A', studentNo: 5, activityId: 'MATH-POC-001'
  }, env.adapters).data;

  // Same eventId twice in one batch + formula injection string + negative number
  const s1 = CLTStudentCore.handle('sync', {
    token: stu.token,
    sessionId: session.session_id,
    ackStateVersion: 1,
    answers: [
      makeAns({ eventId: 'ev_idem_0001', answer: '=1+1' }),
      makeAns({ eventId: 'ev_idem_0001', answer: '=1+1' }),
      makeAns({ eventId: 'ev_neg_00002', questionId: 'A2', answer: '-3' })
    ]
  }, env.adapters);
  assert.equal(s1.ok, true);
  assert.equal(s1.data.results[0].status, 'ACCEPTED');
  assert.equal(s1.data.results[1].status, 'DUPLICATE');
  assert.equal(s1.data.results[2].status, 'ACCEPTED');

  const stored = env.store.listAnswers(session.session_id, 0).rows;
  assert.equal(stored.length, 2);
  assert.equal(stored[0].answer, "'=1+1");
  assert.equal(stored[1].answer, '-3');

  // Immediate retry within 1000ms -> RATE_LIMITED
  env.advance(300);
  const rl = CLTStudentCore.handle('sync', {
    token: stu.token, sessionId: session.session_id, ackStateVersion: 1, answers: []
  }, env.adapters);
  assert.equal(rl.ok, false);
  assert.equal(rl.error.code, 'RATE_LIMITED');

  // After 1000ms, resubmitting same eventId returns DUPLICATE
  env.advance(1000);
  const s2 = CLTStudentCore.handle('sync', {
    token: stu.token,
    sessionId: session.session_id,
    ackStateVersion: 1,
    answers: [makeAns({ eventId: 'ev_idem_0001', answer: '=1+1' })]
  }, env.adapters);
  assert.equal(s2.ok, true);
  assert.equal(s2.data.results[0].status, 'DUPLICATE');

  // >30 answers rejected
  env.advance(1500);
  const tooMany = [];
  for (let i = 0; i < 31; i++) tooMany.push(makeAns({ eventId: 'ev_many_' + i + '_xxxx' }));
  const rTooMany = CLTStudentCore.handle('sync', {
    token: stu.token, sessionId: session.session_id, ackStateVersion: 1, answers: tooMany
  }, env.adapters);
  assert.equal(rTooMany.ok, false);
  assert.equal(rTooMany.error.code, 'PAYLOAD_TOO_LARGE');

  // >16KB payload rejected
  env.advance(1500);
  const big = CLTStudentCore.handle('sync', {
    token: stu.token, sessionId: session.session_id, ackStateVersion: 1, answers: []
  }, env.adapters, { rawBytes: 17000 });
  assert.equal(big.ok, false);
  assert.equal(big.error.code, 'PAYLOAD_TOO_LARGE');

  // Invalid questionId / mismatched sectionId rejected
  env.advance(1500);
  const badQ = CLTStudentCore.handle('sync', {
    token: stu.token,
    sessionId: session.session_id,
    ackStateVersion: 1,
    answers: [makeAns({ eventId: 'ev_bad_q_001', sectionId: 'A', questionId: 'B1' })]
  }, env.adapters);
  assert.equal(badQ.ok, false);
  assert.equal(badQ.error.code, 'INVALID_REQUEST');
  // Leading-whitespace/newline formula bypass prevented; bad clientTimestamp & leading '-' eventId rejected
  assert.equal(CLTCommon.escapeFormula(' =1+1'), "' =1+1");
  assert.equal(CLTCommon.escapeFormula('\n=1+1'), "'\n=1+1");
  assert.equal(CLTCommon.escapeFormula(' -A1'), "' -A1");
  env.advance(1500);
  const badTs = CLTStudentCore.handle('sync', {
    token: stu.token,
    sessionId: session.session_id,
    ackStateVersion: 1,
    answers: [makeAns({ eventId: 'ev_bad_ts_01', clientTimestamp: '=IMAGE("https://evil")' })]
  }, env.adapters);
  assert.equal(badTs.ok, false);
  assert.equal(badTs.error.code, 'INVALID_REQUEST');

  env.advance(1500);
  const badEv = CLTStudentCore.handle('sync', {
    token: stu.token,
    sessionId: session.session_id,
    ackStateVersion: 1,
    answers: [makeAns({ eventId: '-ev_leading_dash' })]
  }, env.adapters);
  assert.equal(badEv.ok, false);
  assert.equal(badEv.error.code, 'INVALID_REQUEST');
});

test('monotonic state versions, session isolation, teacher actions blocked on student router, getOwnProgress isolation', () => {
  const env = makeEnv();
  const s1 = CLTTeacherCore.handle('createSession', { className: '2A', activityId: 'MATH-POC-001' }, env.adapters).data.session;
  const s2 = CLTTeacherCore.handle('createSession', { className: '2B', activityId: 'MATH-POC-001' }, env.adapters).data.session;

  let lastVer = 1;
  for (let i = 0; i < 10; i++) {
    const res = CLTTeacherCore.handle('setSectionState', {
      sessionId: s1.session_id,
      sections: { B: i % 2 === 0 ? 'OPEN' : 'LOCKED' }
    }, env.adapters);
    assert.equal(res.ok, true);
    assert.ok(res.data.state.stateVersion > lastVer);
    lastVer = res.data.state.stateVersion;
  }

  // Student router rejects teacher actions
  const forbiddenAction = CLTStudentCore.handle('setGlobalPause', { sessionId: s1.session_id, paused: true }, env.adapters);
  assert.equal(forbiddenAction.ok, false);
  assert.equal(forbiddenAction.error.code, 'UNKNOWN_ACTION');

  // Two students in s1 and one in s2
  const a1 = CLTStudentCore.handle('joinSession', { joinCode: s1.join_code, className: '2A', studentNo: 1, activityId: 'MATH-POC-001' }, env.adapters).data;
  const a2 = CLTStudentCore.handle('joinSession', { joinCode: s1.join_code, className: '2A', studentNo: 2, activityId: 'MATH-POC-001' }, env.adapters).data;
  const b1 = CLTStudentCore.handle('joinSession', { joinCode: s2.join_code, className: '2B', studentNo: 1, activityId: 'MATH-POC-001' }, env.adapters).data;

  CLTStudentCore.handle('sync', {
    token: a1.token, sessionId: s1.session_id, ackStateVersion: lastVer,
    answers: [makeAns({ eventId: 'ev_iso_a1_01', answer: '8' })]
  }, env.adapters);
  CLTStudentCore.handle('sync', {
    token: a2.token, sessionId: s1.session_id, ackStateVersion: lastVer,
    answers: [makeAns({ eventId: 'ev_iso_a2_01', answer: '9', correct: false })]
  }, env.adapters);
  CLTStudentCore.handle('sync', {
    token: b1.token, sessionId: s2.session_id, ackStateVersion: 1,
    answers: [makeAns({ eventId: 'ev_iso_b1_01', answer: '8' })]
  }, env.adapters);

  // getOwnProgress returns only own records (respecting 1000ms per-participant rate limit)
  env.advance(1500);
  const pA1 = CLTStudentCore.handle('getOwnProgress', { token: a1.token, sessionId: s1.session_id }, env.adapters);
  assert.equal(pA1.ok, true);
  assert.equal(pA1.data.answers.length, 1);
  assert.equal(pA1.data.answers[0].event_id, 'ev_iso_a1_01');

  // Dashboard of s2 has only b1
  const d2 = CLTTeacherCore.handle('getDashboard', { sessionId: s2.session_id, answersCursor: 0 }, env.adapters);
  assert.equal(d2.data.participants.length, 1);
  assert.equal(d2.data.answers.length, 1);
  assert.equal(d2.data.answers[0].event_id, 'ev_iso_b1_01');

  // Relocking B preserves previous answers in B (none erased)
  CLTTeacherCore.handle('setSectionState', { sessionId: s1.session_id, sections: { B: 'OPEN' } }, env.adapters);
  env.advance(1500);
  CLTStudentCore.handle('sync', {
    token: a1.token, sessionId: s1.session_id, ackStateVersion: lastVer + 1,
    answers: [makeAns({ eventId: 'ev_b_keep_01', sectionId: 'B', questionId: 'B1', answer: '4', observedStateVersion: lastVer + 1 })]
  }, env.adapters);
  CLTTeacherCore.handle('setSectionState', { sessionId: s1.session_id, sections: { B: 'LOCKED' } }, env.adapters);
  const d1 = CLTTeacherCore.handle('getDashboard', { sessionId: s1.session_id, answersCursor: 0 }, env.adapters);
  assert.ok(d1.data.answers.some((r) => r.event_id === 'ev_b_keep_01'));
});

test('getStorageStats and archiveEndedSessions guard active sessions and move ended data', () => {
  const env = makeEnv();
  const s1 = CLTTeacherCore.handle('createSession', { className: '2A', activityId: 'MATH-POC-001' }, env.adapters).data.session;
  const s2 = CLTTeacherCore.handle('createSession', { className: '2B', activityId: 'MATH-POC-001' }, env.adapters).data.session;

  const a1 = CLTStudentCore.handle('joinSession', { joinCode: s1.join_code, className: '2A', studentNo: 1, activityId: 'MATH-POC-001' }, env.adapters).data;
  CLTStudentCore.handle('sync', {
    token: a1.token, sessionId: s1.session_id, ackStateVersion: 1,
    answers: [makeAns({ eventId: 'ev_arch_01', answer: '8' })]
  }, env.adapters);

  CLTTeacherCore.handle('endSession', { sessionId: s1.session_id }, env.adapters);

  const st1 = CLTTeacherCore.handle('getStorageStats', {}, env.adapters);
  assert.equal(st1.ok, true);
  assert.equal(st1.data.sessions, 2);
  assert.equal(st1.data.activeSessions, 1);
  assert.equal(st1.data.endedSessions, 1);
  assert.equal(st1.data.answers, 1);

  // Refuses while s2 is still ACTIVE
  const blocked = CLTTeacherCore.handle('archiveEndedSessions', {}, env.adapters);
  assert.equal(blocked.ok, false);
  assert.equal(blocked.error.code, 'INVALID_REQUEST');

  // End s2 and archive
  CLTTeacherCore.handle('endSession', { sessionId: s2.session_id }, env.adapters);
  const arch = CLTTeacherCore.handle('archiveEndedSessions', {}, env.adapters);
  assert.equal(arch.ok, true);
  assert.equal(arch.data.archivedSessions, 2);
  assert.equal(arch.data.archivedParticipants, 1);
  assert.equal(arch.data.archivedAnswers, 1);
  assert.equal(arch.data.remainingSessions, 0);

  const st2 = CLTTeacherCore.handle('getStorageStats', {}, env.adapters);
  assert.equal(st2.data.sessions, 0);
  assert.equal(st2.data.answers, 0);
  assert.equal(st2.data.archivedSessions, 2);
});

test('leaveSession self-release frees student number immediately and logs STUDENT_LEAVE', () => {
  const env = makeEnv();
  const { session } = CLTTeacherCore.handle('createSession', { className: '2A', activityId: 'MATH-POC-001' }, env.adapters).data;
  const j1 = CLTStudentCore.handle('joinSession', {
    joinCode: session.join_code, className: '2A', studentNo: 3, activityId: 'MATH-POC-001'
  }, env.adapters).data;

  // Immediate leaveSession works without hitting 1000ms sync rate limit
  const leaveRes = CLTStudentCore.handle('leaveSession', {
    token: j1.token, sessionId: session.session_id
  }, env.adapters);
  assert.equal(leaveRes.ok, true);
  assert.equal(leaveRes.data.released, true);

  // Old token is revoked immediately
  const oldSync = CLTStudentCore.handle('sync', {
    token: j1.token, sessionId: session.session_id, ackStateVersion: 1, answers: []
  }, env.adapters);
  assert.equal(oldSync.ok, false);
  assert.equal(oldSync.error.code, 'INVALID_TOKEN');

  // Another device can immediately take 2A03 without forceTakeover
  const j2 = CLTStudentCore.handle('joinSession', {
    joinCode: session.join_code, className: '2A', studentNo: 3, activityId: 'MATH-POC-001'
  }, env.adapters);
  assert.equal(j2.ok, true);
  assert.equal(j2.data.isExistingParticipant, true);
  assert.notEqual(j2.data.token, j1.token);

  const logs = env.store.listControlLogs(session.session_id);
  assert.ok(logs.some((l) => l.action === 'STUDENT_LEAVE' && l.target_section === j1.participantId));
});

test('idle timeout (>45s) allows seamless automatic takeover and revokes old token immediately', () => {
  const env = makeEnv();
  const { session } = CLTTeacherCore.handle('createSession', { className: '2A', activityId: 'MATH-POC-001' }, env.adapters).data;
  const j1 = CLTStudentCore.handle('joinSession', {
    joinCode: session.join_code, className: '2A', studentNo: 4, activityId: 'MATH-POC-001'
  }, env.adapters).data;

  // Warm tok cache with a sync
  const s1 = CLTStudentCore.handle('sync', {
    token: j1.token, sessionId: session.session_id, ackStateVersion: 1, answers: []
  }, env.adapters);
  assert.equal(s1.ok, true);

  // Still online at +20s -> rejected with canTakeover: true
  env.advance(20000);
  const onlineDup = CLTStudentCore.handle('joinSession', {
    joinCode: session.join_code, className: '2A', studentNo: 4, activityId: 'MATH-POC-001'
  }, env.adapters);
  assert.equal(onlineDup.ok, false);
  assert.equal(onlineDup.error.code, 'STUDENT_ALREADY_JOINED');
  assert.equal(onlineDup.error.canTakeover, true);
  assert.equal(onlineDup.error.reason, 'ONLINE_CONFLICT');

  // After 46s idle -> seamless takeover without forceTakeover
  env.advance(26000);
  const idleTakeover = CLTStudentCore.handle('joinSession', {
    joinCode: session.join_code, className: '2A', studentNo: 4, activityId: 'MATH-POC-001'
  }, env.adapters);
  assert.equal(idleTakeover.ok, true);
  assert.equal(idleTakeover.data.takeover, 'IDLE');
  assert.equal(idleTakeover.data.participantId, j1.participantId);
  assert.notEqual(idleTakeover.data.token, j1.token);

  // Old token is revoked immediately even if it was cached
  const oldSync = CLTStudentCore.handle('sync', {
    token: j1.token, sessionId: session.session_id, ackStateVersion: 1, answers: []
  }, env.adapters);
  assert.equal(oldSync.ok, false);
  assert.equal(oldSync.error.code, 'INVALID_TOKEN');
});

test('two-step online confirmed takeover, anti-abuse lock, teacher join policy, and clean resetProgress', () => {
  const env = makeEnv();
  const { session } = CLTTeacherCore.handle('createSession', { className: '2A', activityId: 'MATH-POC-001' }, env.adapters).data;

  // Device 1 joins and submits an answer
  const d1 = CLTStudentCore.handle('joinSession', {
    joinCode: session.join_code, className: '2A', studentNo: 5, activityId: 'MATH-POC-001'
  }, env.adapters).data;
  CLTStudentCore.handle('sync', {
    token: d1.token, sessionId: session.session_id, ackStateVersion: 1,
    answers: [makeAns({ eventId: 'ev_takeover_a1', questionId: 'A1', answer: '8' })]
  }, env.adapters);

  // Step 1: Device 2 attempts join -> conflict with canTakeover: true and dashboard alert
  env.advance(2000);
  const c1 = CLTStudentCore.handle('joinSession', {
    joinCode: session.join_code, className: '2A', studentNo: 5, activityId: 'MATH-POC-001'
  }, env.adapters);
  assert.equal(c1.ok, false);
  assert.equal(c1.error.code, 'STUDENT_ALREADY_JOINED');
  assert.equal(c1.error.canTakeover, true);
  assert.equal(c1.error.remainingTakeovers, 2);

  const dash1 = CLTTeacherCore.handle('getDashboard', { sessionId: session.session_id, answersCursor: 0 }, env.adapters);
  assert.equal(dash1.data.conflicts.length, 1);
  assert.equal(dash1.data.conflicts[0].studentIdentifier, '2A05');
  assert.equal(dash1.data.conflicts[0].status, 'WAITING_RELEASE');

  // Step 2: Device 2 confirms takeover (1st takeover in window)
  const t1 = CLTStudentCore.handle('joinSession', {
    joinCode: session.join_code, className: '2A', studentNo: 5, activityId: 'MATH-POC-001', forceTakeover: true
  }, env.adapters);
  assert.equal(t1.ok, true);
  assert.equal(t1.data.takeover, 'ONLINE');
  assert.equal(t1.data.participantId, d1.participantId);

  // Device 1 is revoked immediately
  const d1Sync = CLTStudentCore.handle('sync', {
    token: d1.token, sessionId: session.session_id, ackStateVersion: 1, answers: []
  }, env.adapters);
  assert.equal(d1Sync.ok, false);
  assert.equal(d1Sync.error.code, 'INVALID_TOKEN');

  // 2nd takeover in window succeeds
  env.advance(2000);
  const t2 = CLTStudentCore.handle('joinSession', {
    joinCode: session.join_code, className: '2A', studentNo: 5, activityId: 'MATH-POC-001', forceTakeover: true
  }, env.adapters);
  assert.equal(t2.ok, true);
  assert.equal(t2.data.takeover, 'ONLINE');

  // 3rd attempt in 2-minute window is locked until teacher releases
  env.advance(2000);
  const locked = CLTStudentCore.handle('joinSession', {
    joinCode: session.join_code, className: '2A', studentNo: 5, activityId: 'MATH-POC-001', forceTakeover: true
  }, env.adapters);
  assert.equal(locked.ok, false);
  assert.equal(locked.error.code, 'STUDENT_ALREADY_JOINED');
  assert.equal(locked.error.canTakeover, false);
  assert.equal(locked.error.reason, 'TAKEOVER_LOCKED');

  const dashLocked = CLTTeacherCore.handle('getDashboard', { sessionId: session.session_id, answersCursor: 0 }, env.adapters);
  assert.equal(dashLocked.data.conflicts[0].status, 'WAITING_RELEASE');
  assert.equal(dashLocked.data.conflicts[0].reason, 'TAKEOVER_LOCKED');

  // Teacher releases (preserving progress) -> clears conflict & allows clean join
  const relKeep = CLTTeacherCore.handle('releaseStudent', {
    sessionId: session.session_id, participantId: d1.participantId, resetProgress: false
  }, env.adapters);
  assert.equal(relKeep.ok, true);
  assert.equal(relKeep.data.resetProgress, false);

  const dashCleared = CLTTeacherCore.handle('getDashboard', { sessionId: session.session_id, answersCursor: 0 }, env.adapters);
  assert.equal(dashCleared.data.conflicts.length, 0);

  const afterRel = CLTStudentCore.handle('joinSession', {
    joinCode: session.join_code, className: '2A', studentNo: 5, activityId: 'MATH-POC-001'
  }, env.adapters);
  assert.equal(afterRel.ok, true);
  assert.equal(afterRel.data.participantId, d1.participantId);

  // Teacher sets join policy to teacher-approval-only
  const pol = CLTTeacherCore.handle('setJoinPolicy', {
    sessionId: session.session_id, allowOnlineTakeover: false
  }, env.adapters);
  assert.equal(pol.ok, true);
  assert.equal(pol.data.state.allowOnlineTakeover, false);

  const blockedByPolicy = CLTStudentCore.handle('joinSession', {
    joinCode: session.join_code, className: '2A', studentNo: 5, activityId: 'MATH-POC-001', forceTakeover: true
  }, env.adapters);
  assert.equal(blockedByPolicy.ok, false);
  assert.equal(blockedByPolicy.error.canTakeover, false);
  assert.equal(blockedByPolicy.error.reason, 'TEACHER_APPROVAL_ONLY');

  // Teacher performs clean reset (resetProgress: true) -> hides misjoined participant & lets real student start fresh
  const relReset = CLTTeacherCore.handle('releaseStudent', {
    sessionId: session.session_id, participantId: d1.participantId, resetProgress: true
  }, env.adapters);
  assert.equal(relReset.ok, true);
  assert.equal(relReset.data.resetProgress, true);

  const dashAfterReset = CLTTeacherCore.handle('getDashboard', { sessionId: session.session_id, answersCursor: 0 }, env.adapters);
  assert.equal(dashAfterReset.data.participants.length, 0);
  assert.equal(dashAfterReset.data.conflicts.length, 0);

  const realStudent = CLTStudentCore.handle('joinSession', {
    joinCode: session.join_code, className: '2A', studentNo: 5, activityId: 'MATH-POC-001'
  }, env.adapters);
  assert.equal(realStudent.ok, true);
  assert.notEqual(realStudent.data.participantId, d1.participantId);
  assert.equal(realStudent.data.isExistingParticipant, false);

  const ownProg = CLTStudentCore.handle('getOwnProgress', {
    token: realStudent.data.token, sessionId: session.session_id
  }, env.adapters);
  assert.equal(ownProg.ok, true);
  assert.equal(ownProg.data.answers.length, 0);
});
