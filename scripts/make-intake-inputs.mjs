// Renders the image cases and synthesises the voice cases of the intake evals (ADR 0016):
//   node scripts/make-intake-inputs.mjs        (macOS: needs `say` and `afconvert`; Playwright's Chromium)
// Inputs are committed; re-run only when cases.json changes. They are synthetic on purpose: no
// real person's handwriting or voice. Fonts are the Mac's handwriting faces.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from '@playwright/test';

const dir = 'apps/shelter/evals/intake';
const { cases } = JSON.parse(readFileSync(join(dir, 'cases.json'), 'utf8'));
const escape = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');

function page(render) {
  const body = render.table
    ? `<table>${render.table
        .map(
          (row, i) =>
            `<tr>${row.map((c) => (i === 0 ? `<th>${escape(c)}</th>` : `<td>${escape(c)}</td>`)).join('')}</tr>`,
        )
        .join('')}</table>`
    : `<ol>${render.lines.map((l) => `<li>${escape(l)}</li>`).join('')}</ol>`;
  return `<!doctype html><meta charset="utf-8"><style>
    body{margin:0;background:#d8d2c4}
    .sheet{width:760px;margin:30px;padding:40px 48px;background:#fbf8ef;
      background-image:repeating-linear-gradient(#fbf8ef 0 37px,#b9cde0 37px 38px);
      transform:rotate(${render.rotate}deg);box-shadow:0 4px 14px #0004;font-family:'${render.font}',cursive;
      color:#1b2a59;font-size:27px;line-height:38px}
    h1{font-size:30px;margin:0 0 12px;color:#7a1f1f}
    ol{margin:0;padding-left:28px} li{margin:0}
    table{border-collapse:collapse;width:100%} th,td{border:2px solid #555;padding:4px 10px;text-align:left;font-weight:normal}
    th{color:#7a1f1f}
  </style><div class="sheet"><h1>${escape(render.title)}</h1>${body}</div>`;
}

const browser = await chromium.launch();
const tab = await browser.newPage({ viewport: { width: 860, height: 600 }, deviceScaleFactor: 1 });
const work = mkdtempSync(join(tmpdir(), 'lazo-evals-'));
for (const c of cases) {
  const out = join(dir, 'inputs', c.file ?? '');
  if (c.kind === 'image') {
    await tab.setContent(page(c.render));
    await tab.locator('.sheet').screenshot({ path: out, type: 'jpeg', quality: 72 });
    console.log(`image ${c.file}`);
  } else if (c.kind === 'voice') {
    const aiff = join(work, `${c.id}.aiff`);
    execFileSync('say', ['-v', c.say.voice, '-r', '165', '-o', aiff, c.say.text]);
    execFileSync('afconvert', ['-f', 'WAVE', '-d', 'LEI16@16000', '-c', '1', aiff, out]);
    console.log(`voice ${c.file}`);
  }
}
await browser.close();
