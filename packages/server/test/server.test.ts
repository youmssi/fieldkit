import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { mkdirSync } from 'node:fs';
import { describe, it } from 'node:test';

import { readContract } from '@donka/fieldkit-core';

import {
  app,
  checkContract,
  clientAddress,
  CONTENT_SECURITY_POLICY,
  contentSecurityPolicy,
  ConfigError,
  contractIn,
  decisionsIn,
  keyOf,
  limiter,
  MIN_POSTGRES_MAJOR,
  postgresMajor,
  publicAddress,
  loadConfig,
  referenceCode,
  isPhone,
  runtime,
  studio,
  brandCss,
  contrast,
  FIELDKIT_BRAND,
  forDark,
  readBrand,
  signature,
  webhooks,
  type Config,
  type Fetch,
} from '../src/index.ts';
import { jsonLog } from '../src/log.ts';

const contract = {
  type: 'object',
  required: ['income', 'months'],
  'x-donka': {
    form: {
      title: { en: 'Salary loan', fr: 'Prêt aux salariés' },
      result: {
        field: 'outcome',
        values: {
          approve: {
            outcome: 'favourable',
            text: { en: 'You look eligible.', fr: 'Vous semblez éligible.' },
            documents: [{ en: 'Payslips', fr: 'Bulletins de paie' }],
          },
          decline: { outcome: 'unfavourable' },
        },
      },
    },
  },
  properties: {
    income: { type: 'number', minimum: 0 },
    months: { type: 'integer', minimum: 1, maximum: 36 },
    phone: { type: 'string', 'x-donka': { identifier: true } },
  },
};

// The rules document the Runtime publishes at /api/rules/{project}.
const rulesDocument = {
  paths: {
    '/evaluate/loans/salary.json': {
      post: {
        'x-gorules': { hasInputSchema: true },
        requestBody: {
          content: {
            'application/json': { schema: { properties: { context: contract, trace: { type: 'boolean' } } } },
          },
        },
      },
    },
  },
};

const config: Config = {
  runtime: { url: 'http://runtime.internal', token: 'dnk_rt_secret' },
  studio: null,
  modes: { selfService: true, assisted: null },
  freePlan: false,
  catalogues: [],
  forms: [
    {
      key: 'salary-loan',
      source: { kind: 'donka', project: 'credit', decision: 'loans/salary.json' },
      webhook: null,
      layout: 'questions',
      closed: null,
      embed: [],
    },
  ],
  webhookSecret: null,
  webhookDelaysMs: [0],
  brand: FIELDKIT_BRAND,
  logo: null,
  portal: { headline: null, consent: null, callback: null },
  publicHosts: [],
  customDomains: null,
  host: '127.0.0.1',
  port: 8070,
  rateLimit: 3,
  trustedProxies: [],
  contractTtlMs: 60_000,
  runtimeTimeoutMs: 1_000,
  webDir: null,
  accounts: null,
};

/** A project whose decisions Studio lists, or not, in the organisation's portal. */
function listedContract(title: string, catalogue?: Record<string, unknown>) {
  return {
    type: 'object',
    'x-donka': {
      form: {
        title: { en: title, fr: title },
        result: { field: 'outcome', values: { approve: { outcome: 'favourable' } } },
        ...(catalogue ? { catalogue } : {}),
      },
    },
    properties: { amount: { type: 'number' } },
  };
}

function operation(context: Record<string, unknown>) {
  return {
    post: {
      'x-gorules': { hasInputSchema: true },
      requestBody: { content: { 'application/json': { schema: { properties: { context } } } } },
    },
  };
}

const catalogueDocument = {
  paths: {
    '/evaluate/Personal/Salary_Loan.json': operation(
      listedContract('Salary loan', {
        section: { en: 'Individuals', fr: 'Particuliers' },
        order: 2,
        summary: { en: 'For employees', fr: 'Pour les salariés' },
        minutes: 3,
      }),
    ),
    '/evaluate/sme.json': operation(
      listedContract('Business loan', { section: { en: 'Businesses', fr: 'Entreprises' }, order: 1 }),
    ),
    '/evaluate/internal-score.json': operation(listedContract('Internal score')),
    '/evaluate/no-contract.json': { post: { 'x-gorules': { hasInputSchema: false } } },
  },
};

interface Call {
  url: string;
  headers: Record<string, string>;
  body: unknown;
}

/** An error body without the fields the service standard adds to every error (DNK-116). */
function legacy(body: unknown): unknown {
  const { code, message, requestId, ...rest } = body as Record<string, unknown>;
  assert.equal(typeof code, 'string');
  assert.equal(typeof message, 'string');
  assert.equal(typeof requestId, 'string');
  return rest;
}

function fakeRuntime(decide: (context: Record<string, unknown>) => Response | Promise<Response>) {
  const calls: Call[] = [];
  const fetcher: Fetch = async (input, init) => {
    const url = input instanceof Request ? input.url : input instanceof URL ? input.href : input;
    const headers = (init?.headers ?? {}) as Record<string, string>;
    const body: unknown = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined;
    calls.push({ url, headers, body });
    if (url.endsWith('/api/rules/credit')) {
      return Response.json(rulesDocument);
    }
    if (url.endsWith('/api/rules/retail')) {
      return Response.json(catalogueDocument);
    }
    return decide((body as { context: Record<string, unknown> }).context);
  };
  return { calls, fetcher };
}

function server(decide: Parameters<typeof fakeRuntime>[0], overrides: Partial<Config> = {}) {
  const fake = fakeRuntime(decide);
  const merged = { ...config, ...overrides };
  const logged: string[] = [];
  const log = {
    info: (message: string) => logged.push(message),
    warn: (message: string) => logged.push(message),
  };
  const settings = { url: 'http://runtime.internal', token: 'dnk_rt_secret', contractTtlMs: 60_000, timeoutMs: 1_000 };
  const instance = app({
    config: merged,
    runtime: runtime(settings, fake.fetcher),
    webhooks: null,
    log,
    remote: () => '10.0.0.7',
  });
  return { instance, calls: fake.calls, logged };
}

const decided = (outcome: string) =>
  Response.json(
    { details: { releaseId: 'r1' }, result: { outcome, reason: 'AML list match' } },
    {
      headers: { 'x-decision-id': 'd-1' },
    },
  );

async function submit(
  instance: ReturnType<typeof server>['instance'],
  body: unknown,
  headers: Record<string, string> = {},
) {
  return instance.request('/api/forms/salary-loan/submissions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
}

describe("a Donka project's catalogue", () => {
  it('lists each decision Studio puts in the portal, with its entry, and serves it under a key from its path', async () => {
    const { instance, calls } = server(() => decided('approve'), {
      forms: [],
      catalogues: [{ project: 'retail', webhook: null, layout: 'pages', closed: null, embed: [] }],
    });
    assert.deepEqual(await (await instance.request('/api/forms')).json(), {
      forms: [
        {
          key: 'personal-salary-loan',
          title: { en: 'Salary loan', fr: 'Salary loan' },
          catalogue: {
            section: { en: 'Individuals', fr: 'Particuliers' },
            order: 2,
            summary: { en: 'For employees', fr: 'Pour les salariés' },
            minutes: 3,
          },
          closed: false,
        },
        {
          key: 'sme',
          title: { en: 'Business loan', fr: 'Business loan' },
          catalogue: {
            section: { en: 'Businesses', fr: 'Entreprises' },
            order: 1,
            summary: { en: '', fr: '' },
          },
          closed: false,
        },
      ],
    });
    const served = await instance.request('/api/forms/personal-salary-loan/contract');
    assert.equal(served.status, 200);
    assert.equal(((await served.json()) as { layout: string }).layout, 'pages');
    assert.equal((await instance.request('/api/forms/internal-score/contract')).status, 404);

    const sent = await instance.request('/api/forms/sme/submissions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ answers: { amount: 1000 } }),
    });
    assert.equal(sent.status, 200);
    assert.ok(calls.some((call) => call.url === 'http://runtime.internal/api/projects/retail/evaluate/sme.json'));
    // The rules document is read once and kept for the contract's time to live.
    assert.equal(calls.filter((call) => call.url.endsWith('/api/rules/retail')).length, 1);
  });

  it('keeps a decision set by hand under its own key, and lists the rest', async () => {
    const { instance } = server(() => decided('approve'), {
      forms: [
        {
          key: 'pret',
          source: { kind: 'donka', project: 'retail', decision: 'sme.json' },
          webhook: null,
          layout: 'questions',
          closed: null,
          embed: [],
        },
      ],
      catalogues: [{ project: 'retail', webhook: null, layout: 'questions', closed: null, embed: [] }],
    });
    const { forms } = (await (await instance.request('/api/forms')).json()) as { forms: { key: string }[] };
    assert.deepEqual(
      forms.map((form) => form.key),
      ['pret', 'personal-salary-loan'],
    );
  });

  it('names a decision by its path, in lowercase and dashes', () => {
    assert.equal(keyOf('loans/Salary Loan.json'), 'loans-salary-loan');
    assert.equal(keyOf('pret-salarie.json'), 'pret-salarie');
  });

  it('lists the decisions of a rules document that declare a contract', () => {
    assert.deepEqual(decisionsIn(catalogueDocument), ['Personal/Salary_Loan.json', 'sme.json', 'internal-score.json']);
    assert.deepEqual(decisionsIn(null), []);
  });
});

describe('fieldkit-server', () => {
  it('lists forms by the title the release publishes, and serves their contract', async () => {
    const { instance } = server(() => decided('approve'));
    assert.deepEqual(await (await instance.request('/api/forms')).json(), {
      forms: [
        { key: 'salary-loan', title: { en: 'Salary loan', fr: 'Prêt aux salariés' }, catalogue: null, closed: false },
      ],
    });
    const served = await instance.request('/api/forms/salary-loan/contract');
    assert.equal(served.headers.get('cache-control'), 'no-store');
    assert.deepEqual(await served.json(), {
      contract,
      selfService: true,
      decides: true,
      layout: 'questions',
      closed: null,
    });
    assert.equal((await instance.request('/api/forms/other/contract')).status, 404);
  });

  it('asks the Runtime with its own token and returns only the published wording, with a reference', async () => {
    const { instance, calls } = server(() => decided('approve'));
    const response = await submit(instance, { answers: { income: 450000, months: 24 } });
    assert.equal(response.status, 200);
    const body = (await response.json()) as Record<string, unknown>;
    assert.match(String(body.reference), /^FK-[0-9A-Z]{4}-[0-9A-Z]{4}$/);
    assert.deepEqual(
      { ...body, reference: undefined },
      {
        reference: undefined,
        outcome: 'favourable',
        text: { en: 'You look eligible.', fr: 'Vous semblez éligible.' },
        documents: [{ en: 'Payslips', fr: 'Bulletins de paie' }],
        cost: null,
      },
    );
    const evaluation = calls.find((call) => call.url.includes('/evaluate/'));
    assert.equal(evaluation?.url, 'http://runtime.internal/api/projects/credit/evaluate/loans/salary.json');
    assert.equal(evaluation.headers['X-Access-Token'], 'dnk_rt_secret');
    assert.equal(evaluation.headers['X-Donka-Reference'], body.reference);
    assert.deepEqual(evaluation.body, { context: { income: 450000, months: 24 } });
  });

  it('never passes on a reason the decision returned', async () => {
    const { instance } = server(() => decided('decline'));
    const body = await (await submit(instance, { answers: { income: 1, months: 12 } })).text();
    assert.equal(body.includes('AML'), false);
    assert.equal((JSON.parse(body) as { outcome: string }).outcome, 'unfavourable');
  });

  it("refuses answers the contract refuses, and fields the applicant's form does not ask", async () => {
    const { instance, calls } = server(() => decided('approve'));
    const invalid = await submit(instance, { answers: { income: 10, months: 48 } });
    assert.equal(invalid.status, 422);
    assert.deepEqual(legacy(await invalid.json()), {
      error: 'invalid_answers',
      problems: [{ path: 'months', keyword: 'maximum' }],
    });
    assert.equal((await submit(instance, { answers: { income: 10, months: 12, phone: '620000000' } })).status, 400);
    assert.equal((await submit(instance, { answers: { income: { nested: 1 } } })).status, 400);
    assert.equal(
      calls.some((call) => call.url.includes('/evaluate/')),
      false,
    );
  });

  it('refuses an automated submission that fills the hidden field', async () => {
    const { instance, calls } = server(() => decided('approve'));
    const response = await submit(instance, { answers: { income: 1, months: 1 }, website: 'http://spam' });
    assert.equal(response.status, 400);
    assert.equal(
      calls.some((call) => call.url.includes('/evaluate/')),
      false,
    );
  });

  it('limits submissions per client and says when to retry', async () => {
    const { instance } = server(() => decided('approve'));
    for (let index = 0; index < 3; index += 1) {
      assert.equal((await submit(instance, { answers: { income: 1, months: 1 } })).status, 200);
    }
    const limited = await submit(instance, { answers: { income: 1, months: 1 } });
    assert.equal(limited.status, 429);
    assert.ok(Number(limited.headers.get('retry-after')) > 0);
  });

  it('keeps the answers safe and says so when the Runtime is down or refuses', async () => {
    const down = server(() => new Response('', { status: 503 }));
    assert.deepEqual(legacy(await (await submit(down.instance, { answers: { income: 1, months: 1 } })).json()), {
      error: 'unavailable',
    });
    const refused = server(() => new Response('{}', { status: 422 }));
    assert.equal((await submit(refused.instance, { answers: { income: 1, months: 1 } })).status, 422);
  });
});

const contactContract = {
  type: 'object',
  required: ['name', 'email'],
  'x-donka': { form: { title: { en: 'Contact us', fr: 'Contactez-nous' } } },
  properties: {
    name: { type: 'string', minLength: 1, 'x-donka': { label: { en: 'Name', fr: 'Nom' } } },
    email: { type: 'string', format: 'email', 'x-donka': { label: { en: 'Email', fr: 'E-mail' }, identifier: true } },
  },
};

describe('a form from a file, with a webhook', () => {
  function standalone(
    receive: (request: Request) => Response | Promise<Response>,
    delaysMs = [0],
    consent: Config['portal']['consent'] = null,
  ) {
    const received: { body: string; signature: string | null }[] = [];
    const logged: { message: string; fields?: Record<string, unknown> }[] = [];
    const log = {
      info: (message: string, fields?: Record<string, unknown>) => logged.push({ message, fields }),
      warn: (message: string, fields?: Record<string, unknown>) => logged.push({ message, fields }),
    };
    const fetcher: Fetch = async (input, init) => {
      const request = new Request(input, init);
      received.push({ body: await request.clone().text(), signature: request.headers.get('fieldkit-signature') });
      return receive(request);
    };
    const delivery = webhooks({ secret: 'whsec', delaysMs, timeoutMs: 1_000 }, log, fetcher, () => 1_700_000_000_000);
    const instance = app({
      config: {
        ...config,
        runtime: null,
        forms: [
          {
            key: 'contact',
            source: { kind: 'file', path: 'contact.json', contract: contactContract },
            webhook: 'https://hooks.example.org/fieldkit',
            layout: 'pages',
            closed: null,
            embed: [],
          },
        ],
        webhookSecret: 'whsec',
        portal: { headline: null, consent, callback: null },
      },
      runtime: null,
      webhooks: delivery,
      log,
      remote: () => '10.0.0.8',
    });
    return { instance, received, logged, delivery };
  }

  async function send(
    instance: ReturnType<typeof standalone>['instance'],
    answers: Record<string, unknown>,
    consent?: boolean,
  ) {
    return instance.request('/api/forms/contact/submissions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ answers, consent }),
    });
  }

  it('takes answers only with the consent the portal asks, and passes on when and to what words', async () => {
    const words = { en: 'I agree.', fr: 'J’accepte.' };
    const { instance, received, delivery } = standalone(() => new Response('', { status: 204 }), [0], words);
    const refused = await send(instance, { name: 'Awa', email: 'awa@example.org' });
    assert.equal(refused.status, 400);
    assert.deepEqual(legacy(await refused.json()), { error: 'consent_required' });
    assert.equal((await send(instance, { name: 'Awa', email: 'awa@example.org' }, false)).status, 400);

    assert.equal((await send(instance, { name: 'Awa', email: 'awa@example.org' }, true)).status, 200);
    await delivery.settled();
    assert.equal(received.length, 1);
    const sent = JSON.parse(received[0]?.body ?? '{}') as { consent: { at: string; text: unknown } };
    assert.deepEqual(sent.consent.text, words);
    assert.ok(!Number.isNaN(Date.parse(sent.consent.at)));
  });

  it('serves the form with no Runtime, asks every field, and answers with a reference only', async () => {
    const { instance, received, delivery } = standalone(() => new Response('', { status: 204 }));
    assert.deepEqual(await (await instance.request('/api/forms')).json(), {
      forms: [{ key: 'contact', title: { en: 'Contact us', fr: 'Contactez-nous' }, catalogue: null, closed: false }],
    });
    assert.deepEqual(await (await instance.request('/api/forms/contact/contract')).json(), {
      contract: contactContract,
      selfService: false,
      decides: false,
      layout: 'pages',
      closed: null,
    });
    const invalid = await send(instance, { name: 'Awa', email: 'not-an-email' });
    assert.equal(invalid.status, 422);

    const response = await send(instance, { name: 'Awa', email: 'awa@example.org' });
    assert.equal(response.status, 200);
    const body = (await response.json()) as Record<string, unknown>;
    assert.deepEqual(Object.keys(body), ['reference']);

    await delivery.settled();
    assert.equal(received.length, 1);
    const sent = JSON.parse(received[0]?.body ?? '{}') as Record<string, unknown>;
    assert.equal(sent.form, 'contact');
    assert.equal(sent.reference, body.reference);
    assert.equal(sent.outcome, null);
    assert.deepEqual(sent.answers, { name: 'Awa', email: 'awa@example.org' });
    assert.equal(sent.consent, null);
    const [only] = received;
    assert.ok(only);
    assert.equal(only.signature, signature('whsec', only.body, 1_700_000_000));
    assert.match(received[0]?.signature ?? '', /^t=1700000000,v1=[0-9a-f]{64}$/);
  });

  it('retries a failed delivery after each wait, logs every attempt, and gives up in the log', async () => {
    let calls = 0;
    const flaky = standalone(() => {
      calls += 1;
      return new Response('', { status: calls < 3 ? 502 : 200 });
    }, [0, 1, 1]);
    const first = await send(flaky.instance, { name: 'Awa', email: 'awa@example.org' });
    assert.equal(first.status, 200);
    await flaky.delivery.settled();
    assert.equal(flaky.received.length, 3);
    assert.deepEqual(
      flaky.logged.filter((line) => line.message.startsWith('webhook')).map((line) => line.message),
      ['webhook delivery failed', 'webhook delivery failed', 'webhook delivered'],
    );

    const down = standalone(() => {
      throw new Error('connection refused');
    }, [0, 1]);
    assert.equal((await send(down.instance, { name: 'Awa', email: 'awa@example.org' })).status, 200);
    await down.delivery.settled();
    assert.equal(down.logged.at(-1)?.message, 'webhook delivery abandoned');
    assert.equal(down.logged.at(-1)?.fields?.attempts, 2);
  });
});

describe('the brand', () => {
  it("serves Fieldkit's own brand when none is set: no theme variables replaced", async () => {
    const { instance } = server(() => decided('approve'));
    assert.deepEqual(await (await instance.request('/api/brand')).json(), {
      name: { en: 'Fieldkit', fr: 'Fieldkit' },
      logo: null,
      appearance: 'device',
      headline: null,
      consent: null,
      callback: null,
      freePlan: false,
    });
    const css = await instance.request('/brand.css');
    assert.equal(css.headers.get('content-type'), 'text/css; charset=utf-8');
    assert.equal(await css.text(), '');
    assert.equal((await instance.request('/brand/logo')).status, 404);
  });

  it('tells the page when the service runs on a free plan', async () => {
    const { instance } = server(() => decided('approve'), { freePlan: true });
    assert.equal(((await (await instance.request('/api/brand')).json()) as { freePlan: boolean }).freePlan, true);
  });

  it("turns an organisation's brand into theme variables, readable in light and dark", async () => {
    const brand = readBrand({ name: 'Banque Démo', primary: '#00529B', font: 'inter', radius: 1 });
    assert.deepEqual(brand.name, { en: 'Banque Démo', fr: 'Banque Démo' });
    const css = brandCss(brand);
    assert.match(css, /html:root \{[^}]*--primary: #00529b;[^}]*--primary-foreground: #ffffff;/);
    assert.match(css, /--font-sans: 'Inter Variable'/);
    assert.match(css, /--radius: 1rem/);
    // The bank's dark blue is lightened for dark mode until it stands out (3:1) and its text reads (4.5:1).
    const dark = forDark('#00529b');
    assert.notEqual(dark, '#00529b');
    assert.ok(contrast(dark, '#0d1113') >= 3);
    assert.match(css, new RegExp(`html.dark \\{[^}]*--primary: ${dark};`));

    const svg = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"/>');
    const { instance } = server(() => decided('approve'), { brand, logo: { body: svg, type: 'image/svg+xml' } });
    assert.equal(((await (await instance.request('/api/brand')).json()) as { logo: string }).logo, '/brand/logo');
    const logo = await instance.request('/brand/logo');
    assert.equal(logo.headers.get('content-type'), 'image/svg+xml');
    assert.match(logo.headers.get('content-security-policy') ?? '', /sandbox/);
  });

  it('refuses a colour people could not read, and says why', () => {
    assert.throws(() => readBrand({ name: 'Jaune', primary: '#ffd400' }), /too light to stand out on a white page/);
    assert.throws(() => readBrand({ name: 'Gris', primary: '#777777' }), /no text colour reaches 4\.5:1/);
    assert.throws(() => readBrand({ name: 'X', primaryDark: '#101010' }), /too dark to stand out in dark mode/);
    assert.throws(() => readBrand({ name: 'X', primary: 'blue' }), /#rrggbb/);
    assert.throws(() => readBrand({ name: 'X', font: 'comic' }), /font: one of system, inter/);
    assert.throws(() => readBrand({ primary: '#00529b' }), /name: required/);
    // A light-only brand may use a colour that would not stand out in dark mode.
    assert.equal(readBrand({ name: 'X', primary: '#00529b', appearance: 'light' }).appearance, 'light');
  });

  it('reads the brand and logo from the settings, naming a wrong one', () => {
    const folder = mkdtempSync(join(tmpdir(), 'fieldkit-brand-'));
    const file = join(folder, 'logo.svg');
    writeFileSync(file, '<svg xmlns="http://www.w3.org/2000/svg"/>');
    const env = {
      FIELDKIT_FORMS: JSON.stringify([{ key: 'contact', file: writeContact(folder) }]),
      FIELDKIT_BRAND: '{"name":"Banque Démo","primary":"#00529b"}',
      FIELDKIT_BRAND_LOGO_FILE: file,
    };
    const loaded = loadConfig(env);
    assert.equal(loaded.brand.primary, '#00529b');
    assert.equal(loaded.logo?.type, 'image/svg+xml');
    assert.equal(
      loadConfig({ ...env, FIELDKIT_BRAND: undefined, FIELDKIT_BRAND_LOGO_FILE: undefined }).brand,
      FIELDKIT_BRAND,
    );
    assert.throws(
      () => loadConfig({ ...env, FIELDKIT_BRAND: '{"name":"X","primary":"#ffd400"}' }),
      /FIELDKIT_BRAND\.primary/,
    );
    assert.throws(
      () => loadConfig({ ...env, FIELDKIT_BRAND_LOGO_FILE: join(folder, 'logo.gif') }),
      /FIELDKIT_BRAND_LOGO_FILE/,
    );
  });
});

function writeContact(folder: string): string {
  const file = join(folder, 'contact.json');
  writeFileSync(file, JSON.stringify(contactContract));
  return file;
}

describe('contractIn', () => {
  it('reads the declared contract, and nothing when the decision declares none', () => {
    assert.deepEqual(contractIn(rulesDocument, 'loans/salary.json'), contract);
    assert.equal(contractIn(rulesDocument, 'other.json'), null);
    const undeclared = structuredClone(rulesDocument);
    undeclared.paths['/evaluate/loans/salary.json'].post['x-gorules'].hasInputSchema = false;
    assert.equal(contractIn(undeclared, 'loans/salary.json'), null);
  });
});

describe('limits', () => {
  it('reads the forwarded client only from a trusted proxy', () => {
    assert.equal(clientAddress('10.0.0.1', '1.2.3.4', []), '10.0.0.1');
    assert.equal(clientAddress('10.0.0.1', '1.2.3.4, 10.0.0.2', ['10.0.0.1', '10.0.0.2']), '1.2.3.4');
  });

  it('opens a new window after a minute', () => {
    let now = 0;
    const budget = limiter(1, () => now);
    assert.equal(budget.take('a'), 0);
    assert.equal(budget.take('a'), 60);
    assert.equal(budget.take('b'), 0);
    now = 60_000;
    assert.equal(budget.take('a'), 0);
  });

  it('issues readable, distinct reference codes', () => {
    const codes = new Set(Array.from({ length: 200 }, referenceCode));
    assert.equal(codes.size, 200);
    for (const code of codes) {
      assert.match(code, /^FK-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/);
    }
  });
});

describe("Studio's intake route (DNK-93)", () => {
  const CALL_ME = { en: 'Call me back on this number.', fr: 'Rappelez-moi à ce numéro.' };

  function withStudio(answer: (attempt: number) => Response | Promise<Response>, delaysMs = [0], callback = CALL_ME) {
    const runtimeFake = fakeRuntime(() => decided('approve'));
    const sent: Call[] = [];
    const logged: { message: string; fields?: Record<string, unknown> }[] = [];
    const log = {
      info: (message: string, fields?: Record<string, unknown>) => logged.push({ message, fields }),
      warn: (message: string, fields?: Record<string, unknown>) => logged.push({ message, fields }),
    };
    const fetcher: Fetch = async (input, init) => {
      const url = input instanceof Request ? input.url : input instanceof URL ? input.href : input;
      sent.push({
        url,
        headers: (init?.headers ?? {}) as Record<string, string>,
        body: JSON.parse(typeof init?.body === 'string' ? init.body : 'null'),
      });
      return answer(sent.length);
    };
    const intake = studio(
      { url: 'http://studio.internal/', token: 'dnk_log_secret', delaysMs, timeoutMs: 1_000 },
      log,
      fetcher,
    );
    const instance = app({
      config: {
        ...config,
        studio: { url: 'http://studio.internal', token: 'dnk_log_secret' },
        portal: {
          headline: null,
          consent: { en: 'We use your answers.', fr: 'Nous utilisons vos réponses.' },
          callback,
        },
      },
      runtime: runtime(
        { url: 'http://runtime.internal', token: 'dnk_rt_secret', contractTtlMs: 60_000, timeoutMs: 1_000 },
        runtimeFake.fetcher,
      ),
      webhooks: null,
      studio: intake,
      log,
      remote: () => '10.0.0.9',
    });
    return { instance, sent, logged, intake };
  }

  const receipt = () =>
    Response.json({ id: 'q-1', link: 'https://studio.bank.example/en/projects/request/?p=credit&r=q-1' });

  it('sends each decided request to Studio with its token, the release, the decision and the consent', async () => {
    const { instance, sent, logged } = withStudio(receipt);
    const response = await submit(instance, { answers: { income: 450000, months: 24 }, consent: true });
    assert.equal(response.status, 200);
    const body = (await response.json()) as Record<string, unknown>;
    assert.equal(body.studio, undefined, 'the applicant is not shown Studio');
    assert.equal(sent.length, 1);
    const [first] = sent;
    assert.ok(first);
    assert.equal(first.url, 'http://studio.internal/api/v1/intake/requests');
    assert.equal(first.headers.Authorization, 'Bearer dnk_log_secret');
    const request = first.body as Record<string, unknown>;
    assert.deepEqual(
      { ...request, consent: undefined },
      {
        releaseId: 'r1',
        decisionKey: 'loans/salary',
        decisionId: 'd-1',
        reference: body.reference,
        mode: 'self_service',
        answers: { income: 450000, months: 24 },
        result: { outcome: 'approve', reason: 'AML list match' },
        consent: undefined,
        agent: null,
        locale: 'en',
        // The result shown, and no branch: this form asks for none (DNK-81).
        outcome: 'favourable',
        branch: null,
      },
    );
    assert.deepEqual((request.consent as Record<string, unknown>).text, {
      en: 'We use your answers.',
      fr: 'Nous utilisons vos réponses.',
    });
    assert.ok(logged.some((entry) => entry.message === 'request received by Studio' && entry.fields?.id === 'q-1'));
  });

  it('keeps a request Studio could not take and sends it again with the same reference', async () => {
    const { instance, sent, logged, intake } = withStudio(
      (attempt) => (attempt < 3 ? new Response('down', { status: 503 }) : receipt()),
      [1, 1, 1],
    );
    const response = await submit(instance, { answers: { income: 450000, months: 24 }, consent: true });
    assert.equal(response.status, 200, 'the applicant gets the decision while Studio is down');
    await intake.settled();
    assert.equal(sent.length, 3);
    assert.equal(new Set(sent.map((call) => (call.body as { reference: string }).reference)).size, 1);
    assert.ok(logged.some((entry) => entry.message === 'request received by Studio' && entry.fields?.attempt === 3));
  });

  it('gives up after the last wait, and at once when Studio refuses the request for good', async () => {
    const down = withStudio(() => Promise.reject(new Error('connection refused')), [1]);
    await submit(down.instance, { answers: { income: 450000, months: 24 }, consent: true });
    await down.intake.settled();
    assert.equal(down.sent.length, 2);
    assert.ok(down.logged.some((entry) => entry.message === 'request to Studio abandoned'));

    const refused = withStudio(() => Response.json({ code: 'RELEASE_NOT_PUBLISHED' }, { status: 422 }), [1]);
    await submit(refused.instance, { answers: { income: 450000, months: 24 }, consent: true });
    await refused.intake.settled();
    assert.equal(refused.sent.length, 1);
    assert.ok(
      refused.logged.some(
        (entry) => entry.message === 'Studio refused the request' && entry.fields?.code === 'RELEASE_NOT_PUBLISHED',
      ),
    );

    const odd = withStudio(() => Response.json({ ok: true }), []);
    await submit(odd.instance, { answers: { income: 450000, months: 24 }, consent: true });
    await odd.intake.settled();
    assert.ok(odd.logged.some((entry) => entry.message === 'Studio answered without a receipt'));
    assert.ok(odd.logged.some((entry) => entry.message === 'request to Studio abandoned'));
  });
});

describe('a call back after the result (DNK-80)', () => {
  const CALL_ME = { en: 'Call me back on this number.', fr: 'Rappelez-moi à ce numéro.' };

  function withStudio(callback: { en: string; fr: string } | null, answer: () => Response | Promise<Response>) {
    const runtimeFake = fakeRuntime(() => decided('approve'));
    let address = 0;
    const sent: Call[] = [];
    const logged: { message: string; fields?: Record<string, unknown> }[] = [];
    const log = {
      info: (message: string, fields?: Record<string, unknown>) => logged.push({ message, fields }),
      warn: (message: string, fields?: Record<string, unknown>) => logged.push({ message, fields }),
    };
    const fetcher: Fetch = async (input, init) => {
      const url = input instanceof Request ? input.url : input instanceof URL ? input.href : input;
      sent.push({
        url,
        headers: (init?.headers ?? {}) as Record<string, string>,
        body: JSON.parse(typeof init?.body === 'string' ? init.body : 'null'),
      });
      return url.endsWith('/intake/requests')
        ? Response.json({ id: 'q-1', link: 'https://studio.bank.example/r/q-1' })
        : answer();
    };
    const instance = app({
      config: {
        ...config,
        studio: { url: 'http://studio.internal', token: 'dnk_log_secret' },
        portal: { headline: null, consent: null, callback },
      },
      runtime: runtime(
        { url: 'http://runtime.internal', token: 'dnk_rt_secret', contractTtlMs: 60_000, timeoutMs: 1_000 },
        runtimeFake.fetcher,
      ),
      webhooks: null,
      studio: studio(
        { url: 'http://studio.internal', token: 'dnk_log_secret', delaysMs: [], timeoutMs: 1_000 },
        log,
        fetcher,
      ),
      log,
      // Each call from its own address: the request limit is tested on its own.
      remote: () => `10.0.1.${String((address += 1))}`,
    });
    const leave = (reference: string, body: unknown) =>
      instance.request(`/api/forms/salary-loan/submissions/${reference}/callback`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
    return { instance, sent, logged, leave };
  }

  it('offers a call back with the result, and sends the number with its consent to Studio only', async () => {
    const { instance, sent, logged, leave } = withStudio(CALL_ME, () => new Response(null, { status: 204 }));
    const decided = await submit(instance, { answers: { income: 450000, months: 24 } });
    const body = (await decided.json()) as { reference: string; callback?: unknown };
    assert.deepEqual(body.callback, CALL_ME);

    const kept = await leave(body.reference, { phone: ' +224 620 12 34 56 ', consent: true });
    assert.equal(kept.status, 200);
    assert.deepEqual(await kept.json(), { kept: true });
    const call = sent.find((entry) => entry.url === 'http://studio.internal/api/v1/intake/callbacks');
    assert.ok(call);
    assert.equal(call.headers.Authorization, 'Bearer dnk_log_secret');
    const sentBody = call.body as { reference: string; phone: string; consent: { at: string; text: unknown } };
    assert.equal(sentBody.reference, body.reference);
    assert.equal(sentBody.phone, '+224 620 12 34 56');
    assert.deepEqual(sentBody.consent.text, CALL_ME);
    assert.ok(!Number.isNaN(Date.parse(sentBody.consent.at)));
    // The number is never written to the logs.
    assert.equal(JSON.stringify(logged).includes('620'), false);
  });

  it('takes no number without the consent ticked, nor one that is not a number', async () => {
    const { sent, leave } = withStudio(CALL_ME, () => new Response(null, { status: 204 }));
    assert.deepEqual(legacy(await (await leave('FK-1', { phone: '+224 620 12 34 56' })).json()), {
      error: 'consent_required',
    });
    for (const phone of ['12', 'call me', '+224 620 12 34 56 78 90 12']) {
      const refused = await leave('FK-1', { phone, consent: true });
      assert.equal(refused.status, 400, phone);
      assert.deepEqual(legacy(await refused.json()), { error: 'invalid_phone' });
    }
    const bot = await leave('FK-1', { phone: '+224 620 12 34 56', consent: true, website: 'x' });
    assert.equal(bot.status, 400);
    assert.equal(sent.filter((entry) => entry.url.endsWith('/callbacks')).length, 0);
  });

  it("passes on Studio's answer: unknown request, a number already left, or out of reach", async () => {
    for (const [status, expected, code] of [
      [404, 404, 'not_found'],
      [409, 409, 'taken'],
      [400, 400, 'invalid_phone'],
      [503, 503, 'unavailable'],
    ] as const) {
      const { leave } = withStudio(CALL_ME, () => Response.json({}, { status }));
      const answer = await leave('FK-1', { phone: '+224 620 12 34 56', consent: true });
      assert.equal(answer.status, expected);
      assert.deepEqual(legacy(await answer.json()), { error: code });
    }
    const down = withStudio(CALL_ME, () => Promise.reject(new Error('connection refused')));
    assert.equal((await down.leave('FK-1', { phone: '+224 620 12 34 56', consent: true })).status, 503);
  });

  it('offers no call back when the portal sets no consent for it', async () => {
    const { instance, leave } = withStudio(null, () => new Response(null, { status: 204 }));
    const decided = (await (await submit(instance, { answers: { income: 450000, months: 24 } })).json()) as Record<
      string,
      unknown
    >;
    assert.equal(decided.callback, undefined);
    assert.equal((await leave(String(decided.reference), { phone: '+224 620 12 34 56', consent: true })).status, 404);
  });

  it('reads a phone number as Studio does', () => {
    for (const phone of ['+224 620 12 34 56', '620123456', '(022) 41-12.34']) {
      assert.equal(isPhone(phone), true, phone);
    }
    for (const phone of ['12345', '+224 abc', '++224620123456', '1234567890123456']) {
      assert.equal(isPhone(phone), false, phone);
    }
  });

  it('reads the call-back consent from FIELDKIT_PORTAL', () => {
    const base = {
      FIELDKIT_RUNTIME_URL: 'http://runtime:8080/',
      FIELDKIT_RUNTIME_TOKEN: 'dnk_rt_x',
      FIELDKIT_FORMS: '[{"key":"salary-loan","project":"credit","decision":"salary.json"}]',
    };
    const loaded = loadConfig({ ...base, FIELDKIT_PORTAL: JSON.stringify({ callback: CALL_ME }) });
    assert.deepEqual(loaded.portal.callback, CALL_ME);
    assert.throws(() => loadConfig({ ...base, FIELDKIT_PORTAL: '{"callback":3}' }), /FIELDKIT_PORTAL\.callback/);
  });
});

describe('loadConfig', () => {
  it('sends requests to Studio only for forms from Donka, with a token (DNK-93)', () => {
    const donka = {
      FIELDKIT_RUNTIME_URL: 'http://runtime:8080/',
      FIELDKIT_RUNTIME_TOKEN: 'dnk_rt_x',
      FIELDKIT_FORMS: '[{"key":"salary-loan","project":"credit","decision":"salary.json"}]',
    };
    assert.equal(loadConfig(donka).studio, null);
    assert.deepEqual(
      loadConfig({ ...donka, FIELDKIT_STUDIO_URL: 'https://studio.internal/', FIELDKIT_STUDIO_TOKEN: 'dnk_log_x' })
        .studio,
      { url: 'https://studio.internal', token: 'dnk_log_x' },
    );
    assert.throws(
      () => loadConfig({ ...donka, FIELDKIT_STUDIO_URL: 'studio.internal' }),
      /FIELDKIT_STUDIO_URL: an http/,
    );
    assert.throws(
      () => loadConfig({ ...donka, FIELDKIT_STUDIO_URL: 'https://studio.internal' }),
      /FIELDKIT_STUDIO_TOKEN/,
    );
    assert.throws(
      () =>
        loadConfig({
          FIELDKIT_FORMS: JSON.stringify([
            { key: 'contact', file: writeContact(mkdtempSync(join(tmpdir(), 'fieldkit-studio-'))) },
          ]),
          FIELDKIT_STUDIO_URL: 'https://studio.internal',
        }),
      /FIELDKIT_STUDIO_URL: Studio receives/,
    );
  });

  const env = {
    FIELDKIT_RUNTIME_URL: 'http://runtime:8080/',
    FIELDKIT_RUNTIME_TOKEN: 'dnk_rt_x',
    FIELDKIT_FORMS: '[{"key":"salary-loan","project":"credit","decision":"salary.json"}]',
  };

  it('turns on owners’ own domains with a target, which needs the accounts database (DNK-99)', () => {
    assert.equal(loadConfig(env).customDomains, null);
    assert.throws(
      () => loadConfig({ ...env, FIELDKIT_CUSTOM_DOMAINS_TARGET: 'portals.fieldkit.example' }),
      /FIELDKIT_CUSTOM_DOMAINS_TARGET: needs FIELDKIT_DATABASE_URL/,
    );
    const hosted = {
      ...env,
      FIELDKIT_DATABASE_URL: 'postgres://fieldkit@db/fieldkit',
      FIELDKIT_AUTH_SECRET: 'a-secret-that-is-long-enough-for-sessions',
      FIELDKIT_PUBLIC_URL: 'https://forms.example.org',
      FIELDKIT_SMTP_URL: 'smtp://mail:25',
      FIELDKIT_MAIL_FROM: 'forms@example.org',
    };
    assert.deepEqual(
      loadConfig({ ...hosted, FIELDKIT_CUSTOM_DOMAINS_TARGET: 'Portals.Fieldkit.Example' }).customDomains,
      {
        target: 'portals.fieldkit.example',
      },
    );
    assert.throws(
      () => loadConfig({ ...hosted, FIELDKIT_CUSTOM_DOMAINS_TARGET: 'portals.example:443' }),
      /FIELDKIT_CUSTOM_DOMAINS_TARGET: "portals.example:443" is not a domain name/,
    );
  });

  it('reads the settings with safe defaults: localhost, 20 submissions a minute', () => {
    const loaded = loadConfig(env);
    assert.equal(loaded.runtime?.url, 'http://runtime:8080');
    assert.deepEqual(loaded.forms[0]?.source, { kind: 'donka', project: 'credit', decision: 'salary.json' });
    assert.equal(loaded.webhookSecret, null);
    assert.equal(loaded.host, '127.0.0.1');
    assert.equal(loaded.rateLimit, 20);
    assert.deepEqual(loaded.trustedProxies, []);
  });

  it('reads the token from a file, never from both places', () => {
    const file = join(mkdtempSync(join(tmpdir(), 'fieldkit-')), 'token');
    writeFileSync(file, 'dnk_rt_from_file\n');
    const withFile = { ...env, FIELDKIT_RUNTIME_TOKEN: undefined, FIELDKIT_RUNTIME_TOKEN_FILE: file };
    assert.equal(loadConfig(withFile).runtime?.token, 'dnk_rt_from_file');
    assert.throws(() => loadConfig({ ...env, FIELDKIT_RUNTIME_TOKEN_FILE: file }), /not both/);
  });

  it("accepts the first release's FIELDKIT_PRODUCTS", () => {
    const loaded = loadConfig({ ...env, FIELDKIT_FORMS: undefined, FIELDKIT_PRODUCTS: env.FIELDKIT_FORMS });
    assert.equal(loaded.forms[0]?.key, 'salary-loan');
  });

  it('needs no Runtime for forms from files, and a signing key once a form has a webhook', () => {
    const file = join(mkdtempSync(join(tmpdir(), 'fieldkit-form-')), 'contact.json');
    writeFileSync(file, JSON.stringify(contactContract));
    const forms = JSON.stringify([{ key: 'contact', file, webhook: 'https://hooks.example.org/fieldkit' }]);
    assert.throws(() => loadConfig({ FIELDKIT_FORMS: forms }), /FIELDKIT_WEBHOOK_SECRET/);
    const loaded = loadConfig({ FIELDKIT_FORMS: forms, FIELDKIT_WEBHOOK_SECRET: 'whsec' });
    assert.equal(loaded.runtime, null);
    assert.equal(loaded.webhookSecret, 'whsec');
    assert.deepEqual(loaded.webhookDelaysMs, [0, 5_000, 30_000, 120_000, 600_000]);
    assert.deepEqual(loaded.forms[0]?.source, { kind: 'file', path: file, contract: contactContract });
    assert.equal(loaded.forms[0].layout, null);
    writeFileSync(file, '{"type":"array"}');
    assert.throws(() => loadConfig({ FIELDKIT_FORMS: forms, FIELDKIT_WEBHOOK_SECRET: 'whsec' }), /\.file:/);
  });

  it("lists a Donka project's catalogue, which needs the Runtime", () => {
    const forms = '[{"catalogue":"retail","layout":"pages"}]';
    assert.throws(() => loadConfig({ FIELDKIT_FORMS: forms }), /FIELDKIT_RUNTIME_URL/);
    const loaded = loadConfig({ ...env, FIELDKIT_FORMS: forms });
    assert.deepEqual(loaded.forms, []);
    assert.deepEqual(loaded.catalogues, [
      { project: 'retail', webhook: null, layout: 'pages', closed: null, embed: [] },
    ]);
    assert.throws(
      () => loadConfig({ ...env, FIELDKIT_FORMS: '[{"catalogue":"retail","key":"loans"}]' }),
      /a catalogue lists its own forms/,
    );
    assert.throws(() => loadConfig({ ...env, FIELDKIT_FORMS: '[{"catalogue":""}]' }), /\.catalogue:/);
  });

  it('stops on a missing or malformed setting, naming it', () => {
    assert.throws(() => loadConfig({ ...env, FIELDKIT_RUNTIME_URL: undefined }), ConfigError);
    assert.throws(() => loadConfig({ ...env, FIELDKIT_FORMS: '[{"key":"Bad Key"}]' }), /key/);
    assert.throws(() => loadConfig({ ...env, FIELDKIT_FORMS: '[{"key":"a"}]' }), /file, or a Donka project/);
    assert.throws(
      () => loadConfig({ ...env, FIELDKIT_PRODUCTS: env.FIELDKIT_FORMS }),
      /FIELDKIT_FORMS or FIELDKIT_PRODUCTS/,
    );
    assert.throws(
      () =>
        loadConfig({
          ...env,
          FIELDKIT_FORMS: '[{"key":"a","project":"p","decision":"d.json","layout":"wizard"}]',
        }),
      /\.layout:/,
    );
    assert.throws(() => loadConfig({ ...env, FIELDKIT_RATE_LIMIT: '0' }), /FIELDKIT_RATE_LIMIT/);
    assert.throws(() => loadConfig({ ...env, FIELDKIT_LISTEN: 'nowhere' }), /FIELDKIT_LISTEN/);
  });
});

describe('the page', () => {
  function withPage() {
    const folder = mkdtempSync(join(tmpdir(), 'fieldkit-page-'));
    mkdirSync(join(folder, 'assets'));
    writeFileSync(join(folder, 'index.html'), '<!doctype html><title>Fieldkit</title>');
    writeFileSync(join(folder, 'assets', 'index-1.js'), 'console.log(1)');
    writeFileSync(join(tmpdir(), 'secret.txt'), 'outside');
    return server(() => decided('approve'), { webDir: folder }).instance;
  }

  it('serves the page on any path outside the API, with a strict content security policy', async () => {
    const instance = withPage();
    for (const path of ['/', '/fr', '/products/salary-loan']) {
      const response = await instance.request(path);
      assert.equal(response.status, 200);
      assert.equal(response.headers.get('content-type'), 'text/html; charset=utf-8');
      assert.equal(response.headers.get('content-security-policy'), CONTENT_SECURITY_POLICY);
      assert.equal(response.headers.get('x-frame-options'), 'DENY');
      assert.equal(response.headers.get('cache-control'), 'no-store');
    }
    assert.match(CONTENT_SECURITY_POLICY, /script-src 'self';/);
  });

  it('caches built assets and reads nothing outside the page folder', async () => {
    const instance = withPage();
    const asset = await instance.request('/assets/index-1.js');
    assert.equal(asset.status, 200);
    assert.equal(asset.headers.get('cache-control'), 'public, max-age=31536000, immutable');
    assert.equal((await instance.request('/assets/missing.js')).status, 404);
    assert.equal((await instance.request('/assets/..%2F..%2Fsecret.txt')).status, 404);
    assert.equal((await instance.request('/api/health')).status, 200);
  });
});

describe('checkContract', () => {
  it('applies every keyword of the contract, including those a form does not draw', () => {
    const strict = {
      type: 'object',
      required: ['code'],
      properties: { code: { type: 'string', pattern: '^[0-9]{3}$' } },
    };
    assert.deepEqual(checkContract(strict, { code: '12a' }), [{ path: 'code', keyword: 'pattern' }]);
    assert.deepEqual(checkContract(strict, { code: '123' }), []);
    assert.deepEqual(checkContract(strict, {}), [{ path: 'code', keyword: 'required' }]);
  });
});

describe('a question asked only for some answers (DNK-102)', () => {
  const conditional = {
    type: 'object',
    required: ['status'],
    properties: {
      status: { type: 'string', enum: ['employed', 'retired'] },
      employer: { type: 'string', 'x-donka': { when: { field: 'status', equals: 'employed' } } },
    },
    allOf: [
      { if: { required: ['status'], properties: { status: { const: 'employed' } } }, then: { required: ['employer'] } },
    ],
  };

  it('is required by the full check while asked, and its answer is left out once it is not', () => {
    const form = readContract(conditional);
    assert.deepEqual(checkContract(conditional, { status: 'employed' }), [{ path: 'employer', keyword: 'required' }]);
    assert.deepEqual(checkContract(conditional, { status: 'retired' }), []);
    // A stale answer to a question no longer asked does not reach the validator.
    assert.deepEqual(
      checkContract({ ...conditional, additionalProperties: false }, { status: 'retired', employer: 'State' }, form),
      [],
    );
  });

  it('sends the webhook only the answers to the questions asked', async () => {
    const received: string[] = [];
    const delivery = webhooks(
      { secret: 'whsec', delaysMs: [0], timeoutMs: 1_000 },
      { info: () => undefined, warn: () => undefined },
      async (input, init) => {
        received.push(await new Request(input, init).text());
        return new Response('', { status: 204 });
      },
      () => 1_700_000_000_000,
    );
    const instance = app({
      config: {
        ...config,
        runtime: null,
        forms: [
          {
            key: 'status',
            source: { kind: 'file', path: 'status.json', contract: conditional },
            webhook: 'https://hooks.example.org/fieldkit',
            layout: 'questions',
            closed: null,
            embed: [],
          },
        ],
        webhookSecret: 'whsec',
      },
      runtime: null,
      webhooks: delivery,
      log: { info: () => undefined, warn: () => undefined },
      remote: () => '10.0.0.9',
    });
    const send = (answers: Record<string, unknown>) =>
      instance.request('/api/forms/status/submissions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ answers }),
      });

    assert.equal((await send({ status: 'employed' })).status, 422);
    assert.equal((await send({ status: 'retired', employer: 'State' })).status, 200);
    await delivery.settled();
    assert.deepEqual((JSON.parse(received[0] ?? '{}') as { answers: unknown }).answers, { status: 'retired' });
  });
});

describe('the portal on its own domain (DNK-99)', () => {
  const request = (instance: ReturnType<typeof server>['instance'], path: string, headers: Record<string, string>) =>
    instance.request(`http://portal.internal${path}`, { headers });

  it('answers only on its own domains, with a plain "not found" elsewhere; health answers everywhere', async () => {
    const { instance } = server(() => decided('approve'), { publicHosts: ['credit.bank.example'] });
    const known = await request(instance, '/api/forms', { host: 'credit.bank.example' });
    assert.equal(known.status, 200);
    const other = await request(instance, '/api/forms', { host: 'other.example' });
    assert.equal(other.status, 404);
    assert.match(await other.text(), /There is no form at this address/);
    assert.equal((await request(instance, '/api/health', { host: '10.0.0.4:8070' })).status, 200);
    // A forwarded host counts only from a trusted proxy.
    const forged = await request(instance, '/api/forms', {
      host: 'other.example',
      'x-forwarded-host': 'credit.bank.example',
    });
    assert.equal(forged.status, 404);
  });

  it('reads the domain from a trusted proxy', () => {
    const headers = { host: 'fieldkit:8070', forwardedHost: 'credit.bank.example', forwardedProto: 'https' };
    assert.deepEqual(publicAddress('http://fieldkit:8070/', headers, '10.0.0.2', ['10.0.0.2']), {
      host: 'credit.bank.example',
      origin: 'https://credit.bank.example',
    });
    assert.deepEqual(publicAddress('http://fieldkit:8070/', headers, '10.0.0.9', ['10.0.0.2']), {
      host: 'fieldkit:8070',
      origin: 'http://fieldkit:8070',
    });
  });

  it('serves the headline and consent with the brand, a QR code of the direct link and the embed script', async () => {
    const portal = {
      headline: { en: 'Your loan in minutes', fr: 'Votre prêt en quelques minutes' },
      consent: { en: 'I agree.', fr: 'J’accepte.' },
      callback: { en: 'Call me back.', fr: 'Rappelez-moi.' },
    };
    const { instance } = server(() => decided('approve'), { portal });
    const brand = (await (await instance.request('/api/brand')).json()) as Record<string, unknown>;
    assert.deepEqual({ headline: brand.headline, consent: brand.consent, callback: brand.callback }, portal);

    const qr = await request(instance, '/api/forms/salary-loan/qr.svg', { host: 'credit.bank.example' });
    assert.equal(qr.headers.get('content-type'), 'image/svg+xml');
    assert.match(await qr.text(), /^<svg/);
    assert.equal((await instance.request('/api/forms/other/qr.svg')).status, 404);

    const script = await instance.request('/embed.js');
    assert.equal(script.headers.get('content-type'), 'text/javascript; charset=utf-8');
    assert.match(await script.text(), /fieldkit:height/);
  });

  it('shows a closing message for a closed form and takes no more answers', async () => {
    const closed = { en: 'Closed for the season.', fr: 'Fermé pour la saison.' };
    const { instance } = server(() => decided('approve'), {
      forms: [{ ...config.forms[0], closed } as Config['forms'][number]],
    });
    const listed = (await (await instance.request('/api/forms')).json()) as { forms: { closed: boolean }[] };
    assert.equal(listed.forms[0]?.closed, true);
    const served = (await (await instance.request('/api/forms/salary-loan/contract')).json()) as { closed: unknown };
    assert.deepEqual(served.closed, closed);
    const sent = await submit(instance, { answers: { income: 450000, months: 24 } });
    assert.equal(sent.status, 410);
  });

  it('lets only the sites listed for a form show it in an iframe', async () => {
    const folder = mkdtempSync(join(tmpdir(), 'fieldkit-embed-'));
    writeFileSync(join(folder, 'index.html'), '<!doctype html><title>Fieldkit</title>');
    const { instance } = server(() => decided('approve'), {
      webDir: folder,
      forms: [{ ...config.forms[0], embed: ['https://www.bank.example'] } as Config['forms'][number]],
    });
    const embedded = await instance.request('/f/salary-loan');
    assert.equal(embedded.headers.get('x-frame-options'), null);
    assert.equal(embedded.headers.get('content-security-policy'), contentSecurityPolicy(['https://www.bank.example']));
    assert.match(
      embedded.headers.get('content-security-policy') ?? '',
      /frame-ancestors https:\/\/www\.bank\.example;/,
    );
    const home = await instance.request('/');
    assert.equal(home.headers.get('x-frame-options'), 'DENY');
    assert.equal(home.headers.get('content-security-policy'), CONTENT_SECURITY_POLICY);
  });

  it('reads the portal, its domains, and a form closed or embedded, naming a wrong setting', () => {
    const base = { FIELDKIT_FORMS: '[{"key":"contact","file":"' + contactFile() + '"}]' };
    const loaded = loadConfig({
      ...base,
      FIELDKIT_PORTAL: '{"headline":{"en":"Loans","fr":"Prêts"},"consent":"Oui"}',
      FIELDKIT_PUBLIC_HOSTS: 'Credit.Bank.example, credit.bank.example:8443',
    });
    assert.deepEqual(loaded.portal, {
      headline: { en: 'Loans', fr: 'Prêts' },
      consent: { en: 'Oui', fr: 'Oui' },
      callback: null,
    });
    assert.deepEqual(loaded.publicHosts, ['credit.bank.example', 'credit.bank.example:8443']);
    const [contact] = loaded.forms;
    assert.ok(contact);
    assert.equal(contact.closed, null);
    assert.deepEqual(contact.embed, []);

    const closed = loadConfig({
      FIELDKIT_FORMS: `[{"key":"contact","file":"${contactFile()}","closed":true,"embed":["https://www.bank.example"]}]`,
    });
    const [shut] = closed.forms;
    assert.ok(shut);
    assert.equal(shut.closed?.en, 'This form is closed and no longer takes answers.');
    assert.deepEqual(shut.embed, ['https://www.bank.example']);

    assert.throws(() => loadConfig({ ...base, FIELDKIT_PUBLIC_HOSTS: 'bank example' }), /FIELDKIT_PUBLIC_HOSTS/);
    assert.throws(() => loadConfig({ ...base, FIELDKIT_PORTAL: '{"headline":3}' }), /FIELDKIT_PORTAL\.headline/);
    assert.throws(
      () =>
        loadConfig({ FIELDKIT_FORMS: `[{"key":"contact","file":"${contactFile()}","embed":["http://x.example"]}]` }),
      /\.embed: a list of https origins/,
    );
  });

  it('says the service runs on a free plan only when asked to', () => {
    const base = { FIELDKIT_FORMS: '[{"key":"contact","file":"' + contactFile() + '"}]' };
    assert.equal(loadConfig(base).freePlan, false);
    assert.equal(loadConfig({ ...base, FIELDKIT_FREE_PLAN: 'false' }).freePlan, false);
    assert.equal(loadConfig({ ...base, FIELDKIT_FREE_PLAN: 'true' }).freePlan, true);
    assert.throws(() => loadConfig({ ...base, FIELDKIT_FREE_PLAN: 'yes' }), /FIELDKIT_FREE_PLAN: true or false/);
  });
});

function contactFile(): string {
  const folder = mkdtempSync(join(tmpdir(), 'fieldkit-contact-'));
  const file = join(folder, 'contact.json');
  writeFileSync(file, JSON.stringify(contactContract));
  return file;
}

describe('how a form is shown (DNK-101)', () => {
  async function layoutFor(layout: Config['forms'][number]['layout'], hint?: string) {
    const contract =
      hint === undefined
        ? contactContract
        : { ...contactContract, 'x-donka': { form: { ...contactContract['x-donka'].form, layout: hint } } };
    const instance = app({
      config: {
        ...config,
        runtime: null,
        forms: [
          {
            key: 'contact',
            source: { kind: 'file', path: 'contact.json', contract },
            webhook: null,
            layout,
            closed: null,
            embed: [],
          },
        ],
      },
      runtime: null,
      webhooks: null,
      log: { info: () => undefined, warn: () => undefined },
      remote: () => '10.0.0.8',
    });
    const served = await instance.request('/api/forms/contact/contract');
    return ((await served.json()) as { layout: string }).layout;
  }

  it('asks the public one question per screen unless the contract or the form’s setting says otherwise', async () => {
    assert.equal(await layoutFor(null), 'questions');
    assert.equal(await layoutFor(null, 'pages'), 'pages');
    assert.equal(await layoutFor(null, 'carousel'), 'questions');
    assert.equal(await layoutFor('questions', 'pages'), 'questions');
  });
});

describe('PostgreSQL version (DNK-104)', () => {
  it('reads the major version from server_version_num', () => {
    assert.equal(postgresMajor('180001'), 18);
    assert.equal(postgresMajor('190000'), 19);
    assert.equal(postgresMajor('160010'), 16);
    assert.equal(MIN_POSTGRES_MAJOR, 18);
  });
});

describe('the demonstration form in the image', () => {
  it('starts Fieldkit on its own, every question drawn', () => {
    const file = new URL('../../../examples/demo.json', import.meta.url).pathname;
    const loaded = loadConfig({ FIELDKIT_FORMS: JSON.stringify([{ key: 'demo', file }]) });
    assert.equal(loaded.runtime, null);
    assert.equal(loaded.accounts, null);
    const source = loaded.forms[0]?.source;
    if (source?.kind !== 'file') {
      assert.fail('the demonstration form is read from its file');
    }
    const form = readContract(source.contract);
    assert.deepEqual(form.unsupported, []);
    assert.deepEqual(
      form.steps.map((step) => step.fields.length),
      [3, 3],
    );
    assert.ok(form.fields.every((field) => !field.identifier && field.label.fr !== '' && field.label.en !== ''));
  });
});

const demoFile = new URL('../../../examples/demo.json', import.meta.url).pathname;

describe('the service standard (DNK-116)', () => {
  it('answers health, readiness and version like every Donka service', async () => {
    const { instance } = server(() => decided('approve'));
    const health = await instance.request('/health');
    assert.equal(health.status, 200);
    assert.equal(await health.text(), 'ok');
    const ready = await instance.request('/ready');
    assert.equal(ready.status, 200);
    assert.equal(await ready.text(), 'ready');
    const version = (await (await instance.request('/version')).json()) as Record<string, unknown>;
    assert.equal(version.service, 'fieldkit');
    assert.equal(typeof version.version, 'string');
    // The route clients used before stays.
    assert.deepEqual(await (await instance.request('/api/health')).json(), { status: 'ok' });
  });

  it('keeps a safe request reference, replaces an unsafe one, and passes it to the Runtime', async () => {
    const { instance, calls, logged } = server(() => decided('approve'));
    const kept = await submit(instance, { answers: { income: 450000, months: 24 } }, { 'X-Request-Id': 'req_42' });
    assert.equal(kept.headers.get('x-request-id'), 'req_42');
    const evaluation = calls.find((call) => call.url.includes('/evaluate/'));
    assert.equal(evaluation?.headers['X-Request-Id'], 'req_42');
    assert.ok(logged.includes('request'));

    const replaced = await instance.request('/health', { headers: { 'X-Request-Id': '<script>' } });
    const id = replaced.headers.get('x-request-id') ?? '';
    assert.notEqual(id, '<script>');
    assert.match(id, /^[0-9a-f-]{36}$/);
  });

  it('writes each log line as one JSON object, timestamp, level and message first', () => {
    const lines: string[] = [];
    const log = jsonLog(
      (line) => lines.push(line),
      () => new Date('2026-12-21T09:00:00Z'),
    );
    log.info('request', { method: 'GET', status: 200 });
    log.error('FIELDKIT_PORT: a port');
    assert.ok(lines.every((line) => line.endsWith('\n') && !line.slice(0, -1).includes('\n')));
    const first = JSON.parse(lines[0] ?? '') as Record<string, unknown>;
    assert.deepEqual(Object.keys(first).slice(0, 3), ['timestamp', 'level', 'message']);
    assert.deepEqual(first, {
      timestamp: '2026-12-21T09:00:00.000Z',
      level: 'INFO',
      message: 'request',
      method: 'GET',
      status: 200,
    });
    assert.equal((JSON.parse(lines[1] ?? '') as Record<string, unknown>).level, 'ERROR');
  });

  it('logs one line per request with its route template, status, duration and reference', async () => {
    const logged: { message: string; fields?: Record<string, unknown> }[] = [];
    const instance = app({
      config: loadConfig({ FIELDKIT_FORMS: JSON.stringify([{ key: 'demo', file: demoFile }]) }),
      runtime: null,
      webhooks: null,
      log: {
        info: (message, fields) => logged.push({ message, fields }),
        warn: (message, fields) => logged.push({ message, fields }),
      },
      remote: () => '10.0.0.8',
    });
    await instance.request('/api/forms/demo/contract', { headers: { 'X-Request-Id': 'req-7' } });
    const fields = logged.find((entry) => entry.message === 'request')?.fields;
    assert.ok(fields, 'a request line');
    assert.deepEqual(Object.keys(fields).sort(), ['durationMs', 'method', 'requestId', 'route', 'status']);
    assert.equal(fields.route, '/api/forms/:key/contract');
    assert.equal(fields.status, 200);
    assert.equal(fields.requestId, 'req-7');
    assert.equal(typeof fields.durationMs, 'number');
  });

  it('completes error bodies with a code, a message and the reference, keeping error', async () => {
    const { instance } = server(() => decided('approve'));
    const response = await instance.request('/api/forms/other/contract', { headers: { 'X-Request-Id': 'req-9' } });
    assert.equal(response.status, 404);
    const body = (await response.json()) as Record<string, unknown>;
    assert.equal(body.error, 'not_found');
    assert.equal(body.code, 'NOT_FOUND');
    assert.equal(body.requestId, 'req-9');
    assert.equal(typeof body.message, 'string');
  });
});
