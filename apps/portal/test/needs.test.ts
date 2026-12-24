import { describe, expect, it } from 'vitest';
import {
  aggregateNeeds,
  categoryOf,
  fold,
  isStale,
  sameThing,
  splitItems,
  whereToBring,
  type PlaceNeeds,
} from '../site/src/lib/needs.ts';

const place = (placeId: string, needs: string[], doNotBring: string[] = []): PlaceNeeds => ({
  placeId,
  name: placeId,
  kind: 'shelter',
  locality: 'CDMX',
  page: `https://${placeId}.example/`,
  needs,
  doNotBring,
  updatedAt: '2026-12-21T10:00:00Z',
});

const norte = place(
  'norte',
  ['Adult diapers', 'Bottled water', 'Baby formula (sealed)', 'Blankets', 'Phone chargers (USB-C)'],
  ['Used clothing', 'Home-cooked food', 'Medicines without a label'],
);
const sur = place(
  'sur',
  ['Blood donors (type O)', 'Wheelchairs on loan'],
  ['Food for patients', 'Medicines'],
);
const xochi = place('xochi', ['Flashlights', 'Batteries (AA)', 'Bottled water'], ['Clothing', 'Cooked food']);
const all = [norte, sur, xochi];

describe('fold', () => {
  it('drops accents, case, notes in brackets and punctuation', () => {
    expect(fold('Pañales (talla G), ¡urgente!')).toBe('panales urgente');
  });
});

describe('categoryOf', () => {
  it.each([
    ['Bottled water', 'water'],
    ['agua embotellada', 'water'],
    ['Adult diapers', 'diapers'],
    ['pañales para adulto', 'diapers'],
    ['Cobijas', 'blankets'],
    ['Batteries (AA)', 'batteries'],
    ['pilas AA', 'batteries'],
    ['Flashlights', 'lights'],
    ['Home-cooked food', 'food'],
    ['Medicines without a label', 'medicine'],
    ['Blood donors (type O)', 'blood'],
  ])('%s → %s', (text, key) => {
    expect(categoryOf(text)?.key).toBe(key);
  });

  it('leaves unknown items alone instead of guessing', () => {
    expect(categoryOf('Spanish–Nahuatl interpreters')).toBeUndefined();
  });

  it('does not match short words inside longer ones', () => {
    // "pila" (battery) must not match "pilar"; only words of 5+ letters match as prefixes.
    expect(categoryOf('Pilar de concreto')).toBeUndefined();
  });
});

describe('aggregateNeeds', () => {
  it('groups the same need across places, most-asked first, keeping each place’s words', () => {
    const rows = aggregateNeeds(all);
    expect(rows[0]).toMatchObject({ key: 'water', es: 'Agua' });
    expect(rows[0]?.places.map((p) => [p.placeId, p.asked])).toEqual([
      ['norte', 'Bottled water'],
      ['xochi', 'Bottled water'],
    ]);
    expect(rows.find((r) => r.key === 'lights')?.places).toHaveLength(1);
  });

  it('keeps needs with no category as their own row', () => {
    const rows = aggregateNeeds([place('a', ['Sign-language interpreters'])]);
    expect(rows).toEqual([
      {
        key: 'other:sign language interpreters',
        en: 'Sign-language interpreters',
        es: 'Sign-language interpreters',
        places: [{ placeId: 'a', name: 'a', asked: 'Sign-language interpreters' }],
      },
    ]);
  });

  it('counts a place once per row even if it lists the need twice', () => {
    expect(aggregateNeeds([place('a', ['Water', 'Agua'])])[0]?.places).toHaveLength(1);
  });
});

describe('whereToBring', () => {
  it('tells batteries from flashlights', () => {
    expect(whereToBring('pilas', all).wanted.map((p) => p.asked)).toEqual(['Batteries (AA)']);
  });

  it('answers in Spanish for items written in English', () => {
    const advice = whereToBring('agua', all);
    expect(advice.category).toBe('water');
    expect(advice.wanted.map((p) => p.placeId)).toEqual(['norte', 'xochi']);
    expect(advice.refused).toEqual([]);
  });

  it('warns with the place’s exact rule when it asked people not to bring it', () => {
    const advice = whereToBring('comida', all);
    expect(advice.wanted).toEqual([]);
    expect(advice.refused.map((p) => [p.placeId, p.asked])).toEqual([
      ['norte', 'Home-cooked food'],
      ['sur', 'Food for patients'],
      ['xochi', 'Cooked food'],
    ]);
  });

  it('checks a list item by item, so a refused item is never hidden behind a wanted one', () => {
    const advice = whereToBring('agua, comida casera y pilas', all);
    expect(advice.wanted.map((p) => [p.placeId, p.asked])).toEqual([
      ['norte', 'Bottled water'],
      ['xochi', 'Bottled water'],
      ['xochi', 'Batteries (AA)'],
    ]);
    expect(advice.refused.map((p) => p.placeId)).toEqual(['norte', 'sur', 'xochi']);
    expect(advice.category).toBeUndefined();
    expect(splitItems('water and blankets / diapers')).toEqual(['water', 'blankets', 'diapers']);
    // "y" inside a word is not a separator.
    expect(splitItems('pilas y yogur')).toEqual(['pilas', 'yogur']);
  });

  it('matches uncategorised items by their words', () => {
    const advice = whereToBring('interpreters', [place('a', ['Sign-language interpreters'])]);
    expect(advice.wanted).toHaveLength(1);
    expect(advice.category).toBeUndefined();
  });

  it('never matches an empty item', () => {
    expect(whereToBring('  ', all).wanted).toEqual([]);
  });
});

describe('sameThing', () => {
  it('a categorised item never equals an uncategorised one', () => {
    expect(sameThing('water', 'waterproof sheets')).toBe(false);
  });
});

describe('isStale', () => {
  const now = new Date('2026-12-22T12:00:00Z');
  it('is fresh within a day and stale after', () => {
    expect(isStale('2026-12-21T13:00:00Z', now)).toBe(false);
    expect(isStale('2026-12-21T11:00:00Z', now)).toBe(true);
  });
  it('does not flag a list as first published (the epoch): its age is unknown, not old', () => {
    expect(isStale(new Date(0).toISOString(), now)).toBe(false);
  });
  it('treats an unreadable date as stale', () => {
    expect(isStale('yesterday', now)).toBe(true);
  });
});
