import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  check,
  colourOf,
  contractOf,
  draftOf,
  endingOf,
  keyFor,
  layoutOf,
  newDraft,
  newQuestion,
  problemsOf,
  QUESTION_KINDS,
  readContract,
  titleOf,
  toRequest,
  type Draft,
} from '../src/index.ts';

function sample(): Draft {
  const draft = newDraft({ en: 'Contact us', fr: 'Contactez-nous' });
  const taken = new Set<string>();
  const questions = QUESTION_KINDS.map((kind) => {
    const question = newQuestion(kind, taken);
    taken.add(question.key);
    return { ...question, label: { en: kind, fr: kind } };
  });
  draft.pages = [
    { title: { en: 'You', fr: 'Vous' }, questions: questions.slice(0, 4) },
    { title: { en: 'Details', fr: 'Détails' }, questions: questions.slice(4) },
  ];
  const [short, , number, , , , , multiple] = questions;
  if (short && number && multiple) {
    short.required = true;
    short.maxLength = 80;
    number.minimum = 0;
    number.maximum = 10;
    multiple.required = true;
  }
  draft.colour = '#0A7F3F';
  return draft;
}

describe('the editor’s draft and its contract (DNK-97)', () => {
  it('writes every question kind as a contract the form reads, and reads it back unchanged', () => {
    const draft = sample();
    const contract = contractOf(draft);
    const form = readContract(contract);
    assert.deepEqual(
      form.steps.map((step) => step.fields),
      [
        ['short', 'long', 'number', 'email'],
        ['date', 'yesno', 'single', 'multiple'],
      ],
    );
    const byKey = new Map(form.fields.map((field) => [field.path, field]));
    assert.equal(byKey.get('long')?.widget, 'long');
    assert.equal(byKey.get('multiple')?.multiple, true);
    assert.equal(byKey.get('email')?.format, 'email');
    assert.equal(titleOf(contract)?.fr, 'Contactez-nous');
    assert.equal(endingOf(contract)?.title.en, 'Thank you');
    assert.equal(colourOf(contract), '#0a7f3f');
    assert.deepEqual(draftOf(contract), { ...draft, colour: '#0a7f3f' });
  });

  it('checks a multiple choice’s answers as a list of distinct allowed values', () => {
    const form = readContract(contractOf(sample()));
    const base = { short: 'Awa', number: 3 };
    assert.deepEqual(
      check(form, { ...base, multiple: [] }).map((problem) => problem.keyword),
      ['required'],
    );
    assert.deepEqual(check(form, { ...base, multiple: ['option_1', 'option_2'] }), []);
    assert.deepEqual(
      check(form, { ...base, multiple: ['option_1', 'option_1'] }).map((problem) => problem.keyword),
      ['uniqueItems'],
    );
    assert.deepEqual(
      check(form, { ...base, multiple: ['other'] }).map((problem) => problem.keyword),
      ['enum'],
    );
    assert.deepEqual(
      check(form, { ...base, multiple: 'option_1' }).map((problem) => problem.keyword),
      ['type'],
    );
    assert.deepEqual(toRequest({ ...base, multiple: ['option_2'], long: '' }), {
      short: 'Awa',
      number: 3,
      multiple: ['option_2'],
    });
  });

  it('opens a contract it cannot edit read-only', () => {
    const nested = {
      type: 'object',
      properties: { applicant: { type: 'object', properties: { age: { type: 'integer' } } } },
    };
    assert.equal(draftOf(nested), null);
    const identifier = {
      type: 'object',
      properties: { phone: { type: 'string', 'x-donka': { identifier: true } } },
    };
    assert.equal(draftOf(identifier), null);
    assert.equal(draftOf('not json'), null);
  });

  it('names answers from their labels, and says what stops a draft from being published', () => {
    assert.equal(keyFor('Numéro de téléphone', new Set()), 'numero_de_telephone');
    assert.equal(keyFor('Email', new Set(['email'])), 'email_2');
    assert.equal(keyFor('123', new Set()), 'question');
    assert.deepEqual(problemsOf(sample()), []);
    const broken = sample();
    const [first] = broken.pages;
    if (first?.questions[0] && first.questions[1]) {
      first.questions[1].key = first.questions[0].key;
      first.questions[0].label = { en: '', fr: '' };
    }
    assert.deepEqual(
      problemsOf(broken).map((item) => item.problem),
      ['label', 'duplicate-key'],
    );
    assert.deepEqual(
      problemsOf(newDraft({ en: '', fr: '' })).map((item) => item.problem),
      ['title', 'no-questions'],
    );
  });
  it('keeps the owner’s layout in the contract, and leaves it to the mode when unset (DNK-101)', () => {
    const draft = { ...sample(), layout: 'pages' as const };
    const contract = contractOf(draft);
    assert.equal(layoutOf(contract), 'pages');
    assert.deepEqual(draftOf(contract), { ...draft, colour: '#0a7f3f' });
    assert.equal(layoutOf(contractOf(sample())), null);
    assert.equal(layoutOf({ 'x-donka': { form: { layout: 'carousel' } } }), null);
  });

  it('opens a draft that has no question yet, with its pages', () => {
    const draft = newDraft({ en: 'New', fr: 'Nouveau' });
    draft.pages.push({ title: { en: 'Second', fr: 'Deuxième' }, questions: [] });
    assert.deepEqual(draftOf(contractOf(draft)), draft);
    assert.deepEqual(problemsOf(draft), [{ key: '', problem: 'no-questions' }]);
  });
});
