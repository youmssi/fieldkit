// What limits Fieldkit today (DNK-117), against a running instance; measure-limits.sh starts the
// image, measures what Docker sees (size, start, memory) and calls this file twice:
//
//   node scripts/measure-limits.mjs forms <folder>        writes the generated forms, prints FIELDKIT_FORMS
//   node scripts/measure-limits.mjs measure <url> [file]  measures them, writes JSON (stdout by default)
//
// The forms have 10, 100, 500 and 1,000 text questions, ten to a page. For each: the time to read
// its contract and its page, and to submit an answer to every question (the server checks it against
// the contract), with the size of that submission; then the most submissions a second the smallest
// form takes from 16 concurrent callers for 10 seconds, with their latency.
import { Buffer } from 'node:buffer';
import console from 'node:console';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';

export const SIZES = [10, 100, 500, 1000];

/** A form of `questions` required text questions, ten to a page. */
export function form(questions) {
  const keys = Array.from({ length: questions }, (_, i) => `q${i}`);
  const steps = [];
  for (let i = 0; i < questions; i += 10) {
    steps.push({ title: { en: `Page ${i / 10 + 1}`, fr: `Page ${i / 10 + 1}` }, fields: keys.slice(i, i + 10) });
  }
  return {
    type: 'object',
    required: keys,
    'x-donka': { form: { title: { en: `${questions} questions`, fr: `${questions} questions` }, steps } },
    properties: Object.fromEntries(
      keys.map((key, i) => [
        key,
        {
          type: 'string',
          minLength: 1,
          maxLength: 200,
          'x-donka': { label: { en: `Question ${i + 1}`, fr: `Question ${i + 1}` } },
        },
      ]),
    ),
  };
}

/** An answer to every question of a form of `questions` questions. */
export function answers(questions) {
  return Object.fromEntries(Array.from({ length: questions }, (_, i) => [`q${i}`, `answer ${i}`]));
}

/** The value at `share` (0 to 1) of sorted `values`. */
export function percentile(values, share) {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil(share * sorted.length) - 1)];
}

const round = (ms) => Math.round(ms * 10) / 10;

async function timed(url, init) {
  const started = performance.now();
  const response = await globalThis.fetch(url, init);
  const body = await response.text();
  return { status: response.status, ms: performance.now() - started, bytes: body.length };
}

async function submit(base, key, questions) {
  const body = JSON.stringify({ answers: answers(questions) });
  const result = await timed(`${base}/api/forms/${key}/submissions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body,
  });
  return { ...result, sentBytes: Buffer.byteLength(body) };
}

async function measure(base) {
  const forms = [];
  for (const questions of SIZES) {
    const key = `size-${questions}`;
    const contract = await timed(`${base}/api/forms/${key}/contract`);
    const page = await timed(`${base}/f/${key}`);
    const runs = [];
    let last;
    for (let i = 0; i < 5; i += 1) {
      last = await submit(base, key, questions);
      runs.push(last.ms);
    }
    forms.push({
      questions,
      contract: { status: contract.status, ms: round(contract.ms), bytes: contract.bytes },
      page: { status: page.status, ms: round(page.ms) },
      submission: { status: last.status, bytes: last.sentBytes, medianMs: round(percentile(runs, 0.5)) },
    });
  }
  // Throughput on the smallest form.
  const key = `size-${SIZES[0]}`;
  const latencies = [];
  let errors = 0;
  const until = performance.now() + 10_000;
  const caller = async () => {
    while (performance.now() < until) {
      const result = await submit(base, key, SIZES[0]);
      latencies.push(result.ms);
      if (result.status !== 200 && result.status !== 201) errors += 1;
    }
  };
  const started = performance.now();
  await Promise.all(Array.from({ length: 16 }, caller));
  const seconds = (performance.now() - started) / 1000;
  return {
    forms,
    submissions: {
      questions: SIZES[0],
      concurrency: 16,
      seconds: Math.round(seconds * 10) / 10,
      perSecond: Math.round(latencies.length / seconds),
      p50_ms: round(percentile(latencies, 0.5)),
      p95_ms: round(percentile(latencies, 0.95)),
      p99_ms: round(percentile(latencies, 0.99)),
      errors,
    },
  };
}

async function main() {
  const [command, target, file] = process.argv.slice(2);
  if (command === 'forms' && target) {
    mkdirSync(target, { recursive: true });
    const settings = SIZES.map((questions) => {
      writeFileSync(path.join(target, `size-${questions}.json`), JSON.stringify(form(questions)));
      return { key: `size-${questions}`, file: `/forms/size-${questions}.json`, layout: 'pages' };
    });
    console.log(JSON.stringify(settings));
  } else if (command === 'measure' && target) {
    const result = JSON.stringify(await measure(target.replace(/\/$/, '')), null, 2);
    if (file) writeFileSync(file, `${result}\n`);
    else console.log(result);
  } else {
    console.error('usage: measure-limits.mjs forms <folder> | measure <url> [file]');
    process.exit(2);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
