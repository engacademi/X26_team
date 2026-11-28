# Fik demos

Fik builds an editable phone stand in SolidCraft from VoiceOS tool calls or browser controls. An approved revision has a downloadable STL. Fabrication offers a simulated print order and a manufacturer RFQ draft with the same STL attached locally by the desktop bridge.

| Rehearsal | Web app | Install in VoiceOS |
| --- | --- | --- |
| Badge to stand and custom flat parts from the [presenter script](docs/DEMO_SCRIPT.md) | [Studio setup](studio/README.md), port 3100 | [Badge and custom-part integration](voiceos/README.md) in `voiceos/` |
| Phone stand with a measured STL and attachment checksum | Repository root, port 3000, using the steps below | `voiceos-stand/` |

## Hosted phone-stand Studio

Deploy the feature code to both services. In the existing Railway API service, use the repository root as the source directory, the root Dockerfile as the builder and the image's default start command. Keep one replica. The container serves the phone-stand UI, CAD assets and session API on Railway's assigned port. The existing authenticated MySQL health check remains at `/health` and uses the same Railway variables.

Keep the Vercel project rooted at `web`, with `FIK_API_URL` set to the HTTPS Railway service origin and the existing `FIK_SERVICE_TOKEN`. Deploy Railway first, then redeploy Vercel from the same revision. Open the Vercel root URL to build a stand. The database diagnostic remains available at `/api/health`.

Each browser gets a private rehearsal session. Reloading the page retains its design. Sessions live in the Railway process and expire after an hour of inactivity with Studio disconnected, or on service restart. Download the approved STL before leaving. The desktop VoiceOS bridge continues to use the local presenter session.

## Run on the demo computer

Install Node.js 22.12+ and Bun. From this checkout run the following. The setup downloads the pinned SolidCraft release, checks its checksum, installs the desktop integration dependencies, builds the web app and creates a random local demo key. The Git checkout excludes the key and the downloaded CAD engine.

```sh
npm run demo:setup
npm start
```

Open [Fik Studio](http://127.0.0.1:3000/) in a desktop browser with WebGL enabled. Keep this tab open during a voice build. The initial preview supports drag to orbit. Building opens the actual CAD editor. The factory route uses demo prices in USD and advances its timeline automatically. Keep the process running to preserve the session. A refresh restores its revision, STL and production record. A server restart begins a new session.

## Person 1 on the Mac

1. Install or open VoiceOS, sign in and allow microphone access. Install Bun on the Mac if needed with `npm install -g bun`.
2. From the repository root, run `node -p "'node --experimental-strip-types ' + JSON.stringify(require('node:path').resolve('voiceos-stand/server.ts'))"`. Paste the printed command into the **Create** box in VoiceOS Integrations. The bridge reads the demo key created by setup and connects to port 3000. On versions that offer **Install from folder**, select `voiceos-stand` and use `npm run voiceos:key` for the key field.
3. Keep Studio open. Say *Make a desk stand for my 9 millimeter phone at 65 degrees, 90 millimeters wide*. Confirm the proposed measurements. Say *Change it to 70 degrees and add a cable opening*. Check the new revision, approve it and download its STL.
4. Say *Simulate printing one in PLA for delivery to Boston*. Ask *What is the status?* The tracker shows accepted, printing, shipped and delivered. Then try *Draft a manufacturer quote request for the same revision*. The bridge returns the email text and an actual local STL attachment path. Choose the recipient and review the attachment in your email integration for any external send.
5. Record the native VoiceOS confirmation card, the CAD rebuild and the signed-off STL. On macOS, use Shift–Command–5 and select the microphone if you want narration. Save the final presenter take locally for the team's submission.

An acting tool can return “still building” while the page continues. Allow the first CAD load to finish, then use `get_status` or the browser activity list. A manufacturing draft can coexist with a simulated print order. This checkout implements the phone stand demo. Logo engraving is a stretch item. The cable option uses the channel in Model B's phone stand recipe.

[VoiceOS installation and integration guide](https://docs.voiceos.com/integrations/build-with-code) · [Bun installation](https://bun.com/docs/installation)

## Rehearsal and verification

```sh
npm test
cd voiceos-stand
bun verify.ts
```

The verifier launches a disposable server on a free port. It uses the real stdio MCP handshake, validates tool discovery, exercises the four acting tools and status, checks the manufacturer attachment hash, and rejects a stale approval. By default it uses a reference mesh to report the browser side of a build.

For the actual CAD browser run, from the repository root:

```sh
npm ci --prefix studio
node studio/node_modules/playwright/cli.js install chromium
cd voiceos-stand
bun verify.ts --browser --record ../recordings
```

The browser run drives the same MCP tools through a real SolidCraft instance, downloads the approved bytes, compares their SHA-256, follows delivery through four milestones, and reloads the page. The optional recording shows browser activity. Native VoiceOS audio and confirmation cards require the Mac app. For a lightweight browser-only fixture, open `/rehearsal/index.html?renderer=reference` in a separate demo process.

## Integration

The root command API and the web rehearsal share one origin. The CAD adapter imports the actual sketch, extrusion, cut, measurement, cursor and STL code from Model B's `studio/lib`. Its badge demo remains available through the standalone Studio entry point. The root integration uses the phone stand parameters in the agreed contract.

The companion badge-to-stand demo uses its own Studio service on port 3100 and the `voiceos/` integration. Its setup and tool arguments are in the [badge Studio guide](studio/README.md) and [badge integration guide](voiceos/README.md).

[HTTP and event contract](contracts/README.md) · [Phone stand manifest](voiceos-stand/voiceos.integration.json) · [Hackathon plan](docs/FIK_IMPLEMENTATION_PLAN.md)
