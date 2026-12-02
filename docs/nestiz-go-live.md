# Nestiz go-live runbook — Lemas Holiday Bungalow, production

For taking **one property** live on Booking.com through Nestiz, on the real
site. Everything is done from the Lemas admin panel except the three steps
that have to happen elsewhere (Render, the Booking.com extranet, the pinger).

**The order matters and is not negotiable.** Steps 7 and 8 must finish before
step 11. Activating a channel opens the whole calendar for sale, and if Nestiz
does not yet hold Lemas's existing reservations, Booking.com will sell rooms
that are already occupied.

Read it through once before starting. Steps 1–8 are reversible and invisible
to guests. From step 11, real people can book.

Allow about an hour, and do it when someone can watch the inbox.

---

## 0. Before the day

**Only the Bungalow goes live.** `nestizEnabled` defaults to `false`, so after
the deploy nothing changes for staff anywhere until step 5. Leopard Eye and
Victoria Hideout keep using the iCal sync and are not touched.

**Take a database backup.** Atlas → Cluster → Backup → take a snapshot. The
dev database is a copy for testing, not a backup.

**Know the numbers:**

| | |
|---|---|
| Property | Lemas Holiday Bungalow |
| Booking.com hotel id | `1747354` |
| OTA rate | **USD 400** per night |
| Max guests | 10 |
| Production API | `https://lemasmanagement.onrender.com` |

---

## 1. Set the environment variables in Render

Dashboard → the Lemas backend service → **Environment**.

| Variable | Value | Notes |
|---|---|---|
| `NESTIZ_API_KEY` | your `nz_live_…` key | **New.** Never put this in the repo or on a laptop |
| `NESTIZ_WEBHOOK_SECRET` | leave **empty** for now | **New.** Filled in at step 3, once Nestiz issues it |
| `ICAL_SYNC_SECRET` | unchanged | Already set. Reused by `/api/nestiz/tick` |

Nothing else changes. No new database, no new service.

> The same code runs in both modes — only the key differs. `nz_test_` is the
> sandbox, `nz_live_` is real. Nothing in the repo decides which.

---

## 2. Deploy

Merge `feature/nestiz` into `main` and let Render build.

**Expected in the deploy log:**

```
[nestiz] channel manager jobs started (poll + outbox every 5 min, window extension daily)
```

**Expected in Lemas:** nothing different. No property is enabled yet, so both
scheduled jobs return immediately without calling Nestiz, and the Nestiz panel
on every property says *"Not connected to Nestiz."*

If anything about staff's day has changed at this point, stop and roll back.

---

## 3. Register the webhook

**Have the Render environment page open in another tab before you start.** The
secret appears once.

On the **live site**, as an admin: any property → Settings → **Nestiz channel
manager** → the **Webhook** block → **Register this site**.

It asks for confirmation, then asks the server to register its own address
using the `NESTIZ_API_KEY` already in its environment — so the live key never
has to be copied anywhere. Any webhook already registered for this mode is
removed first, and all eight events are subscribed.

The secret then appears in an amber block with a **Copy** button.

**Paste it into `NESTIZ_WEBHOOK_SECRET` in Render and redeploy.**

Nestiz issues it **once**. It is not logged, not stored in the database, not
written to any file, and not kept by the browser. If you lose it, the only
recovery is to register again, which issues a different one.

The same block then shows **"A signing secret is configured on this server"**
and the recent delivery counts. Until the secret is set, every webhook is
rejected with `401`, and Nestiz disables the endpoint after 100 consecutive
failures.

> Equivalent API calls, if you would rather: `POST /api/nestiz/webhook/register`
> and `GET /api/nestiz/webhook/status`, both admin-only. Swagger cannot be used
> for these — no security scheme is configured, so it sends no token.

---

## 4. Point the pinger at the Nestiz tick

Whatever already calls

```
GET https://lemasmanagement.onrender.com/api/properties/sync-ical?secret=<ICAL_SYNC_SECRET>
```

add a second job, same schedule and the same secret:

```
GET https://lemasmanagement.onrender.com/api/nestiz/tick?secret=<ICAL_SYNC_SECRET>
```

Every 5 minutes. `GET` and `POST` both work, so any pinger can drive it.

**Why it matters:** Render's instance sleeps when idle, and `node-cron` only
fires while the process is awake. The in-process schedule is a convenience;
the pinger is what makes inbound bookings reliable. While no property is
enabled the tick answers `{"skipped": "no property has nestizEnabled set"}`,
so it is safe to add before step 5.

---

## 5. Enable the Bungalow

Lemas → **Lemas Holiday Bungalow** → Settings → **Nestiz channel manager**.

The panel offers a type and a **Switch on** button. For the Bungalow choose
**Guest house**, then press it.

> The type and the currency (always USD) are **immutable in Nestiz** once the
> property is created there at step 6. Choose carefully: changing either later
> means deleting the Nestiz property and its room types and starting again.
> Lemas refuses a change that Nestiz could not honour rather than letting the
> two disagree.

The badge should then read **LIVE** in red. If it says TEST, the key in Render
is still the sandbox one — stop and fix that first.

**Switch off** sits next to the other buttons once the property is on. That is
the rollback in step *Full rollback to iCal* below.

---

## 6. Send the property to Nestiz

Press **Send to Nestiz**.

Creates the Nestiz property and one listing per room type. The panel shows the
new ids.

> `nestizType` (`guest_house`) and `nestizCurrency` (`USD`) are **immutable in
> Nestiz once created**. Getting either wrong means deleting the property and
> its room types and starting over. Check them before pressing.

---

## 7. Set the rate and push the calendar

Type **400** into **USD / night**. Leave Min stay empty. Max guests should read
**10**.

Press **Push prices**.

**Expected:** *"Pushed 366 night(s) across 1 room type(s)."* The Calendar
column changes to *covered to* a date about a year ahead.

> OTA rates are USD and set here. `Unit.pricePerNight` is LKR, internal, and is
> never sent or converted — Lemas has no exchange rate anywhere.

To change a price later, pressing Push prices again only sends nights not
already covered. To overwrite nights already sent:

```
POST /api/nestiz/properties/6a5d9f9f80122ccfb3ebe9be/push-calendar
{ "full": true }
```

---

## 8. Push the existing bookings — do not skip this

Press **Push existing bookings**.

**Expected:** *"Considered N: sent N, already known 0."* N is the Bungalow's
current and future stays. Past and cancelled ones are not considered.

Press it a second time: *"sent 0, already known N."* It is safe to run twice.

**Check before going further.** Open

```
GET /api/nestiz/properties/6a5d9f9f80122ccfb3ebe9be/status
```

`outbox.pending` and `outbox.failed` must both be `0`.

**This is the step that prevents double bookings.** Activating with the
calendar open and Lemas's reservations unknown to Nestiz means the first hours
sell occupied rooms.

---

## 9. Approve Channex.io in the Booking.com extranet

Booking.com extranet → **Account → Connectivity provider** → search
**Channex.io** → request the connection.

Approval can take a few minutes, and is sometimes instant.

> ⚠️ **This step alone takes availability away from you.** The moment a
> connectivity provider is authorised, Booking.com stops accepting your manual
> calendar and its iCal import, and hands control to the provider. If you stop
> here, Booking.com shows **nothing for sale** — which is exactly what happened
> in December 2026. Carry straight on to steps 10 and 11.

---

## 10. Connect Booking.com

In **Connect a platform** under the room type:

1. **Platform** — Booking.com.
2. **Booking.com property id** — `1747354`.
3. **Connect** → status becomes `authorized`.
4. **Load rooms** → the rooms and rates Booking.com offers. Each row shows
   whether it prices **per room** or **per guest**, its occupancies, the
   currency, whether it is read-only, and exactly what Lemas would send.
5. Check the five **preflight** lines. All five must be green; **Activate**
   stays disabled otherwise.

| Check | Why |
|---|---|
| Property and listing exist in this mode | A sandbox id means nothing to a live key |
| A USD rate is set | Nestiz will not sell a night with no price; activation fails `409 no_rates` |
| Calendar pushed ≥ 365 days | A calendar that stops short sells nothing beyond it |
| Existing bookings sent, queue empty | Step 8. Skipping it oversells |
| A webhook is registered for this mode | Step 3 |

### Per-guest rates

Booking.com prices the Bungalow **per guest, up to 10**, and Nestiz sends one
rate per night — so this has to be resolved before going live.

Lemas prices whole units, so it sends `guests_included = 10` and
`extra_guest_fee = 0`: **$400 per night for any number of guests up to 10**.
Left at Booking.com's default, $400 would be read as the *one-guest* price and
a party of ten quoted **$4,000**. The option row says this in words and shows
the exact payload before you choose.

---

## 11. Activate

Choose the room that matches the Bungalow and press **Activate**.

**Expected:** status `connected`, with the mapped room's title beside it.

Then pull in what Booking.com already holds:

```
POST /listings/{listingId}/channels/booking/import_bookings
```

Those arrive through the normal inbound path, and the **go-live merge**
attaches each to the booking Lemas already has from iCal instead of creating a
duplicate. Matching is on property plus exact dates; where two bookings match
the same dates it is reported rather than guessed at — **watch for
`needs-review` in the log** and resolve those by hand.

---

## 12. Checks

**On Booking.com** (extranet → Rates & Availability → Calendar):

- [ ] The next 30 nights show **US$400**
- [ ] Nights with a Lemas booking show **0 rooms available**
- [ ] Free nights show **1 room available**
- [ ] The calendar is populated roughly a year out

**Test that a booking arrives.** The honest test is a real reservation, but a
cheap check is to close a night from Lemas and watch Booking.com follow:

1. In Lemas, add a booking for a free night (guest name "Test — delete me")
2. Within a minute, Booking.com shows that night as unavailable
3. Delete it in Lemas — it becomes a **cancellation**, not a deletion
4. Booking.com reopens the night

**In Lemas:**

- [ ] `GET /api/nestiz/properties/6a5d9f9f80122ccfb3ebe9be/status` → `outbox.pending` 0, `outbox.failed` 0
- [ ] `GET /api/nestiz/webhook/status` → recent deliveries all `2xx`
- [ ] No booking marked **needs attention**
- [ ] The **LKR missing** badge appears on inbound OTA bookings — expected, staff fill it in

---

## 13. Switch off the old iCal links

**Inbound stops by itself.** Once Booking.com reads `connected`, Lemas stops
importing its iCal feed for that property automatically. Within 15 minutes the
log shows:

```
[iCal Sync] Lemas Holiday Bungalow: skipped - Nestiz manages Booking.com for it
```

**Outbound you must remove.** In the Bungalow's **Sync calendars** settings,
remove the Lemas export feed pointed at Booking.com. Booking.com drops its own
iCal when a provider takes over, but the export link is ours and keeps
publishing.

Leave Airbnb, Expedia and Agoda exactly as they are. They are still on iCal,
and Lemas still pushes their reservations up to Nestiz so Booking.com does not
sell those nights.

---

# Rollback

Pick the smallest step that fixes the problem.

### Booking.com shows nothing for sale

Almost always an empty calendar or `units: 0`. Check
`GET /listings/{id}/calendar`. Fix the rate, press **Push prices**, then
**Resync** in the channel row.

### A rate or availability update was rejected

A `200` from Nestiz only means *Nestiz* saved it — the platform can reject it
afterwards, and it rejects the whole update including prices. Press **Resync**
(once a minute). `channel.rate_error` alerts fire for this.

### Something is wrong and you need it to stop now

Press **Pause** in the channel row. Nestiz stops pushing and keeps the mapping;
**Resume** resends the whole calendar. This is reversible and is the right
first move.

### Full rollback to iCal

1. **Pause** the channel, or **Disconnect** it to drop the mapping.
2. Turn **`nestizEnabled` off** for the property. Every outbound hook, both
   scheduled jobs and the tick go quiet immediately.
3. In the Booking.com extranet, **remove Channex.io** as connectivity provider.
   Availability control comes back to you — but check the calendar: rooms-to-sell
   may be sitting at 0 and need re-entering by hand.
4. Re-add the Booking.com iCal import link in Lemas, and the export link in
   Sync calendars.
5. **Inbound stopped while you were on Nestiz.** Any reservation Booking.com
   took during the rollback window will not be in Lemas. Compare the extranet
   against Lemas for the affected dates and enter anything missing before
   declaring it done.

### If a booking was lost or duplicated

`GET /api/nestiz/properties/:id/status` shows the queue and its last error.
Bookings carrying `needsAttention` are ones that arrived when no room was free
— they were saved deliberately rather than dropped, and need a human.

Nothing deletes a booking that Nestiz holds: `DELETE` is a soft cancel, because
`nestizBookingId` is the only handle for releasing those nights.

---

# Afterwards

**Victoria Hideout is the property that actually needs this** — iCal cannot
express "3 of 8 rooms sold" at all. Two things must be solved first:

- Its units have **no `pricePerNight`**, so there is no rate to push.
- It appears on Booking.com as **two** properties (`17728717` and `17728385`),
  which the current one-Lemas-property-to-one-Nestiz-property mapping does not
  handle.

**Leopard Eye works on iCal today** and has no reason to move until the other
two are proven.
