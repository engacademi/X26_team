"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  colorLabel, decorOf, designTitle, ENGRAVE_MM, normalize, placeText, profileFor, RAISE_MM, shapeKey, type Design,
} from "@/lib/recipes";
import MockDesign from "./MockDesign";
import { applyColors, exportStl, playProfile, showAgentCursor, waitForSolid, type BuildResult, type SolidApi } from "@/lib/playback";
import type { ChatCard, ChatEntry } from "./api/_lib/store";
import styles from "./studio.module.css";
import VisionLogo from "./VisionLogo";
import DemoVideo from "./DemoVideo";

type FikEvent =
  | { type: "chat"; entry: ChatEntry }
  | { type: "design.requested" | "design.revised"; revision: number; design: { recipe: string; params?: Record<string, unknown> } }
  | { type: "design.approved"; revision: number }
  | { type: "order.status"; status: string; order_id?: string }
  | { type: "paired" };

const stages = ["Vision", "Specs", "Mockups", "Live build", "Production", "Shipping"] as const;
type Stage = (typeof stages)[number];
/** Same origin by default; set NEXT_PUBLIC_FIK_API only when the API runs elsewhere. */
const apiBase = process.env.NEXT_PUBLIC_FIK_API ?? "";

const MOCK_MS = 2500;

/** Readable key numbers for the spec card. */
function specRows(design: Design): [string, string][] {
  const { text, text_height_mm, text_style } = decorOf(design);
  const extra: [string, string][] = text ? [["Text", `${text}${text_height_mm ? ` · ${text_height_mm} mm` : ""}, ${letteringWords(text_style)}`]] : [];
  return [...shapeRows(design), ...extra];
}

function shapeRows(design: Design): [string, string][] {
  if (design.recipe === "custom_part") {
    const { outline_mm, holes, thickness_mm } = design.params;
    const w = Math.max(...outline_mm.map(p => p[0])), h = Math.max(...outline_mm.map(p => p[1]));
    return [["Size", `${Math.round(w * 10) / 10} × ${Math.round(h * 10) / 10} mm`], ["Thickness", `${thickness_mm} mm`],
      ["Holes", holes.length ? holes.map(x => `⌀${x.diameter_mm} mm`).join(", ") : "none"]];
  }
  return Object.entries(design.params).filter(([k]) => !DECOR.has(k)).map(([k, v]) => {
    const name = k.replace(/_mm$|_deg$/, "").replaceAll("_", " ");
    const value = typeof v === "boolean" ? (v ? "yes" : "no") : `${v}${k.endsWith("_mm") ? " mm" : k.endsWith("_deg") ? "°" : ""}`;
    return [name[0].toUpperCase() + name.slice(1), value];
  });
}

const DECOR = new Set(["text", "text_height_mm", "text_style", "body_color", "text_color"]);
const letteringWords = (style?: string) => style === "engraved" ? `engraved ${ENGRAVE_MM} mm` : `raised ${RAISE_MM} mm`;

/** Where the lettering lands, for the mock drawing. Text that cannot fit was already refused by normalize. */
function mockLabel(design: Design) {
  const { text, text_height_mm, text_style, body_color, text_color } = decorOf(design);
  if (!text) return undefined;
  try {
    const spot = placeText(profileFor(design), text, text_height_mm);
    return { text, x: spot.center[0], y: spot.center[1], angle: spot.angle, height: spot.height,
      color: text_style === "engraved" ? body_color : text_color };
  } catch { return undefined; }
}

/** The instructions the live build follows, in plain words. */
function buildSteps(design: Design) {
  const plan = profileFor(design);
  return [
    `Sketch a ${plan.outline.length}-point outline`,
    `Extrude it ${plan.thickness_mm} mm`,
    plan.holes.length ? `Cut ${plan.holes.length} through hole${plan.holes.length === 1 ? "" : "s"}` : null,
    decorOf(design).text ? `${decorOf(design).text_style === "engraved" ? `Engrave "${decorOf(design).text}" ${ENGRAVE_MM} mm into`
      : `Raise "${decorOf(design).text}" ${RAISE_MM} mm on`} the top face` : null,
    "Check the solid's volume against the design",
  ].filter(Boolean) as string[];
}

const quick: { label: string; body: Record<string, unknown> }[] = [
  { label: "Make the X26 badge", body: { type: "design_object", args: { recipe: "lanyard_badge" } } },
  { label: "Turn it into a phone stand", body: { type: "revise_design", args: { recipe: "phone_stand" } } },
  { label: "Angle 60°", body: { type: "revise_design", args: { viewing_angle_deg: 60 } } },
  { label: "Angle 70°", body: { type: "revise_design", args: { viewing_angle_deg: 70 } } },
  { label: "Keychain tag", body: { text: "Make an X26 keychain tag" } },
  { label: "Add TERMINAL X26", body: { type: "revise_design", args: { text: "TERMINAL X26", change_summary: "Put TERMINAL X26 on it." } } },
  { label: "Approve", body: { type: "approve_design", args: {} } },
  { label: "3D print 1", body: { type: "fabricate", args: { route: "3d_print", quantity: 1, material: "PETG" } } },
  { label: "Manufacturing quote", body: { type: "fabricate", args: { route: "manufacture" } } },
];

/** Where a reloaded page picks up on the progress rail. */
function stageFor(s: { stage?: string; order?: { status?: string } | null }): Stage | null {
  if (s.stage === "designing" || s.stage === "designed") return "Live build";
  if (s.stage === "approved" || s.stage === "rfq_drafted") return "Production";
  if (s.stage === "ordered") return /ship|deliver/i.test(s.order?.status ?? "") ? "Shipping" : "Production";
  return null;
}

export default function Studio() {
  const frame = useRef<HTMLIFrameElement>(null);
  const engine = useRef<Promise<SolidApi> | null>(null);
  const queue = useRef<Promise<void>>(Promise.resolve());
  const designRef = useRef<{ design: Design; revision: number } | null>(null);
  const builtRef = useRef<{ design: Design; result: BuildResult } | null>(null);
  const chatEnd = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);
  const [caption, setCaption] = useState("Starting the CAD engine…");
  const [stage, setStage] = useState<Stage | null>(null);
  const [building, setBuilding] = useState(false);
  const [result, setResult] = useState<BuildResult | null>(null);
  const [error, setError] = useState("");
  const [chat, setChat] = useState<ChatEntry[]>([]);
  const [text, setText] = useState("");
  const [editCad, setEditCad] = useState(false);
  const [settings, setSettings] = useState(false);
  const [sending, setSending] = useState(false);
  /** Hosted Studio only: the code VoiceOS pairs with, and whether it has. */
  const [pair, setPair] = useState<{ code: string | null; paired: boolean }>({ code: null, paired: false });

  // Upsert by id: the server re-sends an entry when its card changes (an order moving along its timeline).
  const addChat = useCallback((entries: ChatEntry[]) => setChat(old => {
    if (!entries.length) return old;
    const byId = new Map(old.map(e => [e.id, e]));
    for (const e of entries) byId.set(e.id, e);
    return [...byId.values()].sort((a, b) => a.id - b.id);
  }), []);

  useEffect(() => { chatEnd.current?.scrollIntoView({ behavior: "smooth", block: "end" }); }, [chat.length]);

  useEffect(() => {
    if (!frame.current) return;
    engine.current = waitForSolid(frame.current).then(async api => {
      await api.request("ui.home", { open: false }).catch(() => {});
      await showAgentCursor(api);
      setReady(true); setCaption("Ready. Describe what you want to make.");
      return api;
    });
    engine.current.catch(e => setError((e as Error).message));
  }, []);

  const build = useCallback((raw: { recipe: string; params?: Record<string, unknown> }, rev: number) => {
    queue.current = queue.current.then(async () => {
      setError("");
      try {
        const api = await engine.current!;
        const next = normalize(raw);
        const plan = profileFor(next);
        const decor = decorOf(next);
        const previous = builtRef.current;
        designRef.current = { design: next, revision: rev };
        if (previous && shapeKey(previous.design) === shapeKey(next)) {
          // Only the colours changed: recolour the bodies already in the CAD view instead of rebuilding.
          setStage("Live build"); setCaption("Recolouring the preview");
          await applyColors(api, plan.title, decor);
          builtRef.current = { design: next, result: previous.result };
          setResult(previous.result); setCaption(`${designTitle(next)} is recoloured.`);
          const report = await fetch(`${apiBase}/api/build-result`, { method: "POST", headers: { "content-type": "application/json" },
            body: JSON.stringify({ revision: rev, design: next, ...previous.result }) });
          if (!report.ok) setError((await report.json()).error ?? "Studio could not save the build.");
          return;
        }
        builtRef.current = null;
        setResult(null); setBuilding(true);
        setStage("Specs"); setCaption("Breaking the idea into a spec");
        await new Promise(r => setTimeout(r, 900));
        setStage("Mockups"); setCaption("Drafting a mock design");
        await new Promise(r => setTimeout(r, MOCK_MS));
        setStage("Live build");
        const built = await playProfile(api, plan, setCaption, {
          holeCaption: next.recipe === "lanyard_badge" ? "Cutting the lanyard hole"
            : next.recipe === "phone_stand" ? "Cutting the lanyard and cable channels" : undefined,
          styling: { ...decor, placement: decor.text ? placeText(plan, decor.text, decor.text_height_mm) : undefined },
        });
        builtRef.current = { design: next, result: built };
        setResult(built); setCaption(`${designTitle(next)} is built and checked.`);
        const report = await fetch(`${apiBase}/api/build-result`, { method: "POST", headers: { "content-type": "application/json" },
          body: JSON.stringify({ revision: rev, design: next, ...built }) });
        if (!report.ok) setError((await report.json()).error ?? "Studio could not save the build.");
      } catch (e) {
        setError((e as Error).message); setCaption("The build stopped.");
        await fetch(`${apiBase}/api/build-result`, { method: "POST", headers: { "content-type": "application/json" },
          body: JSON.stringify({ revision: rev, error: (e as Error).message }) }).catch(() => {});
      } finally { setBuilding(false); }
    });
  }, []);

  const approve = useCallback(() => {
    queue.current = queue.current.then(async () => {
      const current = designRef.current;
      if (!current || !frame.current) return;
      setStage("Production"); setCaption("Approved. Exporting the STL.");
      const d = current.design;
      const name = d.recipe === "lanyard_badge" ? "X26-lanyard-badge" : d.recipe === "phone_stand" ? "X26-lanyard-stand"
        : designTitle(d).replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "") || "custom-part";
      try {
        const blob = await exportStl(frame.current, await engine.current!, name);
        // Keep a checked server copy: the chat links to it and the VoiceOS bridge attaches it to the RFQ email.
        const upload = await fetch(`${apiBase}/api/artifacts?revision=${current.revision}`, { method: "POST", body: blob });
        if (!upload.ok) throw Error((await upload.json()).error ?? "Upload failed.");
        setCaption("STL exported and ready to print.");
      } catch (e) { setError(`STL export failed: ${(e as Error).message}`); }
    });
  }, []);

  useEffect(() => {
    let source: EventSource | null = null;
    let closed = false;
    let epoch = "";
    // The snapshot comes first: in hosted mode its response sets the session cookie the event stream uses.
    const sync = () => fetch(`${apiBase}/api/session`, { cache: "no-store" }).then(r => r.json()).then(s => {
      if (epoch && s.epoch !== epoch) setChat([]); // the server restarted, so this is a new session
      epoch = s.epoch ?? "";
      addChat(s.chat ?? []);
      setStage(old => old ?? stageFor(s));
      setPair({ code: s.pair_code ?? null, paired: Boolean(s.paired) });
    });
    sync().catch(() => {}).finally(() => {
      if (closed) return;
      source = new EventSource(`${apiBase}/api/events`);
      let opened = false;
      source.onopen = () => { if (opened) sync().catch(() => {}); opened = true; };
      source.onmessage = message => {
        const event = JSON.parse(message.data) as FikEvent;
        if (event.type === "chat") {
          addChat([event.entry]);
          if (event.entry.role === "user") setStage(s => s ?? "Vision");
        } else if (event.type === "design.requested" || event.type === "design.revised") build(event.design, event.revision);
        else if (event.type === "design.approved") approve();
        else if (event.type === "paired") setPair(p => ({ ...p, paired: true }));
        else if (event.type === "order.status" && event.order_id) {
          setStage(/ship|deliver/i.test(event.status) ? "Shipping" : "Production");
          setCaption(`Simulated print service · ${event.status}`);
        }
      };
    });
    return () => { closed = true; source?.close(); };
  }, [addChat, build, approve]);

  const send = useCallback(async (body: Record<string, unknown>) => {
    setSending(true); setError("");
    try {
      const response = await fetch(`${apiBase}/api/chat`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      if (!response.ok) setError((await response.json()).error ?? "Fik could not do that.");
    } catch { setError("Fik Studio is not reachable."); }
    finally { setSending(false); }
  }, []);

  const stageIndex = stage ? stages.indexOf(stage) : -1;
  const hasDesign = chat.some(e => e.card?.kind === "design");
  return (
    <div className={styles.shell}>
      <nav className={styles.rail} aria-label="Progress">
        <VisionLogo className={styles.brand} />
        {pair.code && (
          <div className={styles.pair} data-paired={pair.paired || undefined}>
            <span className={styles.pairLabel}>{pair.paired ? "VoiceOS paired" : "Pairing code"}</span>
            <strong className={styles.pairCode} aria-label={`Pairing code ${pair.code.split("").join(" ")}`}>{pair.code}</strong>
            {!pair.paired && <span className={styles.pairHint}>Tell VoiceOS: &ldquo;Pair Vision with code {pair.code}.&rdquo;</span>}
          </div>
        )}
        <ol className={styles.stages}>
          {stages.map((s, i) => (
            <li key={s} data-state={i === stageIndex ? "current" : i < stageIndex ? "done" : "todo"}>{s}</li>
          ))}
        </ol>
        <div className={styles.settingsWrap}>
          <DemoVideo />
          <button className={styles.ghost} aria-expanded={settings} onClick={() => setSettings(o => !o)}>Settings</button>
          {settings && (
            <div className={styles.menu} role="dialog" aria-label="Settings">
              <label className={styles.toggle}>
                <input type="checkbox" checked={editCad} onChange={e => setEditCad(e.target.checked)} />
                <span>Let me edit in CAD</span>
              </label>
              <p className={styles.hint}>Off by default. Fik drives the CAD editor; turn this on to use it yourself.</p>
            </div>
          )}
        </div>
      </nav>

      <section className={styles.chatPane} aria-label="Vision to Reality">
        <header className={styles.chatHead}>
          <h1>Vision to Reality</h1>
          <p>Describe an object. Fik writes the spec, drafts a mock design, builds it live in CAD, then gets it made.</p>
        </header>

        <div className={styles.thread} aria-live="polite">
          {chat.length === 0 && (
            <div className={styles.modes}>
              <div className={`${styles.card} ${styles.mode}`}>
                <strong>Speak it</strong>
                <p>Hold <kbd>option</kbd> <kbd>control</kbd> and tell VoiceOS: &ldquo;We&rsquo;re hosting the X26 hackathon, make us a lanyard badge.&rdquo;</p>
                {pair.code && !pair.paired && <p className={styles.hint}>First pair it with this page: &ldquo;Pair Vision with code {pair.code}.&rdquo;</p>}
              </div>
              <div className={`${styles.card} ${styles.mode}`}>
                <strong>Or type it</strong>
                <p>Type a request in the box below, or open <em>Controls without voice</em> for one-tap steps.</p>
              </div>
            </div>
          )}
          {chat.map(entry => (
            <div key={entry.id} className={styles.msg} data-role={entry.role}>
              {entry.role === "user" && (
                <span className={entry.via === "voiceos" ? styles.viaVoice : styles.via}>
                  {entry.via === "voiceos" ? "via VoiceOS" : entry.via === "typed" ? "typed" : "quick action"}
                </span>
              )}
              <p className={styles.bubble}>{entry.text}</p>
              {entry.card && <Card card={entry.card} onSend={send} busy={sending} />}
            </div>
          ))}
          <div ref={chatEnd} />
        </div>

        <form className={styles.composer} onSubmit={e => { e.preventDefault(); if (text.trim()) { send({ text }); setText(""); } }}>
          <details className={styles.fallback}>
            <summary>Controls without voice</summary>
            <div className={styles.chips}>
              {quick.map(q => <button type="button" key={q.label} className={styles.chip} disabled={sending || !ready} onClick={() => send(q.body)}>{q.label}</button>)}
            </div>
          </details>
          <div className={styles.inputRow}>
            <input aria-label="Describe what you want to make" placeholder="Describe what you want to make…" value={text}
              onChange={e => setText(e.target.value)} maxLength={500} />
            <button className={styles.primary} disabled={!text.trim() || sending}>Send</button>
          </div>
        </form>
      </section>

      <section className={styles.buildPane} aria-label="Live build">
        <header className={styles.buildHead}>
          <h2>Live build</h2>
          <span className={styles.status} data-live={building || undefined}>{building ? "Building" : ready ? (result ? "Checked" : "Idle") : "Starting"}</span>
        </header>
        <div className={styles.cadWrap}>
          <iframe ref={frame} className={styles.cad} title="SolidCraft CAD editor" src="/solidcraft/index.html?webgl" tabIndex={editCad ? 0 : -1} />
          {!editCad && <div className={styles.shield} aria-hidden="true" />}
          {!hasDesign && <div className={styles.placeholder}><p>Your design is built here, step by step, once you describe it.</p></div>}
        </div>
        <p className={styles.caption} role="status">{caption}</p>
        {error && <p className={styles.error} role="alert">{error}</p>}
        <p className={styles.credit}>Built on open-source SolidCraft</p>
      </section>
    </div>
  );
}

/** Preview colours. They pick the filament; the STL itself carries no colour. */
function Swatches({ design }: { design: Design }) {
  const { text, text_style, body_color, text_color } = decorOf(design);
  const items = [["Body", body_color], ...(text && text_style !== "engraved" ? [["Text", text_color]] : [])]
    .filter(([, c]) => c) as [string, string][];
  if (!items.length) return null;
  return (
    <div className={styles.swatches} aria-label="Preview colours">
      {items.map(([k, c]) => <span key={k} title={c}><i style={{ background: c }} />{k} {colorLabel(c)}</span>)}
      <small>Colour is for the preview and picks the filament. The STL has no colour.</small>
    </div>
  );
}

function Card({ card, onSend, busy }: { card: ChatCard; onSend: (body: Record<string, unknown>) => void; busy: boolean }) {
  if (card.kind === "design") {
    const d = card.design;
    return (
      <div className={`${styles.card} ${styles.spec}`}>
        <div className={styles.cardHead}><strong>{designTitle(d)}</strong><span className={styles.badge}>Rev {card.revision}</span></div>
        <dl className={styles.rows}>{specRows(d).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
        <Swatches design={d} />
        <ol className={styles.steps}>{buildSteps(d).map(s => <li key={s}>{s}</li>)}</ol>
        <MockDesign plan={profileFor(d)} leaving={false} inline label={mockLabel(d)} />
      </div>
    );
  }
  if (card.kind === "checked")
    return (
      <div className={`${styles.card} ${styles.row}`}>
        <span>Checked: {(card.volume_mm3 / 1000).toFixed(1)} cm³ of solid, matching the design.</span>
        <button className={styles.primary} disabled={busy} onClick={() => onSend({ type: "approve_design", args: {} })}>Approve</button>
      </div>
    );
  if (card.kind === "stl")
    return (
      <div className={styles.card}>
        <a className={styles.download} href={`${apiBase}${card.url}`} download={card.filename}>Download {card.filename} · {Math.round(card.bytes / 1024)} KB</a>
        <div className={styles.actions}>
          <button className={styles.primary} disabled={busy} onClick={() => onSend({ type: "fabricate", args: { route: "3d_print", quantity: 1, material: "PETG" } })}>3D print it</button>
          <button className={styles.ghost} disabled={busy} onClick={() => onSend({ type: "fabricate", args: { route: "manufacture" } })}>Get a manufacturing quote</button>
        </div>
      </div>
    );
  if (card.kind === "order") {
    const o = card.order;
    const steps = ["Accepted by the print service", "Printing", "Shipped", "Delivered"];
    const reached = new Set(o.history.map(h => h.status));
    return (
      <div className={styles.card}>
        <div className={styles.cardHead}><strong>Order {o.id}</strong><span className={styles.badge}>Simulated</span></div>
        <p className={styles.meta}>{o.quantity} × {o.material}{o.color ? ` in ${o.color}` : ""} · ${o.price_usd.toFixed(2)} · ships to {o.ship_to}</p>
        <p className={styles.orderStatus} aria-live="polite">{o.history.at(-1)?.status ?? "Placing the order"}</p>
        <ol className={styles.timeline}>{steps.map(s => <li key={s} data-done={reached.has(s) || undefined}>{s.replace(" by the print service", "")}</li>)}</ol>
      </div>
    );
  }
  const r = card.rfq;
  return (
    <div className={styles.card}>
      <div className={styles.cardHead}><strong>Request for quote</strong><span className={styles.badge}>Draft</span></div>
      <dl className={styles.rows}>
        <div><dt>To</dt><dd>{r.to || "Add a recipient"}</dd></div>
        <div><dt>Subject</dt><dd>{r.subject}</dd></div>
        <div><dt>Attachment</dt><dd>{r.stl ? r.stl.filename : r.attachment}</dd></div>
      </dl>
      <p className={styles.hint}>VoiceOS asks before it sends this from your email.</p>
    </div>
  );
}
