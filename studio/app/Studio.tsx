"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { designTitle, normalize, profileFor, type Design } from "@/lib/recipes";
import type { Profile } from "@/lib/profile";
import MockDesign from "./MockDesign";
import { exportStl, playProfile, showAgentCursor, waitForSolid, type BuildResult, type SolidApi } from "@/lib/playback";
import styles from "./studio.module.css";

/** Events Model A's API sends over server-sent events. */
type FikEvent =
  | { type: "design.requested" | "design.revised"; revision: number; design: { recipe: string; params?: Record<string, unknown> } }
  | { type: "design.approved"; revision: number }
  | { type: "order.status"; status: string; order_id?: string };

const stages = ["Described", "Designing", "Designed", "Approved", "In production", "Shipped"] as const;
type Stage = (typeof stages)[number];
const api = process.env.NEXT_PUBLIC_FIK_API ?? "";
const MOCK_MS = 2500;

const sampleKeychain = { recipe: "custom_part", params: {
  title: "X26 keychain tag", thickness_mm: 3,
  outline_mm: [[0, 0], [40, 0], [50, 10], [50, 20], [40, 30], [0, 30]],
  holes: [{ x_mm: 42, y_mm: 15, diameter_mm: 5 }],
} };

/** Readable key numbers for the side panel. */
function summary(design: Design): [string, string][] {
  if (design.recipe === "custom_part") {
    const { outline_mm, holes, thickness_mm } = design.params;
    const w = Math.max(...outline_mm.map(p => p[0])), h = Math.max(...outline_mm.map(p => p[1]));
    return [["Size", `${Math.round(w * 10) / 10} × ${Math.round(h * 10) / 10} mm`], ["Thickness", `${thickness_mm} mm`],
      ["Holes", holes.length ? holes.map(x => `⌀${x.diameter_mm}`).join(", ") : "none"], ["Outline", `${outline_mm.length} points`]];
  }
  return Object.entries(design.params).map(([k, v]) => {
    const name = k.replace(/_mm$|_deg$/, "").replaceAll("_", " ");
    return [name[0].toUpperCase() + name.slice(1), `${v}${k.endsWith("_mm") ? " mm" : k.endsWith("_deg") ? "°" : ""}`];
  });
}

export default function Studio() {
  const frame = useRef<HTMLIFrameElement>(null);
  const solid = useRef<SolidApi | null>(null);
  const queue = useRef<Promise<void>>(Promise.resolve());
  const [ready, setReady] = useState(false);
  const [caption, setCaption] = useState("Starting the CAD engine…");
  const [stage, setStage] = useState<Stage | null>(null);
  const [design, setDesign] = useState<Design | null>(null);
  const [revision, setRevision] = useState(0);
  const revisionRef = useRef(0);
  useEffect(() => { revisionRef.current = revision; }, [revision]);
  const [result, setResult] = useState<BuildResult | null>(null);
  const [error, setError] = useState("");
  const [log, setLog] = useState<{ text: string; commands?: string[] }[]>([]);
  const [mock, setMock] = useState<{ plan: Profile; leaving: boolean } | null>(null);
  const [stl, setStl] = useState<{ url: string; name: string; size: number } | null>(null);

  const narrate = useCallback((text: string, commands?: string[]) => {
    setCaption(text);
    setLog(l => (l[l.length - 1]?.text === text && !commands ? l : [...l.slice(-9), { text, commands }]));
  }, []);

  useEffect(() => {
    if (!frame.current) return;
    waitForSolid(frame.current)
      .then(async engine => {
        await engine.request("ui.home", { open: false }).catch(() => {});
        await showAgentCursor(engine);
        solid.current = engine; setReady(true); narrate("Ready. Describe what you want to make."); })
      .catch(e => setError((e as Error).message));
  }, [narrate]);

  const build = useCallback((raw: { recipe: string; params?: Record<string, unknown> }, rev: number) => {
    queue.current = queue.current.then(async () => {
      const engine = solid.current;
      if (!engine) { setError("The CAD engine is not ready yet."); return; }
      setError("");
      try {
        const next = normalize(raw);
        const plan = profileFor(next);
        setDesign(next); setRevision(rev); setStage("Designing"); setResult(null); setStl(null);
        // Show the 2D mock design first, then fade it and build the real model underneath.
        narrate("Drafting a mock design", [`${plan.outline.length}-point outline`, `${plan.holes.length} hole${plan.holes.length === 1 ? "" : "s"}`]);
        setMock({ plan, leaving: false });
        await new Promise(r => setTimeout(r, MOCK_MS));
        setMock({ plan, leaving: true });
        await new Promise(r => setTimeout(r, 500));
        setMock(null);
        const built = await playProfile(engine, plan, narrate, {
          holeCaption: next.recipe === "lanyard_badge" ? "Cutting the lanyard hole"
            : next.recipe === "phone_stand" ? "Cutting the lanyard and cable channels" : undefined,
        });
        setResult(built); setStage("Designed");
        narrate(next.recipe === "lanyard_badge" ? "Your X26 lanyard badge is ready."
          : next.recipe === "phone_stand" ? "Your badge is now a phone stand." : `${designTitle(next)} is ready.`);
        if (api) {
          const report = await fetch(`${api}/api/build-result`, { method: "POST", headers: { "content-type": "application/json" },
            body: JSON.stringify({ revision: rev, design: next, ...built }) });
          if (!report.ok) setError((await report.json()).error ?? "Studio could not save the build.");
        }
      } catch (e) {
        setMock(null); setError((e as Error).message); setStage("Described");
        if (api) await fetch(`${api}/api/build-result`, { method: "POST", headers: { "content-type": "application/json" },
          body: JSON.stringify({ revision: rev, error: (e as Error).message }) }).catch(() => {});
      }
    });
  }, [narrate]);

  const approve = useCallback(() => {
    queue.current = queue.current.then(async () => {
      if (!solid.current || !design) return;
      setStage("Approved"); narrate("Approved. Exporting the STL for printing.");
      const name = design.recipe === "lanyard_badge" ? "X26-lanyard-badge" : design.recipe === "phone_stand" ? "X26-lanyard-stand"
        : designTitle(design).replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "") || "custom-part";
      try {
        if (!frame.current) throw Error("The CAD editor is not loaded.");
        const blob = await exportStl(frame.current, solid.current, name);
        setStl(old => { if (old) URL.revokeObjectURL(old.url); return { url: URL.createObjectURL(blob), name: `${name}.stl`, size: blob.size }; });
        // Keep a checked server copy so the VoiceOS bridge can attach the STL to the RFQ email.
        await fetch(`${api}/api/artifacts?revision=${revisionRef.current}`, { method: "POST", body: blob }).catch(() => {});
        narrate("STL exported and ready to print.");
      } catch (e) { setError(`STL export failed: ${(e as Error).message}`); }
    });
  }, [design, narrate]);

  // Handlers change with each design; keep the latest in a ref so the event stream stays open.
  const handlers = useRef({ build, approve, narrate });
  useEffect(() => { handlers.current = { build, approve, narrate }; }, [build, approve, narrate]);

  useEffect(() => {
    if (!api || !ready) return;
    const source = new EventSource(`${api}/api/events`);
    source.onmessage = message => {
      const event = JSON.parse(message.data) as FikEvent;
      if (event.type === "design.requested" || event.type === "design.revised") {
        setStage("Described"); handlers.current.build(event.design, event.revision);
      } else if (event.type === "design.approved") handlers.current.approve();
      else if (event.type === "order.status") {
        if (event.order_id) {
          setStage(/ship|deliver/i.test(event.status) ? "Shipped" : "In production");
          handlers.current.narrate(`Simulated print service · ${event.status}`);
        } else {
          handlers.current.narrate(event.status);
        }
      }
    };
    return () => source.close();
  }, [ready]);

  const stand = design?.recipe === "phone_stand" ? design.params : null;
  const local = async (d: { recipe: string; params?: Record<string, unknown> }) => {
    if (!api) return build(d, revision + 1);
    try {
      const response = await fetch(`${api}/api/session`, { cache: "no-store" });
      if (!response.ok) throw Error("Could not read the current Studio revision.");
      const current = await response.json();
      build(d, Math.max(revision, current.revision) + 1);
    } catch (e) { setError((e as Error).message); }
  };

  return (
    <div className={styles.shell}>
      <nav className={styles.rail} aria-label="Progress">
        <strong className={styles.brand}>Fik</strong>
        <ol>
          {stages.map(s => (
            <li key={s} data-state={stage === s ? "current" : stage && stages.indexOf(s) < stages.indexOf(stage) ? "done" : "todo"}>{s}</li>
          ))}
        </ol>
      </nav>

      <main className={styles.stage}>
        <iframe ref={frame} className={styles.cad} title="SolidCraft CAD editor" src="/solidcraft/index.html?webgl" />
        <p className={styles.caption} role="status" aria-live="polite">{caption}</p>
        {error && <p className={styles.error} role="alert">{error}</p>}
        {mock && <MockDesign plan={mock.plan} leaving={mock.leaving} />}
        <p className={styles.credit}>Built on open-source SolidCraft</p>
      </main>

      <aside className={styles.side}>
        <h2>{design ? designTitle(design) : "No design yet"}</h2>
        {design && <p className={styles.meta}>Revision {revision}</p>}
        {design && (
          <dl className={styles.params}>
            {summary(design).map(([k, v]) => (
              <div key={k}><dt>{k}</dt><dd>{v}</dd></div>
            ))}
          </dl>
        )}
        {result && <p className={styles.meta}>Checked: {Math.round(result.volume_mm3).toLocaleString()} mm³ of solid, matches the design.</p>}

        {stl && <a className={styles.download} href={stl.url} download={stl.name}>Download {stl.name} ({Math.round(stl.size / 1024)} KB)</a>}

        <h3>Build log</h3>
        <ol className={styles.log}>{log.map((l, i) => (
          <li key={i}>{l.text}{l.commands?.length ? <code>{l.commands.join(" → ")}</code> : null}</li>
        ))}</ol>

        <details className={styles.fallback}>
          <summary>Controls without voice</summary>
          <div className={styles.buttons}>
            <button disabled={!ready} onClick={() => local({ recipe: "lanyard_badge" })}>Make the X26 badge</button>
            <button disabled={!ready} onClick={() => local({ recipe: "phone_stand", params: stand ?? {} })}>Turn it into a phone stand</button>
            <button disabled={!ready || !stand} onClick={() => local({ recipe: "phone_stand", params: { ...stand, viewing_angle_deg: 60 } })}>Angle 60°</button>
            <button disabled={!ready || !stand} onClick={() => local({ recipe: "phone_stand", params: { ...stand, viewing_angle_deg: 70 } })}>Angle 70°</button>
            <button disabled={!ready} onClick={() => local(sampleKeychain)}>Custom part: keychain tag</button>
            <button disabled={!ready || !result} onClick={approve}>Approve and export STL</button>
          </div>
        </details>
      </aside>
    </div>
  );
}
