import { expect, test } from '@playwright/test';

test('an applicant answers, step by step, and reads an indicative result with a reference', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });

  await page.goto('/');
  await page.getByRole('button', { name: 'Prêt aux salariés' }).click();
  await expect(page.getByRole('heading', { name: 'Votre emploi' })).toBeVisible();
  await page.getByRole('button', { name: 'Suivant' }).click();
  await expect(page.getByRole('alert')).toHaveCount(3);

  await page.getByRole('radio', { name: 'Secteur public' }).check();
  await page.getByLabel('Salaire net mensuel (GNF)').fill('4 500 000');
  await page.getByRole('radio', { name: 'Oui' }).check();
  await page.getByRole('button', { name: 'Suivant' }).click();
  await expect(page.getByRole('heading', { name: 'Votre prêt' })).toBeFocused();

  await page.getByLabel('Montant (GNF)').fill('20000000');
  await page.getByLabel('Durée (mois)').fill('24');
  await page.getByRole('button', { name: 'Voir mon résultat' }).click();

  await expect(page.getByText('Éligible a priori')).toBeVisible();
  await expect(page.getByText(/^FK-[0-9A-Z]{4}-[0-9A-Z]{4}$/)).toBeVisible();
  await expect(page.getByText('Trois derniers bulletins de paie')).toBeVisible();
  expect(await page.content()).not.toContain('secret');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  // The page runs under a strict content security policy: a refused script would show here.
  expect(errors).toEqual([]);
});

test('a respondent sends a form described by a file, and its webhook receives the answers, signed', async ({
  page,
  request,
}) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Contactez-nous' }).click();
  await expect(page.getByRole('heading', { name: 'Votre message' })).toBeVisible();

  const email = `awa-${String(Date.now())}@example.org`;
  await page.getByLabel('Nom').fill('Awa');
  await page.getByLabel('E-mail').fill(email);
  await page.getByRole('radio', { name: 'Une question' }).check();
  await page.getByRole('button', { name: 'Envoyer' }).click();

  await expect(page.getByRole('heading', { name: 'Merci, vos réponses ont été envoyées.' })).toBeVisible();
  const reference = await page.getByText(/^FK-[0-9A-Z]{4}-[0-9A-Z]{4}$/).textContent();

  await expect
    .poll(async () => {
      const deliveries = (await (await request.get('http://127.0.0.1:8099/hooks')).json()) as {
        signature: string;
        body: { reference: string; answers: Record<string, unknown> };
      }[];
      return deliveries.find((delivery) => delivery.body.reference === reference);
    })
    .toMatchObject({
      signature: expect.stringMatching(/^t=\d+,v1=[0-9a-f]{64}$/),
      body: { form: 'contact', outcome: null, answers: { name: 'Awa', email, topic: 'question' } },
    });
});
