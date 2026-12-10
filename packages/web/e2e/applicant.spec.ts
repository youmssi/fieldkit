import { expect, test } from '@playwright/test';

test('an applicant answers, step by step, and reads an indicative result with a reference', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });

  await page.goto('/');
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
