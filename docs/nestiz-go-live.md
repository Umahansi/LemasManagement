# Nestiz go-live checklist

Every step in order. **The order is the whole point**: steps 7 and 8 must
happen before step 9, because activating a platform opens the entire calendar
for sale, and if Nestiz does not yet know about Lemas's existing reservations
it will sell rooms that are already occupied.

Read the whole list before starting. Steps 1–6 are reversible; from step 9
onwards real guests can book.

---

## Before the day

**1. Decide the rate.** `otaRateUSD` per room type, in USD. The OTAs are
priced in USD; the LKR rates in `Unit.pricePerNight` are internal and are
never sent or converted. Set it in the Nestiz panel on the property's settings
page. Nestiz refuses anything outside 3–2,000 USD.

**2. Confirm `nestizType` and `nestizCurrency`.** Both are **immutable in
Nestiz once the property exists** — getting either wrong means deleting the
property and its room types and starting again. Currency is always `USD`.
Types used: Bungalow → `guest_house`, Leopard Eye → `resort`, Victoria
Hideout → `hotel`.

**3. Check the room counts.** The Nestiz panel shows `rooms` as `stored → live`
in amber when they differ. A count that is too low means rooms that can never
be sold; too high means an overbooking waiting to happen. Press **Re-check
room counts** to fix.

**4. Register the live webhook.**

```bash
cd backend
node scripts/register-nestiz-webhook.js https://lemasmanagement.onrender.com
```

This issues a **new** secret and overwrites `NESTIZ_WEBHOOK_SECRET` in
`backend/.env`. **Also put that value into the Render dashboard** — `.env` is
not deployed, and without it every webhook is rejected with 401.

**5. Switch the key.** Put the `nz_live_` key into `NESTIZ_API_KEY` in Render.
Nothing else changes: the code is identical in both modes.

Run `npm run nestiz:ping` to confirm which mode a key opens onto.

**6. Re-sync under the live key.** Every stored id was created in test mode and
means nothing to a live key, so the property and its listings have to be
created again. Press **Send to Nestiz**; the panel shows an amber warning
while the stored mode and the key's mode disagree. Then **Push prices**.

---

## The switchover

**7. Back up.** The dev database is a copy, not a backup of the live one.
Take a snapshot in Atlas before anything writes to production.

**8. BACKFILL — do not skip this.**

```
POST /api/nestiz/properties/:id/backfill
```

Sends every current and future qualifying booking to Nestiz: direct bookings,
walk-ins, maintenance blocks, and iCal imports from channels Nestiz does not
yet manage. Idempotent — running it twice sends nothing the second time.

Check the response: `queued` should match roughly what you expect, and
`skipped` explains every booking that was not sent. Confirm the calendar shows
those nights closed before going further:

```
GET /api/nestiz/properties/:id/status
```

**9. Activate the platform in Nestiz.** Only now.

```
POST /listings/{id}/channels            { "channel": "booking", "hotel_id": "..." }
GET  /listings/{id}/channels/booking/options
POST /listings/{id}/channels/booking/activate   { "option_id": "{room_id}-{rate_plan_id}" }
```

Booking.com's `hotel_id` for the Bungalow is `1747354`, room "Deluxe Villa"
(`174735401`). Activation fails with `409 no_rates` if the calendar has no
prices — that is step 1 and 6.

**10. Import what the platform already holds.**

```
POST /listings/{id}/channels/booking/import_bookings
```

Backfills reservations already sitting on Booking.com. These arrive through the
normal inbound path, and the **go-live merge** attaches each one to the booking
Lemas already has from iCal instead of creating a duplicate. Matching is on
property plus exact dates; where two bookings match the same dates it is
reported for manual review rather than guessed at, so watch for
`needs-review` in the log.

**11. Remove the iCal links for that channel.** One writer per channel. In the
extranet, Booking.com drops its iCal when a connectivity provider takes over,
but the Lemas export feed pointed at it must be removed too — in the property's
Sync calendars settings.

**12. Watch for an hour.**

- `GET /api/nestiz/properties/:id/status` — `outbox.pending` should settle to 0
  and `outbox.failed` stay at 0
- `node scripts/register-nestiz-webhook.js --list` — the last deliveries, with
  HTTP codes
- Any booking with `needsAttention` set: a possible overbooking that needs a
  human
- The **LKR missing** badge on the income page: inbound OTA bookings arrive with
  a USD amount and no LKR one, because Lemas has no exchange rate anywhere.
  Staff record what was actually received.

---

## If it goes wrong

**Availability has disappeared from the platform.** Almost certainly the
calendar has no rates, or the listing's `units` is 0. Check
`GET /listings/{id}/calendar`. This is what happened in December 2026 when the
connectivity provider was authorised with nothing behind it — the grant alone
hands availability control over, and an empty calendar reads as zero rooms.

**Pause rather than disconnect:**

```
POST /listings/{id}/channels/booking/pause
POST /listings/{id}/channels/booking/resume
```

Pausing stops Nestiz pushing; disconnecting loses the mapping.

**Full rollback.** Set `nestizEnabled` to false for the property. Every
outbound hook and the calendar jobs go quiet immediately. Then re-add the iCal
links in the extranet and in Lemas. Inbound stops too, so reservations made on
the platform in the meantime have to be entered by hand — check the extranet
against Lemas before declaring it done.

---

## Only one property at a time

`nestizEnabled` is per property. Lemas Holiday Bungalow goes first because it
is a single unit, so binary availability is the correct model for it. Victoria
Hideout needs this because iCal cannot express "3 of 8 rooms sold" at all.
Leopard Eye works on iCal today and has no reason to move until the other two
are proven.

Victoria Hideout also appears on Booking.com as **two** properties
(`17728717` and `17728385`), which the current one-Lemas-property-to-one-Nestiz-property
mapping does not handle. That needs doing before it can go live.
