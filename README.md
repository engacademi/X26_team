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

The root `Dockerfile` builds `studio/` and runs it on Railway with `FIK_HOSTED=1`, next to the MySQL health check, which stays at `/health`. The Vercel project rooted at `web/` keeps its own `/api/health` and forwards the Studio's paths to the Railway origin in `FIK_API_URL`: the page, `/_next`, `/solidcraft` and the `/api` routes, `/api/chat` included. `web/vercel.mjs` lists them.

In hosted mode each browser gets its own session, kept in an HttpOnly `fik_studio` cookie, and Studio shows a 4-digit pairing code at the top left. VoiceOS sends that code in an `x-fik-pair` header with every call, so it drives that page and no other. Say "Pair Fik with code 4821" and the `pair_studio` tool stores the code, or start the bridge with `--pair=4821` (or `FIK_PAIR_CODE`). A local Studio from `npm run dev` keeps one session and needs no code.

To drive the hosted Studio, give VoiceOS the bridge command with two extra arguments:

```sh
/opt/homebrew/bin/node /full/path/to/this/checkout/voiceos/server.ts --api=https://x26team.vercel.app --token=<FIK_DEV_TOKEN from Railway>
```

### Deploy

1. Set the dev token on the Railway service. VoiceOS needs the same value:

   ```sh
   railway variables --service fik-api --set FIK_DEV_TOKEN=$(openssl rand -hex 24)
   ```

   The service also needs `FIK_SERVICE_TOKEN` and the `MYSQL*` variables for `/health`. `FIK_HOSTED=1` comes from the Dockerfile. `FIK_ORDER_STEP_MS`, `FIK_BUILD_WAIT_MS` and `FIK_MANUFACTURER_EMAIL` are optional.
2. Deploy `fik-api` from `main` after merging, or from a checkout with `railway up --service fik-api --detach`. A later deploy from GitHub replaces a `railway up` deploy.
3. Vercel needs `FIK_API_URL=https://fik-api-production.up.railway.app` and `FIK_SERVICE_TOKEN` on the project rooted at `web/`. A new Studio route also needs an entry in `web/vercel.mjs`.
4. Check `curl https://x26team.vercel.app/api/health` returns `{"railway":"ok","database":"ok"}`, then open https://x26team.vercel.app and look for the pairing code.

## Tests

```sh
npm test                              # recipe and custom-part geometry
node studio/tests/studio-browser.mjs  # real SolidCraft engine, with Studio running
node studio/tests/api-e2e.mjs         # the VoiceOS tool flow against a running Studio
node studio/tests/custom-e2e.mjs      # custom flat parts against a running Studio
node studio/tests/pairing-e2e.mjs     # hosted mode: two browsers, VoiceOS paired by code (FIK_HOSTED=1)
```

[Demo script](docs/DEMO_SCRIPT.md) · [HTTP and event contract](contracts/README.md) · [Hackathon plan](docs/FIK_IMPLEMENTATION_PLAN.md)
