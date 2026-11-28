# Print-quote APIs and VoiceOS email

Checked on 28 November 2026 between 12:30 and 1:15 PM Toronto time. Every claim links to the page it came from. Where a page blocked automated fetching or said nothing, the entry says so.

## Short answer

Shapeways is the only service on the list with a self-serve API key and a working upload-to-price call that we could confirm today. Every other service either has no public API we could find or requires an application, an approval email or a partner agreement. For the 4:00 PM video, keep the simulated print provider and keep the "simulated" label on screen. If a teammate already has a verified Shapeways account, a quote-only Shapeways call can be added in about 45 minutes (calls below), but it should not block the recording.

VoiceOS can send email by itself through its first-party Gmail, Outlook and Apple Mail integrations. Each needs a one-time connection in the VoiceOS dashboard, and each asks the user to confirm before sending. None of the integration pages mentions attachments, so the RFQ email should carry the STL as a link. The VoiceOS developer docs do not describe how a result from our tool hands off to the Gmail integration, so the handoff has to be tested on the demo Mac.

## 1a. Print services with a quote API

| Service | Public API | Key | Sandbox | Quote call | Order call | Usable today |
| --- | --- | --- | --- | --- | --- | --- |
| Shapeways | Yes | Self-serve app | Not documented | Upload model, read per-material price | Yes, card on file | Yes, quote only |
| Craftcloud (All3DP) | No official docs found | Unknown | Unknown | Third-party description only | Third-party description only | No |
| Xometry | None found | n/a | n/a | n/a | n/a | No |
| Sculpteo | Partner API | Contact sales | Not stated | Instant quote (partners) | Not confirmed | No |
| Treatstock | None found | n/a | n/a | n/a | n/a | No |
| JLC3DP / JLCPCB | Yes | Application, reviewed | Not stated | Pricing tier | Ordering tier | No |
| PCBWay | PCB and assembly only | Approval by email | Not stated | PCB only | PCB only | No |
| Protolabs | None found | n/a | n/a | n/a | n/a | No |
| i.materialise | Old docs gone | n/a | n/a | n/a | n/a | No |
| Hubs / Protolabs Network | None found | n/a | n/a | n/a | n/a | No |

### Shapeways

The developer portal lists live endpoints for materials, models, orders and shipping options, and says API access is free, with volume discounts handled by sales ([developers.shapeways.com](https://developers.shapeways.com/)).

Keys are self-serve. After you register and verify a Shapeways account, "Create a new app" on the Manage apps page issues a Client ID and Client Secret. The portal does not say whether apps need approval. OAuth2 supports `client_credentials` (only the app owner's account), `authorization_code` and `refresh_token`. The token URL is `https://api.shapeways.com/oauth2/token`, and the example token expires in 3600 seconds ([getting started](https://developers.shapeways.com/getting-started)).

There is no separate quote endpoint. `POST /models/v1` takes `file`, `fileName`, `uploadScale` (required for STL; `0.001` means millimeters), `hasRightsToModel` and `acceptTermsAndConditions`. The response has a `materials` object with a `price`, `markup` and `isActive` flag per material, and `GET /models/{modelId}/v1` adds `printable` and `restrictions` ([API reference](https://developers.shapeways.com/docs)). `GET /cart/shipping-options/v1` returns shipping prices in USD without tax ([API reference](https://developers.shapeways.com/docs)). The reference does not state the currency of material prices or the encoding of `file`.

`POST /orders/v1` needs `paymentMethod`, whose only documented value is `credit_card` (the card on file), and `shippingOption` (`Cheapest` or `Fastest`) ([API reference](https://developers.shapeways.com/docs)). Placing an order would charge a real card, so we should not call it in the demo.

The docs do not mention a sandbox or rate limits.

We tested the API itself today. `POST https://api.shapeways.com/oauth2/token` with no credentials answered `invalid_client`, and an unauthenticated `GET https://api.shapeways.com/materials/v1` returned the endpoint's discovery document with HTTP 200. Both mean the API is up. We did not create an account or an app, so we have not seen a real price come back.

### Craftcloud (All3DP)

We found no official Craftcloud API documentation. `https://api.craftcloud3d.com/` returns a Cloudflare block page or 403 to automated requests, and `POST https://api.craftcloud3d.com/v5/model` returned 404 in our test, so we could not confirm the base URL or any endpoint.

The only endpoint details come from a third party. Kiln's integration post describes `POST /v5/model` for upload with async parsing, price polling at `GET /v5/price/{id}` or over `wss://`, then cart, order, status and cancellation, and says Craftcloud recommended WebSocket connections with msgpack payloads over REST polling ([Kiln blog](https://www.kiln3d.com/blog/craftcloud-live)). The post does not give a base URL, says nothing about whether an API key is required, and says the author got the details by emailing the Craftcloud team. The `cults/all3dp` Ruby gem sends a file to Craftcloud and gets back a configuration URL on `app.craftcloud3d.com` for the user to finish in a browser, with no auth shown ([cults/all3dp](https://github.com/cults/all3dp)). That flow could give a real Craftcloud price page in a browser tab, but we could not confirm the endpoint it calls.

Craftcloud's terms set a handling fee of up to 7% of order value when the chosen partner cannot print a model ([terms](https://craftcloud3d.com/en/p/terms-and-conditions)). We did not read the rest of the terms for API use.

### Xometry

No public developer API or API docs turned up on xometry.com. `https://www.xometry.com/api/` returns 404. Xometry's instant quoting is a web product where you upload CAD files for pricing ([xometry.com](https://www.xometry.com/)), and its partner program is for manufacturers taking jobs, not for developers ([partner network](https://www.xometry.com/manufacturing-partner-network-overview)). Not confirmed either way: whether Xometry offers an API to enterprise customers.

### Sculpteo

Sculpteo's API page blocks automated fetching (HTTP 403), so we read it through the search index only. The indexed text says the API lets partners upload files and get instant quotes, is "free for our partners", authenticates with API keys, and asks you to "Contact us to get access and documentation" ([Sculpteo API services](https://pro.sculpteo.com/en/services/api-services/)). The developer reference at [sculpteo.com/developer/webapi](https://www.sculpteo.com/developer/webapi/) also returned 403. We could not confirm the endpoints, a sandbox or rate limits.

### Treatstock

We found no Treatstock developer API or API documentation. Treatstock's public pages are shop listings with an "upload a CAD model to get an online quote" form ([example](https://www.treatstock.com/c/apex-3d-labs)), and `https://www.treatstock.com/api` returns 404.

### JLC3DP / JLCPCB

JLC3DP has two API tiers. The Pricing API is for quoting and price comparison. The Ordering API adds upload (STL, STP, STEP, OBJ, 3MF), automatic pricing, ordering and status tracking, and is aimed at partners with experience importing 3D-printed parts from China who can reach a set monthly order volume. You apply by emailing support@jlcpcb.com, JLC3DP reviews every application, and approval depends on your company and business situation ([JLC3DP API](https://jlc3dp.com/help/article/jlc3dp-api)). JLCPCB's portal at [api.jlcpcb.com](https://api.jlcpcb.com/) also requires a JLCPCB account. Neither page mentions a sandbox. Not usable today.

### PCBWay

PCBWay's API covers PCB quotation, status, ordering and tracking, with assembly "still under construction". It does not cover 3D printing. Every partner must email anson@pcbway.com for approval, and the API is for partners who can build their own websites ([PCBWay API cooperation](https://www.pcbway.com/api_cooperation.html)). The partner reference only shows PCB endpoints such as `POST api/Pcb/PcbQuotation` ([partner API](https://api-partner.pcbway.com/Help/Api/POST-api-Pcb-PcbQuotation)).

### Protolabs

We found no public Protolabs API. Its help center describes the quoting platform as a web tool ([Protolabs quoting platform](https://www.protolabs.com/en-gb/help-centre/quoting-platform/)).

### i.materialise

`https://i.materialise.com/en/api` now redirects to Materialise's industrial online 3D printing page, which describes a web upload flow and mentions no API ([Materialise online 3D printing](https://www.materialise.com/en/industrial/3d-printing-services/online-3d-printing?origin=imaterialise)). The old Upload Model API page at `i.materialise.com/api/docs/upload-model-api` returns 404, although search engines still list it. We could not confirm whether the i.materialise API still exists in any form.

### Hubs / Protolabs Network

Hubs offers instant quotes in its web quote builder and falls back to manual review for complex orders ([Hubs: how to get a quote](https://www.hubs.com/help-center/how-to-get-a-quote/)). We found no official API documentation. A third-party API directory lists Hubs with an unknown, non-public access model and low confidence ([apis.io](https://apis.io/providers/hubs/)), which we do not count as confirmation.

### Recommendation for today

Keep the simulated provider for the video and label it "Simulated print service" on screen and in the VoiceOS card. No service gives us a quote and an order without an account approval, a sales contact or a real card charge.

Shapeways is the one real option for a quote, and only if someone already has a verified account. Budget 45 minutes and stop at 1:45 PM if it is not returning prices. Show the real Shapeways material price next to the simulated timeline, and never call `POST /orders/v1`. The first calls:

```sh
# 1. Token (client_credentials, owner account only)
curl -s -X POST https://api.shapeways.com/oauth2/token \
  -d grant_type=client_credentials \
  -d client_id="$SHAPEWAYS_CLIENT_ID" \
  -d client_secret="$SHAPEWAYS_CLIENT_SECRET"
# -> { "access_token": "...", "expires_in": 3600, ... }

# 2. Upload the approved STL; millimeters = uploadScale 0.001
#    File encoding is not stated in the reference; try base64 first.
python3 -c 'import base64,json,sys; print(json.dumps({"file": base64.b64encode(open(sys.argv[1],"rb").read()).decode(), "fileName": "fik-stand.stl", "uploadScale": 0.001, "hasRightsToModel": 1, "acceptTermsAndConditions": 1}))' stand.stl > upload.json
curl -s -X POST https://api.shapeways.com/models/v1 \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  --data @upload.json
# -> modelId, materials: { "<materialId>": { "price": ..., "isActive": ... } }

# 3. Poll until printable and priced, then name the material
curl -s https://api.shapeways.com/models/$MODEL_ID/v1 -H "Authorization: Bearer $TOKEN"
curl -s https://api.shapeways.com/materials/v1 -H "Authorization: Bearer $TOKEN"
```

## 1b. Can VoiceOS send email by itself?

Yes. VoiceOS has three first-party mail integrations that work in Agent Mode.

Gmail (Mac and Windows) can send an email, reply to a thread, read and search mail, label, trash, delete, and look up contacts. Send and reply are marked "Asks first", and the page says "VoiceOS asks you to confirm before it sends, changes, or deletes anything." Setup is one click in the dashboard's Integrations tab, with Google sign-in in the browser ([VoiceOS Gmail](https://www.voiceos.com/app-store/gmail)). The changelog adds that you can open Gmail to review a draft before accepting it (0.0.70, 3 May 2026) and that Gmail actions got "a more reliable direct-send path with model failover" (0.1.23, 13 Aug 2026) ([changelog](https://www.voiceos.com/changelog)).

Outlook (Microsoft 365, Mac and Windows) can send, reply, and also "write a new draft or draft reply for review", which is the only integration with an explicit draft action. Setup is the same one-click connection with browser sign-in ([VoiceOS Outlook](https://www.voiceos.com/app-store/outlook)). Outlook arrived in 0.1.18 on 30 July 2026 ([changelog](https://www.voiceos.com/changelog)).

Apple Mail is macOS only. It runs locally and needs Full Disk Access, which macOS asks for when you connect it. It can send, reply, search and move messages ([VoiceOS Apple Mail](https://www.voiceos.com/app-store/apple-mail)).

None of the three pages mentions attachments. Plan for the STL to travel as a link in the email body. The link has to be one the recipient can open: a `http://localhost` link from the demo Mac will not work for anyone else.

### Handing a draft from our tool to the mail integration

The developer docs say the agent reads each tool's `description` to decide what to call, and that a tool returns JSON which "the model reads ... and narrates" ([how it works](https://docs.voiceos.com/integrations/how-it-works.md)). VoiceOS strips the card blocks before the model sees the result, so any field the agent needs must be in the JSON data, not only in the card ([result cards](https://docs.voiceos.com/integrations/result-cards.md)). Neither page, nor any other page in the docs index ([docs.voiceos.com](https://docs.voiceos.com/)), describes one integration's result triggering another integration, so we could not confirm that the agent will chain our `fabricate` result into a Gmail send.

What to do on the demo Mac: connect Gmail in the dashboard, have `fabricate` return plain JSON fields `to`, `subject`, `body` and `stl_url` plus a short instruction such as "Send this request for quote with the user's email integration", then say "send it" and check that the Gmail confirmation appears with those fields filled in. If the agent does not chain, the presenter can say "Email that to <address> with subject ... " as a second request, reading the address and subject from the card. Agent Mode now remembers people and projects you mention, and that memory carries over between conversations (0.1.41, 11 Nov 2026, [changelog](https://www.voiceos.com/changelog)), but we have not tested whether it keeps the RFQ body.
