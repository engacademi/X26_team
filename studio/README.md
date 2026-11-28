# Fik Studio

The screen for the Fik demo. It embeds the open-source SolidCraft CAD editor and builds each design one visible step at a time, with a caption for every step.

## Run it

```sh
npm install
npm run setup:solidcraft   # downloads the pinned SolidCraft 0.42.0 release into public/solidcraft/
npm run dev -- -p 3100
```

Open http://localhost:3100. Without the Fik API, use "Controls without voice" in the right panel to build the badge, turn it into a phone stand, change the angle and export the STL.

To connect Model A's API, set `NEXT_PUBLIC_FIK_API` (for example `http://localhost:8000`). The page then listens on `GET /api/events` and reports each finished build to `POST /api/build-result`.

## API for the VoiceOS integration

`studio/app/api/` holds the Fik API in the same app, so `NEXT_PUBLIC_FIK_API` is just this server's own URL. Copy `.env.example` to `.env.local` and set `FIK_DEV_TOKEN`.

| Route | Purpose |
| --- | --- |
| `POST /api/commands` | `{ type, args }` from the VoiceOS tools (`design_object`, `revise_design`, `approve_design`, `fabricate`, `get_status`). Needs `Authorization: Bearer $FIK_DEV_TOKEN`. Design commands wait up to `FIK_BUILD_WAIT_MS` for the page to build. |
| `GET /api/session` | Current snapshot |
| `GET /api/events` | Server-sent events for this page |
| `POST /api/build-result` | The page reports each build |

The session lives in memory and resets when the dev server restarts. `node tests/api-e2e.mjs http://localhost:3200` runs the whole voice flow through the API against the real page (start the dev server with `FIK_DEV_TOKEN=test NEXT_PUBLIC_FIK_API=http://localhost:3200 FIK_ORDER_STEP_MS=1500`).

## Events the page accepts

```json
{ "type": "design.requested", "revision": 1, "design": { "recipe": "lanyard_badge", "params": {} } }
{ "type": "design.revised", "revision": 2, "design": { "recipe": "phone_stand", "params": { "device_thickness_mm": 9, "viewing_angle_deg": 70 } } }
{ "type": "design.approved", "revision": 2 }
{ "type": "order.status", "status": "Printing" }
```

Parameters outside their printable range are clamped; see `lib/recipes.ts` for the ranges and defaults.

The page posts this to `POST /api/build-result` after each build:

```json
{ "revision": 2, "design": { "recipe": "phone_stand", "params": {} }, "volume_mm3": 116883, "expected_volume_mm3": 116883, "bbox": { "min": [], "max": [] } }
```

A failed build posts `{ "revision": 2, "error": "..." }` instead, so the VoiceOS tool can speak the reason.

## Tests

`npm test` checks the recipe geometry. `node tests/studio-browser.mjs` drives the real SolidCraft engine through the badge, the stand and an angle change, with the dev server running on port 3100.

SolidCraft's code is MIT or Apache 2.0, and its look is under a separate brand licence, so the release is downloaded at setup and not committed.
