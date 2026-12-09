import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { NEUTRAL, ContractError, present, presentation } from '../src/index.ts';

const contract = {
  type: 'object',
  'x-donka': {
    form: {
      result: {
        field: 'decision.outcome',
        values: {
          approve: {
            outcome: 'favourable',
            text: { en: 'You look eligible.', fr: 'Vous semblez éligible.' },
            documents: [{ en: 'Last three payslips', fr: 'Trois derniers bulletins de paie' }],
          },
          refer: { outcome: 'review' },
          decline: { outcome: 'unfavourable' },
        },
      },
    },
  },
  properties: {},
};

describe('present', () => {
  const wording = presentation(contract);

  it('shows the wording and documents Studio published for the decided value', () => {
    assert.deepEqual(present(wording, { decision: { outcome: 'approve', score: 712 } }), {
      outcome: 'favourable',
      text: { en: 'You look eligible.', fr: 'Vous semblez éligible.' },
      documents: [{ en: 'Last three payslips', fr: 'Trois derniers bulletins de paie' }],
    });
  });

  it('never carries anything else the decision returned, such as a confidential reason', () => {
    const shown = present(wording, { decision: { outcome: 'decline', reason: 'AML list match' } });
    assert.deepEqual(shown, { outcome: 'unfavourable', text: NEUTRAL.unfavourable, documents: [] });
    assert.equal(JSON.stringify(shown).includes('AML'), false);
  });

  it('shows an unknown or missing value as to review, with neutral wording', () => {
    assert.equal(present(wording, { decision: { outcome: 'other' } }).outcome, 'review');
    assert.equal(present(wording, {}).text, NEUTRAL.review);
  });
});

describe('presentation', () => {
  it('refuses a contract that publishes no usable result wording', () => {
    assert.throws(() => presentation({ type: 'object' }), ContractError);
    assert.throws(
      () => presentation({ 'x-donka': { form: { result: { field: 'x', values: { a: { outcome: 'maybe' } } } } } }),
      /needs an outcome/,
    );
    assert.throws(
      () => presentation({ 'x-donka': { form: { result: { field: 'x', values: {} } } } }),
      /lists no value/,
    );
  });
});
