import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test, expect } from '@playwright/test';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const RESULTS_DIR = path.resolve(__dirname, '../results');

test.describe('Simulator Load Benchmarks (1, 10, 30, 40 students)', () => {
  test.setTimeout(120000);

  for (const count of [1, 10, 30, 40]) {
    test(`benchmark ${count} simulated students`, async ({ browser }) => {
      fs.mkdirSync(RESULTS_DIR, { recursive: true });
      const context = await browser.newContext();
      const page = await context.newPage();
      await page.goto('/demo/simulator.html');

      await page.selectOption('#sim-count', String(count));
      await page.fill('#sim-poll-ms', '1000');
      const report = await page.evaluate(() => window.__CLT_RUN_BENCHMARK__());

      expect(report.studentCount).toBe(count);
      expect(report.lostAnswers).toBe(0);
      expect(report.duplicateEventIds).toBe(0);
      expect(report.acceptedAnswersInDb).toBe(count * 4);

      fs.writeFileSync(
        path.join(RESULTS_DIR, `perf-${count}.json`),
        JSON.stringify(report, null, 2),
        'utf8'
      );
      await context.close();
    });
  }

  test('benchmark 40 simulated students at default 5000ms poll interval', async ({ browser }) => {
    test.setTimeout(180000);
    fs.mkdirSync(RESULTS_DIR, { recursive: true });
    const context = await browser.newContext();
    const page = await context.newPage();
    await page.goto('/demo/simulator.html');

    await page.selectOption('#sim-count', '40');
    await page.fill('#sim-poll-ms', '5000');
    const report = await page.evaluate(() => window.__CLT_RUN_BENCHMARK__());

    expect(report.studentCount).toBe(40);
    expect(report.pollIntervalMs).toBe(5000);
    expect(report.lostAnswers).toBe(0);
    expect(report.duplicateEventIds).toBe(0);
    expect(report.acceptedAnswersInDb).toBe(160);

    fs.writeFileSync(
      path.join(RESULTS_DIR, 'perf-40-poll5000.json'),
      JSON.stringify(report, null, 2),
      'utf8'
    );
    await context.close();
  });
});
