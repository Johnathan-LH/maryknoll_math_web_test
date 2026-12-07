'use strict';

const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const assert = require('node:assert/strict');

const ROOT = path.resolve(__dirname, '../..');

test('activities/registry.json matches schema, disk files exist, and registry.js stays in sync', () => {
  const jsonRaw = fs.readFileSync(path.join(ROOT, 'activities/registry.json'), 'utf8');
  const list = JSON.parse(jsonRaw);
  assert.ok(Array.isArray(list) && list.length >= 2);

  const seenIds = new Set();
  for (const act of list) {
    assert.equal(typeof act.id, 'string');
    assert.ok(act.id.length > 0 && !seenIds.has(act.id), `Duplicate or empty activity id: ${act.id}`);
    seenIds.add(act.id);

    assert.equal(typeof act.title, 'string');
    assert.ok(act.title.length > 0);
    assert.equal(typeof act.version, 'string');
    assert.equal(typeof act.url, 'string');
    assert.ok(fs.existsSync(path.join(ROOT, act.url)), `Missing activity HTML file: ${act.url}`);

    assert.ok(Array.isArray(act.sections) && act.sections.length > 0);
    for (const sec of act.sections) {
      assert.match(sec.id, /^[A-Z]$/);
      assert.ok(Array.isArray(sec.questions) && sec.questions.length > 0);
      for (const q of sec.questions) {
        assert.match(q.id, /^[A-Z][0-9]{1,2}$/);
        assert.ok(q.id.startsWith(sec.id), `Question ${q.id} must start with section ${sec.id}`);
        assert.equal(typeof q.text, 'string');
        const ansType = typeof q.answer;
        assert.ok(ansType === 'number' || (ansType === 'string' && q.answer.length > 0 && q.answer.length <= 40),
          `Question ${q.id} answer must be a number or 1..40 char string`);
        if (q.answerLabel !== undefined) {
          assert.equal(typeof q.answerLabel, 'string');
          assert.ok(q.answerLabel.length > 0, `Question ${q.id} answerLabel must be non-empty`);
        }
        if (q.options !== undefined) {
          assert.ok(q.options && typeof q.options === 'object' && !Array.isArray(q.options),
            `Question ${q.id} options must be an object`);
          for (const [optKey, optVal] of Object.entries(q.options)) {
            assert.ok(optKey.length > 0);
            assert.equal(typeof optVal, 'string');
            assert.ok(optVal.length > 0);
          }
        }
      }
    }
  }

  const circle = list.find((a) => a.id === 'MATH-CIRCLE-001');
  assert.ok(circle);
  const secA = circle.sections.find((s) => s.id === 'A');
  const qA3 = secA.questions.find((q) => q.id === 'A3');
  assert.equal(qA3.options.yk, 'y − k');
  assert.equal(qA3.options.sum, 'y + k');

  const jsList = require('../../activities/registry.js');
  assert.deepEqual(jsList, list);
});
