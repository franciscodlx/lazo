import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  fallbackIntakeFrom,
  listShelterIds,
  loadShelterConfig,
  productionProblems,
} from '../../src/infrastructure/config.ts';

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

  it('refuses a short demo passcode, or one equal to the real one (ADR 0022)', () => {
    const good = {
      NODE_ENV: 'production',
      STAFF_PASSCODE: 'a'.repeat(16),
      TRUST_PROXY: '1',
    };
    expect(productionProblems({ ...good, STAFF_DEMO_PASSCODE: 'lazo-judges-2027' })).toEqual([]);
    expect(productionProblems({ ...good, STAFF_DEMO_PASSCODE: 'short' })).toEqual([
      'STAFF_DEMO_PASSCODE, when set, must have at least 12 characters',
    ]);
    expect(productionProblems({ ...good, STAFF_DEMO_PASSCODE: 'a'.repeat(16) })).toEqual([
      'STAFF_DEMO_PASSCODE must differ from STAFF_PASSCODE',
    ]);
  });
});

describe('fallbackIntakeFrom (ADR 0021)', () => {
  it('is off without a fallback router', () => {
    expect(fallbackIntakeFrom({})).toBeUndefined();
    expect(fallbackIntakeFrom({ LLM_FALLBACK_API_KEY: 'k' })).toBeUndefined();
  });

  it("uses the models the evals measured when the router is Otari's", () => {
    expect(
      fallbackIntakeFrom({
        LLM_FALLBACK_BASE_URL: 'https://eu.api.otari.ai/api/v1',
        LLM_FALLBACK_API_KEY: 'otk_v1_eu_x',
        LLM_FALLBACK_MODEL: 'alibaba/qwen3.8-flash',
      }),
    ).toEqual({
      apiKey: 'otk_v1_eu_x',
      baseUrl: 'https://eu.api.otari.ai/api/v1',
      visionModel: 'alibaba/qwen3-vl-30b-a3b-instruct',
      textModel: 'alibaba/qwen3-235b-a22b-instruct-2507',
      transcribeModel: 'alibaba/qwen3-asr-1.7b',
    });
  });

  it('uses the chat model and no speech for another router, unless told', () => {
    const other = fallbackIntakeFrom({
      LLM_FALLBACK_BASE_URL: 'https://openrouter.example/api/v1',
      LLM_FALLBACK_API_KEY: 'k',
      LLM_FALLBACK_MODEL: 'some/model',
    });
    expect(other).toMatchObject({
      visionModel: 'some/model',
      textModel: 'some/model',
      transcribeModel: undefined,
    });
    // A host that only contains "otari.ai" is not Otari.
    expect(
      fallbackIntakeFrom({
        LLM_FALLBACK_BASE_URL: 'https://nototari.ai.example/v1',
        LLM_FALLBACK_API_KEY: 'k',
        LLM_FALLBACK_MODEL: 'm',
      })?.transcribeModel,
    ).toBeUndefined();
  });
});
