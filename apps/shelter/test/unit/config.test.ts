import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { listShelterIds, loadShelterConfig } from '../../src/infrastructure/config.ts';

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
});
