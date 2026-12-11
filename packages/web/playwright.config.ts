import { defineConfig, devices } from '@playwright/test';

const server = {
  FIELDKIT_RUNTIME_URL: 'http://127.0.0.1:8099',
  FIELDKIT_RUNTIME_TOKEN: 'dnk_rt_demo',
  FIELDKIT_FORMS: JSON.stringify([
    { catalogue: 'credit' },
    {
      key: 'contact',
      file: 'e2e/contact.json',
      webhook: 'http://127.0.0.1:8099/hooks',
      layout: 'pages',
      embed: ['https://www.bank.example'],
    },
    { key: 'ancien', file: 'e2e/contact.json', closed: { en: 'Closed since June.', fr: 'Fermé depuis juin.' } },
  ]),
  FIELDKIT_PORTAL: JSON.stringify({
    headline: { en: 'Your requests online', fr: 'Vos demandes en ligne' },
    consent: {
      en: 'Banque Démo uses your answers only to reply to this request.',
      fr: 'Banque Démo utilise vos réponses uniquement pour répondre à cette demande.',
    },
  }),
  // The portal answers only on its own domain (DNK-99).
  FIELDKIT_PUBLIC_HOSTS: '127.0.0.1:8070',
  // Hosted: owners add their own domains (DNK-99).
  FIELDKIT_CUSTOM_DOMAINS_TARGET: 'portals.fieldkit.test',
  FIELDKIT_WEBHOOK_SECRET: 'whsec_demo',
  // Applicants alone, or with a branch agent of the `agences` workspace; requests go to Studio (DNK-93).
  FIELDKIT_MODES: 'self_service,assisted',
  FIELDKIT_AGENTS_WORKSPACE: 'agences',
  FIELDKIT_STUDIO_URL: 'http://127.0.0.1:8099',
  FIELDKIT_STUDIO_TOKEN: 'dnk_dl_demo',
  FIELDKIT_BRAND: JSON.stringify({ name: 'Banque Démo', primary: '#00529b', font: 'inter', radius: 1 }),
  FIELDKIT_BRAND_LOGO_FILE: 'e2e/logo.svg',
  FIELDKIT_LISTEN: '127.0.0.1:8070',
  // Form owners' accounts (DNK-96): a database the journeys empty first, and a mail catcher.
  FIELDKIT_DATABASE_URL:
    process.env.FIELDKIT_E2E_DATABASE_URL ?? 'postgres://fieldkit:fieldkit@127.0.0.1:5432/fieldkit_e2e',
  FIELDKIT_AUTH_SECRET: 'e2e-secret-that-is-long-enough-for-fieldkit',
  FIELDKIT_PUBLIC_URL: 'http://127.0.0.1:8070',
  FIELDKIT_SMTP_URL: 'smtp://127.0.0.1:2525',
  FIELDKIT_MAIL_FROM: 'Banque Démo <formulaires@bank.example>',
  // Each browser project comes from its own address, as separate people would.
  FIELDKIT_TRUSTED_PROXIES: '127.0.0.1',
};

export default defineConfig({
  testDir: 'e2e',
  retries: 0,
  use: { baseURL: 'http://127.0.0.1:8070', locale: 'fr-FR' },
  projects: [
    {
      name: 'mobile-light',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 390, height: 844 },
        colorScheme: 'light',
        extraHTTPHeaders: { 'x-forwarded-for': '198.51.100.1' },
      },
    },
    {
      name: 'desktop-dark',
      use: {
        ...devices['Desktop Chrome'],
        colorScheme: 'dark',
        extraHTTPHeaders: { 'x-forwarded-for': '198.51.100.2' },
      },
    },
  ],
  webServer: [
    { command: 'node e2e/fake-runtime.mjs', port: 8099, reuseExistingServer: false },
    { command: 'node e2e/fake-smtp.mjs', port: 8097, reuseExistingServer: false },
    {
      command: 'node e2e/reset-database.mjs && node ../server/src/main.ts',
      url: 'http://127.0.0.1:8070/api/health',
      env: server,
      reuseExistingServer: false,
    },
  ],
});
