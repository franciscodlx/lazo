/**
 * Hypocoristics: the names families and neighbours actually use. A shelter volunteer writes
 * "Lupe Hernández"; her son searches for "María Guadalupe Hernández López". Keys and values are
 * folded (no accents, lower case). One nickname may stand for several names ("Beto").
 *
 * The table is data, not logic: extend it by pull request. Keep entries that are common enough
 * that a family member would plausibly use them.
 */
const NICKNAMES: Readonly<Record<string, readonly string[]>> = {
  // Spanish (Mexico, Central America, Caribbean, Andes, Spain)
  lupe: ['guadalupe'],
  lupita: ['guadalupe'],
  pepe: ['jose'],
  pepito: ['jose'],
  chepe: ['jose'],
  paco: ['francisco'],
  pancho: ['francisco'],
  curro: ['francisco'],
  chucho: ['jesus'],
  chuy: ['jesus'],
  memo: ['guillermo'],
  nacho: ['ignacio'],
  concha: ['concepcion'],
  conchita: ['concepcion'],
  chela: ['graciela'],
  lalo: ['eduardo'],
  beto: ['alberto', 'roberto', 'humberto', 'norberto', 'gilberto'],
  tono: ['antonio'],
  tonio: ['antonio'],
  quique: ['enrique'],
  kike: ['enrique'],
  rafa: ['rafael'],
  fer: ['fernando', 'fernanda'],
  nando: ['fernando'],
  charo: ['rosario'],
  chayo: ['rosario'],
  lola: ['dolores'],
  lolita: ['dolores'],
  pili: ['pilar'],
  paty: ['patricia'],
  pati: ['patricia'],
  tere: ['teresa'],
  vicky: ['victoria'],
  gaby: ['gabriela', 'gabriel'],
  gabi: ['gabriela', 'gabriel'],
  ale: ['alejandro', 'alejandra'],
  alex: ['alejandro', 'alejandra', 'alexander', 'alexis'],
  poncho: ['alfonso'],
  manolo: ['manuel'],
  manu: ['manuel'],
  chema: ['jose'],
  chabela: ['isabel'],
  licha: ['alicia'],
  nico: ['nicolas'],
  santi: ['santiago'],
  tavo: ['gustavo', 'octavio'],
  goyo: ['gregorio'],
  chente: ['vicente'],
  javi: ['javier'],
  cuca: ['refugio'],
  cuquita: ['refugio'],
  rosy: ['rosa'],
  cris: ['cristina', 'cristian', 'cristobal'],
  dani: ['daniel', 'daniela'],
  mau: ['mauricio'],
  rodo: ['rodolfo'],
  fito: ['adolfo', 'rodolfo'],
  toni: ['antonio', 'antonia'],
  mari: ['maria'],
  marili: ['maria'],
  mayte: ['maria'],
  meche: ['mercedes'],
  mecha: ['mercedes'],
  nati: ['natalia'],
  caro: ['carolina'],
  lucho: ['luis'],
  pato: ['patricio'],
  panchito: ['francisco'],
  rulo: ['raul'],
  // English
  bill: ['william'],
  billy: ['william'],
  will: ['william'],
  bob: ['robert'],
  bobby: ['robert'],
  rob: ['robert'],
  liz: ['elizabeth'],
  beth: ['elizabeth'],
  betty: ['elizabeth'],
  jim: ['james'],
  jimmy: ['james'],
  mike: ['michael'],
  kate: ['katherine', 'catherine'],
  katie: ['katherine', 'catherine'],
  tom: ['thomas'],
  tommy: ['thomas'],
  dick: ['richard'],
  rick: ['richard'],
  peggy: ['margaret'],
  maggie: ['margaret'],
  tony: ['anthony'],
  joe: ['joseph'],
  sam: ['samuel', 'samantha'],
  ben: ['benjamin'],
  dave: ['david'],
  chris: ['christopher', 'christina', 'christine'],
  sue: ['susan'],
  jen: ['jennifer'],
};

/** A Map, so that a name such as "constructor" never reads the object prototype. */
const CANONICAL: ReadonlyMap<string, readonly string[]> = new Map(Object.entries(NICKNAMES));

/**
 * True when two folded given-name tokens can name the same person through a nickname:
 * "lupe" ~ "guadalupe", "lupe" ~ "lupita" (both stand for Guadalupe), "beto" ~ "roberto".
 * Two full names never match through a shared nickname: "alberto" is not "roberto".
 */
export function areNicknameForms(a: string, b: string): boolean {
  if (a === b) return true;
  const aNames = CANONICAL.get(a) ?? [a];
  const bNames = CANONICAL.get(b) ?? [b];
  return aNames.some((name) => bNames.includes(name));
}
