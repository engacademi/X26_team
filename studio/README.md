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
