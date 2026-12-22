import { describe, expect, it } from 'vitest';
import { ShelterConfigSchema } from '../../shelter/src/infrastructure/config.ts';
import {
  kit,
  networkName,
  passcodeFrom,
  placeId,
  shelterConfig,
  validate,
  type PlaceForm,
} from '../site/src/lib/new-place.ts';

const FORM: PlaceForm = {
  name: 'Albergue Parroquial San José',
  kind: 'shelter',
  locality: 'Iztapalapa, Ciudad de México',
  operator: 'Parroquia de San José (Cáritas)',
  origin: 'https://albergue-sanjose.example.org/',
  address: 'Calle Hidalgo 12, salón parroquial',
  hours: 'Abierto 24 h; informes de 8 a 20',
  services: 'Camas\nComida caliente\n\nPrimeros auxilios',
  needs: 'Agua embotellada\nCobijas',
  doNotBring: 'Ropa usada',
  desks: 'https://lazo.franciscodlx.dev',
  theme: '#7A2E1F',
};

describe('open your place (ADR 0019)', () => {
  it('makes a configuration the Shelter Kit accepts as it is', () => {
    const config = shelterConfig(FORM);
    expect(ShelterConfigSchema.safeParse(config).success).toBe(true);
    expect(config).toMatchObject({
      id: 'albergue-parroquial-san-jose',
      network: 'albergue_parroquial_san_jose',
      theme: '#7a2e1f',
      facts: {
        services: ['Camas', 'Comida caliente', 'Primeros auxilios'],
        needs: ['Agua embotellada', 'Cobijas'],
      },
    });
  });

  it('derives ids and network names that the spec and the kit accept', () => {
    expect(placeId('  Hospital Ñuu Savi (Sur) ')).toBe('hospital-nuu-savi-sur');
    expect(networkName('1er-puesto')).toBe('place_1er_puesto');
    expect(placeId('x'.repeat(60))).toHaveLength(40);
  });

  it('says what is wrong, field by field, with the kit’s own limits', () => {
    expect(validate(FORM)).toEqual({});
    expect(
      validate({
        ...FORM,
        name: '¡!',
        origin: 'http://insecure.example',
        needs: Array.from({ length: 13 }, (_v, i) => `item ${i}`).join('\n'),
        doNotBring: 'x'.repeat(61),
        desks: 'not a url',
        theme: 'red',
        address: '',
      }),
    ).toEqual({
      name: 'name_too_short',
      origin: 'not_https',
      needs: 'too_many',
      doNotBring: 'item_too_long',
      desks: 'not_https',
      theme: 'not_a_color',
      address: 'required',
    });
  });

  it('makes a strong passcode from browser randomness, and the desk entry the kit pins', () => {
    const passcode = passcodeFrom(Uint8Array.from({ length: 18 }, (_v, i) => i * 13));
    expect(passcode).toMatch(/^[A-Za-z0-9_-]{24}$/);
    expect(() => passcodeFrom(new Uint8Array(4))).toThrow();
    const made = kit(FORM, passcode);
    expect(made.directoryEntry).toEqual({
      origin: 'https://albergue-sanjose.example.org',
      network: 'albergue_parroquial_san_jose',
      name: 'Albergue Parroquial San José',
    });
    expect(made.configFile).toBe('apps/shelter/shelters/albergue-parroquial-san-jose.json');
    expect(made.commands.join('\n')).toContain('LAZO_PLACE=albergue-parroquial-san-jose');
    expect(made.commands.join('\n')).not.toContain(passcode);
  });
});
