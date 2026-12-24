import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test, expect } from '@playwright/test';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const SCREENSHOT_DIR = path.resolve(__dirname, '../results/screenshots');

function ensureShotDir() {
  fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
}

async function createSessionViaTeacher(teacherPage, activityId = 'MATH-POC-001', className = '2A') {
  await teacherPage.goto('/teacher/index.html?pollMs=800');
  const prevCode = ((await teacherPage.locator('#info-join-code').textContent()) || '').trim();
  await teacherPage.fill('#new-class-name', className);
  await teacherPage.selectOption('#new-activity-id', activityId);
  await teacherPage.click('#create-session-btn');
  await expect(teacherPage.locator('#info-join-code')).toHaveText(/^\d{6}$/);
  if (/^\d{6}$/.test(prevCode)) {
    await expect(teacherPage.locator('#info-join-code')).not.toHaveText(prevCode);
  }
  await expect(teacherPage.locator('#info-class')).toHaveText(className.toUpperCase());
  return (await teacherPage.locator('#info-join-code').textContent()).trim();
}

async function joinStudentTab(context, joinCode, studentNo, urlPath = '/activities/math-demo.html?pollMs=800', className = '2A') {
  const page = await context.newPage();
  await page.goto(urlPath);
  await page.fill('#join-code', joinCode);
  await page.fill('#class-name', className);
  await page.selectOption('#student-no', studentNo);
  await page.click('#join-submit-btn');
  await expect(page.locator('#work-area')).toBeVisible();
  return page;
}

test.describe('Classroom Live Tracker E2E', () => {
  test.beforeAll(() => {
    ensureShotDir();
  });

  test('1. Basic flow: 3 students join, answer Section A, matrix updates without duplicates', async ({ browser }) => {
    const context = await browser.newContext();
    const teacher = await context.newPage();
    const code = await createSessionViaTeacher(teacher);

    const s1 = await joinStudentTab(context, code, '01');
    const s2 = await joinStudentTab(context, code, '02');
    const s3 = await joinStudentTab(context, code, '03');

    // s1 answers A1 right, A2 wrong then right
    await s1.fill('#input-A1', '8');
    await s1.click('#submit-A1');
    await expect(s1.locator('#feedback-A1')).toContainText('答對了');

    await s1.fill('#input-A2', '4');
    await s1.click('#submit-A2');
    await expect(s1.locator('#feedback-A2')).toContainText('答錯了');
    await s1.fill('#input-A2', '5');
    await s1.click('#submit-A2');
    await expect(s1.locator('#feedback-A2')).toContainText('答對了');

    // s2 answers A1 wrong
    await s2.fill('#input-A1', '9');
    await s2.click('#submit-A1');
    await expect(s2.locator('#feedback-A1')).toContainText('答錯了');

    // s3 answers A1 right (with full-width digit)
    await s3.fill('#input-A1', '８');
    await s3.click('#submit-A1');
    await expect(s3.locator('#feedback-A1')).toContainText('答對了');

    // Wait for dashboard refresh & verify matrix
    await expect(teacher.locator('#matrix-body tr')).toHaveCount(3, { timeout: 10000 });
    await expect(teacher.locator('#matrix-body')).toContainText('2A01', { timeout: 10000 });
    await expect(teacher.locator('#matrix-body')).toContainText('重試✓', { timeout: 10000 });
    await expect(teacher.locator('#matrix-body')).toContainText('×', { timeout: 10000 });

    // Check DB has no duplicate event_ids
    const dump = await teacher.evaluate(() => window.CLTMockBackend.dump());
    const ids = dump.answers.map((a) => a.event_id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(dump.answers.length).toBe(5);

    await teacher.screenshot({ path: path.join(SCREENSHOT_DIR, 'teacher-matrix.png'), fullPage: true });
    await context.close();
  });

  test('2. Section lock, unlock, relock preserves history, and reload cannot bypass lock', async ({ browser }) => {
    const context = await browser.newContext();
    const teacher = await context.newPage();
    const code = await createSessionViaTeacher(teacher);
    const s1 = await joinStudentTab(context, code, '01');

    // Section B initially locked
    await s1.click('.sec-tab[data-section-id="B"]');
    await expect(s1.locator('#section-body-B .clt-locked-placeholder')).toBeVisible();
    await s1.screenshot({ path: path.join(SCREENSHOT_DIR, 'student-locked-placeholder.png'), fullPage: true });

    // Direct URL hash reload cannot bypass lock
    await s1.goto(`/activities/math-demo.html?pollMs=800#section-B`);
    await expect(s1.locator('#section-body-B .clt-locked-placeholder')).toBeVisible();

    // Teacher unlocks Section B
    await teacher.click('#toggle-sec-B');
    await expect(s1.locator('#input-B1')).toBeVisible({ timeout: 10000 });
    await expect(s1.locator('#input-B1')).toBeEnabled({ timeout: 10000 });

    await s1.fill('#input-B1', '4');
    await s1.click('#submit-B1');
    await expect(s1.locator('#feedback-B1')).toContainText('答對了');
    await expect(teacher.locator('#matrix-body')).toContainText('2A01', { timeout: 10000 });
    // Wait until B1 syncs to DB
    await expect.poll(async () => {
      const d = await teacher.evaluate(() => window.CLTMockBackend.dump());
      return d.answers.filter((a) => a.question_id === 'B1').length;
    }, { timeout: 10000 }).toBe(1);

    // Relock Section B -> student blocked again, history preserved in matrix!
    await teacher.click('#toggle-sec-B');
    await expect(s1.locator('#section-body-B .clt-locked-placeholder')).toBeVisible({ timeout: 10000 });
    await expect(teacher.locator('#matrix-body')).toContainText('✓ 🔒', { timeout: 10000 });

    await context.close();
  });

  test('3. Global pause overlay across tabs, draft preserved, ack 3/3, resume keeps C locked, announcement', async ({ browser }) => {
    const context = await browser.newContext();
    const teacher = await context.newPage();
    const code = await createSessionViaTeacher(teacher);

    const s1 = await joinStudentTab(context, code, '01');
    const s2 = await joinStudentTab(context, code, '02');
    const s3 = await joinStudentTab(context, code, '03');

    // s1 types an unsubmitted draft
    await s1.fill('#input-A1', '8');

    // Teacher sends announcement & pauses class
    await teacher.fill('#announcement-input', '請先完成第二題，第三題暫時不要作答。');
    await teacher.click('#send-announcement-btn');
    await teacher.click('#pause-all-btn');

    // All 3 students show pause overlay
    for (const st of [s1, s2, s3]) {
      await expect(st.locator('#clt-pause-overlay')).toBeVisible({ timeout: 10000 });
      await expect(st.locator('#clt-pause-overlay')).toContainText('請望向老師');
      await expect(st.locator('#announcement-box')).toContainText('請先完成第二題');
    }
    await s1.screenshot({ path: path.join(SCREENSHOT_DIR, 'student-pause-overlay.png'), fullPage: true });

    // Teacher sees 3/3 confirmed
    await expect(teacher.locator('#ack-summary')).toContainText('3/3 名學生已確認', { timeout: 10000 });

    // Resume and unlock Section B (C remains locked)
    await teacher.click('#resume-all-btn');
    await teacher.click('#toggle-sec-B');

    await expect(s1.locator('#clt-pause-overlay')).toBeHidden({ timeout: 10000 });
    await expect(s1.locator('#input-A1')).toHaveValue('8'); // draft preserved
    await expect(s1.locator('.sec-tab[data-section-id="B"] .badge')).toHaveText('開放', { timeout: 10000 });
    await expect(s1.locator('.sec-tab[data-section-id="C"] .badge')).toHaveText('鎖定', { timeout: 10000 });

    await context.close();
  });

  test('4. Rapid 10 toggles converge monotonically; duplicate student join rejected', async ({ browser }) => {
    const context = await browser.newContext();
    const teacher = await context.newPage();
    const code = await createSessionViaTeacher(teacher);
    const s1 = await joinStudentTab(context, code, '01');

    // 10 rapid toggles of Section B (even count -> back to LOCKED? 1:OPEN, 2:LOCKED ... 10:LOCKED)
    for (let i = 0; i < 9; i++) {
      await teacher.click('#toggle-sec-B');
    }
    // 9 toggles => OPEN!
    await expect(s1.locator('.sec-tab[data-section-id="B"] .badge')).toHaveText('開放', { timeout: 10000 });

    // Another device (no local token stored) tries joining as 2A01 -> rejected
    const dupPage = await context.newPage();
    await dupPage.goto('/activities/math-demo.html?pollMs=800');
    await dupPage.evaluate(() => {
      Object.keys(localStorage)
        .filter((k) => k.startsWith('clt:v1:'))
        .forEach((k) => localStorage.removeItem(k));
    });
    await dupPage.fill('#join-code', code);
    await dupPage.fill('#class-name', '2A');
    await dupPage.selectOption('#student-no', '01');
    await dupPage.click('#join-submit-btn');
    await expect(dupPage.locator('#join-error')).toBeVisible();
    await expect(dupPage.locator('#join-error')).toContainText('另一裝置');

    await context.close();
  });

  test('5. Offline stale overlay after 15s, pending kept, reconnect syncs without duplicate, server error toggle', async ({ browser }) => {
    const context = await browser.newContext();
    const teacher = await context.newPage();
    const code = await createSessionViaTeacher(teacher);
    const s1 = await joinStudentTab(context, code, '01', '/activities/math-demo.html?pollMs=1000&staleMs=15000');

    // Go offline, then submit an answer (saved locally as pending)
    await s1.check('#toggle-offline');
    await s1.fill('#input-A1', '8');
    await s1.click('#submit-A1');
    await expect(s1.locator('#feedback-A1')).toContainText('等待同步');

    // After >15s without fresh state, stale overlay appears and blocks interaction
    await expect(s1.locator('#clt-stale-overlay')).toBeVisible({ timeout: 22000 });

    // Reconnect -> stale overlay disappears and pending answer syncs
    await s1.uncheck('#toggle-offline');
    await expect(s1.locator('#clt-stale-overlay')).toBeHidden({ timeout: 10000 });
    await expect(s1.locator('#feedback-A1')).toContainText('答對了！', { timeout: 10000 });

    // Server error toggle -> shows error status badge
    await s1.check('#toggle-server-error');
    await expect(s1.locator('#sync-badge')).toContainText(/網絡異常|逾時|錯誤/, { timeout: 10000 });
    await s1.uncheck('#toggle-server-error');

    await context.close();
  });

  test('6. Security checks via mock student API & end session + CSV export + second demo', async ({ browser }) => {
    const context = await browser.newContext();
    const teacher = await context.newPage();
    const code1 = await createSessionViaTeacher(teacher, 'MATH-POC-001', '2A');
    const code2 = await createSessionViaTeacher(teacher, 'MATH-POC-002', '2B');

    const s1 = await joinStudentTab(context, code1, '01');
    await s1.fill('#input-A1', '8');
    await s1.click('#submit-A1');

    // Second demo activity works with same SDK & backend
    const s2 = await joinStudentTab(context, code2, '05', '/activities/second-demo.html?pollMs=800', '2B');
    await s2.fill('#input-A1', '42');
    await s2.click('#submit-A1');
    await expect(s2.locator('#feedback-A1')).toContainText('答對了');

    // Security checks directly against CLTMockBackend.student
    const secResults = await s1.evaluate(async () => {
      // Pause SDK polling on s1 so direct token calls don't collide with 1000ms rate limit
      window.Classroom.setSimulatedFault({ offline: true });
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      await sleep(1100);

      const db = await window.CLTMockBackend.dump();
      const s1Session = db.sessions.find((s) => s.class_name === '2A');
      const s2Session = db.sessions.find((s) => s.class_name === '2B');
      const id = window.Classroom.getIdentity();

      const teacherActionRes = await window.CLTMockBackend.student('setGlobalPause', { sessionId: s1Session.session_id, paused: true });
      const forgedRes = await window.CLTMockBackend.student('sync', { token: 'a'.repeat(64), sessionId: s1Session.session_id, ackStateVersion: 1, answers: [] });
      const crossRes = await window.CLTMockBackend.student('sync', { token: id.token, sessionId: s2Session.session_id, ackStateVersion: 1, answers: [] });
      await sleep(1100);
      const lockedRes = await window.CLTMockBackend.student('sync', {
        token: id.token, sessionId: s1Session.session_id, ackStateVersion: 1,
        answers: [{
          eventId: 'ev_sec_lock_01', sectionId: 'B', questionId: 'B1', answer: '4',
          correct: true, attempt: 1, durationMs: 500, clientTimestamp: '2026-12-06T14:00:00+08:00', observedStateVersion: 1
        }]
      });
      await window.CLTMockBackend.teacher('setGlobalPause', { sessionId: s1Session.session_id, paused: true });
      await sleep(1100);
      const pausedRes = await window.CLTMockBackend.student('sync', {
        token: id.token, sessionId: s1Session.session_id, ackStateVersion: 2,
        answers: [{
          eventId: 'ev_sec_pause_01', sectionId: 'A', questionId: 'A2', answer: '5',
          correct: true, attempt: 1, durationMs: 500, clientTimestamp: '2026-12-06T14:00:00+08:00', observedStateVersion: 2
        }]
      });
      await sleep(1100);
      const ownProg = await window.CLTMockBackend.student('getOwnProgress', { token: id.token, sessionId: s1Session.session_id });

      // Clear pause & restore SDK fault so session-end overlay test works cleanly
      await window.CLTMockBackend.teacher('setGlobalPause', { sessionId: s1Session.session_id, paused: false });
      window.Classroom.setSimulatedFault({ offline: false });

      return { teacherActionRes, forgedRes, crossRes, lockedRes, pausedRes, ownProg };
    });

    expect(secResults.teacherActionRes.error.code).toBe('UNKNOWN_ACTION');
    expect(secResults.forgedRes.error.code).toBe('INVALID_TOKEN');
    expect(secResults.crossRes.error.code).toBe('INVALID_TOKEN');
    expect(secResults.lockedRes.data.results[0].reason).toBe('SECTION_LOCKED');
    expect(secResults.pausedRes.data.results[0].reason).toBe('PAUSED');
    expect(secResults.ownProg.data.answers.every((a) => a.participant_id === secResults.ownProg.data.participantId)).toBe(true);

    // Switch teacher back to session 1 (by code1) -> end session -> verify student ended overlay & CSV export
    const s1OptValue = await teacher.evaluate((c1) => {
      const sel = document.getElementById('session-select');
      const opt = Array.from(sel.options).find((o) => o.textContent.includes(c1));
      return opt ? opt.value : '';
    }, code1);
    expect(s1OptValue).not.toBe('');
    await teacher.selectOption('#session-select', s1OptValue);
    await expect(teacher.locator('#info-join-code')).toHaveText(code1);
    await teacher.click('#end-session-btn');
    await teacher.click('#confirm-end-btn');

    await expect(s1.locator('#clt-ended-overlay')).toBeVisible({ timeout: 10000 });
    await expect(teacher.locator('#info-status')).toContainText('ENDED');
    await teacher.screenshot({ path: path.join(SCREENSHOT_DIR, 'teacher-report-ended.png'), fullPage: true });

    const [download] = await Promise.all([
      teacher.waitForEvent('download'),
      teacher.click('#export-csv-btn')
    ]);
    expect(download.suggestedFilename()).toMatch(/\.csv$/);

    await context.close();
  });

  test('7. Full §25 acceptance walkthrough end-to-end', async ({ browser }) => {
    const context = await browser.newContext();
    const teacher = await context.newPage();
    const code = await createSessionViaTeacher(teacher);

    const s1 = await joinStudentTab(context, code, '01');
    const s2 = await joinStudentTab(context, code, '02');

    // Only A open -> complete A1, A2, A3
    await s1.fill('#input-A1', '8'); await s1.click('#submit-A1');
    await s1.fill('#input-A2', '5'); await s1.click('#submit-A2');
    await s1.fill('#input-A3', '5'); await s1.click('#submit-A3');
    await s2.fill('#input-A1', '8'); await s2.click('#submit-A1');

    await expect(teacher.locator('#matrix-body')).toContainText('3 / 9', { timeout: 10000 });

    // Pause class -> "請望向老師"
    await teacher.click('#pause-all-btn');
    await expect(s1.locator('#clt-pause-overlay')).toBeVisible({ timeout: 10000 });
    await expect(s2.locator('#clt-pause-overlay')).toBeVisible({ timeout: 10000 });

    // Resume + unlock B (C stays locked)
    await teacher.click('#resume-all-btn');
    await teacher.click('#toggle-sec-B');
    await expect(s1.locator('#clt-pause-overlay')).toBeHidden({ timeout: 10000 });
    await s1.click('.sec-tab[data-section-id="B"]');
    await expect(s1.locator('#input-B1')).toBeEnabled({ timeout: 10000 });
    await expect(s1.locator('.sec-tab[data-section-id="C"] .badge')).toHaveText('鎖定');

    await s1.fill('#input-B1', '4'); await s1.click('#submit-B1');
    await s1.fill('#input-B2', '5'); await s1.click('#submit-B2');
    await s1.fill('#input-B3', '3'); await s1.click('#submit-B3');

    // Finally unlock C
    await teacher.click('#toggle-sec-C');
    await s1.click('.sec-tab[data-section-id="C"]');
    await expect(s1.locator('#input-C1')).toBeEnabled({ timeout: 10000 });
    await s1.fill('#input-C1', '15'); await s1.click('#submit-C1');
    await s1.fill('#input-C2', '16'); await s1.click('#submit-C2');
    await s1.fill('#input-C3', '12'); await s1.click('#submit-C3');

    await expect(teacher.locator('#matrix-body')).toContainText('9 / 9', { timeout: 10000 });
    await context.close();
  });

  test('8. Self-release, two-step online takeover with progress restore, and teacher policy + clean reset', async ({ browser }) => {
    const context = await browser.newContext();
    const teacher = await context.newPage();
    const code = await createSessionViaTeacher(teacher);

    // 1. Student joins, answers A1, clicks leave -> frees slot immediately for another tab
    const s1 = await joinStudentTab(context, code, '01');
    await s1.fill('#input-A1', '8');
    await s1.click('#submit-A1');
    await expect(s1.locator('#feedback-A1')).toContainText('答對了');
    // Wait until A1 syncs to DB
    await expect.poll(async () => {
      const d = await teacher.evaluate(() => window.CLTMockBackend.dump());
      return d.answers.filter((a) => a.question_id === 'A1').length;
    }, { timeout: 10000 }).toBe(1);

    await s1.click('#leave-btn');
    await expect(s1.locator('#join-card')).toBeVisible();

    // New tab without local token joins 2A01 immediately and recovers A1 progress
    const s2 = await context.newPage();
    await s2.goto('/activities/math-demo.html?pollMs=800');
    await s2.evaluate(() => {
      Object.keys(localStorage)
        .filter((k) => k.startsWith('clt:v1:'))
        .forEach((k) => localStorage.removeItem(k));
    });
    await s2.fill('#join-code', code);
    await s2.fill('#class-name', '2A');
    await s2.selectOption('#student-no', '01');
    await s2.click('#join-submit-btn');
    await expect(s2.locator('#work-area')).toBeVisible();
    await expect(s2.locator('#feedback-A1')).toContainText('答對了', { timeout: 10000 });

    // 2. While s2 is online, s3 tries 2A01 -> sees conflict + takeover button, teacher sees alert -> s3 confirms takeover
    const s3 = await context.newPage();
    await s3.goto('/activities/math-demo.html?pollMs=800');
    await s3.fill('#join-code', code);
    await s3.fill('#class-name', '2A');
    await s3.selectOption('#student-no', '01');
    await s3.evaluate(() => {
      Object.keys(localStorage)
        .filter((k) => k.startsWith('clt:v1:'))
        .forEach((k) => localStorage.removeItem(k));
    });
    await s3.click('#join-submit-btn');
    await expect(s3.locator('#join-error')).toBeVisible();
    await expect(s3.locator('#takeover-box')).toBeVisible();
    await expect(teacher.locator('#conflict-alert-box')).toBeVisible({ timeout: 10000 });
    await expect(teacher.locator('#conflict-alert-list')).toContainText('2A01');

    await s3.click('#confirm-takeover-btn');
    await expect(s3.locator('#work-area')).toBeVisible({ timeout: 10000 });
    await expect(s3.locator('#feedback-A1')).toContainText('答對了', { timeout: 10000 });
    await expect(s2.locator('#auth-error-box')).toBeVisible({ timeout: 10000 });

    // 3. Teacher turns off online takeover policy -> s4 gets blocked without takeover button -> teacher clicks clean reset
    await teacher.uncheck('#toggle-online-takeover');
    await expect.poll(async () => {
      const d = await teacher.evaluate(() => window.CLTMockBackend.dump());
      const st = JSON.parse(d.classroomStates[0].section_states_json);
      return st.allowOnlineTakeover;
    }, { timeout: 10000 }).toBe(false);

    const s4 = await context.newPage();
    await s4.goto('/activities/math-demo.html?pollMs=800');
    await s4.fill('#join-code', code);
    await s4.fill('#class-name', '2A');
    await s4.selectOption('#student-no', '01');
    await s4.evaluate(() => {
      Object.keys(localStorage)
        .filter((k) => k.startsWith('clt:v1:'))
        .forEach((k) => localStorage.removeItem(k));
    });
    await s4.click('#join-submit-btn');
    await expect(s4.locator('#join-error')).toBeVisible();
    await expect(s4.locator('#takeover-box')).toBeHidden();
    await expect(teacher.locator('#conflict-alert-list')).toContainText('僅限老師放行', { timeout: 10000 });

    // Teacher clicks "清空並放行"
    await teacher.locator('#conflict-alert-list button[data-reset-pid]').first().click();
    await expect(teacher.locator('#conflict-alert-box')).toBeHidden({ timeout: 10000 });
    await expect(teacher.locator('#matrix-body tr')).toHaveCount(0, { timeout: 10000 });

    // Real student joins with clean slate (A1 unanswered)
    await s4.click('#join-submit-btn');
    await expect(s4.locator('#work-area')).toBeVisible({ timeout: 10000 });
    await expect(s4.locator('#feedback-A1')).toBeEmpty();

    await context.close();
  });
});
