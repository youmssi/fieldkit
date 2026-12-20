import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

import { branchOf, catalogueOf, ContractError, readContract, selfService, text } from '../src/index.ts';

// The input contract of Studio's retail-credit starter pack, as published with its release.
const retail = readFileSync(new URL('fixtures/retail-credit.schema.json', import.meta.url), 'utf8');

describe('readContract', () => {
  it('draws every field of a published contract with its own labels, bounds and allowed values', () => {
    const form = readContract(retail);
    const age = form.fields.find((field) => field.path === 'applicant.age');
    assert.deepEqual(age, {
      path: 'applicant.age',
      type: 'integer',
      required: true,
      minimum: 18,
      maximum: 100,
      options: [],
      label: { en: 'Age', fr: 'Âge' },
      help: { en: '', fr: '' },
      pii: false,
      identifier: false,
    });
    const employment = form.fields.find((field) => field.path === 'applicant.employment');
    assert.ok(employment);
    assert.deepEqual(
      employment.options.map((option) => option.value),
      ['public', 'private', 'self-employed', 'informal'],
    );
    assert.equal(text(employment.help, 'fr'), "D'où vient le revenu.");
    assert.equal(form.fields.length, 11);
    assert.deepEqual(form.unsupported, []);
  });

  it('groups fields by the object they belong to when the contract declares no steps', () => {
    const form = readContract(retail);
    assert.deepEqual(
      form.steps.map((step) => [step.title.en, step.fields.length]),
      [
        ['applicant', 6],
        ['loan', 2],
        ['bureau', 3],
      ],
    );
  });

  it('follows the steps and option labels Studio publishes with the release', () => {
    const contract = {
      type: 'object',
      required: ['sector', 'amount'],
      'x-donka': {
        form: {
          steps: [
            { title: { en: 'Your loan', fr: 'Votre prêt' }, fields: ['amount'] },
            { title: { en: 'Your job', fr: 'Votre emploi' }, fields: ['sector'] },
          ],
        },
      },
      properties: {
        sector: {
          type: 'string',
          enum: ['public', 'private'],
          'x-donka': { options: { public: { en: 'Public sector', fr: 'Secteur public' } } },
        },
        amount: { type: 'number', minimum: 1 },
        note: { type: 'string' },
      },
    };
    const form = readContract(contract);
    assert.deepEqual(
      form.steps.map((step) => [step.title.fr, step.fields]),
      [
        ['Votre prêt', ['amount']],
        ['Votre emploi', ['sector']],
        ['Autres questions', ['note']],
      ],
    );
    const sector = form.fields.find((field) => field.path === 'sector');
    assert.deepEqual(sector?.options, [
      { value: 'public', label: { en: 'Public sector', fr: 'Secteur public' } },
      { value: 'private', label: { en: 'private', fr: 'private' } },
    ]);
  });

  it('asks for a telephone number when the contract names the phone widget', () => {
    const form = readContract({
      type: 'object',
      properties: {
        phone: { type: 'string', 'x-donka': { widget: 'phone' } },
        count: { type: 'integer', 'x-donka': { widget: 'phone' } },
        note: { type: 'string', 'x-donka': { widget: 'slider' } },
      },
    });
    assert.deepEqual(
      form.fields.map((field) => [field.path, field.widget]),
      [
        ['phone', 'phone'],
        ['count', undefined],
        ['note', undefined],
      ],
    );
  });

  it('lists an optional field it cannot draw instead of dropping it', () => {
    const form = readContract({
      type: 'object',
      properties: { amount: { type: 'number' }, loans: { type: 'array', items: { type: 'number' } } },
    });
    assert.deepEqual(form.unsupported, ['loans']);
  });

  it('refuses a contract it cannot turn into a complete form', () => {
    assert.throws(() => readContract('{'), ContractError);
    assert.throws(() => readContract({ type: 'array' }), ContractError);
    assert.throws(() => readContract({ type: 'object', properties: {} }), /no field a form can draw/);
    assert.throws(
      () => readContract({ type: 'object', required: ['loans'], properties: { loans: { type: 'array' } } }),
      /loans: a required field/,
    );
    assert.throws(
      () =>
        readContract({
          type: 'object',
          'x-donka': { form: { steps: [{ fields: ['missing'] }] } },
          properties: { amount: { type: 'number' } },
        }),
      /names "missing"/,
    );
    assert.throws(
      () =>
        readContract({
          type: 'object',
          'x-donka': { form: { steps: [{ fields: ['amount'] }, { fields: ['amount'] }] } },
          properties: { amount: { type: 'number' } },
        }),
      /more than one form step/,
    );
  });

  it('marks identifying fields so the self-service mode can leave them out', () => {
    const form = readContract({
      type: 'object',
      properties: { phone: { type: 'string', 'x-donka': { identifier: true } }, amount: { type: 'number' } },
    });
    assert.deepEqual(
      form.fields.map((field) => [field.path, field.pii, field.identifier]),
      [
        ['phone', true, true],
        ['amount', false, false],
      ],
    );
  });

  it('leaves identifying fields out of the self-service form, and refuses one it would need', () => {
    const optional = readContract({
      type: 'object',
      properties: { phone: { type: 'string', 'x-donka': { identifier: true } }, amount: { type: 'number' } },
    });
    assert.deepEqual(
      selfService(optional).steps.map((step) => step.fields),
      [['amount']],
    );
    const required = readContract({
      type: 'object',
      required: ['phone'],
      properties: { phone: { type: 'string', 'x-donka': { identifier: true } }, amount: { type: 'number' } },
    });
    assert.throws(() => selfService(required), /cannot ask for phone/);
  });
});

describe('catalogueOf', () => {
  it("reads the form's entry in the portal, and nothing for a form that has none", () => {
    const entry = {
      section: { en: 'Individuals', fr: 'Particuliers' },
      order: 2,
      summary: { fr: 'Pour les salariés' },
      minutes: 3,
    };
    assert.deepEqual(catalogueOf({ type: 'object', 'x-donka': { form: { catalogue: entry } } }), {
      section: { en: 'Individuals', fr: 'Particuliers' },
      order: 2,
      summary: { en: 'Pour les salariés', fr: 'Pour les salariés' },
      minutes: 3,
    });
    assert.deepEqual(catalogueOf({ 'x-donka': { form: { catalogue: { minutes: 0 } } } }), {
      section: { en: '', fr: '' },
      order: 0,
      summary: { en: '', fr: '' },
    });
    assert.equal(catalogueOf({ type: 'object' }), null);
    assert.equal(catalogueOf('nothing'), null);
  });
});

describe('branchOf', () => {
  it('names the question whose answer is the branch, when the form asks for one (DNK-81)', () => {
    assert.equal(branchOf({ 'x-donka': { form: { branch: ' applicant.branch ' } } }), 'applicant.branch');
    assert.equal(branchOf({ 'x-donka': { form: { branch: '' } } }), null);
    assert.equal(branchOf({ 'x-donka': { form: { branch: 3 } } }), null);
    assert.equal(branchOf({ type: 'object' }), null);
    assert.equal(branchOf(null), null);
  });
});
