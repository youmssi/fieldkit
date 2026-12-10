import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

import { check, checkField, checkStep, readContract, toRequest } from '../src/index.ts';

const form = readContract(readFileSync(new URL('fixtures/retail-credit.schema.json', import.meta.url), 'utf8'));

const complete = {
  'applicant.age': 34,
  'applicant.employment': 'public',
  'applicant.monthsInJob': 18,
  'applicant.monthlyIncome': 450000,
  'applicant.monthlyDebtPayments': 50000,
  'applicant.salaryDomiciled': true,
  'loan.amount': 2000000,
  'loan.termMonths': 24,
  'bureau.checked': true,
  'bureau.activeLoans': 0,
  'bureau.worstDaysPastDue': 0,
};

describe('toRequest', () => {
  it('nests flat answers into the request and leaves unanswered fields out', () => {
    assert.deepEqual(toRequest({ 'loan.amount': 10, 'loan.termMonths': undefined, 'applicant.employment': '' }), {
      loan: { amount: 10 },
    });
  });
});

describe('check', () => {
  it('accepts answers the Runtime would accept', () => {
    assert.deepEqual(check(form, complete), []);
  });

  it('names each field the Runtime would refuse, with the rule it breaks', () => {
    const problems = check(form, {
      ...complete,
      'applicant.age': 17,
      'applicant.employment': 'retired',
      'loan.termMonths': 2.5,
      'bureau.activeLoans': undefined,
    });
    assert.deepEqual(problems.map((problem) => `${problem.path}:${problem.keyword}`).sort(), [
      'applicant.age:minimum',
      'applicant.employment:enum',
      'bureau.activeLoans:required',
      'loan.termMonths:type',
    ]);
  });

  it('checks one step at a time, ignoring fields of later steps', () => {
    const loanStep = form.steps.findIndex((step) => step.fields.includes('loan.amount'));
    assert.deepEqual(checkStep(form, { 'loan.amount': 0, 'loan.termMonths': 12 }, loanStep), [
      { path: 'loan.amount', keyword: 'minimum' },
    ]);
  });

  it('checks dates, emails and lengths without generating code', () => {
    const dated = readContract({
      type: 'object',
      properties: {
        born: { type: 'string', format: 'date' },
        mail: { type: 'string', format: 'email' },
        name: { type: 'string', minLength: 2, maxLength: 4 },
      },
    });
    assert.deepEqual(check(dated, { born: '2026-02-30', mail: 'nobody', name: 'a' }), [
      { path: 'born', keyword: 'format' },
      { path: 'mail', keyword: 'format' },
      { path: 'name', keyword: 'minLength' },
    ]);
    assert.deepEqual(check(dated, { born: '2024-02-29', mail: 'a@b.gn', name: 'Awa' }), []);
    const original = globalThis.Function;
    globalThis.Function = (() => {
      throw new Error('code generation is refused, as under a strict content security policy');
    }) as unknown as FunctionConstructor;
    try {
      assert.deepEqual(check(form, complete), []);
    } finally {
      globalThis.Function = original;
    }
  });
});

describe('checkField', () => {
  it('names the problem with one answer, or none', () => {
    const field = readContract({
      type: 'object',
      required: ['months'],
      properties: { months: { type: 'integer', minimum: 1, maximum: 36 } },
    }).fields[0];
    assert.ok(field);
    assert.deepEqual(checkField(field, undefined), { path: 'months', keyword: 'required' });
    assert.deepEqual(checkField(field, 40), { path: 'months', keyword: 'maximum' });
    assert.equal(checkField(field, 12), undefined);
  });
});
