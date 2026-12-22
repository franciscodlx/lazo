import { expect, test, type Page } from '@playwright/test';
import { E2E } from './stack.ts';

// A performance budget for the phones people actually have after a disaster (ADR 0015): slow 3G
// (≈ 400 kbit/s, 400 ms round trips) and a CPU four times slower than this machine. The forms must
// be usable before the AI assistant (the reference runtime, ~2 MB) has even arrived.
test.skip(({ browserName }) => browserName !== 'chromium', 'needs Chrome DevTools throttling');

const SLOW_3G = {
  offline: false,
  latency: 400,
  downloadThroughput: (400 * 1024) / 8,
  uploadThroughput: (400 * 1024) / 8,
};

async function throttle(page: Page): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Network.emulateNetworkConditions', SLOW_3G);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
}

/** Bytes of the site's own scripts (not the vendored runtime) the page downloaded. */
function ownScriptBytes(page: Page): () => number {
  let total = 0;
  page.on('response', (response) => {
    const url = new URL(response.url());
    if (!url.pathname.endsWith('.js') || url.pathname.includes('/runtime/')) return;
    void response
      .body()
      .then((body) => {
        total += body.length;
      })
      .catch(() => undefined);
  });
  return () => total;
}

const CASES = [
  {
    name: 'family desk',
    url: () => `${E2E.desk}/`,
    ready: (p: Page) => p.getByRole('button', { name: 'Ask 3 places' }),
    budgetMs: 6000,
    budgetBytes: 80_000,
  },
  {
    name: 'shelter page',
    url: () => `${E2E.norte}/`,
    ready: (p: Page) => p.locator('#fact-needs li').first(),
    budgetMs: 6000,
    budgetBytes: 80_000,
  },
  {
    name: 'relief portal',
    url: () => `${E2E.portal}/`,
    ready: (p: Page) => p.locator('#needs tr').first(),
    budgetMs: 8000,
    budgetBytes: 80_000,
  },
] as const;

for (const c of CASES) {
  test(`${c.name}: usable within ${c.budgetMs / 1000} s on slow 3G and a slow CPU`, async ({
    page,
  }, info) => {
    test.skip(info.project.name !== 'phone', 'measured once, as a phone');
    await throttle(page);
    const bytes = ownScriptBytes(page);
    const started = Date.now();
    await page.goto(c.url(), { waitUntil: 'commit' });
    await expect(c.ready(page)).toBeVisible({ timeout: c.budgetMs + 10_000 });
    const elapsed = Date.now() - started;
    test
      .info()
      .annotations.push({ type: 'measured', description: `${elapsed} ms, ${bytes()} B of own scripts` });
    console.log(`${c.name}: usable in ${elapsed} ms; own scripts ${bytes()} B (uncompressed)`);
    expect(elapsed).toBeLessThan(c.budgetMs);
    expect(bytes()).toBeLessThan(c.budgetBytes);
  });
}
