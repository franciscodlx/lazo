import { expect, test } from '@playwright/test';
import { E2E } from './stack.ts';

// Found while testing "Open your place": the places table pushed the desk wider than a phone.
// No public page may scroll sideways on a phone.
for (const [name, url] of [
  ['family desk', `${E2E.desk}/`],
  ['open your place', `${E2E.desk}/open.html`],
  ['shelter page', `${E2E.norte}/`],
  ['relief portal', `${E2E.portal}/`],
] as const) {
  test(`${name} fits a phone's width`, async ({ page }, info) => {
    test.skip(info.project.name !== 'phone', 'phone only');
    await page.goto(url);
    await page.waitForLoadState('networkidle');
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });
}
