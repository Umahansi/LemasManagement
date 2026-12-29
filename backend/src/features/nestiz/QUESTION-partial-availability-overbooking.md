# Question for Nestiz (Marie) — partial availability, and a reopen that did not take

Status: **unanswered**. Until it is, we are closing nights by hand whenever a
direct or other-channel booking eats into a listing's units, earlier than the
night is actually full, to keep a safety margin - see below for why.

---

Subject: listing `19941b57-6eff-485e-832b-a6af12a5ffa5` ("Double Room with
Balcony", 4 units) - two related questions from today's work

Hi Marie,

## 1. A night that is 1-of-4 booked still shows fully open on Agoda - is that expected, and is there a way to narrow it?

We confirmed today (reading your public OpenAPI schema) that `PUT
/listings/{id}/calendar` only carries `rate`, `closed`, `min_stay`, `max_stay`
and the arrival/departure flags - no per-night unit count. So when we record a
booking against this listing that leaves 3 of 4 units still free, there is
nothing for us to push to a channel: the night is not closed, so nothing
changes on Agoda's or Booking.com's side, and their calendar keeps advertising
all 4 units until the 4th is taken.

That is fine as long as every channel's own guest only ever books 1 room at a
time. But it means a single reservation for **more rooms than are actually
left** would still go through on the channel's side - say a guest on
Booking.com books all 4 rooms in one reservation, when only 3 are truly free
because of a direct booking you don't find out about until the webhook
arrives afterward. At that point the booking already happened and was
charged; there is no point at which anything could have refused it.

Is there anything on your side that narrows this window - in particular, does
`max_availability` under a channel's `availability_rules` ("at most `value`
rooms sold on this platform") accept a date range, or is it only ever a
standing cap with no dates? If it can be date-limited, we could use it to
reserve units away from a specific channel for specific nights, which would be
a real (if different) way to protect against exactly this. If it cannot be
dated, is there another lever we are missing, or is "close the night a little
early, before the last unit goes" really the only mitigation available today?

## 2. A night we reopened still refused a new booking as `not_available`

Separately, and on the same listing: on 2026-12-24 we closed 2026-12-28
through 2026-12-30 by sending `closed: true` via `PUT
.../rates` (the full-recalendar path), confirmed by the UI as pushed. We then
reopened 2026-12-28 through 2026-12-30 - `closed: false`, same path, same
full-window recalendar push, confirmed pushed again - specifically so we
could record two real, pre-existing Agoda reservations as direct bookings
(the two guests this message is really about: both arriving 2026-12-29).

Both attempts to create those bookings were refused by `POST /bookings` with
`not_available` for `2026-12-29`, even after the reopen. We tried twice, a few
minutes apart, in case it was a propagation delay - same result both times.
Our own side shows the night open with capacity to spare (one existing direct
booking occupying 1 of 4 units, confirmed earlier in this same session with
no such refusal), so as far as we can tell the reopen reached you, yet
`2026-12-29` specifically kept refusing a create.

We ended up closing `2026-12-29`-`2026-12-30` again by hand rather than guess
further at a live listing. Two questions:

1. Is there a flag your calendar tracks for a night - something like
   closed-to-arrival - that a `closed: true` range sets as a side effect, and
   that a later `closed: false` on the same range does not clear on its own?
   Our outgoing payload never sets `closed_to_arrival`/`closed_to_departure`
   explicitly (we read our own code to confirm), so if something like that got
   set, it was set implicitly by the earlier close, not by us asking for it.
2. Is there a reliable way to force a night that is refusing `not_available`
   back to genuinely bookable, short of trial and error against a production
   listing?

Thanks,
Lemas Management
