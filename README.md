# Fik

Describe an object to VoiceOS, watch Fik design it and build it live in CAD, approve it, then 3D print it or request a manufacturing quote. There is one web app, in `studio/`, and one VoiceOS integration, in `voiceos/`.

## Run on the demo computer

Install Node.js 22.12 or later. From this checkout:

```sh
npm run demo:setup   # installs studio/ and voiceos/, downloads the pinned SolidCraft release, creates a local demo key
npm run dev          # Studio on http://localhost:3100
```

`npm run voiceos:key` prints the demo key. Keep http://localhost:3100 open on screen: VoiceOS requests show up in its chat, and the live build runs beside it.

## Connect VoiceOS

VoiceOS 0.1.43 adds custom servers from the **Create** box on **Apps → Custom**. Paste:

```sh
node /full/path/to/this/checkout/voiceos/server.ts
```

The server reads the demo key from `studio/.env.local`. If VoiceOS reports that the command was not found, open the app under **My Apps → Edit** and use the full Node path from `which node`. Details are in [voiceos/README.md](voiceos/README.md).

When the manufacture route drafts a request for quote, the integration downloads the approved STL from Studio, checks its SHA-256 and saves it to a private temp file. VoiceOS gets that file path as `attachment_path` for its email integration.

## Hosted Studio

The root `Dockerfile` builds and serves `studio/` on Railway, next to the existing MySQL health check, which stays reachable at `/health`. Set `FIK_DEV_TOKEN` as a Railway variable. The Vercel project rooted at `web/` forwards every path except its own `/api/health` to the Railway origin in `FIK_API_URL`. The hosted Studio has one shared session, so use it for rehearsal and not for private designs.

## Tests

```sh
npm test                              # recipe and custom-part geometry
node studio/tests/studio-browser.mjs  # real SolidCraft engine, with Studio running
node studio/tests/api-e2e.mjs         # the VoiceOS tool flow against a running Studio
node studio/tests/custom-e2e.mjs      # custom flat parts against a running Studio
```

[Demo script](docs/DEMO_SCRIPT.md) · [HTTP and event contract](contracts/README.md) · [Hackathon plan](docs/FIK_IMPLEMENTATION_PLAN.md)
