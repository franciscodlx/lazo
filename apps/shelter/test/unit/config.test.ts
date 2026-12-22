import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { listShelterIds, loadShelterConfig, productionProblems } from '../../src/infrastructure/config.ts';

const shelters = resolve(import.meta.dirname, '../../shelters');

describe('shelter configuration', () => {
  it('lists only the shelter files, not the seed folder', () => {
    expect(listShelterIds(shelters)).toEqual(['albergue-norte', 'hospital-sur', 'puesto-xochimilco']);
  });

  it('loads every configured shelter, with a network name equal to its id', () => {
    for (const id of listShelterIds(shelters)) {
      const config = loadShelterConfig(join(shelters, `${id}.json`));
      expect(config.id).toBe(id);
      expect(config.network).toBe(id.replace(/-/g, '_'));
    }
  });

  it('refuses weak passcodes, a missing proxy setting and http desks in production only', () => {
    expect(productionProblems({ STAFF_PASSCODE: 'x' })).toEqual([]);
    const good = {
      NODE_ENV: 'production',
      STAFF_PASSCODE: 'a'.repeat(16),
      TRUST_PROXY: '1',
      LAZO_DESK_ORIGINS: 'https://lazo.example',
    };
    expect(productionProblems(good)).toEqual([]);
    expect(
      productionProblems({
        ...good,
        STAFF_PASSCODE: 'short',
        TRUST_PROXY: '',
        LAZO_DESK_ORIGINS: 'http://lazo.example',
      }),
    ).toHaveLength(3);
  });
});
