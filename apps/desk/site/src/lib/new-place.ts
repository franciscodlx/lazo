/**
 * "Open your place" (ADR 0019): turns what an organisation types into everything it needs to run
 * its own Lazo place: the Shelter Kit configuration, a staff passcode made in the browser, the
 * command to run it, and the entry a family desk adds to its directory. Pure (the passcode's random
 * bytes are passed in): nothing typed here is sent anywhere.
 */

export type PlaceKind = 'shelter' | 'hospital' | 'field_post';

export interface PlaceForm {
  readonly name: string;
  readonly kind: PlaceKind;
  readonly locality: string;
  readonly operator: string;
  /** The https address the place will be published at, e.g. https://albergue.example.org */
  readonly origin: string;
  readonly address: string;
  readonly hours: string;
  readonly services: string;
  readonly needs: string;
  readonly doNotBring: string;
  /** Family desks allowed to open the place's request window, one per line. */
  readonly desks: string;
  readonly theme: string;
}

/** The same limits the Shelter Kit enforces (shelter config and public facts). */
export const LIMITS = { name: 80, locality: 80, operator: 120, text: 160, item: 60, items: 12 } as const;

export type FieldError =
  'required' | 'too_long' | 'too_many' | 'item_too_long' | 'not_https' | 'not_a_color' | 'name_too_short';

export interface ShelterConfig {
  readonly id: string;
  readonly name: string;
  readonly kind: PlaceKind;
  readonly locality: string;
  readonly operator: string;
  readonly network: string;
  readonly theme: string;
  readonly facts: {
    readonly address: string;
    readonly hours: string;
    readonly services: string[];
    readonly needs: string[];
    readonly doNotBring: string[];
  };
}

/** "Albergue Deportivo Norte" → "albergue-deportivo-norte" (3–40 of a–z, 0–9, -). */
export function placeId(name: string): string {
  return name
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/, '');
}

/** The agent network's name: the id with underscores, starting with a letter. */
export function networkName(id: string): string {
  const name = id.replace(/-/g, '_');
  return /^[a-z]/.test(name) ? name : `place_${name}`.slice(0, 41);
}

const lines = (text: string) =>
  text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

const httpsOrigin = (text: string): string | undefined => {
  try {
    const url = new URL(text.trim());
    return url.protocol === 'https:' ? url.origin : undefined;
  } catch {
    return undefined;
  }
};

export function validate(form: PlaceForm): Partial<Record<keyof PlaceForm, FieldError>> {
  const errors: Partial<Record<keyof PlaceForm, FieldError>> = {};
  const text = (key: keyof PlaceForm, max: number, required = true) => {
    const value = form[key].trim();
    if (required && value.length === 0) errors[key] = 'required';
    else if (value.length > max) errors[key] = 'too_long';
  };
  text('name', LIMITS.name);
  if (errors.name === undefined && placeId(form.name).length < 3) errors.name = 'name_too_short';
  text('locality', LIMITS.locality);
  text('operator', LIMITS.operator);
  text('address', LIMITS.text);
  text('hours', LIMITS.text, false);
  for (const key of ['services', 'needs', 'doNotBring'] as const) {
    const items = lines(form[key]);
    if (items.length > LIMITS.items) errors[key] = 'too_many';
    else if (items.some((item) => item.length > LIMITS.item)) errors[key] = 'item_too_long';
  }
  if (httpsOrigin(form.origin) === undefined) errors.origin = 'not_https';
  if (lines(form.desks).some((desk) => httpsOrigin(desk) === undefined)) errors.desks = 'not_https';
  if (!/^#[0-9a-f]{6}$/i.test(form.theme)) errors.theme = 'not_a_color';
  return errors;
}

export function shelterConfig(form: PlaceForm): ShelterConfig {
  const id = placeId(form.name);
  return {
    id,
    name: form.name.trim(),
    kind: form.kind,
    locality: form.locality.trim(),
    operator: form.operator.trim(),
    network: networkName(id),
    theme: form.theme.toLowerCase(),
    facts: {
      address: form.address.trim(),
      hours: form.hours.trim(),
      services: lines(form.services),
      needs: lines(form.needs),
      doNotBring: lines(form.doNotBring),
    },
  };
}

/** A staff passcode of 24 characters from 18 random bytes (base64url, no padding). */
export function passcodeFrom(bytes: Uint8Array): string {
  if (bytes.length < 18) throw new Error('passcodeFrom: needs 18 random bytes');
  let binary = '';
  for (const byte of bytes.slice(0, 18)) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** Everything the page hands over, as text files and commands. */
export function kit(form: PlaceForm, passcode: string) {
  const config = shelterConfig(form);
  const origin = httpsOrigin(form.origin) ?? '';
  const desks = lines(form.desks)
    .map((d) => httpsOrigin(d) ?? '')
    .filter((d) => d.length > 0);
  return {
    config,
    configFile: `apps/shelter/shelters/${config.id}.json`,
    configJson: `${JSON.stringify(config, null, 2)}\n`,
    passcodeFile: `STAFF_PASSCODE=${passcode}\n`,
    commands: [
      'git clone https://github.com/franciscodlx/lazo.git lazo && cd lazo',
      `# save the configuration as apps/shelter/shelters/${config.id}.json`,
      `docker build -t lazo --build-arg LAZO_DESK_ORIGINS=${desks.join(',') || 'https://lazo.franciscodlx.dev'} .`,
      `mkdir -p ~/lazo-place && echo "STAFF_PASSCODE=<the passcode above>" > ~/lazo-place/passcode.env && chmod 600 ~/lazo-place/passcode.env`,
      `LAZO_PLACE=${config.id} LAZO_PLACE_PORT=7331 docker compose -f deploy/place.compose.yaml up -d`,
      `curl -s http://127.0.0.1:7331/.well-known/lazo-shelter.json   # your key id: give it to the desk`,
      `pnpm conformance ${origin}/   # once ${origin} serves the place over https`,
    ],
    directoryEntry: { origin, network: config.network, name: config.name },
    origin,
  };
}
