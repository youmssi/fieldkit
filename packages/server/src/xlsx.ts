/**
 * XLSForm workbooks (DNK-72): reads the `survey`, `choices` and `settings` sheets of an uploaded
 * `.xlsx` into rows, and writes rows back as one. The conversion itself is the core's
 * (`draftFromXlsForm`, `xlsFormOf`).
 *
 * An upload is a ZIP archive: before it is opened, each of its files is unpacked with a cap, and
 * an archive that would unpack too large, or into too many files, is refused whatever sizes its
 * directory claims.
 */
import type { Sheet, Unsupported, XlsForm } from '@donka/fieldkit-core';
import ExcelJS from 'exceljs';
import { inflateRawSync } from 'node:zlib';

/** The largest workbook accepted, as sent. */
export const XLSX_MAX_BYTES = 2 * 1024 * 1024;
/** The most its files may hold once unpacked, and how many there may be. */
const UNPACKED_MAX_BYTES = 32 * 1024 * 1024;
const ENTRIES_MAX = 500;
/** Rows read from one sheet. */
const ROWS_MAX = 5000;

export class WorkbookRefused extends Error {}

/** Checks the ZIP archive: a directory, plain or deflated files, small enough unpacked, not ZIP64. */
export function checkArchive(bytes: Uint8Array): void {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // The end-of-directory record is in the last 22 bytes plus a comment of up to 65535.
  let end = -1;
  for (let at = bytes.length - 22; at >= Math.max(0, bytes.length - 22 - 65535); at -= 1) {
    if (view.getUint32(at, true) === 0x06054b50) {
      end = at;
      break;
    }
  }
  if (end < 0) throw new WorkbookRefused('not_a_workbook');
  const entries = view.getUint16(end + 10, true);
  const size = view.getUint32(end + 12, true);
  const start = view.getUint32(end + 16, true);
  if (entries === 0xffff || start === 0xffffffff || entries > ENTRIES_MAX) throw new WorkbookRefused('too_large');
  if (start + size > end) throw new WorkbookRefused('not_a_workbook');
  let unpacked = 0;
  let at = start;
  for (let index = 0; index < entries; index += 1) {
    if (at + 46 > end || view.getUint32(at, true) !== 0x02014b50) throw new WorkbookRefused('not_a_workbook');
    const method = view.getUint16(at + 10, true);
    const packed = view.getUint32(at + 20, true);
    const local = view.getUint32(at + 42, true);
    if (packed === 0xffffffff || local === 0xffffffff) throw new WorkbookRefused('too_large');
    if (local + 30 > bytes.length || view.getUint32(local, true) !== 0x04034b50) {
      throw new WorkbookRefused('not_a_workbook');
    }
    const from = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
    if (from + packed > bytes.length) throw new WorkbookRefused('not_a_workbook');
    const data = bytes.subarray(from, from + packed);
    if (method === 0) {
      unpacked += packed;
    } else if (method === 8) {
      try {
        unpacked += inflateRawSync(data, { maxOutputLength: Math.max(1, UNPACKED_MAX_BYTES - unpacked) }).length;
      } catch (error) {
        throw new WorkbookRefused(error instanceof RangeError ? 'too_large' : 'not_a_workbook');
      }
    } else {
      throw new WorkbookRefused('not_a_workbook');
    }
    if (unpacked > UNPACKED_MAX_BYTES) throw new WorkbookRefused('too_large');
    at += 46 + view.getUint16(at + 28, true) + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
  }
}

/** A cell's text: rich text joined, a formula's result, a date as YYYY-MM-DD. */
function textOf(value: ExcelJS.CellValue): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number') return String(value);
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if ('richText' in value) return value.richText.map((part) => part.text).join('');
  if ('error' in value) return '';
  if ('formula' in value || 'sharedFormula' in value) {
    const result = value.result;
    return result === undefined || typeof result === 'object' ? '' : textOf(result);
  }
  return value.text;
}

function rowsOf(sheet: ExcelJS.Worksheet | undefined): Sheet {
  if (sheet === undefined) return [];
  const headers: string[] = [];
  sheet.getRow(1).eachCell({ includeEmpty: true }, (cell, column) => {
    headers[column] = textOf(cell.value).trim().toLowerCase();
  });
  const rows: Sheet = [];
  const last = Math.min(sheet.rowCount, ROWS_MAX + 1);
  for (let number = 2; number <= last; number += 1) {
    const row: Record<string, string> = {};
    sheet.getRow(number).eachCell({ includeEmpty: false }, (cell, column) => {
      const header = headers[column];
      if (header !== undefined && header !== '') row[header] = textOf(cell.value);
    });
    // Keep empty rows, so row numbers in what is listed match the spreadsheet's.
    rows.push(row);
  }
  return rows;
}

/** Reads an uploaded workbook's sheets, found by name whatever their case. */
export async function readXlsForm(bytes: Uint8Array): Promise<XlsForm> {
  if (bytes.byteLength > XLSX_MAX_BYTES) throw new WorkbookRefused('too_large');
  checkArchive(bytes);
  const workbook = new ExcelJS.Workbook();
  try {
    await workbook.xlsx.load(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer);
  } catch {
    throw new WorkbookRefused('not_a_workbook');
  }
  const named = (name: string) => workbook.worksheets.find((sheet) => sheet.name.trim().toLowerCase() === name);
  const survey = named('survey');
  if (survey === undefined) throw new WorkbookRefused('no_survey');
  return { survey: rowsOf(survey), choices: rowsOf(named('choices')), settings: rowsOf(named('settings')) };
}

function addSheet(workbook: ExcelJS.Workbook, name: string, rows: Sheet, first: string[]): void {
  const headers = [...first];
  for (const row of rows) {
    for (const header of Object.keys(row)) {
      if (!headers.includes(header)) headers.push(header);
    }
  }
  const sheet = workbook.addWorksheet(name);
  sheet.addRow(headers);
  sheet.getRow(1).font = { bold: true };
  for (const row of rows) {
    sheet.addRow(headers.map((header) => row[header] ?? ''));
  }
}

/** Writes a form as an XLSForm workbook; what could not be carried over goes on its own sheet. */
export async function writeXlsForm(form: XlsForm, unsupported: Unsupported[]): Promise<Uint8Array<ArrayBuffer>> {
  const workbook = new ExcelJS.Workbook();
  addSheet(workbook, 'survey', form.survey, ['type', 'name']);
  addSheet(workbook, 'choices', form.choices, ['list_name', 'name']);
  addSheet(workbook, 'settings', form.settings, []);
  if (unsupported.length > 0) {
    addSheet(
      workbook,
      'fieldkit_unsupported',
      unsupported.map((entry) => ({
        sheet: entry.sheet,
        row: entry.row === 0 ? '' : String(entry.row),
        name: entry.name,
        what: entry.what,
      })),
      [],
    );
  }
  const written = await workbook.xlsx.writeBuffer();
  return Uint8Array.from(new Uint8Array(written));
}
