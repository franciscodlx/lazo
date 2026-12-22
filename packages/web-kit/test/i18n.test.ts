import { describe, expect, it } from 'vitest';
import { pickLang } from '../src/i18n.ts';

describe('pickLang', () => {
  it('prefers the visitor’s choice, then the first browser language we speak, then English', () => {
    expect(pickLang({ stored: 'es', browser: ['en-US'] })).toBe('es');
    expect(pickLang({ stored: null, browser: ['fr-FR', 'es-MX', 'en'] })).toBe('es');
    expect(pickLang({ stored: 'xx', browser: ['EN-gb'] })).toBe('en');
    expect(pickLang({ stored: null, browser: ['de'] })).toBe('en');
  });
});
