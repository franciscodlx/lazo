import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { E2E } from './stack.ts';

test.use({ baseURL: E2E.xochimilco });

async function audit(page: Page): Promise<void> {
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(
    results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`),
  ).toEqual([]);
}

async function signIn(page: Page): Promise<void> {
  await page.goto('/staff');
  await page.getByLabel('Shelter passcode').fill(E2E.passcode);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Today' })).toBeVisible();
}

const PEOPLE = {
  desktop: {
    family: { given: 'Graciela', surname: 'Núñez', age: '71' },
    line: 'Chela Nunes Soto, ~70, F, Tláhuac',
    listed: 'Chela',
  },
  phone: {
    family: { given: 'Rafael', surname: 'Ibarra', age: '52' },
    line: 'Rafa Ybarra, 52, H, Milpa Alta',
    listed: 'Rafa',
  },
} as const;

test('staff read a typed list, check each row, register; the person found decides on their own screen', async ({
  page,
  browser,
}, info) => {
  const p = PEOPLE[info.project.name === 'phone' ? 'phone' : 'desktop'];

  // A family leaves a request before the person arrives.
  const family = await (await browser.newContext()).newPage();
  await family.goto(`${E2E.xochimilco}/`);
  await family.getByLabel('Given name(s)').fill(p.family.given);
  await family.getByLabel('First surname').fill(p.family.surname);
  await family.getByLabel('Age, if you know it').fill(p.family.age);
  await family.getByRole('button', { name: 'Ask this place' }).click();
  await family.getByRole('button', { name: 'Leave a request' }).click();
  await family
    .getByRole('dialog')
    .getByLabel(/Phone, email/)
    .fill('+52 55 7777 8888');
  await family.getByRole('dialog').getByLabel('Your relationship to them').fill('daughter');
  await family
    .getByRole('dialog')
    .getByLabel('A short message for them')
    .fill('Te buscamos, estamos en casa de la tía.');
  await family.getByRole('dialog').getByRole('button', { name: 'Leave my request' }).click();
  const code = (await family.locator('#search-result .code').textContent()) ?? '';

  // Staff: no AI reader on this server, so they paste the paper list.
  await signIn(page);
  await expect(page.locator('#intake-ai-note')).toContainText('type or paste the list');
  await expect(page.getByText('Photo of a paper list')).toBeHidden();
  await page.getByLabel(/Or type or paste the list/).fill(`${p.line}\n, como 60, H`);
  await page.getByRole('button', { name: 'Read the list' }).click();

  const first = page.getByRole('article', { name: 'Row 1' });
  await expect(first).toContainText(`“${p.line}”`);
  await expect(first).toContainText('A family is looking for someone like this person');
  await expect(first.getByLabel('Given name(s)')).toHaveValue(p.listed);
  await expect(page.getByRole('article', { name: 'Row 2' })).toContainText('No name on this line');
  await expect(
    page.getByRole('article', { name: 'Row 2' }).getByLabel('Register this person'),
  ).not.toBeChecked();
  await audit(page);
  await first.getByLabel('Findable').check();
  await page.getByRole('button', { name: 'Register the checked people' }).click();
  await expect(page.locator('#staff-announcer')).toContainText(
    'Registered 1 person. Families are already looking for 1 of them',
  );
  await expect(page.locator('#alerts')).toContainText('very likely here');

  // Staff go to the person and hand over the screen.
  const card = page.locator('article.request', { hasText: code });
  await card.getByRole('button', { name: 'Go and ask this person' }).first().click();
  await card.getByRole('button', { name: 'Show this to the person' }).click();
  const screen = page.locator('dialog.resident-view');
  await expect(screen.getByRole('heading')).toContainText('Alguien te está buscando');
  await expect(screen).toContainText('daughter');
  await expect(screen).toContainText('Te buscamos, estamos en casa de la tía.');
  await audit(page);
  await screen.getByRole('button', { name: /Solo diles que estoy a salvo/ }).click();
  await expect(screen).toContainText('Les diremos que estás a salvo, sin decir dónde.');
  await screen.getByRole('button', { name: /Cerrar/ }).click();
  await expect(page.locator('article.request', { hasText: code })).toHaveCount(0);

  // The family reads only "safe".
  await family.getByLabel('Your code').fill(code);
  await family.getByRole('button', { name: 'Check for an answer' }).click();
  await expect(family.locator('#status-result')).toContainText('wants you to know they are safe');
  await expect(family.locator('#status-result blockquote')).toHaveCount(0);
});

test('the person can answer in their own words', async ({ page, browser }, info) => {
  const surname = info.project.name === 'phone' ? 'Montes' : 'Valle';
  const family = await (await browser.newContext()).newPage();
  await family.goto(`${E2E.xochimilco}/`);
  await family.getByLabel('Given name(s)').fill('Esteban');
  await family.getByLabel('First surname').fill(surname);
  await family.getByRole('button', { name: 'Ask this place' }).click();
  await family.getByRole('button', { name: 'Leave a request' }).click();
  await family
    .getByRole('dialog')
    .getByLabel(/Phone, email/)
    .fill('55 1212 3434');
  await family.getByRole('dialog').getByRole('button', { name: 'Leave my request' }).click();
  const code = (await family.locator('#search-result .code').textContent()) ?? '';

  await signIn(page);
  await page.getByLabel(/Or type or paste the list/).fill(`Esteban ${surname}, 30, H`);
  await page.getByRole('button', { name: 'Read the list' }).click();
  await page.getByRole('button', { name: 'Register the checked people' }).click();
  const card = page.locator('article.request', { hasText: code });
  await card.getByRole('button', { name: 'Go and ask this person' }).first().click();
  await card.getByRole('button', { name: 'Show this to the person' }).click();
  const screen = page.locator('dialog.resident-view');
  await expect(screen.getByRole('heading')).toContainText('Alguien te está buscando');
  await screen.getByRole('button', { name: /Quiero responder/ }).click();
  await expect(screen).toContainText('55 1212 3434');
  await screen.getByLabel(/Tu respuesta/).fill('Estoy bien, voy a casa mañana.');
  await screen.getByRole('button', { name: /Enviar mi respuesta/ }).click();
  await expect(screen).toContainText('Le daremos tu respuesta');

  await family.getByLabel('Your code').fill(code);
  await family.getByRole('button', { name: 'Check for an answer' }).click();
  await expect(family.locator('#status-result blockquote')).toHaveText('Estoy bien, voy a casa mañana.');
});
