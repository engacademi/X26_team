# Fik hackathon build plan

Fik turns a spoken description of a physical object into a real CAD model that the audience watches being built on screen. The user approves it by voice, then sends it to a 3D print service or to a manufacturer. Everything here targets one deliverable: a working demo recorded on video and submitted by **4:00 PM on 28 November 2026**.

Fik is a standalone web app in this repository. It does not depend on EngAcademi, Leaf or the Project Workspace.

## The demo in one paragraph

The demo runs in two iterations: ideation, creation, then motion. First the presenter says to VoiceOS: "We're hosting the X26 hackathon. Make us a lanyard badge." The Fik page, open full screen, starts drawing: a caption reads "Sketching the badge outline", the outline appears in the CAD canvas, then "Extruding 3 mm" and "Cutting the lanyard hole". Fik then proposes an expansion: "Want me to turn it into a phone stand? I can angle the back, add a lip for your phone and run a channel for a charging cable." The presenter says "Yeah, let's do that. My phone is 9 millimeters thick in its case." The badge rebuilds live into a stand that still carries the lanyard channel. A VoiceOS card offers A/B choices such as "60° or 70°?", and each answer rebuilds it again. The presenter says "Looks good, approve it." Fik exports an STL. VoiceOS asks whether to 3D print it or have it manufactured. Choosing 3D print returns a quote and a delivery timeline that moves from accepted to printing to shipped. Choosing manufacture has VoiceOS email a request for quote, with the STL attached, to a manufacturer contact (a teammate's inbox in the video).

## How the plan maps to the rubric

| Criterion (points) | What earns it | Risk and mitigation |
| --- | --- | --- |
| Technical complexity and execution (30) | A real voice agent drives a real CAD engine. The model is editable geometry with a real STL export, built and changed by voice. | Live generation can fail on camera. Parameters fill a hand-written recipe instead of free-form CAD commands, and a recorded known-good run is the fallback. |
| Impact and usefulness (25) | Custom-fit objects for people who cannot use CAD software. The demo object uses real measurements of the presenter's phone. | Branded merchandise alone reads as a gimmick, so the pitch leads with fit and accessibility and treats the X26 logo as a detail. |
| Innovation and creativity (20) | Most text-to-3D tools return a mesh you cannot edit. Fik builds a parametric CAD model step by step and lets you steer it with A/B questions. | Low if the live build stays visible. Keep the CAD canvas as the largest thing on screen. |
| Design and user experience (15) | One screen, voice first, a caption for every build step, a stage rail showing where the order is. | A text box remains as a quiet fallback for every voice action. |
| Pitch (10) | Handled by the team. The demo video carries most of it. | Record by 3:40 at the latest. |

## Architecture

```text
Presenter speaks
      |
VoiceOS desktop Agent Mode  (fills tool arguments from speech)
      |  stdio
Fik VoiceOS integration     voiceos/  (local-mcp, bun)
      |  HTTP + dev token
Fik web app API             Next.js route handlers, in-memory session store
      |  server-sent events
Fik page in the browser     SolidCraft canvas + captions + stage rail
      |
SolidCraft (window.solidcraft)  builds, inspects and exports the model
```

Everything runs on one Mac on localhost. The demo is a recorded video, so there is no deployment, database or login. The VoiceOS integration authenticates with one shared dev token declared as an `apiKey` field in its manifest; VoiceOS passes it to the server as an environment variable.

VoiceOS's own agent turns speech into tool arguments that match each tool's JSON Schema. The web app validates and clamps them. Fik makes no separate LLM call, so it needs no model API key.

## The CAD tool

Fik embeds **SolidCraft**, the open-source browser CAD app ([tangency-labs/solidcraft](https://github.com/tangency-labs/solidcraft)), in an iframe and drives it through its `window.solidcraft` API (`request` and `execute`). The stock web release exposes this API; EngAcademi's patch only rebrands it. Commands the inspected EngAcademi code already uses include `sketch.create`, `sketch.insert_dxf`, `sketch.finish`, `solid.extrude`, `document.inspect` and `document.export`.

Each design is a **recipe**: code that turns a small parameter set into a fixed command sequence. Both recipes reduce to one polygon outline with circular through holes, extruded. EngAcademi already runs that same sketch, extrude and cut path reliably.

The `lanyard_badge` recipe is a rounded badge outline seen face on, with a lanyard hole near the top.

| Parameter | Range | Default | Effect |
| --- | --- | --- | --- |
| `badge_width_mm` | 40 to 80 | 54 | Badge width |
| `badge_height_mm` | 60 to 110 | 86 | Badge height |
| `thickness_mm` | 2 to 5 | 3 | Extrusion depth |

The `phone_stand` recipe is the same badge turned into a stand: a side profile (foot, front lip, phone slot and angled back) extruded across the badge width. A hole near the top of the back becomes the lanyard channel, and a second hole through the base wedge is the charging-cable channel.

| Parameter | Range | Default | Effect |
| --- | --- | --- | --- |
| `device_thickness_mm` | 6 to 16 | 9 | Slot width, plus 1 mm clearance |
| `viewing_angle_deg` | 55 to 75 | 65 | Angle of the back support from horizontal |
| `stand_width_mm` | 40 to 120 | 54 | Extrusion length; defaults to the badge width |
| `cable_channel` | true or false | true | Charging-cable channel through the base |

Hollowing the back and an X26 logo cut are stretch goals; shelling in SolidCraft is untested.

Playback sends the commands one at a time with a short pause and a caption for each, so viewers see the sketch, the extrusion and each cut. A revision replays the recipe from an empty document with the new parameters.

Facts to verify in the first hour:

- Whether SolidCraft can export STL directly. EngAcademi's code references `stl` and `step` requests, but nobody has confirmed them. The fallback computes the STL from the extruded profile in code, which is a straightforward prism.
- How to place the logo. The likely route is a prepared DXF of "X26" inserted with `sketch.insert_dxf` and cut through. If it takes more than 20 minutes, drop it.
- The SolidCraft brand licence. The code is MIT or Apache 2.0, but its look is under a separate brand licence: using it inside another product, or distributing it, needs the maintainers' written permission, while showing SolidCraft in videos is allowed. EngAcademi avoids this by rebranding, which needs a Rust build and will not fit today. For the hackathon, download the release at setup instead of committing it to this public repo, credit it on screen as "built on open-source SolidCraft", and open an issue asking the maintainers for permission. Decide at kickoff whether the team accepts this.

## VoiceOS tools

| Tool | Arguments | Confirmation card | Result |
| --- | --- | --- | --- |
| `design_object` | `brief`, `recipe` (`lanyard_badge` or `phone_stand`), its parameters | Yes. Editable fields for thickness, angle and width; the brief shown as text | Waits up to 20 s for the build to finish, then returns the revision, a summary and the next A/B question |
| `revise_design` | Changed parameters only | Yes. `select` fields carry the A/B choices, for example angle 60 or 70 | New revision and summary after the rebuild |
| `approve_design` | `revision` | Yes | STL link and model stats |
| `fabricate` | `revision`, `route` (`3d_print` or `manufacture`), `quantity`, `material`, `ship_to` | Yes. Editable quantity, material and address | For printing, a quote and order ID. For manufacture, a request-for-quote draft with subject, body and STL link for VoiceOS to email |
| `get_status` | none | No (read only) | Current stage, revision and latest order milestone |

Every acting tool declares a confirmation, as the VoiceOS docs require. Sync tools must return well under 30 seconds, so `design_object` returns "still building, watch the screen" if the build has not finished after 20 seconds. Each result carries text for the agent to speak and one to three glance blocks. A screenshot of the model as an image block is a stretch goal, because card links must be https and the app runs on http localhost.

## Web app API and events

| Route | Purpose |
| --- | --- |
| `POST /api/commands` | Tool calls from the VoiceOS integration and fallback button clicks. Body: `{ type, args }`. Checks the dev token. |
| `GET /api/session` | Current snapshot: stage, revision, parameters, artifacts, order |
| `GET /api/events` | Server-sent events to the page |
| `POST /api/build-result` | The page reports a finished build (revision, bounding box, volume, optional screenshot and STL bytes) |

Events: `design.requested`, `design.revised`, `build.step`, `build.completed`, `design.approved`, `export.ready`, `quote.ready`, `order.status`, `rfq.drafted`. Each carries `revision` and a timestamp. The browser builds the model, so the server waits on `build.completed` before answering `design_object` and `revise_design`.

## Fabrication

The 3D print route uses a real print service if the morning research finds one with a public quote API that works without a sales call. Craftcloud is the first candidate to check; nobody has verified it yet. Otherwise a simulated provider prices the part from its volume and a material rate, and the screen labels it "simulated". The order status timeline (accepted, printing, shipped, delivered) advances on a timer sped up for the video.

The manufacture route produces a request-for-quote email: part summary, material, quantity, the STL link and a reply-to address. VoiceOS sends it through its own email integration. Someone must confirm in the first hour that this integration exists and works on the demo Mac.

## Who builds what

Both coding models work in this repository. Agree the contract first: `contracts/design-params.json` (the recipe parameter schema) and `contracts/events.json` (event types with one fixture each). After that, each model builds against fixtures and they integrate at the end of each slice.

| Owner | Scope |
| --- | --- |
| Model A | `voiceos/`: manifest, the five tools, confirmation cards, `bun verify.ts` passing. `app/api/`: commands, session store, SSE, build-result handshake, simulated print provider, request-for-quote draft. |
| Model B | `app/` page: SolidCraft iframe and setup script, recipe to command playback with captions, stage rail, fallback text box, STL export, build-result reporting. |
| Person 1 | Installs and runs VoiceOS on the demo Mac, tests each tool by voice as it lands, records the video. |
| Person 2 | Researches print-service quote APIs, checks the VoiceOS email integration, writes the pitch and the video script, measures the presenter's phone. |
| Person 3 | Integrates the slices, reviews pull requests, owns the replay fallback and the final rehearsal. |

## Schedule

| Time | Work | Done when |
| --- | --- | --- |
| 11:45 to 12:00 | Kickoff. Lock the recipe parameters, the contract files and the SolidCraft licence decision. Scaffold the Next.js app. | Contract files merged |
| 12:00 to 1:15 | Slice 1. Model B plays the recipe into SolidCraft from hard-coded parameters, with captions. Model A gets `design_object` passing `bun verify.ts` and posting to the API, with SSE reaching the page. | A real spoken request builds the badge live on screen |
| 1:15 to 2:15 | Slice 2. `revise_design` with A/B cards, `approve_design`, STL export. | Turning the badge into a stand and saying "70 degrees" rebuild it; approval produces a downloadable STL |
| 2:15 to 2:50 | Slice 3. `fabricate` for both routes, status timeline, request-for-quote email. | Both routes work end to end by voice |
| 2:50 | Feature freeze. Only blocker fixes after this. | |
| 2:50 to 3:10 | Rehearse the script three times. Record a clean replay run as the fallback. | Script runs without a stop |
| 3:10 to 3:40 | Record the demo video, two or three takes. | One full take with no failures |
| 3:40 to 3:55 | Trim, add captions or voiceover, upload and submit. | Submitted before 4:00 |

If a slice runs late, cut in this order: the logo, the screenshot in the card, the real print quote (use the simulated provider), the cable channel. Never cut the live build or the approval step.

## Decisions for kickoff

Settled: the demo is the lanyard badge that becomes a phone stand, and the team accepts the SolidCraft brand-licence approach above. Model B and Person 1 start first; Person 2 follows.

Still open: who owns Model A, and the manufacturer contact address used in the video.

## After the hackathon

Deferred: EngAcademi Project Workspace integration, device pairing and revocation, PostgreSQL state and durable workers, Notion, Word and Excel document sync, generated concept mockups, local shop search, carrier tracking through EasyPost, and the physical pilot with a print shop.
