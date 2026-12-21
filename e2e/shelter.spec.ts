import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { E2E } from './stack.ts';

test.use({ baseURL: E2E.norte });

const PASSCODE = E2E.passcode;

/** WCAG 2.2 AA on our own markup. The runtime's chat is audited too: it is part of the page. */
async function audit(page: Page): Promise<void> {
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(
    results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`),
  ).toEqual([]);
}

/** Unique names per run and project: the shelter's database is shared by the whole run. */
function person(testInfo: { project: { name: string } }) {
  const suffix = testInfo.project.name === 'phone' ? 'Quiroz' : 'Báez';
  return {
    given: 'Ximena',
    surname: suffix,
    writtenGiven: 'Jimena',
    writtenSurname: suffix === 'Báez' ? 'Vaes' : 'Kiroz',
  };
}

test('the public page shows the shelter and passes an accessibility audit', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1, name: 'Albergue Deportivo Norte' })).toBeVisible();
  await expect(page.getByText('Shelters never ask for money')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'We need' })).toBeVisible();
  await expect(page.locator('#fact-needs li').first()).toHaveText('Adult diapers');
  await expect(page.locator('#key-id')).not.toHaveText('…');
  await expect(page.locator('#assistant-status')).toContainText(/AI provider key|connected/);
  await audit(page);
});

test('a family searches with no AI, leaves a request; staff ask the person; the family reads the reply', async ({
  page,
  browser,
}, testInfo) => {
  const p = person(testInfo);

  // The family: nobody findable matches yet.
  await page.goto('/');
  await page.getByLabel('Given name(s)').fill(p.given);
  await page.getByLabel('First surname').fill(p.surname);
  await page.getByLabel('Age, if you know it').fill('34');
  await page.getByRole('button', { name: 'Ask this place' }).click();
  await expect(page.locator('#search-result')).toContainText('cannot confirm anyone');
  await expect(page.locator('#search-result')).toContainText('Signed by this place');

  // They leave a request in the shelter's own form.
  await page.getByRole('button', { name: 'Leave a request' }).click();
  const dialog = page.getByRole('dialog', { name: /Leave a request with/ });
  await expect(dialog).toBeVisible();
  await audit(page);
  await dialog.getByRole('button', { name: 'Leave my request' }).click();
  await expect(dialog.getByRole('alert')).toHaveText('Please say how the person can reach you.');
  await dialog.getByLabel(/Phone, email/).fill('+52 55 1111 2222');
  await dialog.getByLabel('Your relationship to them').fill('sister');
  await dialog.getByLabel('A short message for them').fill('Xime, soy Ana. Estamos bien.');
  await dialog.getByRole('button', { name: 'Leave my request' }).click();
  await expect(dialog).toBeHidden();
  const code = (await page.locator('#search-result .code').textContent()) ?? '';
  expect(code).toMatch(/^LZ-[0-9A-Z]{4}-[0-9A-Z]{4}$/);

  // Staff, in another browser: she arrives, written down by ear, and chooses "ask me first".
  const staffContext = await browser.newContext();
  const staff = await staffContext.newPage();
  await staff.goto('/staff');
  await staff.getByLabel('Shelter passcode').fill(PASSCODE);
  await staff.getByRole('button', { name: 'Sign in' }).click();
  await expect(staff.getByRole('heading', { name: 'Today' })).toBeVisible();
  await audit(staff);
  await staff.getByLabel(/^Given name\(s\)/).fill(p.writtenGiven);
  await staff.getByLabel('First surname').fill(p.writtenSurname);
  await staff.getByLabel('Age (or best guess)').fill('35');
  await staff.getByRole('button', { name: 'Register' }).click();
  await expect(staff.locator('#staff-announcer')).toContainText(
    'Someone is already looking for a person like them',
  );

  // The request shows her as a close match; staff go and ask her.
  const card = staff.locator('article.request', { hasText: `Looking for ${p.given} ${p.surname}` });
  await expect(card).toContainText(`${p.writtenGiven} ${p.writtenSurname}`);
  await expect(card).toContainText('sounds the same');
  await card.getByRole('button', { name: 'Go and ask this person' }).first().click();
  await expect(card).toContainText('Contact they left: +52 55 1111 2222');
  await card.getByLabel(/Their reply/).fill('Ana, estoy bien. Llámame al 55 3333 4444.');
  await card.getByRole('button', { name: /They want to answer/ }).click();
  await expect(staff.locator('#staff-announcer')).toContainText('Answer recorded');
  await staffContext.close();

  // The family checks the code and reads her reply.
  await page.getByLabel('Your code').fill(code.toLowerCase());
  await page.getByRole('button', { name: 'Check for an answer' }).click();
  await expect(page.locator('#status-result')).toContainText('chose to answer you');
  await expect(page.locator('#status-result blockquote')).toHaveText(
    'Ana, estoy bien. Llámame al 55 3333 4444.',
  );
  await expect(page.locator('#status-result')).toContainText('Signed by this place');
});

test('a vague search is refused so nobody can browse the list', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('Given name(s)').fill('M.');
  await page.getByLabel('First surname').fill('H.');
  await page.getByRole('button', { name: 'Ask this place' }).click();
  await expect(page.locator('#search-result')).toContainText(
    'at least one full given name and one full surname',
  );
  await expect(page.getByRole('button', { name: 'Leave a request' })).toHaveCount(0);
});

test('staff sign-in refuses a wrong passcode', async ({ page }) => {
  await page.goto('/staff');
  await page.getByLabel('Shelter passcode').fill('wrong-passcode');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('alert')).toHaveText('That passcode is not right.');
  await expect(page.locator('#console')).toBeHidden();
});
