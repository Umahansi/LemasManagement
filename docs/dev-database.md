# Development database

Local development must **not** run against production. Until 2026-12-02 it
did: `backend/.env` pointed at `lemasManagement`, the live database holding
real guest bookings, so every `npm run dev` session and every throwaway script
was one typo away from changing what guests had actually booked.

## How it is set up now

Both databases live on the same Atlas cluster behind the same credentials.
**The database name in the connection string path is the only thing that
decides which data you are touching:**

| Database | What it is |
|---|---|
| `lemasManagement` | **production** - the live site's data |
| `lemasManagement_dev` | development copy, safe to write to |

`backend/.env` points at `lemasManagement_dev`. Production's value is set in
the Render dashboard and not in any file in this repository, so editing
`backend/.env` cannot affect the live site.

To switch a local checkout back to production temporarily - which should be
rare, and read-only - change `_dev` off the end of `MONGO_URI` and change it
back afterwards. There is no guard against this; it is one word.

## Refreshing the copy

```bash
cd backend
node scripts/copy-prod-to-dev.js            # only if the target is empty
node scripts/copy-prod-to-dev.js --force    # replace what is already there
```

The script reads from production and writes only to `lemasManagement_dev`. It
refuses to run unless the target name ends in `_dev` and differs from the
source, and it issues no write of any kind against production.

It copies **indexes as well as documents**. That matters more than it looks:
the partial unique indexes on `bookings` (`icalUid`, `nestizBookingId`) are
what stop a redelivered webhook or a racing sync from creating duplicate
reservations. A dev database with the documents but not the indexes would pass
tests that production would fail.

As of the first copy: 15 collections, 1,703 documents, ~37 MB.

## Cluster capacity

The cluster is an Atlas free tier (512 MB). Current usage is roughly:

| Database | Size |
|---|---|
| `lemasManagement` | 39.5 MB |
| `lemasManagement_dev` | ~39 MB |
| `sample_mflix` | 116.0 MB |
| `test` | 0.1 MB |

`sample_mflix` is Atlas's bundled sample dataset and is not used by Lemas -
dropping it would free 116 MB if space ever gets tight.

## Note on `booking_copy` and `bookingdeletionlogs`

The production database contains two collections with no corresponding
Mongoose model in `backend/src`: `booking_copy` (36 documents) and
`bookingdeletionlogs` (2 documents). They appear to be manual backups or
remnants rather than anything the application reads. They are copied to dev
for fidelity, but nothing in the code touches them - worth confirming before
anyone relies on them.
