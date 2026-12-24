'use strict';

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');
const assert = require('node:assert/strict');
const { createGasFakes } = require('../fakes/gas-fakes.js');

const ROOT = path.resolve(__dirname, '../..');

function loadGasBundle(bundleDir, fakes) {
  const ctx = vm.createContext({
    ...fakes.globals,
    console,
    Date,
    Math,
    JSON,
    Object,
    Array,
    String,
    Number,
    Boolean,
    RegExp,
    Error,
    isFinite,
    parseInt,
    parseFloat
  });
  const files = fs.readdirSync(bundleDir).filter((f) => f.endsWith('.gs'));
  // Load in arbitrary order to verify no top-level cross-file load order assumptions
  for (const f of files.sort().reverse()) {
    const code = fs.readFileSync(path.join(bundleDir, f), 'utf8');
    vm.runInContext(code, ctx, { filename: f });
  }
  return ctx;
}

test('setupSheets is idempotent and preserves existing data', () => {
  const fakes = createGasFakes();
  fakes.props.SPREADSHEET_ID = 'fake-ss-1';
  fakes.props.TEACHER_EMAIL = 'teacher@school.edu.hk';

  const teacherCtx = loadGasBundle(path.join(ROOT, 'backend/dist/teacher-app'), fakes);
  const res1 = teacherCtx.setupSheets();
  assert.equal(res1.length, 5);
  assert.ok(res1.every((r) => r.action === 'CREATED'));

  // Create a session so data exists
  const created = JSON.parse(teacherCtx.teacherApi('createSession', JSON.stringify({ className: '2A', activityId: 'MATH-POC-001' })));
  assert.equal(created.ok, true);
  assert.equal(fakes.sheets.get('Sessions').getLastRow(), 2);

  // Run setupSheets a second time -> OK, no data cleared
  const res2 = teacherCtx.setupSheets();
  assert.ok(res2.every((r) => r.action === 'OK'));
  assert.equal(fakes.sheets.get('Sessions').getLastRow(), 2);
});

test('GAS teacher and student bundles work end-to-end via SheetsStore and enforce teacher auth', () => {
  const fakes = createGasFakes({ teacherEmail: 'teacher@school.edu.hk', activeEmail: 'teacher@school.edu.hk' });
  fakes.props.SPREADSHEET_ID = 'fake-ss-2';
  fakes.props.TEACHER_EMAIL = 'teacher@school.edu.hk';

  const teacherCtx = loadGasBundle(path.join(ROOT, 'backend/dist/teacher-app'), fakes);
  const studentCtx = loadGasBundle(path.join(ROOT, 'backend/dist/student-app'), fakes);
  teacherCtx.setupSheets();

  // Unauthorized active user rejected by teacherApi
  fakes.setActiveEmail('student@school.edu.hk');
  const forbidden = JSON.parse(teacherCtx.teacherApi('listSessions', '{}'));
  assert.equal(forbidden.ok, false);
  assert.equal(forbidden.error.code, 'FORBIDDEN');

  // Restore teacher identity & create session
  fakes.setActiveEmail('teacher@school.edu.hk');
  const created = JSON.parse(teacherCtx.teacherApi('createSession', JSON.stringify({ className: '2A', activityId: 'MATH-POC-001' })));
  assert.equal(created.ok, true);
  const joinCode = created.data.session.join_code;
  const sessionId = created.data.session.session_id;

  // Student joins via doPost (Connected Mode A)
  const postJoin = studentCtx.doPost({
    postData: {
      contents: JSON.stringify({
        action: 'joinSession',
        payload: { joinCode, className: '2A', studentNo: 1, activityId: 'MATH-POC-001' }
      }),
      length: 120
    }
  });
  const joinBody = JSON.parse(postJoin.getContent());
  assert.equal(joinBody.ok, true);
  const token = joinBody.data.token;

  // Student submits answer via Mode B studentApi
  const syncRes = JSON.parse(studentCtx.studentApi('sync', JSON.stringify({
    token,
    sessionId,
    ackStateVersion: 1,
    answers: [{
      eventId: 'ev_gas_fake_01',
      sectionId: 'A',
      questionId: 'A1',
      answer: '-3',
      correct: true,
      attempt: 1,
      durationMs: 1000,
      clientTimestamp: '2026-12-06T14:00:00+08:00',
      observedStateVersion: 1
    }]
  })));
  assert.equal(syncRes.ok, true, JSON.stringify(syncRes));
  assert.equal(syncRes.data.results[0].status, 'ACCEPTED');

  // Teacher dashboard incremental cursor read
  const d1 = JSON.parse(teacherCtx.teacherApi('getDashboard', JSON.stringify({ sessionId, answersCursor: 0 })));
  assert.equal(d1.ok, true);
  assert.equal(d1.data.answers.length, 1);
  assert.equal(d1.data.answers[0].answer, '-3');
  assert.equal(d1.data.cursor, 1);

  const d2 = JSON.parse(teacherCtx.teacherApi('getDashboard', JSON.stringify({ sessionId, answersCursor: d1.data.cursor })));
  assert.equal(d2.data.answers.length, 0);

  // doGet ping & HtmlService fallback & non-object doPost guard
  const ping = JSON.parse(studentCtx.doGet({ parameter: { action: 'ping' } }).getContent());
  assert.equal(ping.ok, true);
  const page = studentCtx.doGet({ parameter: { page: 'math-demo' } });
  assert.equal(page.getContent(), 'FILE:MathDemo');
  const nullPost = JSON.parse(studentCtx.doPost({ postData: { contents: 'null', length: 4 } }).getContent());
  assert.equal(nullPost.ok, false);
  assert.equal(nullPost.error.code, 'INVALID_REQUEST');

  // Case-sensitive eventId deduplication in SheetsStore & 1E02 class support
  const e1Created = JSON.parse(teacherCtx.teacherApi('createSession', JSON.stringify({ className: '1E', activityId: 'MATH-POC-001' })));
  assert.equal(e1Created.ok, true, JSON.stringify(e1Created));
  const e1Join = JSON.parse(studentCtx.studentApi('joinSession', JSON.stringify({
    joinCode: e1Created.data.session.join_code, className: '1E', studentNo: 2, activityId: 'MATH-POC-001'
  })));
  assert.equal(e1Join.data.studentIdentifier, '1E02');
  const caseSync = JSON.parse(studentCtx.studentApi('sync', JSON.stringify({
    token: e1Join.data.token,
    sessionId: e1Created.data.session.session_id,
    ackStateVersion: 1,
    answers: [{
      eventId: 'ev_CaseTest1',
      sectionId: 'A',
      questionId: 'A1',
      answer: '8',
      correct: true,
      attempt: 1,
      durationMs: 500,
      clientTimestamp: '2026-12-06T14:00:00+08:00',
      observedStateVersion: 1
    }]
  })));
  assert.equal(caseSync.data.results[0].status, 'ACCEPTED');
  // Clear cache to bypass 1000ms rate limit and verify case-sensitive hasEvent in SheetsStore
  fakes.clearCache();
  const caseSync2 = JSON.parse(studentCtx.studentApi('sync', JSON.stringify({
    token: e1Join.data.token,
    sessionId: e1Created.data.session.session_id,
    ackStateVersion: 1,
    answers: [{
      eventId: 'ev_casetest1',
      sectionId: 'A',
      questionId: 'A2',
      answer: '5',
      correct: true,
      attempt: 1,
      durationMs: 500,
      clientTimestamp: '2026-12-06T14:00:00+08:00',
      observedStateVersion: 1
    }]
  })));
  assert.equal(caseSync2.ok, true);
  assert.equal(caseSync2.data.results[0].status, 'ACCEPTED');

  // Verify teacherSingleWriter caches session/state rows and reduces Sheets reads on repeated toggles
  let sessReads = 0;
  let stateReads = 0;
  const origSessGetRange = fakes.sheets.get('Sessions').getRange;
  const origStateGetRange = fakes.sheets.get('ClassroomState').getRange;
  fakes.sheets.get('Sessions').getRange = function (...args) {
    sessReads += 1;
    return origSessGetRange.apply(this, args);
  };
  fakes.sheets.get('ClassroomState').getRange = function (...args) {
    stateReads += 1;
    return origStateGetRange.apply(this, args);
  };
  const pToggle1 = JSON.parse(teacherCtx.teacherApi('setGlobalPause', JSON.stringify({
    sessionId: e1Created.data.session.session_id, paused: true
  })));
  const pToggle2 = JSON.parse(teacherCtx.teacherApi('setSectionState', JSON.stringify({
    sessionId: e1Created.data.session.session_id, sections: { B: 'OPEN' }
  })));
  assert.equal(pToggle1.ok, true);
  assert.equal(pToggle2.ok, true);
  // clearCache() was called earlier, so pToggle1 populates t:sess (1 read) and pToggle2 hits cache (0 extra reads)
  assert.equal(sessReads, 1);
  // putStateRow used cached row index directly (1 write per toggle, 0 reads)
  assert.ok(stateReads <= 3);
  assert.equal(fakes.sheets.get('ControlLogs').getLastRow() >= 4, true);
});

test('GAS getStorageStats and archiveEndedSessions move ended sessions to separate archive spreadsheet and reset live cache epoch', () => {
  const fakes = createGasFakes({ teacherEmail: 'teacher@school.edu.hk', activeEmail: 'teacher@school.edu.hk' });
  fakes.props.SPREADSHEET_ID = 'primary-ss';
  fakes.props.TEACHER_EMAIL = 'teacher@school.edu.hk';

  const teacherCtx = loadGasBundle(path.join(ROOT, 'backend/dist/teacher-app'), fakes);
  const studentCtx = loadGasBundle(path.join(ROOT, 'backend/dist/student-app'), fakes);
  teacherCtx.setupSheets();

  const c1 = JSON.parse(teacherCtx.teacherApi('createSession', JSON.stringify({ className: '2A', activityId: 'MATH-POC-001' }))).data.session;
  const j1 = JSON.parse(studentCtx.studentApi('joinSession', JSON.stringify({
    joinCode: c1.join_code, className: '2A', studentNo: 1, activityId: 'MATH-POC-001'
  }))).data;
  studentCtx.studentApi('sync', JSON.stringify({
    token: j1.token,
    sessionId: c1.session_id,
    ackStateVersion: 1,
    answers: [{
      eventId: 'ev_gas_arch_01', sectionId: 'A', questionId: 'A1', answer: '8',
      correct: true, attempt: 1, durationMs: 800, clientTimestamp: '2026-12-06T14:00:00+08:00', observedStateVersion: 1
    }]
  }));

  // Refuses archive while ACTIVE
  const blocked = JSON.parse(teacherCtx.teacherApi('archiveEndedSessions', '{}'));
  assert.equal(blocked.ok, false);
  assert.equal(blocked.error.code, 'INVALID_REQUEST');

  // End session & check storage stats
  teacherCtx.teacherApi('endSession', JSON.stringify({ sessionId: c1.session_id }));
  const statsBefore = JSON.parse(teacherCtx.teacherApi('getStorageStats', '{}'));
  assert.equal(statsBefore.ok, true);
  assert.equal(statsBefore.data.sessions, 1);
  assert.equal(statsBefore.data.endedSessions, 1);
  assert.equal(statsBefore.data.answers, 1);
  assert.equal(statsBefore.data.archiveConfigured, false);

  // Archive creates separate spreadsheet, saves ARCHIVE_SPREADSHEET_ID, and clears live sheets to header-only
  const archRes = JSON.parse(teacherCtx.teacherApi('archiveEndedSessions', '{}'));
  assert.equal(archRes.ok, true, JSON.stringify(archRes));
  assert.equal(archRes.data.archivedSessions, 1);
  assert.equal(archRes.data.archivedParticipants, 1);
  assert.equal(archRes.data.archivedAnswers, 1);
  assert.equal(archRes.data.remainingSessions, 0);
  assert.ok(fakes.props.ARCHIVE_SPREADSHEET_ID);

  const archSs = fakes.spreadsheetsById.get(fakes.props.ARCHIVE_SPREADSHEET_ID);
  assert.ok(archSs);
  assert.equal(archSs.getSheetByName('Sessions').getLastRow(), 2);
  assert.equal(archSs.getSheetByName('Answers').getLastRow(), 2);

  assert.equal(fakes.sheets.get('Sessions').getLastRow(), 1);
  assert.equal(fakes.sheets.get('Participants').getLastRow(), 1);
  assert.equal(fakes.sheets.get('Answers').getLastRow(), 1);
  assert.equal(fakes.sheets.get('ClassroomState').getLastRow(), 1);
  assert.equal(fakes.sheets.get('ControlLogs').getLastRow(), 1);

  // Creating and using a brand-new session after archive works cleanly with new cache epoch
  const c2 = JSON.parse(teacherCtx.teacherApi('createSession', JSON.stringify({ className: '2B', activityId: 'MATH-POC-001' }))).data.session;
  const p2 = JSON.parse(teacherCtx.teacherApi('setGlobalPause', JSON.stringify({ sessionId: c2.session_id, paused: true })));
  assert.equal(p2.ok, true);
  assert.equal(p2.data.state.globalPaused, true);
  const d2 = JSON.parse(teacherCtx.teacherApi('getDashboard', JSON.stringify({ sessionId: c2.session_id, answersCursor: 0 })));
  assert.equal(d2.ok, true);
  assert.equal(d2.data.answers.length, 0);
});

test('GAS student leaveSession, online conflict alerts, join policy, and clean resetProgress work via SheetsStore', () => {
  const fakes = createGasFakes({ teacherEmail: 'teacher@school.edu.hk', activeEmail: 'teacher@school.edu.hk' });
  fakes.props.SPREADSHEET_ID = 'conflict-ss';
  fakes.props.TEACHER_EMAIL = 'teacher@school.edu.hk';

  const teacherCtx = loadGasBundle(path.join(ROOT, 'backend/dist/teacher-app'), fakes);
  const studentCtx = loadGasBundle(path.join(ROOT, 'backend/dist/student-app'), fakes);
  teacherCtx.setupSheets();

  const session = JSON.parse(teacherCtx.teacherApi('createSession', JSON.stringify({ className: '2A', activityId: 'MATH-POC-001' }))).data.session;

  // Student joins and self-releases
  const j1 = JSON.parse(studentCtx.studentApi('joinSession', JSON.stringify({
    joinCode: session.join_code, className: '2A', studentNo: 7, activityId: 'MATH-POC-001'
  }))).data;
  const lv = JSON.parse(studentCtx.studentApi('leaveSession', JSON.stringify({
    token: j1.token, sessionId: session.session_id
  })));
  assert.equal(lv.ok, true);

  // New device joins cleanly
  const j2 = JSON.parse(studentCtx.studentApi('joinSession', JSON.stringify({
    joinCode: session.join_code, className: '2A', studentNo: 7, activityId: 'MATH-POC-001'
  })));
  assert.equal(j2.ok, true);
  assert.equal(j2.data.participantId, j1.participantId);

  // Online conflict surfaces in teacher getDashboard().data.conflicts
  const dup = JSON.parse(studentCtx.studentApi('joinSession', JSON.stringify({
    joinCode: session.join_code, className: '2A', studentNo: 7, activityId: 'MATH-POC-001'
  })));
  assert.equal(dup.ok, false);
  assert.equal(dup.error.canTakeover, true);

  const dash = JSON.parse(teacherCtx.teacherApi('getDashboard', JSON.stringify({
    sessionId: session.session_id, answersCursor: 0
  })));
  assert.equal(dash.ok, true);
  assert.equal(dash.data.conflicts.length, 1);
  assert.equal(dash.data.conflicts[0].studentIdentifier, '2A07');
  assert.equal(dash.data.conflicts[0].status, 'WAITING_RELEASE');

  // Teacher switches to teacher-approval-only policy and verifies enforcement
  const pol = JSON.parse(teacherCtx.teacherApi('setJoinPolicy', JSON.stringify({
    sessionId: session.session_id, allowOnlineTakeover: false
  })));
  assert.equal(pol.ok, true);
  assert.equal(pol.data.state.allowOnlineTakeover, false);

  const blocked = JSON.parse(studentCtx.studentApi('joinSession', JSON.stringify({
    joinCode: session.join_code, className: '2A', studentNo: 7, activityId: 'MATH-POC-001', forceTakeover: true
  })));
  assert.equal(blocked.ok, false);
  assert.equal(blocked.error.canTakeover, false);
  assert.equal(blocked.error.reason, 'TEACHER_APPROVAL_ONLY');

  // Teacher clean-resets misjoined student
  const rst = JSON.parse(teacherCtx.teacherApi('releaseStudent', JSON.stringify({
    sessionId: session.session_id, participantId: j2.data.participantId, resetProgress: true
  })));
  assert.equal(rst.ok, true);
  assert.equal(rst.data.resetProgress, true);

  const dashAfter = JSON.parse(teacherCtx.teacherApi('getDashboard', JSON.stringify({
    sessionId: session.session_id, answersCursor: 0
  })));
  assert.equal(dashAfter.data.participants.length, 0);
  assert.equal(dashAfter.data.conflicts.length, 0);

  const j3 = JSON.parse(studentCtx.studentApi('joinSession', JSON.stringify({
    joinCode: session.join_code, className: '2A', studentNo: 7, activityId: 'MATH-POC-001'
  })));
  assert.equal(j3.ok, true);
  assert.notEqual(j3.data.participantId, j2.data.participantId);
});
