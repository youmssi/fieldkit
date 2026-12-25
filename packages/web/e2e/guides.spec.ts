import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';

import { expect, test, type Page } from '@playwright/test';

/**
 * The "put a form online" guide's screens (DNK-115), in English and French, light, at desktop
 * width: taken by this journey, so a changed screen changes its picture. They are saved only when
 * FIELDKIT_GUIDE_SHOTS names a folder, as `<locale>/put-form-online-<step>.png`.
 */
const WORDS = {
  en: {
    name: 'Your name',
    email: 'Email',
    password: 'Password',
    signUp: 'Create an account',
    workspace: 'Workspace name',
    createWorkspace: 'Create the workspace',
    newForm: 'New form',
    title: 'Title',
    language: 'English',
    address: 'Address',
    addQuestion: 'Add a question',
    question: 'Question',
    publish: 'Publish',
    published: 'Published. People can answer it now.',
    link: 'Link',
    start: 'Start',
  },
  fr: {
    name: 'Votre nom',
    email: 'E-mail',
    password: 'Mot de passe',
    signUp: 'Créer un compte',
    workspace: 'Nom de l’espace de travail',
    createWorkspace: 'Créer l’espace de travail',
    newForm: 'Nouveau formulaire',
    title: 'Titre',
    language: 'Français',
    address: 'Adresse',
    addQuestion: 'Ajouter une question',
    question: 'Question',
    publish: 'Publier',
    published: 'Publié. Il peut recevoir des réponses dès maintenant.',
    link: 'Lien',
    start: 'Commencer',
  },
} as const;

async function shot(page: Page, locale: string, step: number) {
  const folder = process.env.FIELDKIT_GUIDE_SHOTS;
  if (!folder) return;
  await mkdir(join(folder, locale), { recursive: true });
  await page.screenshot({ path: join(folder, locale, `put-form-online-${String(step)}.png`), animations: 'disabled' });
}

for (const locale of ['en', 'fr'] as const) {
  test(`a form owner puts a form online, in ${locale}`, async ({ browser }, info) => {
    // One run is enough: the journey makes its own light, desktop-sized page in each language.
    test.skip(info.project.name !== 'mobile-light', 'The guide screens are taken once.');
    const w = WORDS[locale];
    const context = await browser.newContext({
      locale: locale === 'en' ? 'en-GB' : 'fr-FR',
      colorScheme: 'light',
      viewport: { width: 1280, height: 900 },
      extraHTTPHeaders: { 'x-forwarded-for': locale === 'en' ? '198.51.100.11' : '198.51.100.12' },
    });
    const page = await context.newPage();
    const key = `guide-${locale}`;

    await page.goto('/account/sign-up');
    await page.getByLabel(w.name).fill(locale === 'en' ? 'Ada Mensah' : 'Mariam Traoré');
    await page.getByLabel(w.email).fill(`guide.${locale}@club.example`);
    await page.getByLabel(w.password).fill('a long enough guide password');
    await page.getByRole('button', { name: w.signUp }).click();
    await page.getByLabel(w.workspace).fill(locale === 'en' ? 'Reading club' : 'Club de lecture');
    await page.getByRole('button', { name: w.createWorkspace }).click();

    await page.getByRole('button', { name: w.newForm }).click();
    await page
      .getByRole('group', { name: w.title, exact: true })
      .getByLabel(w.language)
      .fill(locale === 'en' ? 'Join the club' : 'Rejoindre le club');
    await page.getByLabel(w.address, { exact: true }).fill(key);
    await page.getByRole('button', { name: w.addQuestion }).click();
    await page
      .getByRole('group', { name: w.question, exact: true })
      .getByLabel(w.language)
      .fill(locale === 'en' ? 'Your favourite book' : 'Votre livre préféré');
    await shot(page, locale, 1);

    await page.getByRole('button', { name: w.publish }).click();
    await expect(page.getByText(w.published)).toBeVisible();
    await expect(page.getByLabel(w.link)).toHaveValue(new RegExp(`/f/${key}$`));
    await shot(page, locale, 2);

    await page.goto(`/f/${key}`);
    await expect(
      page.getByRole('heading', { name: locale === 'en' ? 'Join the club' : 'Rejoindre le club' }),
    ).toBeVisible();
    await expect(page.getByRole('button', { name: w.start })).toBeVisible();
    await shot(page, locale, 3);
    await context.close();
  });
}
