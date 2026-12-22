# Open a place on Lazo

For a shelter, hospital, field post or the civil-protection team that coordinates them. Your list
of people stays on your own server; families ask from a Lazo desk; every answer is signed; the
person found decides whether to answer.

## What you need

- A small server with Docker (2 GB of RAM is plenty) and someone who can run a few commands.
- An https address for the place (a Cloudflare tunnel, Caddy, or your organisation's proxy).
- Optional: a Meta Muse key, to read photos of paper lists and voice notes. Typed lists and Excel
  files work without it.

## Steps

1. Open the desk's **Open your place** page (`/open.html`) and fill it in. It runs in your browser
   and sends nothing.
2. Save the configuration it gives you as `apps/shelter/shelters/<id>.json` in a copy of Lazo, and
   the passcode as `~/lazo-place/passcode.env`.
3. Build and start (the page shows the exact commands):
   ```bash
   docker build -t lazo --build-arg LAZO_DESK_ORIGINS=https://<the desk you trust> .
   LAZO_PLACE=<id> LAZO_PLACE_PORT=7331 docker compose -f deploy/place.compose.yaml up -d
   ```
4. Publish `127.0.0.1:7331` at your https address, then run the official check:
   `pnpm conformance https://<your address>/`.
5. Send the desk operator your directory entry and your key id
   (`https://<your address>/.well-known/lazo-shelter.json`). They pin it; families can now reach you.
6. Rehearse with staff: sign in at `/staff`, register someone from a list, answer a request on the
   person's screen, close a request.
7. Optional: register `https://<your address>/agentfacts` in the NANDA Index.

## When it is over

In the staff console, **Close this emergency**: the place stops taking requests and deletes its whole
list 14 days later. People who left are deleted 90 days after their last change anyway.

## If the key is lost or stolen

Tell the desk operator: they revoke it (`docs/DEPLOY.md`), and pin your new key on purpose.
