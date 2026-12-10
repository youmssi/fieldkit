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
  FIELDKIT_WEBHOOK_SECRET: 'whsec_demo',
  FIELDKIT_BRAND: JSON.stringify({ name: 'Banque Démo', primary: '#00529b', font: 'inter', radius: 1 }),
  FIELDKIT_BRAND_LOGO_FILE: 'e2e/logo.svg',
  FIELDKIT_LISTEN: '127.0.0.1:8070',
};

export default defineConfig({
  testDir: 'e2e',
  retries: 0,
  use: { baseURL: 'http://127.0.0.1:8070', locale: 'fr-FR' },
  projects: [
    {
      name: 'mobile-light',
      use: { ...devices['Desktop Chrome'], viewport: { width: 390, height: 844 }, colorScheme: 'light' },
    },
    { name: 'desktop-dark', use: { ...devices['Desktop Chrome'], colorScheme: 'dark' } },
  ],
  webServer: [
    { command: 'node e2e/fake-runtime.mjs', port: 8099, reuseExistingServer: false },
    {
      command: 'node ../server/src/main.ts',
      url: 'http://127.0.0.1:8070/api/health',
      env: server,
      reuseExistingServer: false,
    },
  ],
});
