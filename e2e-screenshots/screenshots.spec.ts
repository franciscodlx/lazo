import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { E2E } from '../e2e/stack.ts';

const OUT = 'docs/screenshots';

async function staffApi(request: APIRequestContext, origin: string) {
  await request.post(`${origin}/api/staff/session`, {
    data: { passcode: E2E.passcode },
    headers: { Origin: origin },
  });
  return (path: string, data: object) =>
    request.post(`${origin}${path}`, { data, headers: { Origin: origin } });
}

async function shot(page: Page, name: string, target?: string): Promise<void> {
  if (target === undefined) await page.screenshot({ path: `${OUT}/${name}.png` });
  else await page.locator(target).screenshot({ path: `${OUT}/${name}.png` });
}

test('screenshots for the README and Devpost', async ({ page, request, context, browser }) => {
  test.setTimeout(120_000);
  // The demo people, written down by ear as volunteers would.
  const xochimilco = await staffApi(request, E2E.xochimilco);
  await xochimilco('/api/staff/residents', {
    givenNames: 'Jimena',
    firstSurname: 'Vaes',
    secondSurname: 'Kiroz',
    age: { years: 34 },
    sex: 'female',
    hometown: 'Xochimilco',
    findability: 'open',
  });

  // 1. The family desk: one search, three places, signed answers.
  await page.goto(E2E.desk);
  await shot(page, '01-desk');
  await page.getByLabel('Given name(s)').fill('Ximena');
  await page.getByLabel('First surname').fill('Báez');
  await page.getByLabel('Second surname').fill('Quiroz');
  await page.getByLabel('Age, if you know it').fill('34');
  await page.getByRole('button', { name: 'Ask 3 places' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await shot(page, '02-consent-card');
  await page.getByRole('button', { name: 'Ask these places' }).click();
  await expect(page.locator('#results')).toContainText('1 of 3 places');
  await page.locator('#search').scrollIntoViewIfNeeded();
  await shot(page, '03-signed-results', '#search');

  // 2. The place's own page, in Spanish, opened from the desk with the search filled in.
  const card = page.locator('#results li.place', { hasText: 'Puesto de Socorro Xochimilco' });
  const [place] = await Promise.all([
    context.waitForEvent('page'),
    card.getByRole('button', { name: /Leave a request at/ }).click(),
  ]);
  await place.setViewportSize({ width: 1280, height: 800 });
  await expect(place.locator('#search-result')).toContainText('may be the person');
  await place.getByRole('button', { name: 'Leave a request' }).click();
  const dialog = place.getByRole('dialog');
  await dialog.getByLabel(/Phone, email/).fill('+52 55 1111 2222');
  await dialog.getByLabel('Your relationship to them').fill('cousin');
  await dialog
    .getByLabel('A short message for them')
    .fill('Xime, soy Ana. Te estamos buscando, estamos bien.');
  await shot(place, '04-leave-request-in-the-places-window');
  await dialog.getByRole('button', { name: 'Leave my request' }).click();
  const code = (await place.locator('#search-result .code').textContent()) ?? '';
  await expect(page.locator('#requests')).toContainText(code);

  // 3. Staff: paste a list (no model needed), check the drafts, ask the person.
  const staff = await context.newPage();
  await staff.setViewportSize({ width: 1280, height: 800 });
  await staff.goto(`${E2E.xochimilco}/staff`);
  await staff.getByLabel('Shelter passcode').fill(E2E.passcode);
  await staff.getByRole('button', { name: 'Sign in' }).click();
  await staff
    .getByLabel(/Or type or paste the list/)
    .fill('Concepcion Gomes, 80?, F, Tláhuac\nJimena Vaes Kiroz, 34, F\n, como 60, H');
  await staff.getByRole('button', { name: 'Read the list' }).click();
  await expect(staff.getByRole('article', { name: 'Row 2' })).toContainText('Already registered');
  await shot(staff, '05-staff-intake-drafts', '#intake-drafts');
  const request_ = staff.locator('article.request', { hasText: code });
  await request_.getByRole('button', { name: 'Go and ask this person' }).first().click();
  await request_.getByRole('button', { name: 'Show this to the person' }).click();
  await expect(staff.locator('dialog.resident-view')).toContainText('Alguien te está buscando');
  await shot(staff, '06-the-person-decides');
  await staff.getByRole('button', { name: /Quiero responder/ }).click();
  await staff
    .getByLabel(/Tu respuesta/)
    .fill('Ana, estoy bien. Estoy en el puesto de Xochimilco, llámame al 55 3333 4444.');
  await staff.getByRole('button', { name: /Enviar mi respuesta/ }).click();
  await expect(staff.locator('dialog.resident-view')).toContainText('Gracias');

  // 4. The family reads the reply on the desk.
  await page.getByRole('button', { name: 'Check for answers' }).click();
  await expect(page.locator('#requests li', { hasText: code })).toContainText('chose to answer you');
  await page.locator('#requests').scrollIntoViewIfNeeded();
  await shot(page, '07-the-reply-reaches-the-family', 'section:has(#requests)');

  // 5. Spanish, and the offline console.
  const es = await browser.newContext({
    locale: 'es-MX',
    viewport: { width: 1280, height: 800 },
    deviceScaleFactor: 2,
  });
  const desk = await es.newPage();
  await desk.goto(E2E.desk);
  await shot(desk, '08-desk-in-spanish');
  const offline = await es.newPage();
  await offline.goto(`${E2E.sur}/staff`);
  await offline.getByLabel('Código del albergue').fill(E2E.passcode);
  await offline.getByRole('button', { name: 'Entrar' }).click();
  await expect(offline.getByRole('heading', { name: 'Hoy' })).toBeVisible();
  await offline.evaluate(() => navigator.serviceWorker.ready);
  await es.setOffline(true);
  await offline.reload();
  await offline.getByLabel(/^Nombre\(s\)/).fill('Rosa');
  await offline.getByLabel('Primer apellido').fill('Luna');
  await offline.getByRole('button', { name: 'Registrar', exact: true }).click();
  await expect(offline.locator('#offline-banner')).toBeVisible();
  await shot(offline, '09-staff-console-offline');
  await es.setOffline(false);
  await es.close();

  // Ayuda CDMX: a site that is not Lazo, reading the places' needs (ADR 0013).
  await page.goto(E2E.portal);
  await expect(page.locator('#places tr')).toHaveCount(3);
  await page.getByLabel('What you want to bring').fill('comida');
  await page.getByRole('button', { name: 'Check' }).click();
  await expect(page.locator('#check-result')).toContainText('Please do not bring it to:');
  await shot(page, '10-portal-what-can-i-bring', '#check');
  await shot(page, '12-portal-needs-board', '#board');

  // The staff change log, hash-chained (ADR 0014).
  const log = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  await log.goto(`${E2E.xochimilco}/staff`);
  await log.getByLabel('Shelter passcode').fill(E2E.passcode);
  await log.getByRole('button', { name: 'Sign in' }).click();
  await expect(log.locator('#audit-state')).toContainText('the chain is intact');
  await shot(log, '11-staff-change-log', 'section[aria-labelledby="records-heading"]');
  await log.close();
});
