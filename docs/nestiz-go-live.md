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

**9. Activate the platform.** Only now, and from the **Connect a platform**
block in the property's Nestiz panel - one block per room type, since a
platform maps to a listing and a listing is one room type.

The panel shows five preflight checks and **keeps Activate disabled until all
five pass**. They are not a formality: activating with an empty calendar sells
nothing, and activating before step 8 sells rooms that are already occupied.

| Check | Why |
|---|---|
| Property and listing exist in this mode | A sandbox id means nothing to a live key |
| A USD rate is set | Nestiz will not sell a night with no price; activation fails `409 no_rates` |
| Calendar pushed >= 365 days | A calendar that stops in three weeks sells nothing beyond it |
| Existing bookings sent, queue empty | This is step 8. Skipping it oversells |
| A webhook is registered for this mode | Otherwise reservations only arrive on the 5-minute poll |

The flow in the panel:

1. **Platform** - pick it. The panel reads `GET /platforms`, so it knows how
   each one authenticates: Booking.com, Expedia, Agoda and Trip.com by
   *property id*; Airbnb by *OAuth*; Vrbo by *account*. Any credentials a
   platform asks for appear as fields automatically.
2. **Property id** - the platform's own id for the property. The Bungalow is
   `1747354` on Booking.com. The panel reminds you that the owner must already
   have accepted **Channex.io** as the connectivity provider in the extranet.
   Airbnb has no id: pressing Connect opens Airbnb for the owner to approve and
   returns them to this page.
3. **Load rooms** - `GET .../options`. Each row shows the room and rate title,
   whether the platform prices **per room** or **per guest**, its occupancies,
   the currency, whether it is read-only, and any linked rates. Read-only
   options cannot be selected.
4. **Activate**.

### Per-guest rates

Booking.com prices the Bungalow **per guest, up to 10**. Nestiz sends one rate
per night, so "per guest" has to be resolved before going live, and the panel
shows exactly what will be sent.

Lemas prices whole units - a bungalow at $400 is $400 whether two people stay
or eight - so Lemas sends `guests_included = max_guests` and
`extra_guest_fee = 0`. That means **$400 per night for any number of guests up
to 10**.

Left at the platform's default, Booking.com would read $400 as the *one-guest*
price and quote **$4,000** for ten. The option row states this in words before
you choose, and the chosen terms are written to the listing immediately before
activation.

To price per head instead, pass `guestsIncluded` and `extraGuestFee` on the
activate call; the panel then shows the resulting quote for a full room.

### If activation is refused

Errors carry Nestiz's own code and request id, both shown in the panel:

| Error | What it means |
|---|---|
| `409 no_rates` | No calendar. Steps 1 and 6 |
| `409 already_connected` | This listing is already connected - disconnect first, or just map it |
| `409 conflict` on a room | Another room type is already mapped to that platform room; two cannot share one |
| `422` / `502 platform_refused` | The platform rejected it; `details` says why |
| `409 not_authorized_yet` | The connectivity provider has not been accepted in the extranet yet, or is still propagating |

Quote the **Nestiz-Request-Id** when asking Nestiz support about any of them.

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

**11. iCal for that channel switches itself off.** Once a channel reads
`connected` for any room type of the property, Lemas stops importing that
channel's iCal feed for it automatically - `channelSync` and `icalSync` both
check `isChannelManagedByNestiz` and skip. Two importers would create the same
stay twice, and two writers on one calendar flap against each other.

Outbound stops too: an iCal-imported reservation for a connected channel is no
longer pushed up, because Nestiz hears it from the platform directly.

You still have to remove the Lemas **export** feed pointed at that platform, in
the property's Sync calendars settings. Booking.com drops its own iCal when a
connectivity provider takes over; the others do not.

**12. Watch for an hour.** The panel has **Pause**, **Resume**, **Resync** and
**Disconnect** per channel.

- **Pause** is the first move if a platform suddenly shows nothing for sale. It
  stops Nestiz pushing but keeps the mapping. **Resume** resends the whole
  calendar.
- **Resync** resends the full calendar after a rejected update - a `200` from
  Nestiz only means *Nestiz* saved it; the platform can reject it afterwards,
  and it rejects the whole update, prices included.
- **Disconnect** drops the mapping and hands the channel back to Lemas's own
  iCal import. Prefer Pause.

The webhook is subscribed to `channel.updated`, `channel.warning`,
`channel.rate_error`, `channel.listing_disconnected` and `booking.unmapped`.
These are opt-in - Nestiz does not send them unless asked - and each is a way
for a channel to stop working without anything obviously breaking. They are
recorded against the room type and pushed to staff.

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
