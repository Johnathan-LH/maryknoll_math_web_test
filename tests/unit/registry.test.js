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
      }
    }
  }

  const jsList = require('../../activities/registry.js');
  assert.deepEqual(jsList, list);
});
