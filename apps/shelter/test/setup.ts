import { useLang } from '@lazo/web-kit';
import { beforeEach } from 'vitest';

// Tests read English; the machine's own language (navigator.languages in Node) must not matter.
beforeEach(() => {
  useLang('en');
});
