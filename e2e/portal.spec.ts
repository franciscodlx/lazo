import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { E2E } from './stack.ts';

// Ayuda CDMX is a site that is not Lazo: it finds the places through the desk's public directory
// and reads each place's public facts straight from the browser (ADR 0013).
test.use({ baseURL: E2E.portal });

async function audit(page: Page): Promise<void> {
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(
    results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`),
  ).toEqual([]);
}

const row = (page: Page, need: string) =>
  page.locator('#needs tr').filter({ has: page.getByRole('rowheader', { name: need }) });

test('the board groups what every place needs, found through the Lazo directory', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1, name: 'What shelters need today' })).toBeVisible();
  await expect(page.locator('#places tr')).toHaveCount(3);
  await expect(page.locator('#source')).toContainText('Found through the Lazo directory');
  const water = row(page, 'Water');
  await expect(water).toContainText('Albergue Deportivo Norte');
  await expect(water).toContainText('Puesto de Socorro Xochimilco');
  await expect(water.locator('td').first()).toHaveText('2');
  await expect(page.locator('#desk-link')).toHaveAttribute('href', `${E2E.desk}/`);
  await audit(page);
});

test('"What can I bring?" answers in Spanish and repeats each place\'s own rule', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#places tr')).toHaveCount(3);
  await page.getByLabel('What you want to bring').fill('agua');
  await page.getByRole('button', { name: 'Check' }).click();
  const result = page.locator('#check-result');
  await expect(result).toContainText('“agua” is needed at:');
  await expect(result.getByRole('link', { name: 'Albergue Deportivo Norte' })).toHaveAttribute(
    'href',
    `${E2E.norte}/`,
  );
  await page.getByLabel('What you want to bring').fill('comida');
  await page.getByRole('button', { name: 'Check' }).click();
  await expect(result).toContainText('Nobody listed “comida” today.');
  await expect(result).toContainText('Please do not bring it to:');
  await expect(result).toContainText('“Home-cooked food”');
  await expect(result).toContainText('“Cooked food”');
  await audit(page);
});

test('a place that does not answer is named, and the rest of the board still shows', async ({ page }) => {
  await page.route(`${E2E.sur}/api/info`, (route) => route.abort());
  await page.goto('/');
  await expect(page.locator('#board-notes')).toContainText(
    'Could not reach right now: Hospital Comunitario Sur',
  );
  await expect(row(page, 'Water')).toBeVisible();
  await expect(row(page, 'Blood donors')).toHaveCount(0);
});

test('without the Lazo directory, the portal falls back to the places it approved', async ({ page }) => {
  await page.route(`${E2E.desk}/directory.json`, (route) => route.abort());
  await page.goto('/');
  await expect(page.locator('#source')).toContainText('The Lazo directory could not be reached');
  await expect(page.locator('#places tr')).toHaveCount(3);
  await expect(row(page, 'Water')).toBeVisible();
});

test('a need staff add at a place shows on the board after a refresh', async ({ page, request }, info) => {
  const item = info.project.name === 'phone' ? 'Sign-language interpreters' : 'Nahuatl interpreters';
  const origin = E2E.xochimilco;
  await page.goto('/');
  await expect(page.locator('#places tr')).toHaveCount(3);
  const signIn = await request.post(`${origin}/api/staff/session`, {
    data: { passcode: E2E.passcode },
    headers: { Origin: origin },
  });
  expect(signIn.ok()).toBe(true);
  const current = (await (await request.get(`${origin}/api/info`)).json()) as {
    address: string;
    hours: string;
    services: string[];
    needs: string[];
    doNotBring: string[];
  };
  const updated = await request.put(`${origin}/api/staff/facts`, {
    data: {
      address: current.address,
      hours: current.hours,
      services: current.services,
      needs: [...current.needs.filter((n) => n !== item), item],
      doNotBring: current.doNotBring,
    },
    headers: { Origin: origin },
  });
  expect(updated.ok()).toBe(true);
  await page.getByRole('button', { name: 'Refresh' }).click();
  await expect(row(page, item)).toContainText('Puesto de Socorro Xochimilco');
});

test.describe('in Spanish', () => {
  test.use({ locale: 'es-MX' });
  test('the board and its categories read in Spanish', async ({ page }) => {
    await page.goto('/');
    await expect(
      page.getByRole('heading', { level: 1, name: 'Lo que los albergues necesitan hoy' }),
    ).toBeVisible();
    await expect(row(page, 'Agua')).toContainText('Albergue Deportivo Norte');
    await audit(page);
  });
});
