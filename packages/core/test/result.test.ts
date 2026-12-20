import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { NEUTRAL, NON_BINDING, ContractError, present, presentation } from '../src/index.ts';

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
      cost: null,
    });
  });

  it('never carries anything else the decision returned, such as a confidential reason', () => {
    const shown = present(wording, { decision: { outcome: 'decline', reason: 'AML list match' } });
    assert.deepEqual(shown, { outcome: 'unfavourable', text: NEUTRAL.unfavourable, documents: [], cost: null });
    assert.equal(JSON.stringify(shown).includes('AML'), false);
  });

  it('shows an unknown or missing value as to review, with neutral wording', () => {
    assert.equal(present(wording, { decision: { outcome: 'other' } }).outcome, 'review');
    assert.equal(present(wording, {}).text, NEUTRAL.review);
  });
});

describe('indicative cost', () => {
  const priced = structuredClone(contract) as typeof contract & Record<string, unknown>;
  (priced['x-donka'].form.result as Record<string, unknown>).cost = {
    field: 'loan.monthlyPayment',
    label: { en: 'Indicative monthly payment', fr: 'Mensualité indicative' },
    unit: { en: 'GNF', fr: 'GNF' },
  };
  const wording = presentation(priced);

  it('shows the cost the decision computed, with its label and unit', () => {
    const shown = present(wording, { decision: { outcome: 'approve' }, loan: { monthlyPayment: 412500 } });
    assert.deepEqual(shown.cost, {
      label: { en: 'Indicative monthly payment', fr: 'Mensualité indicative' },
      value: 412500,
      unit: { en: 'GNF', fr: 'GNF' },
    });
    assert.equal(present(wording, { decision: { outcome: 'refer' }, loan: { monthlyPayment: 1 } }).cost?.value, 1);
  });

  it('shows no cost with an unfavourable result, nor when the decision gave no number', () => {
    assert.equal(present(wording, { decision: { outcome: 'decline' }, loan: { monthlyPayment: 412500 } }).cost, null);
    assert.equal(present(wording, { decision: { outcome: 'approve' }, loan: { monthlyPayment: 'n/a' } }).cost, null);
    assert.equal(present(wording, { decision: { outcome: 'approve' } }).cost, null);
  });

  it('refuses a cost without a field or a label', () => {
    const broken = structuredClone(priced);
    (broken['x-donka'].form.result as Record<string, unknown>).cost = { field: 'loan.monthlyPayment' };
    assert.throws(() => presentation(broken), /needs a field and a label/);
  });
});

describe('the non-binding label', () => {
  it('says the result does not commit the bank, in both languages', () => {
    assert.match(NON_BINDING.en, /not binding/);
    assert.match(NON_BINDING.fr, /sans engagement/);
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
