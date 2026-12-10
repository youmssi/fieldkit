import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

import { asked, check, checkField, checkStep, readContract, selfService, toRequest } from '../src/index.ts';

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

describe('a question asked only for some answers (DNK-102)', () => {
  // As Studio writes it: the hint on the field, the rule on the root.
  const conditional = readContract({
    type: 'object',
    required: ['employment'],
    properties: {
      employment: { type: 'string', enum: ['public', 'private', 'none'] },
      nationalId: { type: 'string', 'x-donka': { identifier: true } },
      employer: {
        type: 'string',
        'x-donka': { when: { field: 'employment', in: ['public', 'private'] } },
      },
      sector: { type: 'string', 'x-donka': { when: { field: 'employer', equals: 'State' } } },
      reference: { type: 'string', 'x-donka': { when: { field: 'nationalId', equals: 'known' } } },
    },
    allOf: [
      {
        if: { required: ['employment'], properties: { employment: { enum: ['public', 'private'] } } },
        then: { required: ['employer'] },
      },
    ],
  });

  it('reads the condition, and the field is required whenever it is asked', () => {
    const employer = conditional.fields.find((item) => item.path === 'employer');
    assert.deepEqual(employer?.when, { field: 'employment', values: ['public', 'private'] });
    assert.equal(employer.required, true);
  });

  it('asks a field while its condition holds, and a field depending on a hidden one never', () => {
    assert.deepEqual([...asked(conditional, { employment: 'none', employer: 'State' })], ['employment', 'nationalId']);
    assert.deepEqual(
      [...asked(conditional, { employment: 'private', employer: 'State' })],
      ['employment', 'nationalId', 'employer', 'sector'],
    );
    // Self-service leaves the identifier out, so what depends on it is never asked.
    assert.deepEqual(
      [...asked(selfService(conditional), { employment: 'public', nationalId: 'known' })],
      ['employment', 'employer'],
    );
  });

  it('checks a conditional field only when it is asked, and leaves out the answers of hidden fields', () => {
    assert.deepEqual(check(conditional, { employment: 'none' }), []);
    assert.deepEqual(check(conditional, { employment: 'public' }), [{ path: 'employer', keyword: 'required' }]);
    assert.deepEqual(toRequest({ employment: 'none', employer: 'State', sector: 'Health' }, conditional), {
      employment: 'none',
    });
    assert.deepEqual(toRequest({ employment: 'public', employer: 'State', sector: 'Health' }, conditional), {
      employment: 'public',
      employer: 'State',
      sector: 'Health',
    });
  });

  it('never asks a field caught in a loop of conditions', () => {
    const loop = readContract({
      type: 'object',
      properties: {
        a: { type: 'string', 'x-donka': { when: { field: 'b', equals: 'x' } } },
        b: { type: 'string', 'x-donka': { when: { field: 'a', equals: 'x' } } },
        c: { type: 'string' },
      },
    });
    assert.deepEqual([...asked(loop, { a: 'x', b: 'x' })], ['c']);
  });
});
