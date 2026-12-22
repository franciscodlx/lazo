import { mkdtempSync, writeFileSync, utimesSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadSource, pinnedReader, productionProblems } from '../src/config.ts';

const SOURCE = {
  name: 'Prod',
  places: [{ origin: 'https://lazo-norte.example', network: 'albergue_norte', name: 'Norte' }],
};

describe('desk configuration', () => {
  it('reads the pinned directory when it changes, and treats a bad file as not pinned', () => {
    const dir = mkdtempSync(join(tmpdir(), 'lazo-pin-'));
    const file = join(dir, 'pinned.json');
    const read = pinnedReader(file);
    expect(read()).toBeUndefined();
    writeFileSync(file, JSON.stringify({ protocol: 'lazo/1', name: 'A', pinnedAt: 'x', places: [] }));
    expect(read()?.name).toBe('A');
    writeFileSync(file, JSON.stringify({ nope: true }));
    utimesSync(file, new Date(), new Date(Date.now() + 5000));
    expect(read()).toBeUndefined();
  });

  it('loads a source with names', () => {
    const dir = mkdtempSync(join(tmpdir(), 'lazo-src-'));
    writeFileSync(join(dir, 's.json'), JSON.stringify(SOURCE));
    expect(loadSource(join(dir, 's.json')).places[0]?.name).toBe('Norte');
  });

  it('refuses http places and a missing proxy setting in production only', () => {
    expect(
      productionProblems({}, { ...SOURCE, places: [{ ...SOURCE.places[0]!, origin: 'http://x.example' }] }),
    ).toEqual([]);
    expect(productionProblems({ NODE_ENV: 'production', TRUST_PROXY: '1' }, SOURCE)).toEqual([]);
    expect(
      productionProblems(
        { NODE_ENV: 'production' },
        { ...SOURCE, places: [{ ...SOURCE.places[0]!, origin: 'http://x.example' }] },
      ),
    ).toHaveLength(2);
  });
});
