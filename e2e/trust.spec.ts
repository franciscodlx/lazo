import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { E2E } from './stack.ts';

// Long-term trust (ADR 0014). Closing for real is covered by the HTTP tests: the E2E places are
// shared by every test of the run, and a closed place takes no requests.
test('staff see every change in an intact chain, and closing asks before anything happens', async ({
  page,
}) => {
  await page.goto(`${E2E.norte}/staff`);
  await page.getByLabel('Shelter passcode').fill(E2E.passcode);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Today' })).toBeVisible();

  const state = page.locator('#audit-state');
  await expect(state).toContainText('the chain is intact');
  await expect(page.locator('#audit-recent li').first()).toContainText('Staff signed in');
  await expect(page.locator('#closing-state')).toHaveText('Open: taking requests.');

  await page.getByRole('button', { name: 'Close this emergency…' }).click();
  await expect(page.getByText('This cannot be undone.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'No, stay open' })).toBeFocused();
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(results.violations.map((v) => v.id)).toEqual([]);
  await page.getByRole('button', { name: 'No, stay open' }).click();
  await expect(page.locator('#close-confirm')).toBeHidden();
  await expect(page.locator('#closing-state')).toHaveText('Open: taking requests.');
});

test('each place publishes its change log head, signed, to any site', async ({ request }) => {
  const head = (await (await request.get(`${E2E.sur}/api/audit/head`)).json()) as {
    payload: { shelterId: string; seq: number };
    keyId: string;
    signature: string;
  };
  expect(head.payload.shelterId).toBe('hospital-sur');
  expect(head.signature.length).toBeGreaterThan(40);
});
