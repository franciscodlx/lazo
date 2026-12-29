import AxeBuilder from '@axe-core/playwright';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { E2E } from './stack.ts';

test.use({ baseURL: E2E.desk });

async function audit(page: Page): Promise<void> {
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(
    results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`),
  ).toEqual([]);
}

/** Staff of a place register someone, through that place's own staff API. */
async function register(
  request: APIRequestContext,
  origin: string,
  person: Record<string, unknown>,
): Promise<void> {
  const signIn = await request.post(`${origin}/api/staff/session`, {
    data: { passcode: E2E.passcode },
    headers: { Origin: origin },
  });
  expect(signIn.ok()).toBe(true);
  const made = await request.post(`${origin}/api/staff/residents`, {
    data: person,
    headers: { Origin: origin },
  });
  expect(made.status()).toBe(201);
}

/** Different people per test and project: the places' lists are shared by the whole run. */
const PEOPLE = {
  'search/desktop': {
    given: 'Pedro',
    surname: 'Salazar',
    listed: 'Pedro',
    listedSurname: 'Salasar',
    age: '45',
  },
  'search/phone': {
    given: 'Rosa María',
    surname: 'Luna',
    listed: 'Rosa Ma.',
    listedSurname: 'Luna',
    age: '58',
  },
  'handoff/desktop': {
    given: 'Tomás',
    surname: 'Herrera',
    listed: 'Tomas',
    listedSurname: 'Errera',
    age: '39',
  },
  'handoff/phone': {
    given: 'Graciela',
    surname: 'Núñez',
    listed: 'Chela',
    listedSurname: 'Nunes',
    age: '71',
  },
} as const;
const who = (test: 'search' | 'handoff', project: string) =>
  PEOPLE[`${test}/${project === 'phone' ? 'phone' : 'desktop'}`];

test('the desk lists its pinned places and passes an accessibility audit', async ({ page }) => {
  await page.goto('/');
  await expect(
    page.getByRole('heading', { level: 1, name: 'Find your people after a disaster' }),
  ).toBeVisible();
  await expect(page.locator('#places tr')).toHaveCount(3);
  await expect(page.locator('#ask-button')).toHaveText('Ask 3 places');
  await expect(page.locator('#assistant-status')).toContainText(/AI provider key|connected/);
  await audit(page);
});

test('one search asks only the places the family keeps ticked, and every answer is signed', async ({
  page,
  request,
}, info) => {
  const p = who('search', info.project.name);
  await register(request, E2E.sur, {
    givenNames: p.listed,
    firstSurname: p.listedSurname,
    age: { years: Number(p.age) },
    findability: 'open',
  });

  const contacted = new Set<string>();
  page.on('request', (r) => {
    if (r.url().endsWith('/api/check')) contacted.add(new URL(r.url()).origin);
  });

  await page.goto('/');
  await page.getByLabel('Given name(s)').fill(p.given);
  await page.getByLabel('First surname').fill(p.surname);
  await page.getByLabel('Age, if you know it').fill(p.age);
  await page.getByRole('button', { name: 'Ask 3 places' }).click();

  const consent = page.getByRole('dialog', { name: 'Ask 3 places about this person?' });
  await expect(consent).toBeVisible();
  await expect(consent.locator('.sent')).toHaveText(`${p.given} ${p.surname}, ${p.age}`);
  expect(contacted.size).toBe(0);
  await audit(page);
  await consent.getByLabel(/Puesto de Socorro Xochimilco/).uncheck();
  await consent.getByRole('button', { name: 'Ask these places' }).click();

  const results = page.locator('#results');
  await expect(results).toContainText('1 of 2 places may have the person you are looking for');
  await expect(results).toContainText('Every answer is signed by the place it came from.');
  await expect(results.locator('li.place')).toHaveCount(2);
  await expect(results.locator('li.place', { hasText: 'Hospital Comunitario Sur' })).toContainText(
    'Someone here may be the person',
  );
  expect([...contacted].sort()).toEqual([E2E.norte, E2E.sur]);
});

test('"Leave a request" opens the place with the search filled in, and its code comes back to My requests', async ({
  page,
  context,
  request: api,
}, info) => {
  const p = who('handoff', info.project.name);
  await register(api, E2E.sur, {
    givenNames: p.listed,
    firstSurname: p.listedSurname,
    age: { years: Number(p.age) },
    findability: 'open',
  });
  await page.goto('/');
  await page.getByLabel('Given name(s)').fill(p.given);
  await page.getByLabel('First surname').fill(p.surname);
  await page.getByRole('button', { name: 'Ask 3 places' }).click();
  await page.getByRole('button', { name: 'Ask these places' }).click();

  const card = page.locator('#results li.place', { hasText: 'Hospital Comunitario Sur' });
  const [place] = await Promise.all([
    context.waitForEvent('page'),
    card.getByRole('button', { name: /Leave a request at/ }).click(),
  ]);
  await expect(place.locator('#search-result')).toContainText(/may be the person|could be the person/);
  expect(place.url()).toBe(`${E2E.sur}/`);
  await expect(place.getByLabel('Given name(s)')).toHaveValue(p.given);

  await place.getByRole('button', { name: 'Leave a request' }).click();
  const dialog = place.getByRole('dialog');
  await dialog.getByLabel(/Phone, email/).fill('+52 55 4444 5555');
  await dialog.getByRole('button', { name: 'Leave my request' }).click();
  const code = (await place.locator('#search-result .code').textContent()) ?? '';
  expect(code).toMatch(/^LZ-/);

  await expect(page.locator('#requests')).toContainText(code);
  await expect(page.locator('#requests')).toContainText(`At Hospital Comunitario Sur`);
  await expect(page.locator('#requests-count')).not.toHaveText('0');

  // Staff at the hospital ask the person, who answers.
  const staff = await context.newPage();
  await staff.goto(`${E2E.sur}/staff`);
  await staff.getByLabel('Shelter passcode').fill(E2E.passcode);
  await staff.getByRole('button', { name: 'Sign in' }).click();
  const request = staff.locator('article.request', { hasText: code });
  await request.getByRole('button', { name: 'Go and ask this person' }).first().click();
  await request
    .getByLabel(/Their reply/)
    .fill('Estoy en el hospital, cama no importa, llámame al 55 6666 7777');
  await request.getByRole('button', { name: /They want to answer/ }).click();
  await expect(staff.locator('#staff-announcer')).toContainText('Answer recorded');

  await page.getByRole('button', { name: 'Check for answers' }).click();
  const row = page.locator('#requests li', { hasText: code });
  await expect(row).toContainText('The person chose to answer you');
  await expect(row.locator('blockquote')).toHaveText(
    'Estoy en el hospital, cama no importa, llámame al 55 6666 7777',
  );
  await audit(page);
});

test('declining the consent card sends nothing', async ({ page }) => {
  let sent = 0;
  page.on('request', (r) => {
    if (r.url().endsWith('/api/check')) sent++;
  });
  await page.goto('/');
  await page.getByLabel('Given name(s)').fill('Ana');
  await page.getByLabel('First surname').fill('Vega');
  await page.getByRole('button', { name: 'Ask 3 places' }).click();
  await page.getByRole('button', { name: "Don't ask" }).click();
  await expect(page.locator('#results')).toHaveText('Nothing was sent.');
  expect(sent).toBe(0);
});

test('the demo examples fill in the search with the people from the video and the README', async ({
  page,
}) => {
  await page.goto('/');
  const examples = page.locator('#demo-examples');
  await expect(examples).toHaveAttribute('open', '');
  await expect(examples).toContainText('Lazo knows Pepe is José');
  await examples.getByRole('button', { name: 'José Salas Nava, 58' }).click();
  await expect(page.getByLabel('Given name(s)')).toHaveValue('José');
  await expect(page.getByLabel('First surname')).toHaveValue('Salas');
  await expect(page.getByLabel('Second surname')).toHaveValue('Nava');
  await expect(page.getByLabel('Age, if you know it')).toHaveValue('58');
  await expect(page.getByLabel('Sex')).toHaveValue('male');
  await expect(page.getByRole('button', { name: 'Ask 3 places' })).toBeFocused();
  await examples.getByRole('button', { name: 'Ximena Báez Quiroz, 34' }).click();
  await expect(page.getByLabel('Given name(s)')).toHaveValue('Ximena');
  await expect(page.getByLabel('Sex')).toHaveValue('female');
  await audit(page);
});
