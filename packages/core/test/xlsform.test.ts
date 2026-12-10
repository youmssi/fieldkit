import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { contractOf, draftFromXlsForm, draftOf, xlsFormOf, type XlsForm } from '../src/index.ts';

function kobo(): XlsForm {
  return {
    settings: [{ form_title: 'Household survey', form_id: 'household_2026' }],
    choices: [
      { list_name: 'yn', name: 'yes', 'label::English (en)': 'Yes', 'label::French (fr)': 'Oui' },
      { list_name: 'yn', name: 'no', 'label::English (en)': 'No', 'label::French (fr)': 'Non' },
      { list_name: 'crops', name: 'maize', 'label::English (en)': 'Maize', 'label::French (fr)': 'Maïs' },
      { list_name: 'crops', name: 'cassava', 'label::English (en)': 'Cassava', 'label::French (fr)': 'Manioc' },
    ],
    survey: [
      { type: 'begin_group', name: 'you', 'label::English (en)': 'You', 'label::French (fr)': 'Vous' },
      { type: 'text', name: 'full_name', 'label::English (en)': 'Name', 'label::French (fr)': 'Nom', required: 'yes' },
      { type: 'integer', name: 'age', label: 'Age', constraint: '. >= 18 and . <= 120' },
      { type: 'text', name: 'Email', label: 'Email', constraint: "regex(., '^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$')" },
      { type: 'end_group', name: '' },
      { type: 'begin_group', name: 'farm', label: 'Farm' },
      { type: 'select_one yn', name: 'farmer', label: 'Do you farm?' },
      { type: 'select_multiple crops', name: 'crops', label: 'Crops', relevant: "${farmer} = 'yes'" },
      { type: 'text', name: 'notes', label: 'Notes', appearance: 'multiline', constraint: 'string-length(.) <= 500' },
      { type: 'geopoint', name: 'where', label: 'Location' },
      { type: 'begin_repeat', name: 'plots', label: 'Plots' },
      { type: 'decimal', name: 'size', label: 'Size' },
      { type: 'end_repeat', name: '' },
      { type: 'end_group', name: '' },
    ],
  };
}

describe('draftFromXlsForm', () => {
  it('reads pages, kinds, labels in both languages and bounds', () => {
    const { draft, formId } = draftFromXlsForm(kobo());
    assert.equal(formId, 'household_2026');
    assert.deepEqual(draft.title, { en: 'Household survey', fr: 'Household survey' });
    assert.deepEqual(
      draft.pages.map((page) => page.title.fr),
      ['Vous', 'Farm'],
    );
    const [you, farm] = draft.pages;
    assert.deepEqual(
      you?.questions.map((question) => [question.key, question.kind]),
      [
        ['full_name', 'short'],
        ['age', 'number'],
        ['email', 'email'],
      ],
    );
    const byKey = new Map(draft.pages.flatMap((page) => page.questions).map((question) => [question.key, question]));
    assert.deepEqual(byKey.get('full_name')?.label, { en: 'Name', fr: 'Nom' });
    assert.equal(byKey.get('full_name')?.required, true);
    assert.equal(byKey.get('age')?.integer, true);
    assert.equal(byKey.get('age')?.minimum, 18);
    assert.equal(byKey.get('age')?.maximum, 120);
    assert.deepEqual(
      farm?.questions.map((question) => [question.key, question.kind]),
      [
        ['farmer', 'yesno'],
        ['crops', 'multiple'],
        ['notes', 'long'],
      ],
    );
    assert.deepEqual(
      byKey.get('crops')?.choices.map((choice) => choice.label.fr),
      ['Maïs', 'Manioc'],
    );
    assert.equal(byKey.get('notes')?.maxLength, 500);
  });

  it('lists everything it cannot carry over, with its row', () => {
    const { unsupported } = draftFromXlsForm(kobo());
    const listed = unsupported.map((entry) => `${entry.sheet}:${String(entry.row)}:${entry.name}`);
    assert.ok(listed.includes('survey:5:Email'), 'a renamed question');
    assert.ok(listed.includes('survey:9:crops'), 'a condition');
    assert.ok(listed.includes('survey:11:where'), 'an unsupported type');
    assert.ok(listed.includes('survey:12:plots'), 'a repeat');
    assert.ok(listed.includes('survey:13:size'), 'a question inside a repeat');
    assert.match(unsupported.find((entry) => entry.name === 'crops')?.what ?? '', /relevant/);
  });

  it('notes an unknown choice list, a constraint it cannot read and another language', () => {
    const { draft, unsupported } = draftFromXlsForm({
      settings: [],
      choices: [],
      survey: [
        { type: 'select_one missing', name: 'pick', label: 'Pick' },
        { type: 'decimal', name: 'ratio', label: 'Ratio', constraint: '. > 0.5' },
        { type: 'text', name: 'city', label: 'City', 'label::Swahili (sw)': 'Mji' },
      ],
    });
    assert.deepEqual(
      draft.pages[0]?.questions.map((question) => question.key),
      ['ratio', 'city'],
    );
    assert.ok(draft.pages.every((page) => page.questions.every((question) => question.minimum === undefined)));
    assert.deepEqual(
      unsupported.map((entry) => entry.name),
      ['pick', 'ratio', 'city'],
    );
  });
});

describe('xlsFormOf', () => {
  it('writes a contract that reads back as the same form', () => {
    const { draft } = draftFromXlsForm(kobo());
    const contract = contractOf(draft);
    const { form, unsupported } = xlsFormOf(contract, 'household_2026');
    assert.deepEqual(form.settings, [
      { form_title: 'Household survey', form_id: 'household_2026', default_language: 'English (en)' },
    ]);
    assert.ok(form.survey.some((row) => row.type === 'integer' && row.constraint === '. >= 18 and . <= 120'));
    // The editor always has an ending screen, which XLSForm has no place for.
    assert.deepEqual(
      unsupported.map((entry) => entry.name),
      ['ending'],
    );

    const back = draftFromXlsForm(form);
    assert.deepEqual(back.unsupported, []);
    assert.deepEqual(contractOf(back.draft), contract);
  });

  it('writes conditions and lists what XLSForm has no place for', () => {
    const contract = {
      $schema: 'http://json-schema.org/draft-07/schema#',
      type: 'object',
      required: ['channel'],
      properties: {
        channel: {
          type: 'string',
          title: 'Channel',
          enum: ['phone', 'mail'],
          'x-donka': { label: { en: 'Channel', fr: 'Canal' }, options: { phone: { en: 'Phone', fr: 'Téléphone' } } },
        },
        number: {
          type: 'string',
          'x-donka': {
            widget: 'phone',
            pii: true,
            label: { en: 'Number', fr: 'Numéro' },
            when: { field: 'channel', in: ['phone'] },
          },
        },
      },
      'x-donka': {
        form: {
          title: { en: 'Call me', fr: 'Rappelez-moi' },
          ending: { title: { en: 'Thanks', fr: 'Merci' }, text: { en: '', fr: '' } },
        },
      },
    };
    const { form, unsupported } = xlsFormOf(contract, 'callback');
    const number = form.survey.find((row) => row.name === 'number');
    assert.ok(number !== undefined);
    assert.equal(number.relevant, "${channel} = 'phone'");
    assert.equal(number.appearance, 'numbers');
    assert.equal(number['label::French (fr)'], 'Numéro');
    assert.deepEqual(
      form.choices.map((row) => row.name),
      ['phone', 'mail'],
    );
    assert.deepEqual(
      unsupported.map((entry) => entry.name),
      ['number', 'form_title', 'ending'],
    );
  });

  it('keeps integer and decimal apart in the editor', () => {
    const draft = draftOf({
      type: 'object',
      properties: { count: { type: 'integer' }, ratio: { type: 'number' } },
    });
    assert.deepEqual(
      draft?.pages.flatMap((page) => page.questions).map((question) => question.integer === true),
      [true, false],
    );
  });
});
