import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { E2E } from './stack.ts';

async function audit(page: Page): Promise<void> {
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(
    results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`),
  ).toEqual([]);
}

test.describe('in Spanish', () => {
  test.use({ locale: 'es-MX' });

  test('the desk and a place speak Spanish to a Spanish browser, and switch on request', async ({ page }) => {
    await page.goto(E2E.desk);
    await expect(page.locator('html')).toHaveAttribute('lang', 'es');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(
      'Encuentra a los tuyos después de un desastre',
    );
    await expect(page.getByRole('button', { name: 'Preguntar a 3 lugares' })).toBeVisible();
    await audit(page);

    const examples = page.locator('#demo-examples');
    await expect(examples).toContainText('Prueba un ejemplo de la demo');
    await expect(examples).toContainText('Lazo sabe que Pepe es José');
    await examples.getByRole('button', { name: 'José Salas Nava, 58' }).click();
    await expect(page.getByLabel('Nombre(s)')).toHaveValue('José');

    await page.getByLabel('Nombre(s)').fill('Ana');
    await page.getByLabel('Primer apellido').fill('Vega');
    await page.getByRole('button', { name: 'Preguntar a 3 lugares' }).click();
    const consent = page.getByRole('dialog', { name: '¿Preguntar a 3 lugares por esta persona?' });
    await expect(consent).toContainText('Cada lugar recibe solo esta descripción');
    await consent.getByRole('button', { name: 'No preguntar' }).click();
    await expect(page.locator('#results')).toHaveText('No se envió nada.');

    await page.getByRole('button', { name: 'Read this page in English' }).click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Find your people after a disaster');
    await expect(page.getByRole('button', { name: 'Ask 3 places' })).toBeVisible();

    await page.goto(E2E.norte);
    await expect(page.getByRole('heading', { name: '¿Buscas a alguien?' })).toBeVisible();
    await expect(page.locator('#safety-notice')).toContainText('nunca piden dinero');
    await audit(page);
  });
});

test('reading the answer aloud is offered; speaking is hidden when the site has no voice service', async ({
  page,
}) => {
  await page.goto(E2E.desk);
  await expect(page.getByRole('button', { name: /Read the answer aloud/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /Speak instead of typing/ })).toHaveCount(0);
});

test('staff register people with no connection; the device sends them once when it returns', async ({
  page,
  context,
}, info) => {
  const name = info.project.name === 'phone' ? 'Remedios' : 'Eulalia';
  await page.goto(`${E2E.sur}/staff`);
  await page.getByLabel('Shelter passcode').fill(E2E.passcode);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Today' })).toBeVisible();
  await page.evaluate(() => navigator.serviceWorker.ready);

  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Today' })).toBeVisible();

  await page.getByLabel(/^Given name\(s\)/).fill(name);
  await page.getByLabel('First surname').fill('Offline');
  await page.getByLabel('Age (or best guess)').fill('64');
  await page.getByRole('button', { name: 'Register', exact: true }).click();
  await expect(page.locator('#staff-announcer')).toContainText(
    `No connection: ${name} is saved on this device`,
  );
  await expect(page.locator('#offline-banner')).toContainText('1 saved on this device');

  await page.getByLabel(/Or type or paste the list/).fill(`${name} Segunda, 70, F`);
  await page.getByRole('button', { name: 'Read the list' }).click();
  await expect(page.getByRole('article', { name: 'Row 1' }).getByLabel('Given name(s)')).toHaveValue(name);
  await page.getByRole('button', { name: 'Register the checked people' }).click();
  await expect(page.locator('#staff-announcer')).toContainText('saved on this device');

  await context.setOffline(false);
  await expect(page.locator('#staff-announcer')).toContainText(
    'Connection back: 2 registration(s) from this device were sent.',
  );
  await expect(page.locator('#residents tr', { hasText: `${name} Offline` })).toHaveCount(1);
  await expect(page.locator('#residents tr', { hasText: `${name} Segunda` })).toHaveCount(1);

  // Online again, a reload sends nothing twice.
  await page.reload();
  await expect(page.locator('#residents tr', { hasText: `${name} Offline` })).toHaveCount(1);
});
