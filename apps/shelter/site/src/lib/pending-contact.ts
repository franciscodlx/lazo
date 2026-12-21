import type { Seeker } from './api.ts';

/**
 * Hands the details the family typed in the confirmation form (site.ts) to the leave_request
 * action that runs right after. The runtime owns the confirmation; this only carries what the
 * visitor typed past the model, which never sees it.
 */
export const PendingContact = {
  current: undefined as Seeker | undefined,

  put(seeker: Seeker): void {
    this.current = seeker;
  },

  take(): Seeker | undefined {
    const seeker = this.current;
    this.current = undefined;
    return seeker;
  },
};
