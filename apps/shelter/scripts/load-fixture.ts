/**
 * SHELTER=<id> DATA_DIR=<dir> PEOPLE=2000 tsx scripts/load-fixture.ts
 * Fills a place's database with fictional people for the load test (ADR 0015): common Mexican
 * names, two surnames, varied ages and spellings, deterministic. Never run it on a real place.
 */
import { mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { openDatabase, SqliteResidents } from '../src/infrastructure/sqlite.ts';

const appRoot = resolve(import.meta.dirname, '..');
const shelterId = process.env['SHELTER'] ?? 'albergue-norte';
const dataDir = resolve(process.env['DATA_DIR'] ?? join(appRoot, '.data'), shelterId);
const people = Number(process.env['PEOPLE'] ?? 2000);

const GIVEN = [
  'María',
  'José',
  'Juan',
  'Guadalupe',
  'Francisco',
  'Rosa',
  'Antonio',
  'Ana',
  'Luis',
  'Carmen',
  'Jesús',
  'Patricia',
  'Miguel',
  'Leticia',
  'Pedro',
  'Verónica',
  'Alejandro',
  'Margarita',
  'Jorge',
  'Elena',
  'Ricardo',
  'Teresa',
  'Fernando',
  'Silvia',
  'Roberto',
  'Alicia',
  'Manuel',
  'Gabriela',
  'Arturo',
  'Martha',
];
const SURNAMES = [
  'Hernández',
  'García',
  'Martínez',
  'López',
  'González',
  'Pérez',
  'Rodríguez',
  'Sánchez',
  'Ramírez',
  'Cruz',
  'Flores',
  'Gómez',
  'Morales',
  'Vázquez',
  'Reyes',
  'Jiménez',
  'Torres',
  'Díaz',
  'Gutiérrez',
  'Ruiz',
  'Mendoza',
  'Aguilar',
  'Ortiz',
  'Moreno',
  'Castillo',
  'Romero',
  'Álvarez',
  'Méndez',
  'Chávez',
  'Rivera',
];
const TOWNS = [
  'Iztapalapa',
  'Gustavo A. Madero',
  'Coyoacán',
  'Tlalpan',
  'Xochimilco',
  'Tláhuac',
  'Azcapotzalco',
  'Venustiano Carranza',
];

let seed = 42;
const next = () => (seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648) / 2_147_483_648;
const pick = <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)] as T;

mkdirSync(dataDir, { recursive: true });
const db = openDatabase(join(dataDir, 'shelter.db'));
const residents = new SqliteResidents(db);
const now = new Date();
const insert = db.transaction(() => {
  for (let i = 0; i < people; i++) {
    const years = Math.floor(next() * 90) + 1;
    residents.save({
      id: `load-${i}`,
      person: {
        givenNames: pick(GIVEN),
        firstSurname: pick(SURNAMES),
        secondSurname: next() < 0.8 ? pick(SURNAMES) : undefined,
        age: next() < 0.7 ? { kind: 'exact', years } : { kind: 'range', min: years, max: years + 5 },
        sex: next() < 0.5 ? 'female' : 'male',
        hometown: next() < 0.6 ? pick(TOWNS) : undefined,
      },
      findability: next() < 0.6 ? 'open' : 'ask_first',
      presence: 'present',
      registeredAt: now,
      updatedAt: now,
    });
  }
});
insert();
db.close();
console.log(`${shelterId}: ${people} fictional people in ${dataDir}`);
