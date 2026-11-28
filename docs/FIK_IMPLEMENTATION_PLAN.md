# Fik technical implementation plan

## Where Fik belongs

Add **Fik Studio** as a section of EngAcademi’s existing Project Workspace at the proposed route `/community/projects/[slug]/workspace/fik`. Someone returning a week after approving a part should land on the same design, files, order and delivery history. Project Workspace already has project identity, membership, files, notes, activity and timeline sections. Register the section in the server allowlist and workspace navigation, then render it through the existing persistent workspace shell. Enforce membership and action permissions on the server for every read, stream and write. [Workspace route](https://github.com/engacademi/engacademi_web/blob/ccccb17/_front/engacademy-fe/app/community/projects/%5Bslug%5D/workspace/%5Bsection%5D/page.tsx) · [Workspace shell](https://github.com/engacademi/engacademi_web/blob/ccccb17/_front/engacademy-fe/app/components/community/ProjectWorkspaceRoute.tsx)

| Candidate | What it already contributes | Role in Fik |
| --- | --- | --- |
| Project Workspace | Project-scoped navigation, members, notes and files | Home for the full lifecycle, from the first brief through delivery |
| Mechanical Canvas | CADCraft drawing and SolidCraft modeling in an existing editor | Open the exact design revision for inspection or manual editing, then return its checkpoint to Studio |
| Leaf | Design-intent schemas, plate profiles, CAD checks and export evidence | Reuse its working engineering components. Its conversational entry would duplicate the VoiceOS interaction, and its broader CAD preflight still needs qualification |
| X26_team | Team repository initialized with a readme | Home for the independent Fik service, desktop bridge, shared contracts and development fixtures |

Reference baseline for EngAcademi is main at `ccccb170`. The proof of concept below uses a mounting plate because the inspected code includes this geometry. Broader parts enter the same flow as additional CAD capabilities qualify. [Mechanical Canvas](https://github.com/engacademi/engacademi_web/blob/ccccb17/_front/engacademy-fe/app/explore/mechanical/tools/canvas/page.tsx) · [CAD execution notes](https://github.com/engacademi/engacademi_web/blob/ccccb17/docs/leaf/CAD_EXECUTION.md) · [X26_team](https://github.com/engacademi/X26_team)

## Runtime architecture

```text
User speaks → VoiceOS desktop Agent Mode → local Fik MCP server (stdio)
                                                ↓ authenticated HTTPS
Fik Studio → EngAcademi same-origin API proxy → Fik command API
                                                    ↓
                                        PostgreSQL state + events + jobs
                                          ↓                       ↓
                      authenticated project event stream       durable workers
                             ↓                              ↙      ↓       ↘
                    browser scene and tracker         design/docs   CAD    suppliers/carriers
                                                                   ↑             ↓
                                                    EngAcademi adapter    verified callbacks
```

**Desktop pairing.** The user signs into a project, opens Fik Studio and selects Connect VoiceOS. Register the packaged Fik executable in VoiceOS Settings → Integrations → Custom Integrations. For first use, have the bridge open a short-lived browser pairing request. Show the project and device to the user, bind the approved device to their EngAcademi identity and scope, then keep the refresh credential in the OS credential store. Support revocation and explicit project switching. The bridge takes the utterance supplied to a tool and returns the accepted revision, the next question or a link. Its only network dependency is outbound HTTPS. The first visible event starts at tool receipt. Word-by-word voice activity would require a separately verified desktop signal. [VoiceOS custom MCP guide](https://www.voiceos.com/guide/build-mcp-integration)

**Services.** Use a TypeScript stdio bridge, a FastAPI service and worker, PostgreSQL, and project-scoped object storage. Reuse the existing Next.js shell and mechanical editor. The EngAcademi backend exchanges an authenticated project session for a short-lived Fik service assertion. Both desktop and web commands resolve to the same user and project authorization rules. Fik owns design revisions, jobs, orders and shipment checkpoints. EngAcademi owns project membership and project files. Note-taking apps receive selected projections of that state. The workflow continues after the desktop or browser closes.

## Product workflow

| Step | What the user sees | What the implementation does |
| --- | --- | --- |
| 1. Speak | “Make a mounting plate, 80 by 50 by 4 millimeters, with four 4-millimeter holes.” The brief appears in the project. VoiceOS asks for the missing hole-center inset. | Persist the utterance and source turn. Extract typed values with units and link each to the relevant phrase. Keep missing dimensions unresolved. Read back critical dimensions and record corrections. |
| 2. Develop the design | Requirements appear in the design panel as they settle. The chosen notebook receives the same revision. | A server-side OpenAI Responses API worker proposes structured requirements, dimensions, material, quantity, constraints, assumptions, open questions, BOM and acceptance checks. Validate the schema and physical relationships in code. Preserve user-supplied values on regeneration. Commit coherent sections and queue document sync. [Structured Outputs](https://developers.openai.com/api/docs/guides/structured-outputs) |
| 3. Review mockups | The user sees alternative views, can say “use B, move the holes inward,” and can approve the revised concept. | Generate concept images from the brief. Place dimension overlays from the spec, keeping illustrative images distinct from measured geometry. Store each asset against the spec revision. Record the user's approval of a specific concept and revision before CAD starts. |
| 4. Build CAD | A drawing becomes an editable solid. Selecting a dimension highlights its source requirement. The user can open the Mechanical Canvas and save a revision. | Convert approved parameters into a supported CAD profile. Start with a rectangular extrusion and four circular through-holes. Rebuild, reopen and measure the native model. Store the editable file, drawing, check report and export hashes. Unsupported features go to an editable design task with the missing capability named. |
| 5. Choose production | The user compares self-print, nearby shop pickup and online manufacture by process, material, total cost, lead time and distance. | Match dimensions, material and quantity to printer capacity or supplier capability. Use a postal code and radius for local search. Treat search results as leads. Label estimates, requested quotes and binding quotes separately. For a shop without an API, generate a reviewable request for quotation and record its response. [Places Text Search](https://developers.google.com/maps/documentation/places/web-service/text-search) |
| 6. Produce and track | The chosen route displays order accepted, fabrication, ready for pickup or shipped, and delivered. Each update identifies its source and time. | Bind order confirmation to vendor, file hash, quantity, total, currency, delivery choice and quote expiry. Create the order once. Ingest supplier milestones independently from carrier scans. Support manual, attributed updates for a local shop and completion without shipping for pickup or self-print. Mirror milestones to the selected document. [EasyPost tracking](https://docs.easypost.com/docs/trackers) |

**Document destinations.** Implement one `DocumentAdapter.sync(projectId, revision, changedSections)` interface. Start with Notion and persist the destination page and managed block IDs. Offer Word as a Fik-managed, versioned DOCX in OneDrive, and Excel as managed Requirements, BOM and Tracker tables. Generate a new Word revision on external edits to preserve user work. Batch Excel range updates under delegated authorization. Coalesce changes, persist the last synced revision, and show pending, synced or reconnect-required next to the document link. A sync failure leaves the design session usable. [Microsoft Graph file upload](https://learn.microsoft.com/en-us/graph/api/driveitem-put-content) · [Excel range updates](https://learn.microsoft.com/en-us/graph/api/range-update?view=graph-rest-1.0)

**CAD to manufacturing handoff.** The interactive editor exposes neutral export choices including STEP, STL and 3MF. The inspected Leaf server export packages a saved native checkpoint and review evidence and explicitly marks neutral conversion as unqualified. First, wrap the existing editor export and capture its bytes against the approved checkpoint. Reopen the result independently and compare bounds, units, hole count and positions against the spec. Also check mesh closure for print and the selected supplier's process limits. Start the pilot with one qualified print format and one supplier that accepts it. Keep a reviewed manual export/upload route while qualifying unattended execution. [Editor export choices](https://github.com/engacademi/engacademi_web/blob/ccccb17/_front/engacademy-fe/lib/community/design-exports.ts) · [Leaf export implementation](https://github.com/engacademi/engacademi_web/blob/ccccb17/backend/app/services/leaf_cad_export.py)

## Contract both coding models build against

Publish JSON Schema, an OpenAPI description and recorded event fixtures from `X26_team/contracts/v1`. Pin the contract revision in EngAcademi. MCP tools and browser buttons translate to the same domain commands.

| Proposed MCP tool | Required arguments beyond the paired project | Result |
| --- | --- | --- |
| `fik_capture_idea`, `fik_revise_design` | Text, stable turn ID, base revision for edits | Accepted command and revision, or a clarification question |
| `fik_generate_mockups`, `fik_approve_concept` | Spec revision, chosen mockup ID for approval | Job ID or recorded approval |
| `fik_build_cad`, `fik_find_routes` | Approved revision, location and quantity for sourcing | Job ID and Studio link |
| `fik_prepare_order` | Quote ID, artifact hash and fulfillment choice | Expiring order summary and authenticated confirmation URL |
| `fik_get_status` | Project or job ID | Current stage, outstanding decisions and latest milestone |

Use `POST /v1/projects/{id}/commands` for writes, `GET /v1/projects/{id}` for a snapshot and `GET /v1/projects/{id}/events` for server-sent events (SSE). Each write carries a command ID and idempotency key. Revision-sensitive commands also carry the expected design revision. Long-running commands return HTTP 202 with a job ID. Return the original result for an identical retry and a conflict for a reused key with different input or a stale revision. Final order confirmation consumes the authenticated user's one-time approval on the server. A later edit invalidates dependent approvals and unsubmitted quotes while preserving the history of orders already placed.

Example committed event, with the SSE `id` set to `42`:

```json
{
  "version": 1,
  "projectId": "plate-demo",
  "seq": 42,
  "type": "spec.dimension_set",
  "revision": 3,
  "commandId": "cmd-17",
  "actor": "design-worker",
  "occurredAt": "2026-11-28T14:00:00Z",
  "target": "spec.holes.inset",
  "data": { "value": 6, "unit": "mm", "sourceTurnId": "turn-4" }
}
```

Persist state, event and job enqueue in one transaction. Allocate a monotonic sequence per project. Load a snapshot with its sequence, then stream later events and replay from `Last-Event-ID` on reconnect. Ignore duplicates and refetch on a gap beyond retention. Workers acquire renewable job leases. Persist provider references and reconcile an ambiguous order submission before retry. Verify webhook signatures, deduplicate provider events and retain both observed and received times. Model responses can propose changes. Workers validate and commit them. A supplier acknowledgement drives the order state.

## What moves on screen

Give the product the largest surface. Keep a compact stage rail on the left, the drawing or product view in the center, and the current decision or document excerpt on the right. During fulfillment, replace the drawing with the order and delivery tracker while keeping the approved part thumbnail visible.

| Actual event | Visible response |
| --- | --- |
| `spec.dimension_set` | A labeled VoiceOS or design-worker cursor moves to the affected field. The old value transitions to the new one and the matching drawing dimension highlights. |
| `mockup.ready` / `concept.approved` | Reveal the actual returned image. Pin the selected revision beside the brief and retain the alternatives for comparison. |
| `cad.feature_built` | Highlight the sketch, extrusion or hole referenced by the CAD adapter. If the adapter only reports job start and end, show those two states. |
| `document.synced` / `shipment.updated` | A document icon gains its synced revision, or a carrier scan lands on the tracker with its timestamp. |

Map semantic targets to DOM anchors or CAD feature IDs so movement survives resizing. Give the agent overlay its own cursor and leave the user's pointer and keyboard focus under user control. A “Follow build” toggle controls camera pans. Reduced-motion mode uses instantaneous highlights and a readable activity list. The Fik overlay lives inside the web page. Native Word or Notion windows receive provider updates and open from their document links. Native system-wide cursor choreography would be a separate desktop capability.

## Parallel delivery plan

| Merge point | Model A in X26_team | Model B in engacademi_web | Acceptance |
| --- | --- | --- | --- |
| 0. Agree on the interface | Own v1 command/event schemas, example requests and a replay server with deterministic event timing | Register the Studio route, build its state reducer, supply semantic target IDs and a sample CAD result | Both independently run the same sample session from a clean checkout and see identical revision numbers |
| 1. First live voice loop | Pair the stdio MCP bridge, implement capture/revise, persistence, job IDs and SSE | Wire the authorized same-origin proxy, brief, dimension highlights, reconnect and typed correction | A real desktop utterance changes the open page. Refresh and retry produce one revision |
| 2. Design review | Add structured design generation, image generation, revision approval and Notion sync | Build the document pane, mockup comparison, correction controls and CAD job adapter backed by a fixture | An approved mockup unlocks CAD. Editing the brief makes the earlier approval stale |
| 3. Editable part | Enqueue CAD jobs, consume the adapter's artifact manifest and gate sourcing on qualified output | Implement the EngAcademi adapter, open/save round trip, neutral export and geometry checks | Reopen the exported plate independently and verify its dimensions, four holes and artifact hash |
| 4. Factory and delivery | Add local search, quote/order adapters, document projections for Word/Excel, supplier updates and carrier ingestion | Build route comparison, signed-in order review, manual supplier update UI and pickup/shipment tracker | One test order survives a response timeout. A repeated scan produces one timeline entry and one document update |

**Independent development.** Model A owns the Fik database, MCP tools and external providers. It exercises CAD through a fake EngAcademi adapter. Model B owns EngAcademi routes, CAD and the Studio UI. It runs the replay service locally and uses provider fixtures. On day one, A supplies the project snapshot and first event fixture while B supplies the CAD manifest fixture with checkpoint hash, units, measured bounds, checks and export references. Each model runs producer and consumer contract tests in its own CI. Changes to existing payloads require a new contract version or compatibility fixture. Integrate at each merge point using one shared staging project.

**First joint demo.** Speak the example plate brief, answer “six millimeters from each edge,” change thickness from four to five, approve mockup B and reopen the resulting CAD file. Check an 80 × 50 × 5 mm body with four 4 mm through-holes at the approved inset. Disconnect and reopen Studio during the build. Verify the same revision and artifact appear in the UI and document. Then compare a local quote with an online one and replay a clearly labeled test shipment. Target a p95 of one second from server commit to visible browser update on staging. Measure speech-to-tool latency, CAD duration and external document sync separately.

**First physical pilot.** Repeat the same flow with an actual local print shop, a reviewed export and a user-approved quote. Verify that the shop can open the file, record its production acknowledgement, and reconcile pickup or carrier delivery against the order and notebook. This qualifies one geometry, one export and one fulfillment route. Subsequent releases can add further shapes, processes and live order integrations against the same contracts.
