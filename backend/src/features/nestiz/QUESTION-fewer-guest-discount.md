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

Thanks,
Lemas Management
