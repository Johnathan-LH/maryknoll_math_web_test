import { test, expect } from '@playwright/test';

async function createCircleSession(teacherPage, className = '2A') {
  await teacherPage.goto('/teacher/index.html?pollMs=800');
  const prevCode = ((await teacherPage.locator('#info-join-code').textContent()) || '').trim();
  await teacherPage.fill('#new-class-name', className);
  await teacherPage.selectOption('#new-activity-id', 'MATH-CIRCLE-001');
  await teacherPage.click('#create-session-btn');
  await expect(teacherPage.locator('#info-join-code')).toHaveText(/^\d{6}$/);
  if (/^\d{6}$/.test(prevCode)) {
    await expect(teacherPage.locator('#info-join-code')).not.toHaveText(prevCode);
  }
  await expect(teacherPage.locator('#info-class')).toHaveText(className.toUpperCase());
  return (await teacherPage.locator('#info-join-code').textContent()).trim();
}

async function joinCircleStudent(context, joinCode, studentNo = '01', className = '2A') {
  const page = await context.newPage();
  const pageErrors = [];
  const local404s = [];
  page.on('pageerror', (err) => pageErrors.push(err.message));
  page.on('response', (res) => {
    if (res.url().startsWith('http://127.0.0.1:8787') && res.status() >= 400) {
      local404s.push(`${res.status()} ${res.url()}`);
    }
  });

  await page.goto('/activities/circle-eq.html?pollMs=800');
  await page.fill('#join-code', joinCode);
  await page.fill('#class-name', className);
  await page.selectOption('#student-no', studentNo);
  await page.click('#join-submit-btn');
  await expect(page.locator('#work-area')).toBeVisible();
  return { page, pageErrors, local404s };
}

test.describe('Circle Equations Activity E2E', () => {
  test('Full lifecycle: stations, 19-checkpoint sync, reload restore, lock/unlock, pause, and dual solution unlock', async ({ browser }) => {
    const context = await browser.newContext();
    const teacher = await context.newPage();
    const code = await createCircleSession(teacher, '2A');

    const { page: s1, pageErrors, local404s } = await joinCircleStudent(context, code, '01');

    // 1. Station 1 (free) & Station 7 (free) are accessible without unlocking extra sections
    await expect(s1.locator('#lines')).toBeVisible();
    await s1.click('button.sec-tab:has-text("7. 參考資料")');
    await expect(s1.locator('#refs')).toBeVisible();
    const refImg = s1.locator('#refs img[src="./refs/ailf-math-circle.jpeg"]');
    await expect(refImg).toBeVisible();
    await expect.poll(async () => refImg.evaluate((el) => el.complete && el.naturalWidth > 0)).toBe(true);

    // 2. Section A (Station 2) is OPEN by default: complete 4 proof MCQs + s2a (5 checkpoints)
    await s1.click('button.sec-tab[data-section-id="A"]');
    await expect(s1.locator('#standard')).toBeVisible();

    const q1 = s1.locator('.rounded-xl', { hasText: '1. 虛線 GP 是？' });
    await q1.getByRole('radio', { name: /半徑/ }).click();
    await q1.getByRole('button', { name: '檢查' }).click();
    await expect(q1).toContainText('正確。');

    const q2 = s1.locator('.rounded-xl', { hasText: '2. 水平邊 GQ 的長是？' });
    await q2.getByRole('radio', { name: 'x − h' }).click();
    await q2.getByRole('button', { name: '檢查' }).click();
    await expect(q2).toContainText('正確。');

    const q3 = s1.locator('.rounded-xl', { hasText: '3. 鉛垂邊 QP 的長是？' });
    await q3.getByRole('radio', { name: 'y − k' }).click();
    await q3.getByRole('button', { name: '檢查' }).click();
    await expect(q3).toContainText('正確。');

    const q4 = s1.locator('.rounded-xl', { hasText: '4. 畢氏定理' });
    await q4.getByRole('radio').first().click();
    await q4.getByRole('button', { name: '檢查' }).click();
    await expect(q4).toContainText('正確。');

    // Practice section unlocked; answer (a)
    const s2a = s1.locator('#standard .rounded-2xl', { hasText: '(a) 圓心 = (0, 0)，半徑 = 3。' });
    await expect(s2a).toBeVisible();
    await s2a.getByLabel('x 減去的數').fill('0');
    await s2a.getByLabel('y 減去的數').fill('0');
    await s2a.getByLabel('半徑').fill('3');
    await s2a.getByRole('button', { name: '核對答案' }).click();
    await expect(s2a).toContainText('正確。');
    await expect(s1.locator('header')).toContainText('檢查點 5 / 19');

    // Verify Teacher Dashboard matrix reflects A1..A5
    await expect(teacher.locator('#matrix-body tr')).toHaveCount(1, { timeout: 10000 });
    await expect(teacher.locator('#matrix-body')).toContainText('2A01', { timeout: 10000 });
    await expect(teacher.locator('#matrix-body')).toContainText('5 / 19', { timeout: 10000 });

    // Reload student page -> progress restored from SDK
    await s1.reload();
    await expect(s1.locator('#work-area')).toBeVisible();
    await expect(s1.locator('header')).toContainText('檢查點 5 / 19', { timeout: 10000 });

    // 3. Section B (Station 3) initially locked -> unlock from Teacher -> answer s3a (B1)
    await s1.click('button.sec-tab[data-section-id="B"]');
    await expect(s1.locator('#section-body-B .clt-locked-placeholder')).toBeVisible();

    await teacher.click('#toggle-sec-B');
    await expect(s1.locator('#tangent')).toBeVisible({ timeout: 10000 });
    const s3a = s1.locator('#tangent .rounded-2xl', { hasText: '把直線調到剛好相切' });
    await s3a.getByRole('radio', { name: '距離等於半徑' }).click();
    await s3a.getByRole('button', { name: '檢查' }).click();
    await expect(s3a).toContainText('正確。');
    await expect(s1.locator('header')).toContainText('檢查點 6 / 19');
    await expect(teacher.locator('#matrix-body')).toContainText('6 / 19', { timeout: 10000 });

    // 4. Global pause & resume
    await teacher.click('#pause-all-btn');
    await expect(s1.locator('#clt-pause-overlay')).toBeVisible({ timeout: 10000 });
    await teacher.click('#resume-all-btn');
    await expect(s1.locator('#clt-pause-overlay')).toBeHidden({ timeout: 10000 });

    // 5. Section E (Station 6) dual solution unlock: teacher announcement + password 1966
    await teacher.click('#toggle-sec-E');
    await s1.click('button.sec-tab[data-section-id="E"]');
    await expect(s1.locator('#dse')).toBeVisible({ timeout: 10000 });
    await expect(s1.locator('#solutions')).toHaveCount(0);

    // Teacher unlocks via announcement
    await teacher.fill('#announcement-input', '請同學核對，現開放解答');
    await teacher.click('#send-announcement-btn');
    await expect(s1.locator('#solutions')).toBeVisible({ timeout: 10000 });
    await expect(s1.locator('#solutions')).toContainText('老師已透過課堂公告開放完整解答');

    // Clearing announcement re-locks solutions (allow up to 15s for 3s state cache + 5s poll + jitter)
    await teacher.click('#clear-announcement-btn');
    await expect(s1.locator('#solutions')).toHaveCount(0, { timeout: 15000 });

    // Student unlocks via confirm + password 1966
    await s1.getByRole('button', { name: '顯示完整解答' }).click();
    await s1.getByRole('button', { name: '確定' }).click();
    await s1.fill('#pw', '1966');
    await s1.getByRole('button', { name: '確認' }).click();
    await expect(s1.locator('#solutions')).toBeVisible();

    expect(pageErrors).toEqual([]);
    expect(local404s).toEqual([]);

    await context.close();
  });

  test('Dashboard UX & Archiving: readable answer translation, question distribution, filters, anonymous mode, QR modal, and archive flow', async ({ browser }) => {
    const context = await browser.newContext();
    const teacher = await context.newPage();
    const code = await createCircleSession(teacher, '2A');

    const { page: s1, pageErrors, local404s } = await joinCircleStudent(context, code, '01');

    // Navigate to Station 2 (Section A) and answer A3 wrong (y + k) then right (y − k)
    await s1.click('button.sec-tab[data-section-id="A"]');
    await expect(s1.locator('#standard')).toBeVisible();

    const q3 = s1.locator('.rounded-xl', { hasText: '3. 鉛垂邊 QP 的長是？' });
    await q3.getByRole('radio', { name: 'y + k' }).click();
    await q3.getByRole('button', { name: '檢查' }).click();
    await expect(q3).toContainText('還不是');

    await q3.getByRole('radio', { name: 'y − k' }).click();
    await q3.getByRole('button', { name: '檢查' }).click();
    await expect(q3).toContainText('正確。');

    // Wait for matrix to show 2A01 & RETRY_CORRECT on A3 (col 3 of questions, td index 3 after col-student)
    await expect(teacher.locator('#matrix-body tr')).toHaveCount(1, { timeout: 10000 });
    const a3Cell = teacher.locator('#matrix-body tr').first().locator('td').nth(3);
    await expect(a3Cell).toHaveText('重試✓', { timeout: 10000 });

    // Click A3 cell -> verify question text, standard answer, and translated answers (no raw yk/sum)
    await a3Cell.click();
    const panel = teacher.locator('#cell-detail-panel');
    await expect(panel).toBeVisible();
    await expect(panel).toContainText('鉛垂邊 QP');
    await expect(panel).toContainText('標準答案：y − k');
    await expect(panel).toContainText('答案「y + k」— 錯誤');
    await expect(panel).toContainText('答案「y − k」— 正確');
    await expect(panel).not.toContainText('「yk」');
    await expect(panel).not.toContainText('「sum」');

    // Click A3 header button -> verify option distribution
    await teacher.locator('#matrix-head .q-head-btn[data-qid="A3"]').click();
    await expect(panel).toContainText('全班答案／選項分布');
    await expect(panel).toContainText('y + k');
    await expect(panel).toContainText('y − k');

    // Area D shows question text and top wrong answer translated
    await expect(teacher.locator('#question-stats-body')).toContainText('證明 3. 鉛垂邊 QP 的長是？');
    await expect(teacher.locator('#question-stats-body')).toContainText('y + k（1 人）');

    // Section filter: "只看開放中" hides locked B1; "全部" restores it
    await teacher.click('#section-filter-bar button[data-sec-filter="OPEN"]');
    await expect(teacher.locator('#matrix-head .q-head-btn[data-qid="B1"]')).toHaveCount(0);
    await teacher.click('#section-filter-bar button[data-sec-filter="ALL"]');
    await expect(teacher.locator('#matrix-head .q-head-btn[data-qid="B1"]')).toHaveCount(1);

    // Anonymous mode masks 2A01 behind 學生 #01
    await teacher.click('#toggle-anon-btn');
    await expect(teacher.locator('#matrix-body')).toContainText('學生 #01');
    await expect(teacher.locator('#matrix-body')).not.toContainText('2A01');
    await teacher.click('#toggle-anon-btn');
    await expect(teacher.locator('#matrix-body')).toContainText('2A01');

    // QR Projection modal opens with SVG and closes cleanly
    await teacher.click('#project-join-btn');
    await expect(teacher.locator('#qr-modal')).toBeVisible();
    await expect(teacher.locator('#qr-modal-code')).toHaveText(code);
    await expect(teacher.locator('#qr-modal-svg svg')).toHaveCount(1);
    await teacher.click('#qr-modal-close');
    await expect(teacher.locator('#qr-modal')).toBeHidden();

    // End session and archive ended session
    await teacher.click('#end-session-btn');
    await teacher.click('#confirm-end-btn');
    await expect(teacher.locator('#info-status')).toContainText('ENDED', { timeout: 10000 });
    await expect(teacher.locator('#archive-sessions-btn')).toBeEnabled({ timeout: 10000 });
    await teacher.click('#archive-sessions-btn');
    await teacher.click('#confirm-archive-btn');
    await expect(teacher.locator('#archive-result')).toContainText('已封存 1 堂課', { timeout: 10000 });
    await expect(teacher.locator('#storage-summary')).toContainText('課堂 0 堂', { timeout: 10000 });

    expect(pageErrors).toEqual([]);
    expect(local404s).toEqual([]);
    await context.close();
  });

  test('Per-question wrong-answer summary: live top-wrong cards, mode switch, hide standard answer, matrix header cue, and anonymous safety', async ({ browser }) => {
    const context = await browser.newContext();
    const teacher = await context.newPage();
    const code = await createCircleSession(teacher, '2A');

    const { page: s1, pageErrors: err1, local404s: r404_1 } = await joinCircleStudent(context, code, '01');
    const { page: s2, pageErrors: err2, local404s: r404_2 } = await joinCircleStudent(context, code, '02');
    const { page: s3, pageErrors: err3, local404s: r404_3 } = await joinCircleStudent(context, code, '03');

    for (const sp of [s1, s2, s3]) {
      await sp.click('button.sec-tab[data-section-id="A"]');
      await expect(sp.locator('#standard')).toBeVisible();
    }

    // s1: A3 wrong (y + k) then fixed (y − k)
    const s1q3 = s1.locator('.rounded-xl', { hasText: '3. 鉛垂邊 QP 的長是？' });
    await s1q3.getByRole('radio', { name: 'y + k' }).click();
    await s1q3.getByRole('button', { name: '檢查' }).click();
    await expect(s1q3).toContainText('還不是');
    await s1q3.getByRole('radio', { name: 'y − k' }).click();
    await s1q3.getByRole('button', { name: '檢查' }).click();
    await expect(s1q3).toContainText('正確。');

    // s2: A3 wrong (y + k) and stays wrong
    const s2q3 = s2.locator('.rounded-xl', { hasText: '3. 鉛垂邊 QP 的長是？' });
    await s2q3.getByRole('radio', { name: 'y + k' }).click();
    await s2q3.getByRole('button', { name: '檢查' }).click();
    await expect(s2q3).toContainText('還不是');

    // s3: A3 wrong (x − h) and stays wrong; A1 wrong (直徑) and stays wrong
    const s3q3 = s3.locator('.rounded-xl', { hasText: '3. 鉛垂邊 QP 的長是？' });
    await s3q3.getByRole('radio', { name: 'x − h' }).click();
    await s3q3.getByRole('button', { name: '檢查' }).click();
    await expect(s3q3).toContainText('還不是');

    const s3q1 = s3.locator('.rounded-xl', { hasText: '1. 虛線 GP 是？' });
    await s3q1.getByRole('radio', { name: '直徑' }).click();
    await s3q1.getByRole('button', { name: '檢查' }).click();
    await expect(s3q1).toContainText('還不是');

    // Wait for matrix & live wrong summary without clicking any cell or question header
    await expect(teacher.locator('#matrix-body tr')).toHaveCount(3, { timeout: 10000 });
    await expect(teacher.locator('#matrix-head .q-wrong-btn[data-qid="A3"]')).toHaveText('y + k (2)', { timeout: 10000 });

    const summarySection = teacher.locator('#area-wrong-summary');
    const a3Card = summarySection.locator('.wrong-card[data-wrong-qid="A3"]');
    const a1Card = summarySection.locator('.wrong-card[data-wrong-qid="A1"]');
    await expect(a3Card).toBeVisible({ timeout: 10000 });
    await expect(a1Card).toBeVisible({ timeout: 10000 });

    // Default MOST_WRONG sort puts A3 (3 wrong) before A1 (1 wrong)
    const firstCardQid = await summarySection.locator('.wrong-card').first().getAttribute('data-wrong-qid');
    expect(firstCardQid).toBe('A3');

    await expect(a3Card).toContainText('#1y + k');
    await expect(a3Card).toContainText('2 人');
    await expect(a3Card).toContainText('#2x − h');
    await expect(a3Card).toContainText('1 人');
    await expect(a3Card).toContainText('標準答案：y − k');

    // Switch to CURRENT_WRONG mode: s1 already fixed A3, so y + k drops from 2 人 to 1 人
    await teacher.click('#wrong-mode-bar button[data-wrong-mode="CURRENT_WRONG"]');
    await expect(a3Card).toContainText('2/3 人仍錯');
    await expect(a3Card.locator('.wrong-rank-item').first()).toContainText('1 人');

    // Toggle hide standard answer
    await teacher.click('#toggle-hide-ans-btn');
    await expect(a3Card).not.toContainText('標準答案：');
    await teacher.click('#toggle-hide-ans-btn');
    await expect(a3Card).toContainText('標準答案：y − k');

    // Anonymous mode masks student identifiers in both text and tooltips inside wrong summary
    await teacher.click('#toggle-anon-btn');
    const summaryCheck = await summarySection.evaluate((el) => {
      const titles = Array.from(el.querySelectorAll('[title]')).map((n) => n.getAttribute('title') || '');
      return { text: el.textContent || '', titles: titles.join('\n') };
    });
    expect(summaryCheck.text).not.toMatch(/2A0[123]/);
    expect(summaryCheck.titles).not.toMatch(/2A0[123]/);
    expect(summaryCheck.titles).toContain('學生 #');

    // Area D lists top wrong answers for A3
    await expect(teacher.locator('#question-stats-body')).toContainText('y + k（2 人）');
    await expect(teacher.locator('#question-stats-body')).toContainText('x − h（1 人）');

    expect([...err1, ...err2, ...err3]).toEqual([]);
    expect([...r404_1, ...r404_2, ...r404_3]).toEqual([]);
    await context.close();
  });
});
