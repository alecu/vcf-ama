# Question Board

Responsive website for collecting and ranking interview questions during an offline event, branded for VCF Latam.

## Features

- Public attendee board for submitting questions
- One-tap upvoting with one vote per device per question
- Moderator dashboard for starring, hiding, and marking questions as asked
- Join URL picker with an on-page QR code for local-network access
- Export and reset tools for event operators
- File-backed storage so the queue survives server restarts
- No external dependencies, which keeps local event setup simple

## Run locally

```bash
npm start
```

The app starts on `http://localhost:3000` and also opens a Cloudflare Quick
Tunnel automatically, using that public URL in the presenter QR.

## Moderator access

Set a custom moderator token before starting the server:

```bash
MODERATOR_TOKEN=my-secret npm start
```

Then open `/admin.html` and enter the same token.

## Offline event setup

1. Start the app on the host laptop.
2. Put the laptop on the venue Wi-Fi or create a hotspot.
3. Open `/admin.html`, unlock the dashboard, and use the built-in QR card to share the join URL.
4. Keep `/admin.html` open on the host screen for moderation.
5. Export the board as JSON before closing the event if you want a permanent record.

## Data

Questions and votes are stored in [data/store.json](/Users/alecu/retro/VCF/data/store.json) after the first run.
