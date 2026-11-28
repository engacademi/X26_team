# Fik demo video script

Target length is 3:00. The presenter talks to the camera for the opener, then to VoiceOS for the rest. Lines in quotes are spoken exactly. The CAD canvas stays the largest thing on screen from 0:30 onward.

Before recording, measure the presenter's phone in its case (thickness, width and height) and put the real thickness into the 0:50 line. The line below uses 9 mm, the recipe default, as a placeholder.

## 30-second opener

Spoken by the presenter to camera, about 75 words.

| Rubric (points) | Line |
| --- | --- |
| Impact and usefulness (25) | "Most people who need a small custom part, a stand that fits their phone or a bracket for their desk, can't use CAD software. So they buy something generic that almost fits." |
| Innovation (20) | "Fik lets you just say what you need. VoiceOS talks to a real parametric CAD engine, and you watch it build the part step by step." |
| Technical execution (30) | "It's editable geometry, not a mesh blob. Change one number and it rebuilds, checks the model, and exports a real STL." |
| Design and UX (15), pitch (10) | "Then it gets the part made. Here's the whole thing, start to finish, by voice." |

On screen during the opener: the Fik page full screen with the empty SolidCraft canvas, the VoiceOS notch visible at the top, and the "built on open-source SolidCraft" credit.

## Shot list

| Time | Presenter says to VoiceOS | On screen |
| --- | --- | --- |
| 0:00 to 0:30 | Opener (above) | Empty Fik page, VoiceOS ready |
| 0:30 to 0:50 | "We're hosting the X26 hackathon. Make us a lanyard badge." | VoiceOS confirmation card for `design_object`. Presenter confirms. The badge sketch appears with a caption for each step, the Agent pointer moves across the canvas, then the extrude. VoiceOS says the badge is ready and offers to turn it into a phone stand. |
| 0:50 to 1:15 | "Yes, turn it into a phone stand. My phone is 9 millimeters thick in its case." | The stand rebuilds from an empty document: side profile with the angled back, the phone slot sized to the phone, the lanyard channel, the charging-cable channel. Captions name each step. |
| 1:15 to 1:35 | VoiceOS asks "60° or 70°?" Presenter: "Seventy." | A/B card in VoiceOS. The back support rebuilds at 70 degrees. Hold on the canvas for two seconds so viewers see the change. |
| 1:35 to 1:50 | "Looks good. Approve it." | The stage rail moves to Approved. The card shows the filename and measured volume. Download the exported STL from Studio for the manufacturer handoff. |
| 1:50 to 2:15 | VoiceOS asks "3D print it or manufacture it?" Presenter: "3D print it." | Quote card with price and order ID, labelled "Simulated print service". The timeline on the page moves Accepted, Printing, Shipped, Delivered (sped up for the video). |
| 2:15 to 2:35 | "Actually, get a quote from a manufacturer too." | `fabricate` with route `manufacture` prepares the recipient, subject, body and STL filename. If the Mac email rehearsal succeeds, attach the downloaded file, review the Gmail confirmation and show delivery to the teammate. |
| 2:35 to 2:50 | Custom flat part, only if the path works in rehearsal: "Now make me a keychain with the X26 logo, 50 millimeters wide." | 2D mock design first, then the CAD build of the flat part. If it is not ready, skip this beat and hold longer on the order timeline. |
| 2:50 to 3:00 | Presenter to camera: "One conversation, from an idea to a real part that fits. That's Fik." | Final stand on the canvas next to the delivered timeline. |

## Honesty rules for the video

The print service is simulated. Keep the "Simulated print service" label visible whenever the quote or timeline is on screen, and don't say "ordered" or "shipped" as if a real order exists. If Shapeways quote-only gets wired in before recording, say "real Shapeways price, simulated order".

Fik designs flat parts and the two templates, the lanyard badge and the phone stand. Don't say it can design any 3D object.

Verify that the downloaded STL is attached before sending the RFQ. If the email integration cannot attach it, show the draft and finish this beat in Studio.

## If something fails on camera

The badge Studio's "Controls without voice" panel covers the CAD builds, angle changes and STL export. Use the matching button for a missed CAD command. Use VoiceOS for the quote and tracking beats. If a tool reports that CAD is still building, let the current revision finish before continuing.

If the Gmail handoff does not appear after "Send it", say "Email that to [teammate's address]" as a separate request. If that also fails, show the drafted RFQ on screen and cut the send.

If a take has more than one fallback click, do a full retake. Record by 3:40 at the latest so there is time to trim and submit.
