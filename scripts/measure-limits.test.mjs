import assert from 'node:assert/strict';
import { test } from 'node:test';

import { answers, form, percentile } from './measure-limits.mjs';

test('a generated form has its questions, ten to a page, all required', () => {
  const generated = form(25);
  assert.equal(Object.keys(generated.properties).length, 25);
  assert.deepEqual(generated.required.slice(0, 2), ['q0', 'q1']);
  assert.deepEqual(
    generated['x-donka'].form.steps.map((step) => step.fields.length),
    [10, 10, 5],
  );
  assert.equal(Object.keys(answers(25)).length, 25);
});

test('percentiles come from the sorted values', () => {
  assert.equal(percentile([5, 1, 3, 2, 4], 0.5), 3);
  assert.equal(percentile([5, 1, 3, 2, 4], 0.95), 5);
  assert.equal(percentile([], 0.95), 0);
});
