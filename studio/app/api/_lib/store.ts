// In-memory Fik sessions. They live on globalThis so every route bundle and hot reload sees the same ones.
// Local mode has one session. Hosted mode (FIK_HOSTED=1) gives each browser its own, and VoiceOS reaches
// one by its pairing code.
import { AsyncLocalStorage } from "node:async_hooks";
import { createHash, randomBytes, randomInt, randomUUID } from "node:crypto";
import {
  colorScheme, badgeDefaults, colorLabel, colorWords, decorOf, designTitle, ENGRAVE_MM, normalize, RAISE_MM, shapeKey, type Design,
} from "@/lib/recipes";

/** One line in the Vision to Reality chat. Cards carry the structured part of a reply. */
export type ChatCard =
  | { kind: "design"; revision: number; design: Design }
  | { kind: "checked"; revision: number; volume_mm3: number }
  | { kind: "stl"; revision: number; url: string; filename: string; bytes: number }
  | { kind: "order"; order: Order }
  | { kind: "rfq"; rfq: Rfq };
export type ChatEntry = { id: number; role: "user" | "fik"; text: string; via?: "voiceos" | "typed" | "button"; card?: ChatCard; at: string };

export type FikEvent =
  | { type: "chat"; entry: ChatEntry }
  | { type: "design.requested" | "design.revised"; revision: number; design: Design }
  | { type: "design.approved"; revision: number }
  | { type: "order.status"; status: string; order_id?: string }
  | { type: "paired" };

export type Build = {
  revision: number;
  design?: Design;
  volume_mm3?: number;
  expected_volume_mm3?: number;
  bbox?: { min: number[]; max: number[] };
  /** Raised lettering bodies (positive) or material an engraving removed (negative). */
  lettering_mm3?: number;
  error?: string;
};

export type Order = {
  id: string;
  route: "3d_print";
  material: string;
  /** Filament colour picked in the preview, if any. */
  color?: string;
  quantity: number;
  ship_to: string;
  price_usd: number;
  lead_time_days: number;
  simulated: true;
  status: string;
  history: { status: string; at: string }[];
};

export type Rfq = { to: string; subject: string; body: string; attachment: string; stl?: ArtifactRef };

/** An exported STL kept in memory so the VoiceOS bridge can attach it to the RFQ email. */
export type ArtifactRef = { url: string; filename: string; sha256: string; bytes: number; revision: number };
type Artifact = ArtifactRef & { key: string; data: Uint8Array };

type Session = {
  id: string;
  /** Four digits shown on the page in hosted mode; VoiceOS sends it as x-fik-pair. */
  pairCode: string;
  paired: boolean;
  /** Changes when the server restarts, so a reconnecting page knows to drop its old chat. */
  epoch: string;
  touched: number;
  revision: number;
  stage: "idle" | "designing" | "designed" | "approved" | "ordered" | "rfq_drafted";
  design: Design | null;
  brief: string;
  build: Build | null;
  approved: { revision: number; stl_file: string } | null;
  order: Order | null;
  rfq: Rfq | null;
  artifact: Artifact | null;
  chat: ChatEntry[];
  /** Chat ids and STL waiters live on the session: each route bundle loads its own copy of this module. */
  chatSeq: number;
  artifactWaiters: (() => void)[];
  subscribers: Set<(event: FikEvent) => void>;
  /** Last time a Studio page was connected, and the last design revision a page received. */
  lastSeen: number;
  deliveredRevision: number;
  waiters: Map<number, (build: Build) => void>;
  /** What the latest revision changed, so the chat can describe the finished build. */
  change?: "shape" | "text" | "color";
  timers: ReturnType<typeof setTimeout>[];
};

function newSession(id: string, pairCode: string): Session {
  return { id, pairCode, paired: false, epoch: randomBytes(4).toString("hex"), touched: Date.now(),
    revision: 0, stage: "idle", design: null, brief: "", build: null, approved: null, order: null, rfq: null, artifact: null,
    chat: [], chatSeq: 0, artifactWaiters: [], subscribers: new Set(), lastSeen: 0, deliveredRevision: 0, waiters: new Map(), timers: [] };
}

type Registry = { local: Session; byId: Map<string, Session>; byCode: Map<string, Session>; als: AsyncLocalStorage<Session> };
const g = globalThis as typeof globalThis & { __fikSessions?: Registry };
const registry: Registry = (g.__fikSessions ??= {
  local: newSession("local", ""), byId: new Map(), byCode: new Map(), als: new AsyncLocalStorage<Session>(),
});

/** The session of the request being handled (set by withBrowserSession or withPairedSession). */
export const currentSession = () => registry.als.getStore() ?? registry.local;

/** Everything below reads and writes `session`; it resolves to the current request's session. */
export const session = new Proxy({} as Session, {
  get: (_target, key) => Reflect.get(currentSession(), key),
  set: (_target, key, value) => Reflect.set(currentSession(), key, value),
});

export const hosted = process.env.FIK_HOSTED === "1";
const COOKIE = "fik_studio";
const IDLE_MS = 6 * 60 * 60 * 1000;
const MAX_SESSIONS = 300;

function drop(s: Session) {
  for (const t of s.timers) clearTimeout(t);
  registry.byId.delete(s.id);
  registry.byCode.delete(s.pairCode);
}

function makeRoom() {
  const now = Date.now();
  for (const s of registry.byId.values()) if (!s.subscribers.size && now - Math.max(s.touched, s.lastSeen) > IDLE_MS) drop(s);
  while (registry.byId.size >= MAX_SESSIONS) {
    let oldest: Session | null = null;
    for (const s of registry.byId.values()) if (!s.subscribers.size && (!oldest || s.touched < oldest.touched)) oldest = s;
    if (!oldest) throw new CommandError("Fik Studio is full right now. Try again in a few minutes.", 503);
    drop(oldest);
  }
}

function newPairCode() {
  for (;;) {
    const code = String(randomInt(1000, 10000));
    if (!registry.byCode.has(code)) return code;
  }
}

/** A browser's session from its cookie. A browser without one gets a new session and a Set-Cookie value. */
function browserSession(request: Request): { session: Session; cookie?: string } {
  if (!hosted) return { session: registry.local };
  const id = request.headers.get("cookie")?.match(/(?:^|;\s*)fik_studio=([a-f0-9]{32})(?:;|$)/)?.[1];
  const found = id ? registry.byId.get(id) : undefined;
  if (found) { found.touched = Date.now(); return { session: found }; }
  makeRoom();
  const created = newSession(randomBytes(16).toString("hex"), newPairCode());
  registry.byId.set(created.id, created);
  registry.byCode.set(created.pairCode, created);
  const https = (request.headers.get("x-forwarded-proto") ?? new URL(request.url).protocol).startsWith("https");
  return { session: created,
    cookie: `${COOKIE}=${created.id}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${IDLE_MS / 1000}${https ? "; Secure" : ""}` };
}

/** Runs a browser request inside that browser's session. */
export async function withBrowserSession(request: Request, handler: () => Response | Promise<Response>) {
  let resolved: ReturnType<typeof browserSession>;
  try { resolved = browserSession(request); } catch (error) {
    return Response.json({ error: (error as Error).message }, { status: error instanceof CommandError ? error.status : 500 });
  }
  const response = await registry.als.run(resolved.session, handler);
  if (resolved.cookie) response.headers.append("set-cookie", resolved.cookie);
  return response;
}

/** VoiceOS requests: hosted, the x-fik-pair header names the page to drive; local, there is only one. */
export function pairedSession(request: Request): Session {
  if (!hosted) return registry.local;
  const code = (request.headers.get("x-fik-pair") ?? "").replace(/\D/g, "");
  if (!code)
    throw new CommandError("This Fik Studio is hosted, so VoiceOS has to pair with the user's page first. Ask for the 4-digit code shown in Fik Studio, then call pair_studio with it.", 428);
  const found = registry.byCode.get(code);
  if (!found)
    throw new CommandError(`No open Fik Studio has pairing code ${code}. Ask the user to read the code shown at the top left of Fik Studio, then call pair_studio again.`, 404);
  found.touched = Date.now();
  return found;
}
export const inSession = <T>(s: Session, fn: () => T) => registry.als.run(s, fn);

export function say(entry: Omit<ChatEntry, "id" | "at">) {
  const full = { ...entry, id: ++session.chatSeq, at: new Date().toISOString() };
  session.chat = [...session.chat.slice(-79), full];
  emit({ type: "chat", entry: full });
  return full;
}

/** Order updates rewrite the order's card in place, so the chat keeps one live timeline per order. */
function updateOrderCard(order: Order) {
  const card: ChatCard = { kind: "order", order: { ...order, history: [...order.history] } };
  for (let i = session.chat.length - 1; i >= 0; i--) {
    const entry = session.chat[i];
    if (entry.card?.kind === "order" && entry.card.order.id === order.id) {
      const updated = { ...entry, card };
      session.chat = session.chat.map(e => (e.id === entry.id ? updated : e));
      emit({ type: "chat", entry: updated });
      if (/delivered/i.test(order.status)) say({ role: "fik", text: `Delivered to ${order.ship_to}.` });
      return;
    }
  }
  say({ role: "fik", text: `${order.status}.`, card });
}

export function emit(event: FikEvent) {
  for (const send of session.subscribers) send(event);
  if (session.subscribers.size) {
    session.lastSeen = Date.now();
    if (event.type === "design.requested" || event.type === "design.revised") session.deliveredRevision = event.revision;
  }
}

/** The page reconnects its event stream on every design change, so a brief gap still counts as open. */
export const studioOpen = () => session.subscribers.size > 0 || Date.now() - session.lastSeen < 10000;

const artifactRef = (a: Artifact | null): ArtifactRef | null =>
  a && { url: a.url, filename: a.filename, sha256: a.sha256, bytes: a.bytes, revision: a.revision };

export function snapshot() {
  const { revision, stage, design, brief, build, approved, order, rfq } = session;
  return { revision, stage, design, brief, build, approved, order, rfq, artifact: artifactRef(session.artifact ?? null),
    chat: session.chat, studio_connected: studioOpen(), hosted, pair_code: hosted ? session.pairCode : null,
    paired: session.paired, epoch: session.epoch };
}

/** The page uploads the STL it exported for the approved revision. */
export async function recordArtifact(revision: number, data: Uint8Array) {
  const { approved } = session;
  if (!approved || approved.revision !== revision || revision !== session.revision)
    throw new CommandError("This STL is not for the approved revision.", 409);
  if (data.byteLength < 84 || data.byteLength > 20_000_000) throw new CommandError("That is not a usable STL file.");
  const triangles = new DataView(data.buffer, data.byteOffset, data.byteLength).getUint32(80, true);
  if (data.byteLength !== 84 + triangles * 50) throw new CommandError("Only binary STL files are accepted.");
  const key = randomUUID();
  session.artifact = { key, data, url: `/api/artifacts/${key}`, filename: approved.stl_file, revision,
    sha256: createHash("sha256").update(data).digest("hex"), bytes: data.byteLength };
  for (const wait of session.artifactWaiters.splice(0)) wait();
  say({ role: "fik", text: "Here's your STL, checked and ready to print.",
    card: { kind: "stl", revision, url: session.artifact.url, filename: session.artifact.filename, bytes: session.artifact.bytes } });
  return artifactRef(session.artifact)!;
}
/** STL keys are random, so a download finds its file in whichever session made it. */
export function artifactBytes(key: string) {
  for (const s of [registry.local, ...registry.byId.values()]) if (s.artifact?.key === key) return s.artifact;
  return null;
}
function waitForArtifact(ms: number) {
  if (session.artifact?.revision === session.revision) return Promise.resolve();
  return new Promise<void>(resolve => { const t = setTimeout(resolve, ms); session.artifactWaiters.push(() => { clearTimeout(t); resolve(); }); });
}

export const stlName = (design: Design) =>
  `${design.recipe === "lanyard_badge" ? "X26-lanyard-badge" : design.recipe === "phone_stand" ? "X26-lanyard-stand"
    : designTitle(design).replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "") || "custom-part"}.stl`;

/** Waits for the open Studio page to report the build for this revision. */
function waitForBuild(revision: number, ms: number): Promise<Build | null> {
  return new Promise(resolve => {
    const timer = setTimeout(() => { session.waiters.delete(revision); resolve(null); }, ms);
    session.waiters.set(revision, build => { clearTimeout(timer); resolve(build); });
  });
}

export function recordBuild(build: Build) {
  if (build.revision === session.revision) {
    if (build.design && JSON.stringify(normalize(build.design)) !== JSON.stringify(session.design))
      throw new CommandError("This revision belongs to a different design.", 409);
    // Several open tabs can finish the same job. A late report must preserve approval and order state.
    if (session.build && !session.build.error) return;
  }
  if (build.revision > session.revision && build.design) {
    // A build started from the page's own buttons moves the session forward too.
    const design = normalize(build.design);
    session.revision = build.revision;
    session.design = design;
    session.brief = "";
    session.approved = null;
    session.order = null;
    session.rfq = null;
  }
  if (build.revision === session.revision) {
    session.build = build;
    session.stage = build.error ? "idle" : "designed";
    // Posted here, not in the command reply, so a design that waited for Studio still gets its card.
    if (!build.error && session.design)
      say({ role: "fik", text: builtText(session.design),
        card: { kind: "checked", revision: build.revision, volume_mm3: Math.round(build.volume_mm3 ?? 0) } });
  }
  session.waiters.get(build.revision)?.(build);
  session.waiters.delete(build.revision);
}

const BUILD_WAIT_MS = Number(process.env.FIK_BUILD_WAIT_MS ?? 22000);

export class CommandError extends Error {
  constructor(message: string, readonly status = 400) { super(message); }
}

type Args = Record<string, unknown>;
const RECIPE_PARAMS = {
  lanyard_badge: ["badge_width_mm", "badge_height_mm", "thickness_mm"],
  phone_stand: ["device_thickness_mm", "viewing_angle_deg", "stand_width_mm", "cable_channel"],
} as const;

const DECOR_KEYS = ["text", "text_height_mm", "text_style", "body_color", "text_color"] as const;

/** Text and colour from a command. `color` alone colours the whole design, lettering included. */
function pickDecor(args: Args) {
  const decor: Record<string, unknown> = {};
  const given = (v: unknown) => v !== undefined && v !== null && v !== "";
  if (given(args.color)) {
    const scheme = colorScheme(args.color);
    Object.assign(decor, scheme ?? { body_color: args.color, text_color: args.color });
  }
  for (const key of DECOR_KEYS) if (given(args[key])) decor[key] = args[key];
  return decor;
}

/** Engraved letters are cut into the body, so a lettering colour cannot apply to them. */
function engravedColor(design: Design, args: Args) {
  const given = args.text_color !== undefined && args.text_color !== null && args.text_color !== "";
  if (!given || decorOf(design).text_style !== "engraved") return null;
  return { ok: false as const, reason: "Engraved lettering is cut into the part, so it shows the body colour.",
    next: "Ask whether to raise the lettering instead (text_style raised) so it can have its own colour." };
}

/** Shape errors and decor errors are normal results the agent fixes and retries. */
function tryNormalize(design: { recipe: string; params: Record<string, unknown> }): Design | { ok: false; reason: string; next: string } {
  try {
    return normalize(design);
  } catch (error) {
    return { ok: false, reason: (error as Error).message,
      next: "Fix it as the reason says and call the tool again. Ask the user only if the fix changes what they asked for." };
  }
}

function pickParams(recipe: keyof typeof RECIPE_PARAMS, args: Args) {
  const params: Record<string, unknown> = { ...pickDecor(args) };
  for (const key of RECIPE_PARAMS[recipe]) {
    const value = args[key];
    if (value === undefined || value === null || value === "") continue;
    if (key === "cable_channel") params[key] = value === true || value === "true";
    else if (Number.isFinite(Number(value))) params[key] = Number(value);
  }
  return params;
}

const suggestion = (design: Design) => design.recipe === "custom_part"
  ? "Describe what was built in one sentence, then offer one A/B change (for example thicker or thinner, a bigger or smaller hole, rounder corners). When the user is happy, call approve_design."
  : design.recipe === "lanyard_badge"
  ? "Offer to turn this badge into a phone stand: angle the back, add a lip and slot for the phone, and run a charging-cable channel, keeping the lanyard channel. Ask for the phone's thickness in its case."
  : "Offer an A/B choice, for example a 60 or 70 degree viewing angle, or with or without the cable channel. When the user is happy, call approve_design.";

/** Lettering and colour, in words the agent can say back. */
function styleOf(design: Design) {
  const { text, text_style, body_color, text_color } = decorOf(design);
  if (!text && !body_color && !text_color) return undefined;
  return {
    ...(text ? { text, lettering: text_style === "engraved" ? `engraved ${ENGRAVE_MM} mm` : `raised ${RAISE_MM} mm` } : {}),
    ...(body_color ? { body_color: colorLabel(body_color) } : {}),
    ...(text_color && text && text_style !== "engraved" ? { text_color: colorLabel(text_color) } : {}),
    note: "Colour is for the preview and picks the filament colour; the STL has no colour.",
  };
}

function changeOf(previous: Design | null, design: Design): "shape" | "text" | "color" {
  if (!previous) return "shape";
  if (shapeKey(previous) === shapeKey(design)) return "color";
  const { text: a, text_height_mm: ah, text_style: as } = decorOf(previous), { text: b, text_height_mm: bh, text_style: bs } = decorOf(design);
  const bare = (d: Design) => shapeKey({ ...d, params: { ...d.params, text: undefined, text_height_mm: undefined, text_style: undefined } } as Design);
  return bare(previous) === bare(design) && (a !== b || ah !== bh || as !== bs) ? "text" : "shape";
}

async function startDesign(type: "design.requested" | "design.revised", design: Design) {
  const change = type === "design.revised" ? changeOf(session.design, design) : "shape";
  session.change = change;
  session.revision += 1;
  session.design = design;
  session.stage = "designing";
  session.build = null;
  session.approved = null;
  session.order = null;
  session.rfq = null;
  session.artifact = null;
  const revision = session.revision;
  const studio = studioOpen();
  say({ role: "fik", text: type === "design.requested" ? "Here's the spec and a mock design. Building it live now."
    : change === "color" ? "Recolouring the preview. The colour picks the filament; the STL itself has no colour."
    : change === "text" ? "Updated the lettering. Rebuilding it live."
    : "Updated the spec and the mock design. Rebuilding it live.", card: { kind: "design", revision, design } });
  emit({ type, revision, design });
  if (!studio)
    return { revision, design, status: "waiting_for_studio",
      message: "Fik Studio is not open. Ask the user to open it; it will build this design as soon as it connects." };
  const build = await waitForBuild(revision, BUILD_WAIT_MS);
  if (!build) return { revision, design, status: "still_building", message: "Still building. Tell the user to watch the screen." };
  if (build.error) throw new CommandError(`The CAD build failed: ${build.error}`, 422);
  const { text, text_style } = decorOf(design);
  const style = styleOf(design);
  return {
    revision, design, status: "built",
    volume_mm3: Math.round(build.volume_mm3 ?? 0),
    check: !text ? "One solid; measured volume matches the design."
      : text_style === "engraved" ? `One solid; the base matched the design's volume, then "${text}" was engraved ${ENGRAVE_MM} mm deep.`
      : `The base matched the design's volume; "${text}" is raised ${RAISE_MM} mm as separate lettering bodies, which the STL includes.`,
    ...(style ? { style } : {}),
    next: change === "color" || change === "text"
      ? "Say what changed in one sentence. Offer one A/B choice for the lettering or colours (for example red or white lettering). When the user is happy, call approve_design."
      : suggestion(design),
  };
}

/** Agent-supplied geometry: an invalid shape is a normal result the agent fixes and retries, not an error. */
function tryCustom(params: Record<string, unknown>): Design | { ok: false; reason: string; next: string } {
  try {
    return normalize({ recipe: "custom_part", params });
  } catch (error) {
    return { ok: false, reason: (error as Error).message,
      next: "Fix the shape as the reason says and call the tool again. Do not ask the user unless the fix changes what they asked for." };
  }
}

const MATERIALS: Record<string, number> = { pla: 0.12, petg: 0.15, resin: 0.3 }; // USD per cm³

export async function runCommand(type: string, args: Args) {
  switch (type) {
    case "design_custom_part": {
      const design = tryCustom({ title: args.title, outline_mm: args.outline_mm, holes: args.holes, thickness_mm: args.thickness_mm, ...pickDecor(args) });
      if ("ok" in design) return design;
      session.brief = typeof args.brief === "string" ? args.brief : "";
      return { ok: true, ...(await startDesign("design.requested", design)) };
    }
    case "design_object": {
      const recipe = (args.recipe as string) || "lanyard_badge";
      if (recipe !== "lanyard_badge" && recipe !== "phone_stand")
        throw new CommandError(`Fik can make a lanyard_badge or a phone_stand, not "${recipe}".`);
      session.brief = typeof args.brief === "string" ? args.brief : "";
      const design = tryNormalize({ recipe, params: pickParams(recipe, args) });
      if ("ok" in design) return design;
      return { ok: true, ...(await startDesign("design.requested", design)) };
    }
    case "revise_design": {
      const current = session.design;
      if ((args.recipe === "custom_part" || (!args.recipe && current?.recipe === "custom_part"))) {
        const base = current?.recipe === "custom_part" ? current.params : undefined;
        const pick = (key: string, fallback: unknown) => (args[key] === undefined || args[key] === null || args[key] === "" ? fallback : args[key]);
        const design = tryCustom({
          ...(current ? decorOf(current) : {}), ...pickDecor(args),
          title: pick("title", base?.title), outline_mm: pick("outline_mm", base?.outline_mm),
          holes: pick("holes", base?.holes ?? []), thickness_mm: pick("thickness_mm", base?.thickness_mm),
        });
        if ("ok" in design) return design;
        const refused = engravedColor(design, args);
        if (refused) return refused;
        return { ok: true, ...(await startDesign("design.revised", design)) };
      }
      const recipe = (args.recipe as string) || current?.recipe || "lanyard_badge";
      if (recipe !== "lanyard_badge" && recipe !== "phone_stand")
        throw new CommandError(`Fik can make a lanyard_badge or a phone_stand, not "${recipe}".`);
      const base: Record<string, unknown> = current?.recipe === recipe ? { ...current.params } : current ? decorOf(current) : {};
      if (recipe === "phone_stand" && current?.recipe === "lanyard_badge")
        base.stand_width_mm = current.params.badge_width_mm ?? badgeDefaults.badge_width_mm;
      const design = tryNormalize({ recipe, params: { ...base, ...pickParams(recipe, args) } });
      if ("ok" in design) return design;
      const refused = engravedColor(design, args);
      if (refused) return refused;
      return { ok: true, ...(await startDesign("design.revised", design)) };
    }
    case "approve_design": {
      const { design, build } = session;
      if (!design || !build || build.error || build.revision !== session.revision)
        throw new CommandError("There is no finished design to approve yet. Design something first.", 409);
      session.approved = { revision: session.revision, stl_file: stlName(design) };
      session.stage = "approved";
      emit({ type: "design.approved", revision: session.revision });
      return { revision: session.revision, stl_file: session.approved.stl_file, volume_mm3: Math.round(build.volume_mm3 ?? 0),
        next: "Ask whether to 3D print it or have it fully manufactured, then call fabricate." };
    }
    case "fabricate": {
      const { approved, build, design } = session;
      if (!approved || approved.revision !== session.revision || !build || build.error || !design)
        throw new CommandError("Approve the design before sending it to be made.", 409);
      const quantity = Math.max(1, Math.min(500, Math.round(Number(args.quantity) || 1)));
      const material = String(args.material || "PLA");
      if (args.route === "manufacture") {
        await waitForArtifact(10_000);
        const stl = session.artifact?.revision === approved.revision ? artifactRef(session.artifact) ?? undefined : undefined;
        const to = String(args.to || process.env.FIK_MANUFACTURER_EMAIL || "");
        const name = designTitle(design);
        session.rfq = {
          to,
          subject: `Request for quote: ${name}, quantity ${quantity}`,
          body: [
            "Hello,",
            "",
            `We would like a quote to manufacture ${quantity} × ${name} in ${material}.`,
            ...(colorWords(design) ? [`Colour: ${colorWords(design)}. The STL has no colour, so please match the filament to this.`] : []),
            ...(decorOf(design).text ? [`Lettering: "${decorOf(design).text}", ${decorOf(design).text_style === "engraved"
              ? `engraved ${ENGRAVE_MM} mm` : `raised ${RAISE_MM} mm`} on the top face.`] : []),
            `Revision ${approved.revision}; part volume ${(Math.round(build.volume_mm3 ?? 0) / 1000).toFixed(1)} cm³.`,
            design.recipe === "custom_part"
              ? `Flat part, ${design.params.thickness_mm} mm thick, ${design.params.outline_mm.length}-point outline, ${design.params.holes.length} through holes.`
              : `Parameters: ${Object.entries(design.params).filter(([k]) => !["text", "text_height_mm", "text_style", "body_color", "text_color"].includes(k)).map(([k, v]) => `${k} ${v}`).join(", ")}.`,
            `The STL is attached (${approved.stl_file}).`,
            args.ship_to ? `Ship to: ${args.ship_to}.` : "",
            "",
            "Please include unit price, tooling cost, lead time and shipping.",
            "",
            "Thanks,",
            "The Fik team (X26 hackathon)",
          ].filter((line, i, all) => line !== "" || all[i - 1] !== "").join("\n"),
          attachment: approved.stl_file,
          stl,
        };
        session.stage = "rfq_drafted";
        emit({ type: "order.status", status: "Request for quote drafted for the manufacturer" });
        return { route: "manufacture", rfq: session.rfq,
          next: "Send this email with your email integration and attach the STL file at attachment_path." };
      }
      const rate = MATERIALS[material.toLowerCase()] ?? MATERIALS.pla;
      const cm3 = ((build.volume_mm3 ?? 0) + Math.max(0, build.lettering_mm3 ?? 0)) / 1000;
      const price = Math.round((6 + cm3 * rate * quantity + 7.5) * 100) / 100;
      const id = `FIK-${String(Date.now()).slice(-5)}`;
      const ship_to = String(args.ship_to || "the address on file");
      const color = colorWords(design);
      session.order = { id, route: "3d_print", material, ...(color ? { color } : {}), quantity, ship_to, price_usd: price, lead_time_days: 3,
        simulated: true, status: "Accepted", history: [] };
      session.stage = "ordered";
      for (const t of session.timers) clearTimeout(t);
      const step = Number(process.env.FIK_ORDER_STEP_MS ?? 8000);
      const timeline = ["Accepted by the print service", "Printing", "Shipped", "Delivered"];
      session.timers = timeline.map((status, i) => setTimeout(() => {
        if (session.order?.id !== id) return;
        session.order.status = status;
        session.order.history.push({ status, at: new Date().toISOString() });
        emit({ type: "order.status", status: `${status} · order ${id}`, order_id: id });
        updateOrderCard(session.order);
      }, i * step));
      return { route: "3d_print", order: { id, material, quantity, ship_to, price_usd: price, lead_time_days: 3 },
        simulated: true, note: "Simulated print service for the demo; no money is charged." };
    }
    case "pair": {
      if (!session.paired) say({ role: "fik", text: "VoiceOS is paired with this Studio. Tell it what you want to make." });
      session.paired = true;
      emit({ type: "paired" });
      return { paired: true, hosted, pair_code: hosted ? session.pairCode : null, studio_connected: studioOpen(),
        next: "Tell the user VoiceOS is connected to their Fik Studio page, then ask what they want to make." };
    }
    case "get_status":
      return snapshot();
    default:
      throw new CommandError(`Unknown command "${type}".`);
  }
}

const describeArgs = (args: Args) => Object.entries(args)
  .filter(([k, v]) => !["brief", "recipe", "outline_mm", "holes", "title", "change_summary"].includes(k) && v !== undefined && v !== null && v !== "")
  .map(([k, v]) => `${k.replace(/_(mm|deg)$/, "").replaceAll("_", " ")} ${v}${k.endsWith("_mm") ? " mm" : k.endsWith("_deg") ? "°" : ""}`)
  .join(", ");

/** What the user asked for, in words, for the chat. VoiceOS passes the brief it heard. */
function userLine(type: string, args: Args): string | null {
  const brief = typeof args.brief === "string" && args.brief.trim() ? args.brief.trim() : "";
  switch (type) {
    case "design_object": return brief || (args.recipe === "phone_stand" ? "Make a phone stand." : "Make an X26 lanyard badge.");
    case "design_custom_part": return brief || `Design a ${String(args.title ?? "flat part").toLowerCase()}.`;
    case "revise_design": {
      if (brief) return brief;
      if (args.recipe === "phone_stand" && session.design?.recipe === "lanyard_badge") return "Turn it into a phone stand.";
      if (typeof args.change_summary === "string" && args.change_summary.trim()) return args.change_summary.trim();
      if (typeof args.text === "string" && args.text.trim()) return `Put ${args.text.trim()} on it.`;
      const changes = describeArgs(args);
      return changes ? `Change it: ${changes}.` : "Change the design.";
    }
    case "approve_design": return "Looks good, approve it.";
    case "fabricate": return args.route === "manufacture" ? "Get a quote to have it manufactured."
      : `3D print ${Number(args.quantity) || 1}${args.material ? ` in ${args.material}` : ""}.`;
    default: return null;
  }
}

function fikLine(type: string, result: Record<string, unknown>): { text: string; card?: ChatCard } | null {
  if (result.ok === false) return { text: `That shape can't be built yet: ${result.reason}` };
  if (type === "approve_design")
    return { text: `Approved revision ${result.revision}. Exporting the STL. Should we 3D print it or get a manufacturing quote?` };
  if (type === "fabricate") {
    if (result.route === "manufacture") return { text: "I drafted a request for quote with the STL.", card: { kind: "rfq", rfq: session.rfq! } };
    const o = session.order!;
    return { text: `Order ${o.id} placed with the simulated print service: $${o.price_usd.toFixed(2)}, about ${o.lead_time_days} business days. No money changes hands.`,
      card: { kind: "order", order: { ...o, history: [...o.history] } } };
  }
  if (result.status === "built") return null;
  if (result.status === "still_building") return { text: "Still building. Watch the live build." };
  if (result.status === "waiting_for_studio") return { text: String(result.message) };
  return null;
}

/** Runs a command and records both sides of it in the chat. */
export async function handle(type: string, args: Args, via: "voiceos" | "typed" | "button") {
  const line = userLine(type, args);
  if (line) say({ role: "user", text: line, via });
  try {
    const result = (await runCommand(type, args)) as Record<string, unknown>;
    const reply = line ? fikLine(type, result) : null;
    if (reply) say({ role: "fik", ...reply });
    return result;
  } catch (error) {
    if (line) say({ role: "fik", text: (error as Error).message });
    throw error;
  }
}

function builtText(d: Design) {
  const { text, text_style } = decorOf(d), colours = colorWords(d);
  if (session.change === "color")
    return `Recoloured${colours ? `: ${colours}` : ""}. Colour is for the preview and picks the filament. Another colour, or approve it?`;
  if (session.change === "text")
    return text ? `"${text}" is ${text_style === "engraved" ? "engraved into" : "raised on"} the top face${colours ? `, ${colours}` : ""}. Want different colours?`
      : "Removed the lettering. Anything else to change?";
  return d.recipe === "lanyard_badge" ? "Your X26 lanyard badge is built and checked. Want me to turn it into a phone stand with a charging-cable channel?"
    : d.recipe === "phone_stand" ? "Your badge is now a phone stand. 60° or 70° viewing angle?"
    : "Built and checked. Thicker or thinner, or a different hole size?";
}
