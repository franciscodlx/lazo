/**
 * The family's requests, kept only in this browser (localStorage): which place holds a request,
 * its code, and whom it is for. No Lazo server ever stores who a family is looking for.
 */
export interface SavedRequest {
  readonly shelterId: string;
  readonly code: string;
  /** Who the request is for, as the family described them, for their own list. */
  readonly sought: string;
  readonly savedAt: string;
}

const KEY = 'lazo:requests';

export class SavedRequests {
  constructor(private readonly storage: Pick<Storage, 'getItem' | 'setItem'>) {}

  list(): SavedRequest[] {
    try {
      const value: unknown = JSON.parse(this.storage.getItem(KEY) ?? '[]');
      return Array.isArray(value) ? value.filter(isSaved) : [];
    } catch {
      return [];
    }
  }

  /** Adds a request once; saving the same code again changes nothing. */
  add(request: SavedRequest): boolean {
    const all = this.list();
    if (all.some((r) => r.code === request.code && r.shelterId === request.shelterId)) return false;
    this.storage.setItem(KEY, JSON.stringify([request, ...all]));
    return true;
  }

  remove(shelterId: string, code: string): void {
    this.storage.setItem(
      KEY,
      JSON.stringify(this.list().filter((r) => !(r.code === code && r.shelterId === shelterId))),
    );
  }
}

function isSaved(value: unknown): value is SavedRequest {
  if (typeof value !== 'object' || value === null) return false;
  const r = value as Record<string, unknown>;
  return (
    typeof r['shelterId'] === 'string' &&
    typeof r['code'] === 'string' &&
    typeof r['sought'] === 'string' &&
    typeof r['savedAt'] === 'string'
  );
}
