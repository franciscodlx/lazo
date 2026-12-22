# 0020 — Families without data: a light page and text messages

- Status: Accepted
- Date: 2026-12-22

## Context

After a disaster, many families check on a request from a basic phone, a borrowed phone, or a phone
with no data plan. Mobile data is often the first thing to run out, and cell networks come back for
SMS before they come back for data. Until now, reading a request's status needed the full page:
JavaScript, the runtime, about 100 KB on first load.

## Decision

1. **A light status page at `/c` on every place.** It is one HTML document under 10 KB, with no
   script, no image and no web font. Its CSP names its own stylesheet by hash and allows nothing
   else. The code is posted, never put in the URL, so it stays out of history, logs and referrers.
   It reads the same signed status as `/api/status` and says the same coarse state (`publicState`),
   in Spanish or English. It works in Opera Mini, KaiOS and zero-rated browsers, and with JavaScript
   off (an E2E test runs it that way).
2. **Text messages, off unless a place turns them on** (`SMS_PROVIDER=twilio`, using the place's own
   account and number). Each place has its own number, because a code only works at the place that
   gave it.
   - _Asking by text._ A family texts its code; the place answers in the same webhook (TwiML), so
     one question costs one inbound and one reply message, with no outbound API call. The answer is
     the same coarse state as on the web.
   - _Being told._ When a family leaves a request, a checkbox lets them ask to be told by text when
     there is news. It is shown only when the place sends texts, and the place refuses it when the
     contact has no single phone number. When what the family can see changes (an answer, a close),
     the place queues a text that says **only that there is news** and the code to read it. It
     never includes what the person said, because a mistyped number must learn nothing. "Asking"
     sends nothing: the family sees "waiting" either way (ADR 0002).
3. **Texts fit GSM-7.** The accents GSM-7 lacks (á, í, ó, ú) are folded, and ñ and é are kept. A
   single non-GSM character would switch a whole message to UCS-2, at 70 characters a segment
   instead of 160, and triple the cost of a Spanish text. Every answer is one segment except a
   person's reply, which is capped at three.
4. **An outbox, not a send.** Staff's action saves the request first, then queues the text in
   SQLite. A loop sends what is due every 15 s and retries after 1, 5, 30 and 120 minutes. After
   that the text is given up and deleted. A row (and its phone number) is deleted once it is sent or
   given up, or when retention deletes its request. A provider outage never fails a staff action.
5. **Only the provider can text the place.** Inbound texts must carry a valid `X-Twilio-Signature`
   (HMAC-SHA1 over the URL and the sorted parameters, compared in constant time; tested against
   Twilio's published example). Each sending number gets 10 texts an hour, so nobody can walk
   through codes by text.
6. **The change log** (ADR 0014) records `sms.answered`, `sms.sent` and `sms.failed` with the
   request's opaque id, never a number. The sender's errors name the HTTP status and the last four
   digits, never the provider's body (ADR 0017).
7. **Development uses a simulator** (`SMS_PROVIDER=simulator`). It keeps the last texts in memory
   and shows them at `/api/sms/simulator`. A place refuses to start with the simulator in production,
   or with Twilio half configured.

## Consequences

- A family with only a basic phone can leave a request with staff (or anyone helping them), then
  follow it by text. A family with weak signal can follow it on a page that loads in about a second
  on 2G.
- Cost: with Twilio, an inbound text and its reply cost about US$0.01–0.05 each in Mexico, plus the
  number's monthly fee. A notification is one outbound segment. A place that does not turn texts on
  pays nothing; the light page is free.
- The demo deployment leaves texts off. Turning them on needs a Twilio account and number per place,
  and the place's webhook set to `https://<place>/api/sms/inbound` (docs/DEPLOY.md).
