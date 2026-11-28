# Fik demo interface

The browser and the VoiceOS bridge use one Next.js process: studio/ on port 3100. All lengths are millimeters. `design-params.json` specifies defaults and limits. `events.json` includes one sample of each event. Samples are independent payload examples.

| Endpoint | Contract |
| --- | --- |
| GET /api/session | Returns `{seq,stage,revision,parameters,brief,build,approvedRevision,artifact,order,rfq}`. Start here and refetch after reconnect. |
| GET /api/events?since=SEQ | Native EventSource, default `message` events with numeric SSE IDs. Parse `event.data` as JSON. Last-Event-ID takes precedence. A named `reset` event carries a full snapshot if the cursor is outside the event window. |
| POST /api/commands | JSON `{type,args}`, returning the session snapshot. `design_object` takes brief + optional parameters; `revise_design` takes changed parameters + optional current revision. Send `approve_design` with revision. Send `fabricate` with revision, route (3d_print or manufacture), material, quantity and ship_to. |
| POST /api/build-result | JSON `{revision,status:"step",caption}` for each visible action. On success send `{revision,status:"completed",stlBase64}`. Binary and ASCII STL are supported. When export is delayed send `{revision,status:"completed",boundsMm:[x,y,z],volumeMm3}` and follow with the STL. An error takes `{revision,status:"failed",caption}`. |
| GET /api/artifacts/:key | Approved STL bytes with attachment filename; use the artifact URL returned at approval. |

Hosted (`FIK_HOSTED=1`), GET /api/session sets an HttpOnly `fik_studio` cookie that gives the browser its own session and returns its 4-digit `pair_code`. VoiceOS calls to /api/commands then add `x-fik-pair: <code>`; the `pair` command checks a code and tells the page. Locally there is one session and no code. Browser writes use same-origin JSON fetch after GET /api/session sets a local session cookie. The MCP client supplies Authorization: Bearer FIK_DEV_TOKEN. The commands route returns immediately by default so the browser can run its build. Send `Prefer: wait=20` to wait for a build report for up to 20 seconds. An unfinished build returns 202. Stale callbacks and approvals return 409. Build only the current revision and cancel superseded animations. Open the page during a build or refresh it and resume from the current snapshot. The server keeps the session in memory until restart.

The artifact URL is local to the presenter's computer. Attach the downloaded STL to the RFQ when sending it to someone else. Avoid putting a localhost link in an external email.
