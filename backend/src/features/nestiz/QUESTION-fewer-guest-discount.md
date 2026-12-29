# Question for Nestiz (Marie) — what does `fewer_guest_discount` mean?

Status: **unanswered**. Until it is, `SEND_FEWER_GUEST_DISCOUNT` in
`nestizSync.ts` is `false`, the field is left out of every listing payload,
and `PUT /room-types/:id/rates` refuses a non-zero value.

---

Subject: `fewer_guest_discount` on a listing — once, or once per guest?

Hi Marie,

One question before we use `fewer_guest_discount` on any live listing.

The docs give it as a number on the listing, alongside `guests_included` and
`extra_guest_fee`, but not what the number is measured in. We can read it two
ways and we would rather ask than find out from a booking.

Take a listing with:

- `max_guests`: 10
- `guests_included`: 10
- `fewer_guest_discount`: 25
- a nightly rate of USD 400

A party of 6 is four guests below `guests_included`. The two readings give:

| Reading | What a party of 6 is quoted |
|---|---|
| A — 25 off **per guest below** `guests_included`, mirroring how `extra_guest_fee` works upward | 400 − (4 × 25) = **USD 300** |
| B — 25 off **once**, as a flat amount, whenever the party is below `guests_included` | 400 − 25 = **USD 375** |

Which one does Nestiz apply?

Three follow-ups, if reading A is the right one:

1. Is the discount floored anywhere, or can it take the rate to zero or below
   if `guests_included` is high and the amount is large? We validate against
   your USD bounds before sending, but we would like to know whether you also
   clamp it.
2. Does every channel receive the derived per-occupancy prices, or do some
   channels (Booking.com, Agoda) get the base rate plus the terms and compute
   their own table? We are trying to establish whether what a guest sees comes
   from you or from the platform.
3. Does the field apply to a listing that is `per_room` on a channel, or is it
   only read on `per_person` channels?

The sandbox accepts and stores whatever we send and reports it back unchanged,
so we cannot tell the two readings apart by testing — they differ by a factor
of the party size, which is why we have not guessed.

---

## Second question: a per-occupancy table

Separately — is there any way to send a **different amount per occupancy**,
rather than one figure applied evenly?

Booking.com's extranet offers this directly, under *Edit pricing per guest →
Custom*. On one of our properties the owner has set, against a normal price of
US$ 175 for 4 guests:

| Occupancy | Reduced by | Price |
|---|---|---|
| 4 guests | — (normal price) | 175 |
| 3 guests | 20 | 155 |
| 2 guests | 30 | 145 |
| 1 guest  | 35 | 140 |

The steps are 20, then 10, then 5 — deliberately uneven, because the second
guest is worth more to them than the fourth. A single `fewer_guest_discount`
can only produce even steps, so the closest we could send is 175 / 155 / 135 /
115, which is not what the owner set and undersells small parties by up to
US$ 25 a night.

`GET /listings/{id}` returns only `guests_included`, `extra_guest_fee` and
`fewer_guest_discount`, and a calendar range carries a single `rate` with no
occupancy dimension, so as far as we can see there is nowhere to put such a
table today. Three things we would like to know:

1. Is there a field or endpoint for per-occupancy pricing that we have missed?
2. If not, is one planned?
3. When a property already has a per-occupancy table set in the Booking.com
   extranet and we then take over pricing through Nestiz, what happens to that
   table — is it overwritten, ignored, or still applied on top of the rate we
   send? This one matters most to us: we need to know whether connecting a
   property silently discards pricing the owner set up themselves.

Thanks,
Lemas Management
