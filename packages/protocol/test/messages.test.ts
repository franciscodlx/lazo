import { describe, expect, it } from 'vitest';
import {
  PersonQuerySchema,
  ShelterIdentitySchema,
  digestQuery,
  fromAge,
  normalizeTracingCode,
  toAge,
  toDescriptor,
  tracingCodeFrom,
  TRACING_CODE_PATTERN,
} from '../src/index.ts';

describe('PersonQuerySchema', () => {
  it('accepts what identifies a person and nothing else', () => {
    const parsed = PersonQuerySchema.parse({
      givenNames: ' María Guadalupe ',
      firstSurname: 'Hernández',
      age: { min: 65, max: 70 },
      sex: 'female',
    });
    expect(parsed.givenNames).toBe('María Guadalupe');
    expect(PersonQuerySchema.safeParse({ givenNames: 'Ana', phone: '555' }).success).toBe(false);
  });

  it('refuses impossible ages and empty names', () => {
    expect(PersonQuerySchema.safeParse({ givenNames: 'Ana', age: { years: 300 } }).success).toBe(false);
    expect(PersonQuerySchema.safeParse({ givenNames: 'Ana', age: { min: 9, max: 3 } }).success).toBe(false);
    expect(PersonQuerySchema.safeParse({ givenNames: '   ' }).success).toBe(false);
  });

  it('converts to the matcher descriptor and back', () => {
    const query = PersonQuerySchema.parse({ givenNames: 'Ana', firstSurname: 'Vega', age: { years: 29 } });
    expect(toDescriptor(query)).toMatchObject({ givenNames: 'Ana', age: { kind: 'exact', years: 29 } });
    expect(toDescriptor({ givenNames: 'Ana' }).age).toBeUndefined();
    expect(fromAge(toAge({ min: 1, max: 3 }))).toEqual({ min: 1, max: 3 });
    expect(fromAge(toAge({ years: 4 }))).toEqual({ years: 4 });
  });
});

describe('digestQuery', () => {
  it('does not depend on field order', async () => {
    expect(await digestQuery({ givenNames: 'Ana', firstSurname: 'Vega' })).toBe(
      await digestQuery({ firstSurname: 'Vega', givenNames: 'Ana' }),
    );
  });
});

describe('tracing codes', () => {
  it('makes codes in the readable alphabet', () => {
    const code = tracingCodeFrom(new Uint8Array([0, 1, 31, 32, 200, 255, 17, 9]));
    expect(code).toMatch(TRACING_CODE_PATTERN);
    expect(code).toBe('LZ-01Z0-8ZH9');
  });

  it('needs eight random bytes', () => {
    expect(() => tracingCodeFrom(new Uint8Array(3))).toThrow(RangeError);
  });

  it('reads back a code typed or dictated loosely', () => {
    expect(normalizeTracingCode('lz 01z0 8zh9')).toBe('LZ-01Z0-8ZH9');
    expect(normalizeTracingCode('01ZO-8ZH9')).toBe('LZ-01Z0-8ZH9');
    expect(normalizeTracingCode('LZ-I1Z0-8ZH9')).toBe('LZ-11Z0-8ZH9');
    expect(normalizeTracingCode('LZ-01Z0-8ZH')).toBeUndefined();
    expect(normalizeTracingCode('LZ-01Z0-8ZHU')).toBeUndefined();
  });
});

describe('ShelterIdentitySchema', () => {
  it('describes a shelter and its key', () => {
    const identity = {
      protocol: 'lazo/1',
      id: 'albergue-norte',
      name: 'Albergue Deportivo Norte',
      kind: 'shelter',
      locality: 'Ciudad de México',
      operator: 'Protección Civil (demo)',
      keyId: 'abcdefgh12345678',
      publicKey: { kty: 'OKP', crv: 'Ed25519', x: 'x'.repeat(43) },
    };
    expect(ShelterIdentitySchema.parse(identity)).toEqual(identity);
    expect(ShelterIdentitySchema.safeParse({ ...identity, id: 'Bad Id' }).success).toBe(false);
  });
});
