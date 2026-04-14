# Question Board

Responsive website for collecting and ranking interview questions during an event, branded for VCF Latam and prepared for deployment on Vercel with Postgres.

## Features

- Public attendee board for submitting questions
- One-tap upvoting with one vote per device per question
- Moderator dashboard for starring, hiding, and marking questions as asked
- Join URL picker with an on-page QR code
- Export and reset tools for event operators
- Postgres-backed persistence for questions, votes, and event metadata
- Vercel-compatible API functions under `api/`

## Stack

- Static frontend from `public/`
- Vercel Functions from `api/`
- Shared business logic in `lib/`
- Postgres via `POSTGRES_URL`

## Environment

Create these environment variables locally and in Vercel:

```bash
POSTGRES_URL=postgres://...
MODERATOR_TOKEN=my-secret
PUBLIC_BASE_URL=https://ama.example.com
```

`PUBLIC_BASE_URL` is optional. If omitted, the app uses the current request origin for the QR/share links.

## Run locally

```bash
npm install
npm run dev
```

The local dev server runs on `http://localhost:3000`.

## Import existing JSON data

If you want to migrate the current `data/store.json` snapshot into Postgres:

```bash
npm run import-store
```

## Moderator access

Open `/admin.html` and enter the same `MODERATOR_TOKEN`.

## Deploy to Vercel

1. Create a Postgres database and copy its connection string into `POSTGRES_URL`.
2. Add the same environment variables in Vercel.
3. Import this repository in Vercel.
4. Deploy.

The frontend will keep using the same routes:
- `/`
- `/presenter.html`
- `/admin.html`

## Notes

- `data/store.json` is now just a migration backup, not the runtime database.
- `vercel.json` keeps the existing API URLs working while routing them to flat Vercel function files.
