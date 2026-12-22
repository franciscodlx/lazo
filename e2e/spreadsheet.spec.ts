import { expect, test } from '@playwright/test';
import { E2E } from './stack.ts';

// Shelters already keep lists in Excel (ADR 0015): a CSV opens straight into drafts, read by rules.
test('staff open a CSV saved by Excel and register the checked people', async ({ page }, info) => {
  const tag = info.project.name === 'phone' ? 'Telefono' : 'Escritorio';
  const csv =
    '\uFEFFNombre;Apellido paterno;Apellido materno;Edad;Sexo;Colonia\r\n' +
    `Rosalía;Ortega${tag};Vidal;71;F;Santa Martha\r\n` +
    `Joaquín;Peña${tag};;~40;M;Iztapalapa\r\n` +
    `Inés;Salgado${tag};Ruiz;9;F;Iztapalapa\r\n`;
  await page.goto(`${E2E.xochimilco}/staff`);
  await page.getByLabel('Shelter passcode').fill(E2E.passcode);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Today' })).toBeVisible();

  await page.locator('#intake-file').setInputFiles({
    name: 'albergue.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(csv, 'utf8'),
  });
  const drafts = page.locator('#intake-drafts');
  await expect(drafts.getByLabel('Register this person')).toHaveCount(3);
  await expect(drafts).toContainText(`Ortega${tag}`);
  await drafts.getByRole('button', { name: 'Register the checked people' }).click();
  await expect(page.locator('#staff-announcer')).toContainText('Registered 3 people.');
});

test('an .xlsx file gets clear instructions instead of an error', async ({ page }) => {
  await page.goto(`${E2E.xochimilco}/staff`);
  await page.getByLabel('Shelter passcode').fill(E2E.passcode);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Today' })).toBeVisible();
  await page.locator('#intake-file').setInputFiles({
    name: 'lista.xlsx',
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    buffer: Buffer.from('PK'),
  });
  await expect(page.locator('#intake-status')).toContainText('File → Save as → CSV');
});
