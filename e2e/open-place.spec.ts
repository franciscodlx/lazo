import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { E2E } from './stack.ts';

// "Open your place" (ADR 0019): an organisation gets its configuration, passcode and commands,
// made in the browser. Nothing it types is sent anywhere.
test.use({ baseURL: E2E.desk });

test('an organisation gets everything it needs, and nothing it typed leaves the browser', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page.getByRole('link', { name: /Open your place on Lazo/ })).toHaveAttribute(
    'href',
    'open.html',
  );
  await page.goto('/open.html');
  await expect(page.getByRole('heading', { level: 1, name: 'Open your place on Lazo' })).toBeVisible();

  await page.getByRole('button', { name: 'Prepare my place' }).click();
  await expect(page.locator('#form-errors')).toContainText('Name is needed.');
  await expect(page.locator('#p-origin')).toHaveAttribute('aria-invalid', 'true');

  const sent: string[] = [];
  page.on('request', (r) => {
    if (r.method() !== 'GET') sent.push(`${r.method()} ${r.url()}`);
  });
  await page.getByLabel('Name of the place').fill('Albergue Parroquial San José');
  await page.getByLabel('Area (borough, town, city)').fill('Iztapalapa, Ciudad de México');
  await page.getByLabel('Who runs it').fill('Parroquia de San José');
  await page.getByLabel('Its https address').fill('https://albergue-sanjose.example.org');
  await page.getByLabel('Public address').fill('Calle Hidalgo 12');
  await page.getByLabel('What you need today (one per line)').fill('Agua\nCobijas');
  await page.getByRole('button', { name: 'Prepare my place' }).click();

  const kit = page.locator('#kit');
  await expect(kit).toBeVisible();
  await expect(page.locator('#kit-heading')).toBeFocused();
  await expect(kit).toContainText('https://albergue-sanjose.example.org/albergue_parroquial_san_jose');
  await expect(kit).toContainText('apps/shelter/shelters/albergue-parroquial-san-jose.json');
  await expect(kit.locator('pre').nth(0)).toHaveText(/^[A-Za-z0-9_-]{24}$/);
  await expect(kit.getByRole('link', { name: 'Download the configuration' })).toHaveAttribute(
    'href',
    /^blob:/,
  );
  expect(sent).toEqual([]);

  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(results.violations.map((v) => v.id)).toEqual([]);
});
