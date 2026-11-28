# Fik Studio

The screen for the Fik demo, laid out as "Vision to Reality". The left rail tracks progress: Vision, Specs, Mockups, Live build, Production, Shipping. The middle column is a chat. What you say to VoiceOS appears there as your message, tagged "via VoiceOS", and Fik answers with cards: the spec and a 2D mock design, the checked build with an Approve button, the STL download, and the order timeline. The right column is the live build, the open-source SolidCraft CAD editor building each design one visible step at a time. It is view-only: Fik drives it, and a cover stops stray clicks. Turn on **Settings → Let me edit in CAD** to use the editor yourself.

## Run it

```sh
npm install
npm run setup:solidcraft   # downloads the pinned SolidCraft 0.42.0 release into public/solidcraft/
npm run dev -- -p 3100
```

Open http://localhost:3100. Without VoiceOS, type a request in the chat box ("make an X26 badge", "turn it into a phone stand", "70 degrees", "approve", "print 2") or open **Controls without voice** above it for one-tap steps. Typed requests and buttons go through `POST /api/chat` and run the same commands VoiceOS calls.

The page calls its own origin: it listens on `GET /api/events` and reports each finished build to `POST /api/build-result`. Set `NEXT_PUBLIC_FIK_API` only if the API runs on a different origin.

## API for the VoiceOS integration

`studio/app/api/` holds the Fik API in the same app. Copy `.env.example` to `.env.local` and set `FIK_DEV_TOKEN`.

| Route | Purpose |
| --- | --- |
| `POST /api/commands` | `{ type, args }` from the VoiceOS tools (`design_object`, `design_custom_part`, `revise_design`, `approve_design`, `fabricate`, `get_status`). Needs `Authorization: Bearer $FIK_DEV_TOKEN`, and in hosted mode an `x-fik-pair` header with the page's code (`pair` checks one). Design commands wait up to `FIK_BUILD_WAIT_MS` for the page to build. |
| `POST /api/chat` | The page's own input: `{ text }` from the chat box or `{ type, args }` from a card button. Same-origin only. Posts both sides of the exchange to the chat. |
| `GET /api/session` | Current snapshot, including the chat |
| `GET /api/events` | Server-sent events for this page |
| `POST /api/build-result` | The page reports each build |

Sessions live in memory and reset when the server restarts. With `FIK_HOSTED=1` each browser gets its own session through an HttpOnly cookie, and the page shows the 4-digit code VoiceOS pairs with; see the root README. `node tests/api-e2e.mjs http://localhost:3200` runs the whole voice flow through the API against the real page (start the server with `FIK_DEV_TOKEN=test FIK_ORDER_STEP_MS=1500`).

## Events the page accepts

```json
{ "type": "design.requested", "revision": 1, "design": { "recipe": "lanyard_badge", "params": {} } }
{ "type": "design.revised", "revision": 2, "design": { "recipe": "phone_stand", "params": { "device_thickness_mm": 9, "viewing_angle_deg": 70 } } }
{ "type": "design.requested", "revision": 3, "design": { "recipe": "custom_part", "params": { "title": "X26 keychain tag", "outline_mm": [[0, 0], [40, 0], [50, 10], [50, 20], [40, 30], [0, 30]], "holes": [{ "x_mm": 42, "y_mm": 15, "diameter_mm": 5 }], "thickness_mm": 3 } } }
{ "type": "design.approved", "revision": 2 }
{ "type": "order.status", "status": "Printing" }
{ "type": "chat", "entry": { "id": 4, "role": "user", "text": "Make it 70 degrees.", "via": "voiceos", "at": "2026-11-28T18:40:00.000Z" } }
```

Badge and stand parameters outside their printable range are clamped; see `lib/recipes.ts` for the ranges and defaults. A `custom_part` is any flat outline (3 to 32 points, up to 250 × 250 mm) with up to 12 round through holes. Every design gets a spec card with a 2D mock design in the chat, and the live build starts about 3.5 seconds later.

The page posts this to `POST /api/build-result` after each build:

```json
{ "revision": 2, "design": { "recipe": "phone_stand", "params": {} }, "volume_mm3": 116883, "expected_volume_mm3": 116883, "bbox": { "min": [], "max": [] } }
```

A failed build posts `{ "revision": 2, "error": "..." }` instead, so the VoiceOS tool can speak the reason.

## Tests

`npm test` checks the recipe geometry. `node tests/studio-browser.mjs` uses **Controls without voice** to drive the real SolidCraft engine through the badge, the stand, an angle change and the STL export, with Studio running on port 3100. `node tests/custom-e2e.mjs` sends a keychain tag and an L bracket through the API, checks a revision, the STL export and a rejected self-crossing star. `node tests/pairing-e2e.mjs http://localhost:3410`, against a server started with `FIK_HOSTED=1 FIK_DEV_TOKEN=test`, opens two browsers and pairs the real VoiceOS bridge with one of them.

SolidCraft's code is MIT or Apache 2.0, and its look is under a separate brand licence, so the release is downloaded at setup and not committed.
