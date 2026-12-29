# Deploying Lazo

Four sites, one image, one machine (nitro-lab), each site on its own https origin through the
Cloudflare tunnel of that machine (ADR 0011).

| Site                         | Public origin                                   | Local port on nitro-lab |
| ---------------------------- | ----------------------------------------------- | ----------------------- |
| Family desk                  | https://lazo.franciscodlx.dev                   | 7330                    |
| Albergue Deportivo Norte     | https://lazo-albergue-norte.franciscodlx.dev    | 7331                    |
| Hospital Comunitario Sur     | https://lazo-hospital-sur.franciscodlx.dev      | 7332                    |
| Puesto de Socorro Xochimilco | https://lazo-puesto-xochimilco.franciscodlx.dev | 7333                    |
| Ayuda CDMX (portal)          | https://lazo-ayuda.franciscodlx.dev             | 7334                    |

## Before the first deploy

1. **Tailscale on** on this Mac (`ssh franciscodlx@nitro-lab` must work).
2. **Tunnel routes** (once). nitro-lab's tunnel is managed in the Cloudflare dashboard, like
   Arranca and Mandado: Zero Trust → Networks → Tunnels → the nitro-lab tunnel → Public Hostnames →
   add, for each row of the table above: subdomain (`lazo`, `lazo-albergue-norte`, …), domain
   `franciscodlx.dev`, type HTTP, URL `localhost:<port>`. One-level names are covered by Universal
   SSL. (If that tunnel is ever moved into `~/Dev/infra/franciscodlx`, the same four entries go in
   `sites` of `terraform.tfvars` with `service = "http://localhost:<port>"`.)
3. **Secrets** live only on the server: `~/lazo/.env` (copied from yours with `--sync-env`:
   `MUSE_API_KEY` and friends) and `~/lazo/passcodes/<place>.env` (a random `STAFF_PASSCODE` per
   place, created by the first deploy; read one with `ssh franciscodlx@nitro-lab cat ~/lazo/passcodes/albergue-norte.env`).
4. **Judges' demo access** (ADR 0022, optional): put `STAFF_DEMO_PASSCODE=lazo-judges-2027` in your
   `.env` and deploy with `--sync-env`; the three places then accept it, with limited actions and
   2-hour sessions. It is published in the README. Empty it and deploy again to turn it off.

## Deploy

```shell
pnpm container:smoke                          # the image, tested as deployed, on this Mac
pnpm deploy:homelab --sync-env --seed         # first time: secrets + fictional demo people
pnpm deploy:homelab                           # later deploys (keys, passcodes and data are kept)
pnpm conformance https://lazo.franciscodlx.dev/                 # the judges' Stage 1 check
pnpm conformance https://lazo-albergue-norte.franciscodlx.dev/
```

The deploy builds the image on nitro-lab, starts the three places, pins their keys into the desk's
directory through the compose network (`pin --resolve`, so it works before the tunnel routes
exist), then starts the desk. Keys and lists live in Docker volumes (`lazo_<place>`); deleting a
volume creates a new key, and then the directory must be pinned again (`--repin`).

## Text messages (ADR 0020, optional)

Off by default; the light page `/c` works with no setup. To let a place send and answer texts:

1. In Twilio, buy a number that can send SMS in the place's country (one number per place: a code
   only works at the place that gave it).
2. In the number's settings, under _A message comes in_, set the webhook to
   `https://<place-host>/api/sms/inbound` (HTTP POST).
3. Put the settings in your local `.env` (they never reach the shared server `.env`, and `pnpm dev`
   ignores them, so a local run never sends real texts):
   ```
   SMS_PROVIDER=twilio
   SMS_FROM=+1…            # the number, E.164
   TWILIO_ACCOUNT_SID=AC…
   TWILIO_AUTH_TOKEN=…
   SMS_DEFAULT_COUNTRY=52  # for ten-digit numbers families type
   ```
4. `pnpm deploy:homelab --sms=<place>` copies them into `~/lazo/passcodes/<place>.env` (never printed)
   and recreates that place. The place refuses to start if any of the three is missing. Test it by
   texting `AYUDA` to the number: it answers how to send a code.
5. A US number reaches US phones only after A2P 10DLC registration (Twilio console); Mexican phones
   do not need it.

## What production refuses

- A place without a `STAFF_PASSCODE` of 16+ characters, or without `TRUST_PROXY=1`.
- `SMS_PROVIDER=simulator`, or Twilio set up with a missing account, token or number.
- A desk whose directory has a place without https.
- Containers run as `node`, read-only root filesystem, no capabilities, `no-new-privileges`,
  ports bound to 127.0.0.1 only (the tunnel is the only way in).

## Keys, revocation and closing (ADR 0014)

On nitro-lab, from `~/lazo/repo` (compose file `deploy/compose.yaml`):

```bash
# Routine key change for one place: the old key signs the new one, desks follow it.
docker compose -f deploy/compose.yaml run --rm -T albergue-norte node server/rotate-key.mjs
docker compose -f deploy/compose.yaml restart albergue-norte

# A key was lost or stolen: revoke it in the desk's directory, then pin the place's new key on purpose.
docker compose -f deploy/compose.yaml run --rm -T desk node server/revoke.mjs \
  --file /data/directory.pinned.json --key <keyId> --reason "Laptop stolen"
pnpm deploy:homelab --repin     # from your machine, after the place has its new key
```

Closing an emergency is done by staff in each place's console (`/staff` → Change log and closing).
Retention runs by itself: `RETENTION_DAYS` (90) and `CLOSE_GRACE_DAYS` (14) in the shared `.env`.
