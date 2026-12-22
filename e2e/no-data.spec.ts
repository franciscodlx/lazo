import AxeBuilder from '@axe-core/playwright';
import { expect, request, test } from '@playwright/test';
import { E2E } from './stack.ts';

// Families without data (ADR 0020). Hospital Sur sends texts through the simulator in the E2E stack.
test('a family asks to be told by text; the text says only "news"; the light page reads the answer with no JavaScript', async ({
  page,
  browser,
}, testInfo) => {
  const tag = testInfo.project.name.replace(/[^a-z]/gi, '').slice(0, 6) || 'x';
  const given = `Rosaura${tag}`;
  const surname = 'Quintanar';
  const phone = testInfo.project.name.includes('phone') ? '+52 55 3333 4445' : '+52 55 3333 4444';
  const e164 = phone.replace(/\s/g, '');

  await page.goto(`${E2E.sur}/`);
  await page.getByLabel('Given name(s)').fill(given);
  await page.getByLabel('First surname').fill(surname);
  await page.getByRole('button', { name: 'Ask this place' }).click();
  await expect(page.locator('#search-result')).toContainText('cannot confirm anyone');

  await page.getByRole('button', { name: 'Leave a request' }).click();
  const dialog = page.getByRole('dialog', { name: /Leave a request with/ });
  const sms = dialog.getByLabel('Text me when there is news');
  await expect(sms).toBeVisible();
  await expect(dialog).toContainText('reply with your code to +525599990000');
  const dialogAudit = await new AxeBuilder({ page })
    .include('dialog')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(dialogAudit.violations.map((v) => v.id)).toEqual([]);
  await sms.check();
  await dialog.getByLabel(/Phone, email/).fill('at the church on 5th street');
  await dialog.getByRole('button', { name: 'Leave my request' }).click();
  await expect(dialog.getByRole('alert')).toHaveText(
    'To get texts, write a phone number with its area code.',
  );
  await dialog.getByLabel(/Phone, email/).fill(phone);
  await dialog.getByRole('button', { name: 'Leave my request' }).click();
  await expect(dialog).toBeHidden();
  const result = page.locator('#search-result');
  await expect(result.locator('.no-data')).toContainText('No data?');
  await expect(result.locator('.no-data')).toContainText('/c');
  await expect(result.locator('.no-data')).toContainText('text the code to +525599990000');
  const code = (await result.locator('.code').textContent()) ?? '';
  expect(code).toMatch(/^LZ-/);

  // Staff find her and she answers (through the API, as the console does).
  const staff = await request.newContext({ baseURL: E2E.sur });
  await staff.post('/api/staff/session', { data: { passcode: E2E.passcode } });
  const made = await staff.post('/api/staff/residents', {
    data: { givenNames: given, firstSurname: surname, findability: 'ask_first' },
  });
  expect(made.status()).toBe(201);
  const residentId = ((await made.json()) as { resident: { id: string } }).resident.id;
  const queue = (await (await staff.get('/api/staff/requests')).json()) as {
    id: string;
    seeker: { contact: string };
  }[];
  const mine = queue.find((q) => q.seeker.contact === phone);
  expect(mine).toBeDefined();
  await staff.post(`/api/staff/requests/${mine?.id ?? ''}/ask`, { data: { residentId } });
  const answered = await staff.post(`/api/staff/requests/${mine?.id ?? ''}/answer`, {
    data: { kind: 'connect', reply: 'Estoy en la cancha 3' },
  });
  expect(answered.status()).toBe(200);

  // The text goes out within a second or so, and says only that there is news.
  let text: { to: string; body: string } | undefined;
  await expect
    .poll(
      async () => {
        const sent = (await (await staff.get('/api/sms/simulator')).json()) as {
          sent: { to: string; body: string }[];
        };
        text = sent.sent.find((t) => t.to === e164 && t.body.includes(code));
        return text !== undefined;
      },
      { timeout: 10_000 },
    )
    .toBe(true);
  expect(text?.body).not.toContain('cancha');
  await staff.dispose();

  // The light page, on a phone with no JavaScript at all.
  const lite = await browser.newContext({ javaScriptEnabled: false, locale: 'en-US' });
  const plain = await lite.newPage();
  await plain.goto(`${E2E.sur}/c`);
  await expect(plain.getByRole('heading', { name: 'Check your request' })).toBeVisible();
  await expect(plain.getByRole('link', { name: '+525599990000' })).toHaveAttribute(
    'href',
    'sms:+525599990000',
  );
  await plain.getByLabel('Your code').fill(code.toLowerCase());
  await plain.getByRole('button', { name: 'Check' }).click();
  await expect(plain.getByRole('status')).toContainText('The person answered:');
  await expect(plain.getByRole('status')).toContainText('Estoy en la cancha 3');
  expect(plain.url()).not.toContain(code);
  await lite.close();
});

test('the light page is accessible, in Spanish too', async ({ page }) => {
  await page.goto(`${E2E.norte}/c?lang=es`);
  await expect(page.getByRole('heading', { name: 'Consulta tu solicitud' })).toBeVisible();
  // A place without texts shows no number.
  await expect(page.locator('a[href^="sms:"]')).toHaveCount(0);
  await page.getByLabel('Tu código').fill('LZ-AAAA-BBBB');
  await page.getByRole('button', { name: 'Consultar' }).click();
  await expect(page.getByRole('alert')).toContainText('Ninguna solicitud de aquí');
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(results.violations.map((v) => v.id)).toEqual([]);
});
