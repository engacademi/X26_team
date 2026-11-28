# Fik for VoiceOS

A VoiceOS Agent Mode integration (`local-mcp`, run with Bun). Each tool forwards to Fik Studio's API, so Fik Studio must be running.

| Tool | Card before it runs | What it does |
| --- | --- | --- |
| `design_object` | Yes | Starts a lanyard badge or phone stand and waits up to 22 s for Studio to build and check it |
| `revise_design` | Yes, with the angle as an A/B select and a cable-channel toggle | Changes the design and rebuilds it. For a custom part it takes a new thickness, name, or a full replacement outline and holes. |
| `design_custom_part` | Yes, with the name and thickness editable | Designs any other flat part from the description (outline and round holes), shows a 2D mock design, then builds and checks it. A shape that can't be built comes back as `ok: false` with a reason, and the agent fixes it and retries. |
| `approve_design` | Yes | Freezes the revision; the page exports the STL |
| `fabricate` | Yes, with editable route, quantity, material and address | `3d_print`: simulated quote and order with a shipping timeline. `manufacture`: a request-for-quote email for VoiceOS to send |
| `get_status` | No | Current stage, revision and order |
| `pair_studio` | No | Pairs with a hosted Studio page by the 4-digit code it shows. Not needed for a local Studio. |

## Set up

1. Start Fik Studio with a dev token:

   ```sh
   cd studio
   cp .env.example .env.local   # set FIK_DEV_TOKEN to any secret
   npm run setup:solidcraft
   npm run dev -- -p 3100
   ```

   Open http://localhost:3100 and keep it on screen. Tools wait for this page to build each design.

2. Install the integration's dependencies and check it:

   ```sh
   cd voiceos
   bun install
   FIK_DEV_TOKEN=<your token> bun verify.ts
   ```

3. From the repository root, run `node -p "'node --experimental-strip-types ' + JSON.stringify(require('node:path').resolve('voiceos/server.ts'))"` with Node.js 22.12 or later. Paste the printed command into **Create** in VoiceOS Integrations. The bridge reads the token from `studio/.env.local` and connects to port 3100. On versions with **Install from folder**, choose `voiceos/` and enter the same token in **Fik dev token**.

4. After editing `server.ts` or the manifest, press **Reload** on the integration.

## Hosted Studio

The bridge takes its settings from arguments as well as the environment: `--api=` (or `FIK_API_URL`), `--token=` (or `FIK_DEV_TOKEN`) and `--pair=` (or `FIK_PAIR_CODE`). For the hosted Studio, the command VoiceOS runs is:

```sh
/opt/homebrew/bin/node /full/path/to/voiceos/server.ts --api=https://x26team.vercel.app --token=<FIK_DEV_TOKEN from Railway>
```

Open https://x26team.vercel.app, read the pairing code at the top left and say "Pair Fik with code 4821". The bridge sends the code with every call and saves it in `voiceos/.fik-pair.json`, so it survives a restart until you pair again. A call without a code, or with a code no open page has, returns an error asking the user for the code.

## Things to say

- "We're hosting the X26 hackathon. Make us a lanyard badge."
- "Yeah, turn it into a phone stand. My phone is 9 millimeters thick in its case."
- "Make it 70 degrees."
- "Looks good, approve it."
- "3D print two in PETG and ship them to the venue." or "Get a quote to manufacture 500 and email it to the manufacturer."
- Anything else flat: "Design me a keychain tag for X26 with a hole for the ring." or "I need an L bracket with two screw holes to hold up a small shelf."

The 3D print service is simulated and charges nothing; the tool result and card say so. For the manufacture route, Fik drafts the email and VoiceOS sends it with your own email integration; attach the STL from the Download link in Studio.

The VoiceOS integration SDK is not published to npm during the developer preview, so `verify.ts` here is a local equivalent of the SDK's smoke test: manifest checks, the MCP handshake, tool and argument parity with the manifest, and a `get_status` preview call.
