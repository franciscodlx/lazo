/**
 * What shelters need, across places, decided by code (ADR 0013). Staff write needs in free text,
 * in English or Spanish; this module groups them into common relief categories so a donor can
 * ask "who needs water?" in either language, and warns when a place asks NOT to bring something.
 * Pure: no fetching, no DOM.
 */

export interface PlaceNeeds {
  readonly placeId: string;
  readonly name: string;
  readonly kind: 'shelter' | 'hospital' | 'field_post';
  readonly locality: string;
  readonly page: string;
  readonly needs: readonly string[];
  readonly doNotBring: readonly string[];
  readonly updatedAt: string;
}

export interface Category {
  readonly key: string;
  readonly en: string;
  readonly es: string;
  /** Folded words (no accents, lower case). A word of 5+ letters also matches its plural (+1–2 letters). */
  readonly words: readonly string[];
}

export const CATEGORIES: readonly Category[] = [
  { key: 'water', en: 'Water', es: 'Agua', words: ['water', 'agua'] },
  { key: 'diapers', en: 'Diapers', es: 'Pañales', words: ['diaper', 'nappy', 'nappies', 'panal', 'panales'] },
  { key: 'formula', en: 'Baby formula', es: 'Fórmula para bebé', words: ['formula'] },
  {
    key: 'blankets',
    en: 'Blankets',
    es: 'Cobijas',
    words: ['blanket', 'cobija', 'manta', 'mantas', 'cobertor', 'frazada'],
  },
  { key: 'chargers', en: 'Phone chargers', es: 'Cargadores', words: ['charger', 'cargador'] },
  { key: 'lights', en: 'Flashlights', es: 'Lámparas', words: ['flashlight', 'torch', 'lampara', 'linterna'] },
  {
    key: 'batteries',
    en: 'Batteries',
    es: 'Pilas',
    words: ['battery', 'batteries', 'pila', 'pilas', 'bateria'],
  },
  {
    key: 'food',
    en: 'Food',
    es: 'Comida',
    words: ['food', 'comida', 'alimento', 'despensa', 'canned', 'enlatado'],
  },
  { key: 'clothing', en: 'Clothing', es: 'Ropa', words: ['clothing', 'clothes', 'ropa'] },
  {
    key: 'medicine',
    en: 'Medicines',
    es: 'Medicinas',
    words: ['medicine', 'medicina', 'medicamento', 'medication'],
  },
  {
    key: 'hygiene',
    en: 'Hygiene items',
    es: 'Artículos de higiene',
    words: ['hygiene', 'higiene', 'soap', 'jabon', 'toothpaste', 'sanitary', 'toallas'],
  },
  {
    key: 'blood',
    en: 'Blood donors',
    es: 'Donantes de sangre',
    words: ['blood', 'sangre', 'donor', 'donante'],
  },
  {
    key: 'mobility',
    en: 'Wheelchairs and mobility aids',
    es: 'Sillas de ruedas y apoyos',
    words: ['wheelchair', 'crutch', 'crutches', 'walker', 'silla', 'muleta', 'andadera'],
  },
];

/** Lower case, no accents, no parenthesised notes, only letters, digits and single spaces. */
export function fold(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/\([^)]*\)/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function wordMatches(token: string, word: string): boolean {
  // Plurals only ("diapers", "cargadores"), never longer words ("waterproof", "pilar").
  return token === word || (word.length >= 5 && token.startsWith(word) && token.length - word.length <= 2);
}

/** The relief category a free-text item belongs to, if any. */
export function categoryOf(text: string): Category | undefined {
  const tokens = fold(text).split(' ');
  return CATEGORIES.find((category) =>
    category.words.some((word) => tokens.some((token) => wordMatches(token, word))),
  );
}

/** Two items mean the same thing: same category, or the same words once folded. */
export function sameThing(a: string, b: string): boolean {
  const ca = categoryOf(a);
  const cb = categoryOf(b);
  if (ca !== undefined || cb !== undefined) return ca?.key === cb?.key;
  const fa = fold(a);
  const fb = fold(b);
  return fa.length > 0 && (fa === fb || fa.includes(fb) || fb.includes(fa));
}

export interface PlaceRef {
  readonly placeId: string;
  readonly name: string;
  /** The place's own words for it. */
  readonly asked: string;
}

export interface NeedRow {
  readonly key: string;
  readonly en: string;
  readonly es: string;
  readonly places: readonly PlaceRef[];
}

/** Every need, grouped by category; most-asked first, then by name. */
export function aggregateNeeds(places: readonly PlaceNeeds[]): NeedRow[] {
  const rows = new Map<string, { key: string; en: string; es: string; places: PlaceRef[] }>();
  for (const place of places) {
    for (const need of place.needs) {
      const category = categoryOf(need);
      const key = category?.key ?? `other:${fold(need)}`;
      const row = rows.get(key) ?? {
        key,
        en: category?.en ?? need,
        es: category?.es ?? need,
        places: [],
      };
      if (!row.places.some((p) => p.placeId === place.placeId))
        row.places.push({ placeId: place.placeId, name: place.name, asked: need });
      rows.set(key, row);
    }
  }
  return [...rows.values()].sort((a, b) => b.places.length - a.places.length || a.en.localeCompare(b.en));
}

export interface DonationAdvice {
  readonly item: string;
  readonly category?: string;
  /** Places that asked for it, in their own words. */
  readonly wanted: readonly PlaceRef[];
  /** Places that asked people NOT to bring something like it: show their exact rule. */
  readonly refused: readonly PlaceRef[];
}

/** "agua, comida casera y pilas" → ["agua", "comida casera", "pilas"]: each item is checked on its own. */
export function splitItems(text: string): string[] {
  return text
    .split(/\s*(?:[,;/+\n]|\s(?:y|e|and|&)\s)\s*/i)
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
}

/**
 * Where an item helps, and where a place asked people not to bring it. A list ("water, home-cooked
 * food") is checked item by item, so a refused item is never hidden behind a wanted one.
 */
export function whereToBring(item: string, places: readonly PlaceNeeds[]): DonationAdvice {
  const parts = splitItems(item);
  const items = parts.length > 0 ? parts : [item];
  const wanted: PlaceRef[] = [];
  const refused: PlaceRef[] = [];
  const add = (list: PlaceRef[], ref: PlaceRef) => {
    if (!list.some((r) => r.placeId === ref.placeId && r.asked === ref.asked)) list.push(ref);
  };
  for (const place of places) {
    for (const one of items) {
      const asked = place.needs.find((need) => sameThing(one, need));
      if (asked !== undefined) add(wanted, { placeId: place.placeId, name: place.name, asked });
      const rule = place.doNotBring.find((rule) => sameThing(one, rule));
      if (rule !== undefined) add(refused, { placeId: place.placeId, name: place.name, asked: rule });
    }
  }
  const category = items.length === 1 ? categoryOf(items[0] ?? '') : undefined;
  return { item, ...(category === undefined ? {} : { category: category.key }), wanted, refused };
}

/** A place's facts older than this are shown as possibly out of date. */
export const STALE_AFTER_HOURS = 24;

/**
 * A list staff updated more than a day ago. A place that never edited its facts publishes the
 * epoch (as first published): its age is unknown, not old, so it is not flagged.
 */
export function isStale(updatedAt: string, now: Date, hours = STALE_AFTER_HOURS): boolean {
  const at = Date.parse(updatedAt);
  if (at === 0) return false;
  return Number.isNaN(at) || now.getTime() - at > hours * 3_600_000;
}
