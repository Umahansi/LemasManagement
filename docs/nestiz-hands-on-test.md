# Nestiz hands-on test

Everything below runs against the **development database** and the **Nestiz
sandbox**. No call reaches Booking.com, Airbnb, Expedia or Agoda, and no real
guest data is touched. Nothing here can affect the live site: production's
database URI and API key live in the Render dashboard, not in any file on your
machine.

Work through it in order — several steps depend on the one before.

---

## Before you start

| | |
|---|---|
| Open | **http://localhost:5173** |
| Log in | see `backend/nestiz-test-login.local` |
| Property | **Lemas Holiday Bungalow** → Settings → **Nestiz channel manager** |

The Bungalow is the only property switched on. Leopard Eye and Victoria
Hideout are untouched and still use the iCal sync.

A badge at the top of the panel should read **TEST MODE** in green. If it ever
says LIVE, stop and tell me.

---

## 1. The calendar is empty to begin with

The room-type row should show **"needs a rate"** in amber, and no USD price.

That is the correct starting point: Nestiz will not sell a night that has no
price, so right now the Bungalow is unsellable on the sandbox.

---

## 2. Set the USD rate

In the room-type row, type **400** into **USD / night**. Leave Min stay empty.
Max guests should already read **10**.

Press **Push prices**.

**What you should see:** a green line saying roughly
*"Pushed 366 night(s) across 1 room type(s)."* The Calendar column changes from
"needs a rate" to **"covered to"** a date about a year away.

> This is the checklist's *"send a full calendar in one call"* step. One request
> carried 366 nights.

---

## 3. Change one price

Change **USD / night** to **425** and press **Push prices** again.

**What you should see:** *"Nothing to push — the calendar is already covered."*

That is correct and worth understanding: the rolling window only sends nights
it has not already sent. To push a *changed* price over nights already covered,
use the full push:

```
POST http://localhost:5000/api/nestiz/properties/6a5d9f9f80122ccfb3ebe9be/push-calendar
{ "full": true }
```

(or set the rate back to 400 so the rest of this document matches).

> This is the checklist's *"send a change on its own, not the whole year
> again"* step — the daily job sends one night, not 365.

---

## 4. Push the bookings Lemas already has

Press **Push existing bookings**.

**What you should see:** a line like *"Considered 4: sent 4, already known 0."*

Four is right today: the Bungalow has four stays that have not finished yet.
Past stays are never considered, nor cancelled ones, nor reservations from a
platform Nestiz already manages. Press it a second time and it should say
*"sent 0, already known 4"* — it is safe to run twice, which is the point.

**Why this matters, and why it comes before step 6:** activating a platform
opens the whole calendar for sale. If Lemas's existing reservations are not
already up there, the first hours would sell rooms that are occupied.

---

## 5. A direct booking, created / changed / cancelled

**Create.** Go to the Bungalow's bookings and add one for dates that are free —
say three nights next month. Any guest name, source *Manual*.

**What you should see:** it saves normally. Nothing in the UI mentions Nestiz;
that is deliberate. Behind it, Lemas asked Nestiz to close those nights
*before* saving.

**Check it landed:** open

```
http://localhost:5000/api/nestiz/properties/6a5d9f9f80122ccfb3ebe9be/status
```

and look at `outbox.pending` (should be 0) and `outbox.failed` (should be 0).

**Change it.** Edit the booking and move it two days later.

**What you should see:** saves normally. The old nights reopen in the sandbox
and the new ones close.

**Cancel it.** Delete the booking.

**What you should see:** the list says *"Booking cancelled"*, not *"deleted"* —
and the booking **disappears from the list but still exists**. That is on
purpose: the Nestiz booking id is the only way to release those nights, so
deleting the row outright would leave the room closed on every platform
forever.

To see it again, add `?includeCancelled=true` to the bookings API call.

> This is the checklist's *"create, change and cancel a direct booking"* step.

---

## 6. Connect Booking.com

In the **Connect a platform** block under the room type:

1. **Platform** — leave it on *Booking.com*.
2. **Booking.com property id** — type **1747354**.
3. Press **Connect**.

**What you should see:** *"Booking.com is authorized. Now choose which room it
maps to."*

4. Press **Load rooms**.

**What you should see:** three options, each showing the room name, the rate
name, **priced per room**, its occupancies and the currency:

- Sandbox Apartment · Standard rate
- Sandbox Double room · Standard rate
- Sandbox Twin room · Standard rate

Each row also explains what Lemas would send. For a *per room* rate it says
nothing extra is needed. If an option were priced **per guest**, the row would
say so and show the exact payload — because a flat $400 left alone would be
read by Booking.com as the *one-guest* price and a family of ten quoted
$4,000.

5. Check the five **preflight** lines above the button. All five should have
   green ticks. The **Activate** button is disabled until they do.

6. Pick **Sandbox Apartment** and press **Activate**.

**What you should see:** *"Live on Booking.com."* The channel row now reads
**CONNECTED** with the mapped room's title next to it.

---

## 7. A platform booking arrives

This is the part you cannot do from the Lemas screens — the booking has to come
*from* the platform, and in the sandbox that means asking Nestiz to simulate
one.

Paste this into a terminal (it reads your sandbox key from `backend/.env`, so
there is nothing to fill in except the dates):

```bash
cd backend
node -e "require('dotenv').config();(async()=>{
  const r=await fetch('https://nestiz.fr/api/v1/sandbox/bookings',{method:'POST',
    headers:{Authorization:'Bearer '+process.env.NESTIZ_API_KEY,'Content-Type':'application/json',
             'Idempotency-Key':'handson-'+Date.now()},
    body:JSON.stringify({
      listing_id:'bb99df0c-0164-43c3-b08b-671e0f0aa3ea',
      platform:'booking',
      arrival:'2027-02-10', departure:'2027-02-13',
      guest_name:'Sandbox Guest', guest_email:'guest@example.com',
      guest_phone:'+94771111111', adults:2, amount:1275,
      ota_reservation_code:'HANDSON-1'})});
  console.log(r.status, JSON.stringify(await r.json(),null,1));})()"
```

**What you should see:** `201` and a booking id. Then, **within a few
seconds**, refresh the Bungalow's bookings in Lemas.

A new booking appears with:

| | |
|---|---|
| Guest | Sandbox Guest, with email and phone |
| Source | booking.com |
| Dates | 10–13 Feb 2027 |
| Unit | Lemas Holiday Bungalow |
| Amount | **USD 1275** |
| LKR | **"LKR missing"** badge on the Income tab |

The LKR badge is expected. Lemas has no exchange rate anywhere, so nothing can
fill that in automatically — someone records what was actually received.

> Checklist: *"receive a new platform booking"* and *"receive bookings by
> webhook"*.

**Modify it.** Change the dates, using the id the command above printed:

```bash
cd backend
node -e "require('dotenv').config();(async()=>{
  const id='PASTE_THE_BOOKING_ID';
  const r=await fetch('https://nestiz.fr/api/v1/sandbox/bookings/'+id,{method:'PATCH',
    headers:{Authorization:'Bearer '+process.env.NESTIZ_API_KEY,'Content-Type':'application/json'},
    body:JSON.stringify({arrival:'2027-02-15', departure:'2027-02-18'})});
  console.log(r.status, JSON.stringify(await r.json(),null,1));})()"
```

**What you should see:** the **same** booking in Lemas moves to 15–18 Feb. Not
a second booking.

> Checklist: *"receive a modification"*.

**Cancel it.**

```bash
cd backend
node -e "require('dotenv').config();(async()=>{
  const id='PASTE_THE_BOOKING_ID';
  const r=await fetch('https://nestiz.fr/api/v1/sandbox/bookings/'+id+'/cancel',{method:'POST',
    headers:{Authorization:'Bearer '+process.env.NESTIZ_API_KEY,'Content-Type':'application/json',
             'Idempotency-Key':'cancel-'+Date.now()},body:'{}'});
  console.log(r.status);})()"
```

**What you should see:** it disappears from the Bungalow's bookings, and those
nights are free again.

> Checklist: *"receive a cancellation"*.

---

## 8. Pause and resume the channel

In the channel row, press the **pause** button.

**What you should see:** the row shows **paused**. Nestiz stops pushing to
Booking.com but keeps the mapping.

Press **play** to resume.

**What you should see:** paused clears. Resuming resends the whole calendar.

Pause is the documented first move if a platform ever shows nothing for sale —
it is reversible, unlike disconnecting.

The third button, **resync**, resends the full calendar after the platform has
rejected an update. It is limited to once a minute.

---

## 9. Closing nights (stop sell)

Any booking you make closes nights, which you have already seen. To close
nights with no booking — maintenance, an owner stay — add a booking with the
guest name "Maintenance" and source *Manual*. It behaves the same way: the
nights close on every connected platform.

> Checklist: *"close nights (stop sell)"*.

---

## 10. Confirm the iCal import has stood down

With Booking.com connected, Lemas must stop importing Booking.com's own iCal
feed for this property — two importers would create every reservation twice.

Watch the backend log; within 15 minutes you should see:

```
[iCal Sync] Lemas Holiday Bungalow: skipped - Nestiz manages Booking.com for it
```

---

## When you are finished

Tell me and I will read `GET /checklist`, the outbox, and the webhook delivery
log, and report anything that went wrong.

Then, to stop everything:

```bash
# in each terminal running one of them, press Ctrl+C:
#   the backend (npx ts-node src/index.ts)
#   the frontend (npx vite)
#   the tunnel (cloudflared)
```

Or from any terminal:

```bash
powershell -Command "Get-Process cloudflared,node -ErrorAction SilentlyContinue | Stop-Process -Force"
```

> That stops **every** node process, including anything else you have running.

Then remove the test account and its credentials file — the command is inside
`backend/nestiz-test-login.local`.

Finally, note that `frontend/.env.local` points the dev frontend at
**localhost**. Leave it: without it, `npm run dev` talks to the **production**
API. It is gitignored and cannot be deployed.

---

## If something looks wrong

| Symptom | Likely cause |
|---|---|
| Panel says "Not connected to Nestiz" | The property's `nestizEnabled` is off |
| Amber warning about mode | The stored ids were made with a different key — press **Send to Nestiz** |
| Activate stays disabled | One of the five preflight lines is not green; it says which |
| A platform booking never appears | The tunnel died. Its URL changes on restart, so the webhook needs re-registering — but the 5-minute poller picks the booking up regardless |
| `outbox.failed` above 0 | A push Nestiz rejected. The status endpoint carries the last error |
| A booking marked **needs attention** | An OTA sold a room when none was free. It was saved rather than dropped, on purpose |
