import { createHmac } from 'node:crypto';

import { expect, test } from '@playwright/test';

/** The code an authenticator app shows for a base32 key (RFC 6238: SHA-1, 6 digits, 30 seconds). */
function totp(secret: string, at = Date.now()): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = '';
  for (const letter of secret.replace(/=+$/, '').toUpperCase()) {
    bits += alphabet.indexOf(letter).toString(2).padStart(5, '0');
  }
  const key = Buffer.from((bits.match(/.{8}/g) ?? []).map((byte) => parseInt(byte, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(at / 30_000)));
  const digest = createHmac('sha1', key).update(counter).digest();
  const offset = (digest.at(-1) ?? 0) & 0xf;
  return String((digest.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}

test('a branch agent turns on the second step, signs in with it and fills a form with a client (DNK-93)', async ({
  page,
  request,
}, info) => {
  // The agents' workspace has one slug, set in the server's settings: one browser takes it.
  test.skip(info.project.name !== 'desktop-dark', 'the agents’ workspace is created once');
  const agent = 'mariama.bah@bank.example';
  const password = 'le mot de passe de l’agence';

  await page.goto('/account/sign-up');
  await page.getByLabel('Votre nom').fill('Mariama Bah');
  await page.getByLabel('E-mail').fill(agent);
  await page.getByLabel('Mot de passe').fill(password);
  await page.getByRole('button', { name: 'Créer un compte' }).click();
  await expect(page.getByRole('heading', { name: 'Nommez votre espace de travail' })).toBeVisible();
  // The workspace the settings name as the agents' one.
  const created = await page.request.post('/api/auth/organization/create', {
    data: { name: 'Agences', slug: 'agences' },
    headers: { origin: 'http://127.0.0.1:8070' },
  });
  expect(created.ok()).toBe(true);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Agences' })).toBeVisible();

  // Signed in without the second step, the member is not yet an agent.
  await page.goto('/f/pret-salarie');
  await expect(page.getByRole('heading', { name: 'Ce que nous vous demanderons' })).toBeVisible();
  await expect(page.getByText(/Mode assisté/)).toHaveCount(0);

  // The second step, turned on from the account page.
  await page.goto('/account');
  await page.getByLabel('Votre mot de passe').fill(password);
  await page.getByRole('button', { name: 'Activer' }).click();
  const key = (await page.locator('section[aria-labelledby="second-step-title"] code').textContent()) ?? '';
  expect(key).toMatch(/^[A-Z2-7]+=*$/);
  await page.getByLabel('Code de l’application').fill(totp(key));
  await page.getByRole('button', { name: 'Confirmer' }).click();
  await expect(page.getByText('La seconde étape est activée.', { exact: false })).toBeVisible();

  // Sign out, then sign in again with a code, back to the form.
  await page.getByRole('button', { name: 'Se déconnecter' }).click();
  await expect(page).toHaveURL(/\/account\/sign-in$/);
  await page.goto(`/account/sign-in?next=${encodeURIComponent('/f/pret-salarie')}`);
  await page.getByLabel('E-mail').fill(agent);
  await page.getByLabel('Mot de passe').fill(password);
  await page.getByRole('button', { name: 'Se connecter' }).click();
  await expect(page.getByText('Votre compte demande une seconde étape.')).toBeVisible();
  await page.getByLabel(/^Code de votre application/).fill(totp(key));
  await page.getByRole('button', { name: 'Continuer' }).click();

  // The assisted mode: the whole form, the client's phone included, and nothing kept in the browser.
  await expect(page).toHaveURL(/\/f\/pret-salarie$/);
  await expect(page.getByText(/Mode assisté.*Mariama Bah/)).toBeVisible();
  await page.getByRole('checkbox', { name: 'J’accepte' }).check();
  await page.getByRole('button', { name: 'Commencer' }).click();
  await expect(page.getByRole('progressbar')).toHaveText('Question 1 sur 6');
  await page.getByLabel(/^Téléphone du client/).fill('+224 620 00 00 00');
  await page.getByRole('button', { name: 'Suivant' }).click();
  await page.getByRole('radio', { name: /Secteur public/ }).check();
  await page.getByRole('button', { name: 'Suivant' }).click();
  await page.getByRole('textbox').fill('4500000');
  await page.keyboard.press('Enter');
  await page.getByRole('radio', { name: /Oui/ }).check();
  await page.getByRole('button', { name: 'Suivant' }).click();
  await page.getByRole('textbox').fill('20000000');
  await page.keyboard.press('Enter');
  await page.getByRole('textbox').fill('24');
  await page.getByRole('button', { name: 'Vérifier mes réponses' }).click();
  await expect(page.getByText('+224 620 00 00 00')).toBeVisible();
  expect(
    await page.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith('fieldkit:answers:'))),
  ).toEqual([]);
  await page.getByRole('button', { name: 'Voir mon résultat' }).click();

  // The result, and the request in Studio, filled by the agent.
  await expect(page.getByText('Éligible a priori')).toBeVisible();
  const reference = await page.getByText(/^FK-[0-9A-Z]{4}-[0-9A-Z]{4}$/).textContent();
  await expect(page.getByRole('link', { name: 'Ouvrir la demande dans Studio' })).toHaveAttribute(
    'href',
    /^http:\/\/127\.0\.0\.1:8099\/studio\/fr\/projects\/request\/\?r=req-\d+$/,
  );
  const sent = (await (await request.get('http://127.0.0.1:8099/intake')).json()) as { reference: string }[];
  expect(sent.find((item) => item.reference === reference)).toMatchObject({
    decisionKey: 'pret-salarie',
    mode: 'assisted',
    locale: 'fr',
    agent: { name: 'Mariama Bah', email: agent },
    answers: { phone: '+224 620 00 00 00', sector: 'public' },
  });
});
