# Testing the Nestiz webhook locally

Nestiz posts booking events to an HTTPS URL it can reach. `localhost` is not
one, so testing needs a public tunnel to the local backend.

**Do not point the sandbox webhook at the production Render URL.** That URL
runs production code against the production database; a sandbox booking
arriving there would be written into real data.

## One-time install

```bash
winget install --id Cloudflare.cloudflared
```

It lands in `C:\Program Files (x86)\cloudflared`. If `cloudflared` is not on
your `PATH`, add that directory or call the exe by full path.

## Each session

A **quick tunnel** needs no Cloudflare account and no DNS setup, but it gets a
**new random URL every time it starts**. That is the main thing to know: restart
the tunnel and the old webhook URL is dead, so the webhook has to be
re-registered.

**1. Start the backend** (it must be running first, or the tunnel has nothing
to forward to):

```bash
cd backend
npx ts-node src/index.ts
```

**2. Start the tunnel:**

```bash
cloudflared tunnel --url http://localhost:5000 --no-autoupdate
```

It prints a URL like `https://operate-running-cam-gmt.trycloudflare.com`.

Give it a moment: the hostname takes a few seconds to resolve after the tunnel
reports itself up, so an immediate request can fail to resolve even though
everything is working. Check it with:

```bash
curl -s -o /dev/null -w "%{http_code}\n" https://<your-url>.trycloudflare.com/
```

**3. Register the webhook** against that URL:

```bash
cd backend
node scripts/register-nestiz-webhook.js https://<your-url>.trycloudflare.com
```

The script deletes any previously registered webhooks for the current mode
first. That matters: Nestiz allows five endpoints per mode, and a stale tunnel
URL keeps collecting failed deliveries until the endpoint is disabled after 100
consecutive failures.

It appends `/api/nestiz/webhook` to the URL itself, writes the returned
`whsec_` secret into `backend/.env` as `NESTIZ_WEBHOOK_SECRET`, and sends a
test event. **The secret is shown only once** and cannot be retrieved later -
that is why the script saves it rather than printing it for you to copy.

**4. Restart the backend** so it loads the new secret. Until you do, every
webhook is rejected with `401 Invalid signature`.

## Checking it works

```bash
# the current webhooks, with their last deliveries (status, HTTP code, error)
node scripts/register-nestiz-webhook.js --list

# an unsigned request must be refused
curl -s -X POST -H "Content-Type: application/json" -d '{}' \
  https://<your-url>.trycloudflare.com/api/nestiz/webhook
# -> {"message":"Invalid signature"}  HTTP 401
```

The backend log shows each event:

```
[nestiz webhook] booking.created evt_... -> created booking=6b0f...
```

## Going live

The same script, with the real URL:

```bash
node scripts/register-nestiz-webhook.js https://lemasmanagement.onrender.com
```

This issues a **new** secret and overwrites `NESTIZ_WEBHOOK_SECRET` in
`backend/.env`. For production, the value has to go into the **Render
dashboard** environment variables as well - `.env` is not deployed.

Webhooks are configured per mode, so the test and live endpoints and secrets
are separate. Switching `NESTIZ_API_KEY` to a `nz_live_` key means registering
the live webhook too.

## Why the route is mounted the way it is

The signature is an HMAC-SHA256 over `"<timestamp>.<raw body>"`. Once
`express.json()` has parsed and re-serialised the body, key order and
whitespace can differ and the digest will never match. So in
`backend/src/index.ts` the webhook is mounted with `express.raw()`
**before** `app.use(express.json())`:

```ts
app.post('/api/nestiz/webhook', express.raw({ type: '*/*', limit: '1mb' }), handleNestizWebhook);
app.use(express.json());
```

Moving that line below the JSON parser breaks verification silently - every
event starts returning 401 and Nestiz eventually disables the endpoint.

## If the tunnel is down

Nothing is lost. The poller reads `GET /bookings` with a stored cursor every
five minutes and brings in anything the webhook missed, so a dead tunnel delays
bookings rather than losing them. It can also be driven on demand:

```bash
curl -X POST "http://localhost:5000/api/nestiz/tick?secret=$ICAL_SYNC_SECRET"
```

## Security note

A quick tunnel exposes the whole local backend to the public internet for as
long as it runs, on a URL that is unguessable but not secret. The webhook route
is protected by signature verification and every other route by the existing
auth, but the tunnel should still be stopped (Ctrl+C) when you are not testing.
