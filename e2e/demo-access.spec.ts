import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { E2E } from './stack.ts';

// The judges' demo access (ADR 0022): what the published passcode shows and what it hides.
test('the demo passcode opens a limited console that says so', async ({ page }) => {
  await page.goto(`${E2E.sur}/staff`);
  await page.getByLabel('Shelter passcode').fill(E2E.demoPasscode);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Today' })).toBeVisible();

  await expect(page.locator('#demo-banner')).toContainText("Judges' demo access");
  await expect(page.getByRole('heading', { name: 'Add people from a list' })).toBeHidden();
  await expect(page.getByRole('button', { name: 'Close this emergency…' })).toBeHidden();
  await expect(page.locator('#facts-panel')).toBeHidden();
  // Requests and registering stay: that is the demo.
  await expect(page.locator('#register-form')).toBeVisible();
  await expect(page.getByRole('heading', { name: /requests/i }).first()).toBeVisible();
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(results.violations.map((v) => v.id)).toEqual([]);
});

test.describe('in Spanish', () => {
  test.use({ locale: 'es-MX' });
  test('the demo notice is in Spanish too', async ({ page }) => {
    await page.goto(`${E2E.sur}/staff`);
    await page.getByLabel(/código/i).fill(E2E.demoPasscode);
    await page.getByRole('button', { name: /entrar/i }).click();
    await expect(page.locator('#demo-banner')).toContainText('Acceso de demostración para jueces');
  });
});

test('the real passcode still sees everything', async ({ page }) => {
  await page.goto(`${E2E.sur}/staff`);
  await page.getByLabel('Shelter passcode').fill(E2E.passcode);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Add people from a list' })).toBeVisible();
  await expect(page.locator('#demo-banner')).toBeHidden();
  await expect(page.getByRole('button', { name: 'Close this emergency…' })).toBeVisible();
});
