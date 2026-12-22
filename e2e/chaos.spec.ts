import { expect, test, type Page } from '@playwright/test';
import { E2E } from './stack.ts';

// Field robustness (ADR 0015): the network fails first in a disaster. One search must survive a
// place that is down, a place that is too slow and an answer tampered with on the way, and say
// which is which, without ever showing a tampered answer as a match.
test.use({ baseURL: E2E.desk });

async function search(page: Page, given: string, surname: string): Promise<void> {
  await page.goto('/');
  await page.getByLabel('Given name(s)').fill(given);
  await page.getByLabel('First surname').fill(surname);
  await page.getByRole('button', { name: 'Ask 3 places' }).click();
  await page.getByRole('button', { name: 'Ask these places' }).click();
}

const card = (page: Page, name: string) => page.locator('#results li.place', { hasText: name });

test('a place down, a place too slow and a tampered answer, in one search', async ({ page }) => {
  await page.route(`${E2E.sur}/api/check`, (route) => route.abort('connectionrefused'));
  await page.route(`${E2E.norte}/api/check`, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 11_000));
    await route.continue().catch(() => undefined);
  });
  await page.route(`${E2E.xochimilco}/api/check`, async (route) => {
    const real = await route.fetch();
    const envelope = (await real.json()) as { payload: { result: { status: string } } };
    // Someone in the middle turns "no match" into "possible match": the signature no longer fits.
    envelope.payload.result = { status: 'possible_match', candidates: [] } as never;
    await route.fulfill({ response: real, json: envelope });
  });

  const started = Date.now();
  await search(page, 'Nadie', 'Inexistente');
  await expect(card(page, 'Albergue Deportivo Norte')).toContainText('did not answer', { timeout: 15_000 });
  const seconds = (Date.now() - started) / 1000;
  expect(seconds).toBeLessThan(12); // each place has 8 s; a slow one never holds the others

  await expect(card(page, 'Hospital Comunitario Sur')).toContainText('This place did not answer');
  await expect(card(page, 'Puesto de Socorro Xochimilco')).toContainText(
    'Warning: this answer has a broken signature. Ignore it.',
  );
  await expect(page.locator('#results')).toContainText('1 answer(s) failed the signature check');
  await expect(page.locator('#results')).not.toContainText('may have the person');
});

test('an answer signed by another key, or that is not an answer at all, is refused', async ({ page }) => {
  await page.route(`${E2E.norte}/api/check`, async (route) => {
    const real = await route.fetch();
    const envelope = (await real.json()) as { keyId: string };
    envelope.keyId = 'impostor-key-000000000';
    await route.fulfill({ response: real, json: envelope });
  });
  await page.route(`${E2E.sur}/api/check`, (route) =>
    route.fulfill({ status: 200, contentType: 'text/html', body: '<html>Captive portal</html>' }),
  );
  await search(page, 'Nadie', 'Inexistente');
  await expect(card(page, 'Albergue Deportivo Norte')).toContainText('is not signed by this place');
  await expect(card(page, 'Hospital Comunitario Sur')).toContainText('has a broken signature');
  await expect(card(page, 'Puesto de Socorro Xochimilco')).toContainText('Cannot confirm anyone');
  await expect(page.locator('#results')).toContainText('2 answer(s) failed the signature check');
});

test('a busy place (rate limit) says so and the others answer', async ({ page }) => {
  await page.route(`${E2E.sur}/api/check`, (route) =>
    route.fulfill({ status: 429, contentType: 'text/plain', body: 'Too many searches' }),
  );
  await search(page, 'Nadie', 'Inexistente');
  await expect(card(page, 'Hospital Comunitario Sur')).toContainText('This place is busy');
  await expect(card(page, 'Albergue Deportivo Norte')).toContainText('Cannot confirm anyone');
});
