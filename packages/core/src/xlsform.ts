/**
 * XLSForm (DNK-72), the format KoboToolbox and ODK use: a workbook whose `survey` sheet lists the
 * questions, `choices` their choices and `settings` the form's title and id. This reads one into
 * an editor draft and writes a contract as one. Sheets are given as rows of cells keyed by the
 * header in lower case; reading and writing the `.xlsx` file itself is the caller's.
 *
 * Nothing is dropped silently: every row, column or construct Fieldkit cannot carry over is
 * listed in `unsupported`, with the sheet and the row it was on.
 */
import { readContract, titleOf, endingOf, colourOf, type FormField, type Texts } from './contract.ts';
import { keyFor, KEY, newDraft, type Choice, type Draft, type Page, type Question } from './editor.ts';

/** A sheet's rows below its header, each cell keyed by its column's header in lower case. */
export type Sheet = Record<string, string>[];

export interface XlsForm {
  survey: Sheet;
  choices: Sheet;
  settings: Sheet;
}

export interface Unsupported {
  sheet: 'survey' | 'choices' | 'settings' | 'form';
  /** The spreadsheet's row number (the header is row 1); `0` for the form as a whole. */
  row: number;
  /** The question, choice or setting it is about. */
  name: string;
  /** What could not be carried over, in English, for the person importing or exporting. */
  what: string;
}

type Language = 'en' | 'fr';

/** The language a column like `label::English (en)` or `hint::fr` is in, or `null` for another. */
function languageOf(header: string): Language | null | 'any' {
  const at = header.indexOf('::');
  if (at < 0) return 'any';
  const tag = header.slice(at + 2).trim();
  const code = /\(([a-z-]+)\)\s*$/.exec(tag)?.[1] ?? tag;
  if (/^(en|eng|english)\b/.test(code) || tag.startsWith('english')) return 'en';
  if (/^(fr|fra|fre|french|français|francais)\b/.test(code) || /^fran[cç]ais|^french/.test(tag)) return 'fr';
  return null;
}

/** The base of a column (`label` for `label::English (en)`). */
function baseOf(header: string): string {
  const at = header.indexOf('::');
  return (at < 0 ? header : header.slice(0, at)).trim();
}

/** A row's text for `base` (`label`, `hint`) in English and French. */
function textsIn(row: Record<string, string>, base: string): Texts {
  const out: Texts = { en: '', fr: '' };
  let plain = '';
  for (const [header, value] of Object.entries(row)) {
    if (baseOf(header) !== base || value.trim() === '') continue;
    const language = languageOf(header);
    if (language === 'any') plain = value.trim();
    else if (language !== null) out[language] = value.trim();
  }
  return { en: out.en || plain || out.fr, fr: out.fr || plain || out.en };
}

/** Columns read from each sheet, by their base; any other column with a value is listed. */
const READ = {
  survey: new Set(['type', 'name', 'label', 'hint', 'required', 'appearance', 'constraint']),
  choices: new Set(['list_name', 'list name', 'name', 'label']),
  settings: new Set(['form_title', 'form_id', 'default_language']),
};

const YES = /^(yes|true|true\(\)|1)$/i;
const NO = /^(no|false|false\(\)|0)?$/i;
/** The email check Fieldkit writes, so an exported form reads back as an email question. */
const EMAIL_CHECK = "regex(., '^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$')";

interface Bounds {
  minimum?: number;
  maximum?: number;
  minLength?: number;
  maxLength?: number;
  email?: boolean;
}

/** A constraint of simple bounds (`. >= 0 and . <= 120`, `string-length(.) <= 80`), or `null`. */
function boundsOf(constraint: string, integer: boolean): Bounds | null {
  const text = constraint.trim();
  if (text === EMAIL_CHECK) return { email: true };
  const bounds: Bounds = {};
  for (const part of text.split(/\s+and\s+/i)) {
    const match = /^(\.|string-length\(\s*\.\s*\))\s*(>=|<=|>|<)\s*(-?\d+(?:\.\d+)?)$/.exec(part.trim());
    if (match === null) return null;
    const [, subject = '', operator = '', raw = ''] = match;
    let value = Number(raw);
    const length = subject.startsWith('string-length');
    if (operator === '>' || operator === '<') {
      // Strict bounds are whole steps only for whole numbers and lengths.
      if (!(length || integer) || !Number.isInteger(value)) return null;
      value += operator === '>' ? 1 : -1;
    }
    const lower = operator.startsWith('>');
    if (length) bounds[lower ? 'minLength' : 'maxLength'] = value;
    else bounds[lower ? 'minimum' : 'maximum'] = value;
  }
  return bounds;
}

/** Reads an XLSForm into an editor draft, and what it could not carry over. */
export function draftFromXlsForm(form: XlsForm): {
  draft: Draft;
  formId: string | null;
  unsupported: Unsupported[];
} {
  const unsupported: Unsupported[] = [];
  const note = (sheet: Unsupported['sheet'], row: number, name: string, what: string) => {
    unsupported.push({ sheet, row, name, what });
  };
  const extra = (sheet: keyof typeof READ, row: Record<string, string>, at: number, name: string) => {
    for (const [header, value] of Object.entries(row)) {
      if (value.trim() === '') continue;
      const base = baseOf(header);
      if (!READ[sheet].has(base)) {
        note(sheet, at, name, `column "${header}" is not imported`);
      } else if ((base === 'label' || base === 'hint') && languageOf(header) === null) {
        note(sheet, at, name, `"${header}": only English and French are imported`);
      }
    }
  };

  // Settings: the title and the id.
  let title: Texts = { en: '', fr: '' };
  let formId: string | null = null;
  form.settings.forEach((row, index) => {
    title = textsIn(row, 'form_title');
    formId = row.form_id?.trim() || null;
    extra('settings', row, index + 2, 'settings');
  });

  // Choices, by list.
  const lists = new Map<string, Choice[]>();
  form.choices.forEach((row, index) => {
    const list = (row.list_name ?? row['list name'] ?? '').trim();
    const name = (row.name ?? '').trim();
    if (list === '' && name === '') return;
    extra('choices', row, index + 2, `${list}/${name}`);
    if (list === '' || name === '') {
      note('choices', index + 2, `${list}/${name}`, 'a choice needs a list_name and a name');
      return;
    }
    const label = textsIn(row, 'label');
    const choices = lists.get(list) ?? [];
    choices.push({ value: name, label: label.en === '' && label.fr === '' ? { en: name, fr: name } : label });
    lists.set(list, choices);
  });

  const draft = newDraft(
    title.en === '' && title.fr === '' ? { en: 'Imported form', fr: 'Formulaire importé' } : title,
  );
  const pages: Page[] = [];
  let page: Page = { title: { en: 'Page 1', fr: 'Page 1' }, questions: [] };
  let depth = 0;
  let repeat = 0;
  const taken = new Set<string>();

  const closePage = () => {
    if (page.questions.length > 0) pages.push(page);
  };

  form.survey.forEach((row, index) => {
    const at = index + 2;
    const [type = '', list = ''] = (row.type ?? '').trim().toLowerCase().split(/\s+/);
    const rawName = (row.name ?? '').trim();
    const name = rawName || `row ${String(at)}`;
    if (type === '' && rawName === '') return;

    if (type === 'begin_group' || (type === 'begin' && list === 'group')) {
      depth += 1;
      if (depth === 1 && repeat === 0) {
        closePage();
        const label = textsIn(row, 'label');
        page = {
          title:
            label.en === '' && label.fr === ''
              ? { en: `Page ${String(pages.length + 1)}`, fr: `Page ${String(pages.length + 1)}` }
              : label,
          questions: [],
        };
      } else {
        note('survey', at, name, 'a group inside a group: its questions join the page of the outer group');
      }
      return;
    }
    if (type === 'end_group' || (type === 'end' && list === 'group')) {
      depth = Math.max(0, depth - 1);
      if (depth === 0 && repeat === 0) {
        closePage();
        page = {
          title: { en: `Page ${String(pages.length + 1)}`, fr: `Page ${String(pages.length + 1)}` },
          questions: [],
        };
      }
      return;
    }
    if (type === 'begin_repeat' || (type === 'begin' && list === 'repeat')) {
      repeat += 1;
      note('survey', at, name, 'a repeat is not supported: the questions inside it are not imported');
      return;
    }
    if (type === 'end_repeat' || (type === 'end' && list === 'repeat')) {
      repeat = Math.max(0, repeat - 1);
      return;
    }
    if (repeat > 0) {
      note('survey', at, name, 'inside a repeat: not imported');
      return;
    }

    let kind: Question['kind'] | null = null;
    let choices: Choice[] = [];
    let integer = false;
    if (type === 'text') kind = row.appearance?.trim().toLowerCase() === 'multiline' ? 'long' : 'short';
    else if (type === 'integer') {
      kind = 'number';
      integer = true;
    } else if (type === 'decimal') kind = 'number';
    else if (type === 'date') kind = 'date';
    else if (type === 'select_one' || type === 'select_multiple') {
      const found = lists.get(list);
      if (found === undefined) {
        note('survey', at, name, `its choice list "${list}" is not in the choices sheet: not imported`);
        return;
      }
      const values = found.map((choice) => choice.value.toLowerCase()).sort();
      kind =
        type === 'select_one' && values.length === 2 && values[0] === 'no' && values[1] === 'yes'
          ? 'yesno'
          : type === 'select_one'
            ? 'single'
            : 'multiple';
      choices = kind === 'yesno' ? [] : found;
    }
    if (kind === null) {
      note('survey', at, name, `the type "${row.type?.trim() ?? ''}" is not supported: not imported`);
      return;
    }

    let key = rawName;
    if (!KEY.test(key) || taken.has(key)) {
      key = keyFor(rawName || textsIn(row, 'label').en, taken);
      note('survey', at, name, `its name becomes "${key}" (lower-case letters, digits and _, starting with a letter)`);
    }
    taken.add(key);
    const question: Question = {
      key,
      kind,
      label: textsIn(row, 'label'),
      help: textsIn(row, 'hint'),
      required: YES.test((row.required ?? '').trim()),
      choices,
      ...(integer ? { integer: true } : {}),
    };
    if (!YES.test((row.required ?? '').trim()) && !NO.test((row.required ?? '').trim())) {
      note('survey', at, name, `"required" is an expression ("${row.required ?? ''}"): the question is optional`);
    }
    const appearance = (row.appearance ?? '').trim();
    if (appearance !== '' && !(kind === 'long' && appearance.toLowerCase() === 'multiline')) {
      note('survey', at, name, `the appearance "${appearance}" is not imported`);
    }
    const constraint = (row.constraint ?? '').trim();
    if (constraint !== '') {
      const bounds = boundsOf(constraint, integer);
      const fits =
        bounds !== null &&
        (bounds.email === true
          ? kind === 'short'
          : kind === 'number'
            ? bounds.minLength === undefined && bounds.maxLength === undefined
            : (kind === 'short' || kind === 'long') && bounds.minimum === undefined && bounds.maximum === undefined);
      if (bounds === null || !fits) {
        note('survey', at, name, `the constraint "${constraint}" is not imported`);
      } else if (bounds.email === true) {
        question.kind = 'email';
      } else {
        Object.assign(question, bounds);
      }
    }
    extra('survey', row, at, name);
    page.questions.push(question);
  });
  closePage();

  draft.pages = pages.length > 0 ? pages : draft.pages;
  return { draft, formId, unsupported };
}

function cellsOf(base: string, value: Texts): Record<string, string> {
  return { [`${base}::English (en)`]: value.en, [`${base}::French (fr)`]: value.fr };
}

function literal(value: string | number | boolean): string {
  if (typeof value === 'number') return String(value);
  if (typeof value === 'boolean') return value ? "'yes'" : "'no'";
  return `'${value.replace(/'/g, '')}'`;
}

/**
 * Writes a contract as an XLSForm, and what it could not carry over. Any form Fieldkit serves can
 * be written, a Donka release's included: questions, choices, pages, bounds and conditions go
 * over; what XLSForm has no place for is listed.
 */
export function xlsFormOf(contract: unknown, formId: string): { form: XlsForm; unsupported: Unsupported[] } {
  const read = readContract(contract);
  const unsupported: Unsupported[] = read.unsupported.map((path) => ({
    sheet: 'form',
    row: 0,
    name: path,
    what: 'this field cannot be drawn by Fieldkit and is not exported',
  }));
  const byPath = new Map(read.fields.map((field) => [field.path, field]));
  const nameOf = (path: string) => path.replace(/[^A-Za-z0-9_]/g, '_');
  const survey: Sheet = [];
  const choices: Sheet = [];
  const lists = new Set<string>();

  const relevantOf = (field: FormField): string => {
    const when = field.when;
    if (when === undefined) return '';
    const source = byPath.get(when.field);
    const name = nameOf(when.field);
    return when.values
      .map((value) =>
        source?.multiple === true ? `selected(\${${name}}, ${literal(value)})` : `\${${name}} = ${literal(value)}`,
      )
      .join(' or ');
  };

  const addList = (list: string, entries: { value: string; label: Texts }[]) => {
    if (lists.has(list)) return;
    lists.add(list);
    for (const entry of entries) {
      choices.push({ list_name: list, name: entry.value, ...cellsOf('label', entry.label) });
    }
  };

  read.steps.forEach((step, index) => {
    survey.push({
      type: 'begin_group',
      name: `page_${String(index + 1)}`,
      appearance: 'field-list',
      ...cellsOf('label', step.title),
    });
    for (const path of step.fields) {
      const field = byPath.get(path);
      if (field === undefined) continue;
      const name = nameOf(path);
      if (name !== path) {
        unsupported.push({ sheet: 'survey', row: survey.length + 2, name: path, what: `named "${name}" in XLSForm` });
      }
      if (field.pii || field.identifier) {
        unsupported.push({
          sheet: 'survey',
          row: survey.length + 2,
          name: path,
          what: 'marked as personal data in Fieldkit; XLSForm has no such mark',
        });
      }
      let type: string;
      let appearance = '';
      const checks: string[] = [];
      if (field.options.length > 0) {
        const list = `list_${name}`;
        addList(
          list,
          field.options.map((option) => ({ value: String(option.value), label: option.label })),
        );
        type = `${field.multiple === true ? 'select_multiple' : 'select_one'} ${list}`;
        if (field.options.some((option) => typeof option.value !== 'string')) {
          unsupported.push({
            sheet: 'survey',
            row: survey.length + 2,
            name: path,
            what: 'its choices are numbers or yes/no values; XLSForm writes them as text',
          });
        }
      } else if (field.type === 'boolean') {
        addList('yes_no', [
          { value: 'yes', label: { en: 'Yes', fr: 'Oui' } },
          { value: 'no', label: { en: 'No', fr: 'Non' } },
        ]);
        type = 'select_one yes_no';
      } else if (field.type === 'integer' || field.type === 'number') {
        type = field.type === 'integer' ? 'integer' : 'decimal';
        if (field.minimum !== undefined) checks.push(`. >= ${String(field.minimum)}`);
        if (field.maximum !== undefined) checks.push(`. <= ${String(field.maximum)}`);
      } else if (field.format === 'date') {
        type = 'date';
      } else {
        type = 'text';
        if (field.format === 'email') checks.push(EMAIL_CHECK);
        if (field.widget === 'long') appearance = 'multiline';
        if (field.widget === 'phone') appearance = 'numbers';
        if (field.minLength !== undefined) checks.push(`string-length(.) >= ${String(field.minLength)}`);
        if (field.maxLength !== undefined) checks.push(`string-length(.) <= ${String(field.maxLength)}`);
      }
      survey.push({
        type,
        name,
        ...cellsOf('label', field.label),
        ...cellsOf('hint', field.help),
        required: field.required || field.when !== undefined ? 'yes' : '',
        relevant: relevantOf(field),
        constraint: checks.join(' and '),
        appearance,
      });
    }
    survey.push({ type: 'end_group', name: '' });
  });

  const title = titleOf(contract) ?? { en: formId, fr: formId };
  if (title.fr !== '' && title.en !== '' && title.fr !== title.en) {
    unsupported.push({
      sheet: 'settings',
      row: 2,
      name: 'form_title',
      what: 'XLSForm has one title: the English one is kept',
    });
  }
  if (endingOf(contract) !== null) {
    unsupported.push({
      sheet: 'form',
      row: 0,
      name: 'ending',
      what: 'the screen shown once answers are sent is not exported',
    });
  }
  if (colourOf(contract) !== null) {
    unsupported.push({ sheet: 'form', row: 0, name: 'colour', what: 'the form’s own colour is not exported' });
  }
  const settings: Sheet = [{ form_title: title.en || title.fr, form_id: formId, default_language: 'English (en)' }];
  return { form: { survey, choices, settings }, unsupported };
}
