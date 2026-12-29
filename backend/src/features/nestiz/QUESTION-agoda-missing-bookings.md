# Question for Nestiz (Marie) — Agoda reservations not reaching `/bookings`

Status: **unanswered**. Until it is, Lemas cannot trust Nestiz's calendar for
this listing and the affected nights are being blocked by hand in our own
system as a safety measure.

---

Subject: Agoda shows rooms sold that never reach `GET /bookings` — listing `19941b57-6eff-485e-832b-a6af12a5ffa5`

Hi Marie,

We have a live listing where Agoda's own extranet shows real reservations
that Nestiz does not seem to know about.

- Listing: `19941b57-6eff-485e-832b-a6af12a5ffa5` ("Double Room with Balcony",
  4 units)
- Channel: `agoda`, status `connected`
- What Agoda's extranet shows for the night of **2026-12-29**: 3 of 4 rooms
  sold, 1 remaining.
- What we see on our side: Nestiz's own calendar for this listing/night
  reports the room open at full availability, and `GET /bookings` has
  returned nothing new for this account across every poll we have run (every
  5 minutes, for 10+ minutes straight around 2026-12-24 07:34-07:45 UTC, and
  on earlier checks going back to 2026-12-20).
- We also called `POST /listings/19941b57-.../channels/agoda/import_bookings`
  directly (requests on 2026-12-20, confirmed 200 OK), expecting it to pull
  these reservations in. Nothing changed afterward - no new rows in
  `GET /bookings`, no `booking.created` webhook for this listing.

So as far as we can tell, Agoda has reservations against this room type that
have never been relayed to Nestiz, either through the ordinary sync or
through an explicit `import_bookings` request.

One likely explanation: we only connected this listing's Agoda channel around
2026-12-19/20. If the Dec 29 reservation was made on Agoda before that date,
it would already have existed in Agoda's system at connection time - which is
exactly what we understood `import_bookings` to be for. We called it twice
(200 OK both times) and still nothing arrived, so if this is the cause, it
looks like `import_bookings` is not reliably backfilling pre-existing Agoda
reservations made before the connection, at least not for this listing.

Two questions:

1. Can you check, on your side, whether Agoda has actually sent Nestiz
   anything for listing `19941b57-6eff-485e-832b-a6af12a5ffa5` around
   2026-12-29? If the reservation exists in Agoda's own system but Nestiz
   never received it, where does that gap sit - something to re-trigger on
   your end, or something Agoda needs to fix on theirs? And specifically: does
   `import_bookings` reliably pull in a reservation that predates the
   connection, or only ones made after it?
2. Is there a more reliable way than `import_bookings` to force a full
   reconciliation of a listing's current reservations against what Agoda
   actually holds, for a connection that may have missed some along the way?
3. We currently have only this listing's main rate mapped on Agoda ("Room
   Only"), with no `rate_mappings` entries for anything else. If a guest
   booked one of Agoda's OTHER rate plans for this room (one we have not
   mapped), would that reservation be invisible to Nestiz entirely, or would
   it still come through as a booking against the listing? If an unmapped
   rate plan is a blind spot, could the missing Dec 29 reservations be sitting
   there - and is there a way to see every rate plan Agoda has for this room,
   mapped or not, so we know what we might be missing?

We are holding the affected nights closed by hand in our own system in the
meantime, so we are not at risk of double-selling them, but we would like to
understand why the sync missed them before we trust it fully again for this
listing.

Thanks,
Lemas Management
