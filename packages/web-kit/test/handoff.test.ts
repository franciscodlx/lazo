import { describe, expect, it } from 'vitest';
import { isRequestLeftMessage, readSearchFragment, searchFragment } from '../src/index.ts';

describe('desk ↔ shelter hand-off', () => {
  it('round-trips a search through the URL fragment, accents included', () => {
    const query = { givenNames: 'María Guadalupe', firstSurname: 'Hernández', age: { years: 67 } };
    const fragment = searchFragment(query);
    expect(fragment).toMatch(/^#lazo-search=[A-Za-z0-9_-]+$/);
    expect(readSearchFragment(fragment)).toEqual(query);
  });

  it('ignores other fragments and anything that is not a valid query', () => {
    expect(readSearchFragment('#search')).toBeUndefined();
    expect(readSearchFragment('#lazo-search=!!!')).toBeUndefined();
    expect(readSearchFragment(searchFragment({ givenNames: 'Ana', phone: '555' } as never))).toBeUndefined();
  });

  it('accepts only well-formed "request left" messages', () => {
    expect(isRequestLeftMessage({ type: 'lazo/request-left', shelterId: 'a', code: 'LZ-01Z0-8ZH9' })).toBe(
      true,
    );
    expect(isRequestLeftMessage({ type: 'lazo/request-left', shelterId: 'a', code: 'nope' })).toBe(false);
    expect(isRequestLeftMessage({ type: 'other' })).toBe(false);
    expect(isRequestLeftMessage(null)).toBe(false);
  });
});
