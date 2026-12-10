import { expect, test } from '@playwright/test';

test('an applicant answers one question per screen and reads an indicative result with a reference', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });

  await page.goto('/');
  // The portal's headline, then the project's catalogue, as Studio publishes it, beside forms set by hand.
  await expect(page.getByRole('heading', { name: 'Vos demandes en ligne' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Particuliers' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Autres' })).toBeVisible();
  await expect(page.getByRole('button', { name: /Prêt aux salariés/ })).toContainText('Pour les salariés');
  await expect(page.getByRole('button', { name: /Prêt aux salariés/ })).toContainText('Environ 2 min');
  await page.getByRole('button', { name: /Prêt aux salariés/ }).click();

  // The form's own page: its address, what is asked, the consent, then the questions.
  await expect(page).toHaveURL(/\/f\/pret-salarie$/);
  await expect(page.getByRole('heading', { name: 'Ce que nous vous demanderons' })).toBeVisible();
  await expect(page.getByText('Nom de l’entreprise (si cela vous concerne)')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Commencer' })).toBeDisabled();
  await page.getByRole('checkbox', { name: 'J’accepte' }).check();
  await page.getByRole('button', { name: 'Commencer' }).click();
  await expect(page.getByRole('progressbar')).toHaveText('Question 1 sur 5');
  await page.getByRole('button', { name: 'Suivant' }).click();
  await expect(page.getByRole('alert')).toHaveText('Répondez à cette question.');

  // The company is asked only of the private sector (DNK-102): the count follows the answer.
  await page.getByRole('radio', { name: /Secteur privé/ }).check();
  await expect(page.getByRole('progressbar')).toHaveText('Question 1 sur 6');
  await page.getByRole('radio', { name: /Secteur public/ }).check();
  await expect(page.getByRole('progressbar')).toHaveText('Question 1 sur 5');
  await page.getByRole('button', { name: 'Suivant' }).click();
  await expect(page.getByRole('progressbar')).toHaveText('Question 2 sur 5');
  await page.getByRole('textbox').fill('4 500 000');
  await page.keyboard.press('Enter');

  // A choice answers with its letter, and Enter moves on.
  await expect(page.getByRole('progressbar')).toHaveText('Question 3 sur 5');
  await page.keyboard.press('a');
  await expect(page.getByRole('radio', { name: /Oui/ })).toBeChecked();
  await page.keyboard.press('Enter');

  await expect(page.getByRole('progressbar')).toHaveText('Question 4 sur 5');
  await page.getByRole('textbox').fill('20000000');
  await page.keyboard.press('Enter');
  await page.getByRole('textbox').fill('12');
  await page.getByRole('button', { name: 'Vérifier mes réponses' }).click();

  // The answers to review, each one can be changed.
  await expect(page.getByRole('heading', { name: 'Vérifiez vos réponses' })).toBeVisible();
  await expect(page.getByText('Secteur public')).toBeVisible();
  await page.getByRole('button', { name: 'Modifier : Durée (mois)' }).click();
  await expect(page.getByRole('textbox')).toHaveValue('12');
  await page.getByRole('textbox').fill('24');
  await page.getByRole('button', { name: 'Vérifier mes réponses' }).click();
  await expect(page.getByRole('heading', { name: 'Vérifiez vos réponses' })).toBeVisible();
  await expect(page.getByRole('definition').filter({ hasText: /^24$/ })).toBeVisible();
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
  // The direct link, in English this time.
  await page.goto('/f/contact');
  await page.getByRole('button', { name: 'English' }).click();
  await expect(page.getByRole('heading', { name: 'Contact us' })).toBeVisible();
  await page.getByRole('checkbox', { name: 'I agree' }).check();
  await page.getByRole('button', { name: 'Start' }).click();
  await expect(page.getByRole('heading', { name: 'Your message' })).toBeVisible();

  const email = `awa-${String(Date.now())}@example.org`;
  await page.getByLabel('Name').fill('Awa');
  await page.getByLabel('Email').fill(email);
  await page.getByRole('radio', { name: 'A question' }).check();
  await page.getByRole('button', { name: 'Review my answers' }).click();
  await expect(page.getByRole('heading', { name: 'Check your answers' })).toBeVisible();
  await page.getByRole('button', { name: 'Send' }).click();

  await expect(page.getByRole('heading', { name: 'Thank you, your answers were sent.' })).toBeVisible();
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

test("the page carries the organisation's brand: name, logo, colour and font", async ({ page }) => {
  await page.goto('/');
  await expect(page.getByText('Banque Démo', { exact: true })).toBeVisible();
  await expect(page).toHaveTitle('Banque Démo');
  const logo = page.locator('header img');
  await expect(logo).toHaveAttribute('src', '/brand/logo');
  expect(await logo.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0);

  const theme = await page.evaluate(() => {
    const style = getComputedStyle(document.documentElement);
    return {
      dark: document.documentElement.classList.contains('dark'),
      primary: style.getPropertyValue('--primary').trim(),
      font: style.getPropertyValue('--font-sans'),
      radius: style.getPropertyValue('--radius').trim(),
    };
  });
  // Dark mode lightens the bank's blue just enough to stand out on a dark page.
  if (theme.dark) {
    expect(theme.primary).toMatch(/^#[0-9a-f]{6}$/);
    expect(theme.primary).not.toBe('#00529b');
  } else {
    expect(theme.primary).toBe('#00529b');
  }
  expect(theme.font).toContain('Inter Variable');
  expect(theme.radius).toBe('1rem');
});

test('each form has a direct link with a QR code, an embed for listed sites, and a closing message', async ({
  page,
  request,
}) => {
  await page.goto('/f/contact');
  await page.getByText('Partager ce formulaire').click();
  const qr = page.getByRole('img', { name: 'QR code de Contactez-nous' });
  await expect(qr).toBeVisible();
  expect(await qr.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0);
  await expect(page.getByRole('link', { name: 'http://127.0.0.1:8070/f/contact' })).toBeVisible();

  // Only the sites listed for the form may show it in an iframe.
  const embedded = await request.get('/f/contact?embed');
  expect(embedded.headers()['content-security-policy']).toContain('frame-ancestors https://www.bank.example');
  expect(embedded.headers()['x-frame-options']).toBeUndefined();
  expect((await request.get('/')).headers()['x-frame-options']).toBe('DENY');
  expect((await request.get('/embed.js')).status()).toBe(200);

  await page.goto('/f/ancien');
  await expect(page.getByText('Fermé depuis juin.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Commencer' })).toHaveCount(0);
});

test('a domain the portal does not answer on gets a plain "not found" page', async ({ request }) => {
  const response = await request.get('/', { headers: { host: 'other.example' } });
  expect(response.status()).toBe(404);
  expect(await response.text()).toContain('There is no form at this address.');
});
