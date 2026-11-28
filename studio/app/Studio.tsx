"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { normalize, profileFor, type Design } from "@/lib/recipes";
import { exportStl, playProfile, showAgentCursor, waitForSolid, type BuildResult, type SolidApi } from "@/lib/playback";
import styles from "./studio.module.css";

/** Events Model A's API sends over server-sent events. */
type FikEvent =
  | { type: "design.requested" | "design.revised"; revision: number; design: { recipe: string; params?: Record<string, unknown> } }
  | { type: "design.approved"; revision: number }
  | { type: "order.status"; status: string };

const stages = ["Described", "Designing", "Designed", "Approved", "In production", "Shipped"] as const;
type Stage = (typeof stages)[number];
const api = process.env.NEXT_PUBLIC_FIK_API ?? "";

export default function Studio() {
  const frame = useRef<HTMLIFrameElement>(null);
  const solid = useRef<SolidApi | null>(null);
  const queue = useRef<Promise<void>>(Promise.resolve());
  const [ready, setReady] = useState(false);
  const [caption, setCaption] = useState("Starting the CAD engine…");
  const [stage, setStage] = useState<Stage | null>(null);
  const [design, setDesign] = useState<Design | null>(null);
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState<BuildResult | null>(null);
  const [error, setError] = useState("");
  const [log, setLog] = useState<string[]>([]);
  const [stl, setStl] = useState<{ url: string; name: string; size: number } | null>(null);

  const narrate = useCallback((text: string) => {
    setCaption(text);
    setLog(l => [...l.slice(-7), text]);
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
        setDesign(next); setRevision(rev); setStage("Designing"); setResult(null); setStl(null);
        const built = await playProfile(engine, profileFor(next), narrate);
        setResult(built); setStage("Designed");
        narrate(next.recipe === "lanyard_badge" ? "Your X26 lanyard badge is ready." : "Your badge is now a phone stand.");
        if (api) await fetch(`${api}/api/build-result`, { method: "POST", headers: { "content-type": "application/json" },
          body: JSON.stringify({ revision: rev, design: next, ...built }) }).catch(() => {});
      } catch (e) {
        setError((e as Error).message); setStage("Described");
        if (api) await fetch(`${api}/api/build-result`, { method: "POST", headers: { "content-type": "application/json" },
          body: JSON.stringify({ revision: rev, error: (e as Error).message }) }).catch(() => {});
      }
    });
  }, [narrate]);

  const approve = useCallback(() => {
    queue.current = queue.current.then(async () => {
      if (!solid.current || !design) return;
      setStage("Approved"); narrate("Approved. Exporting the STL for printing.");
      const name = design.recipe === "lanyard_badge" ? "X26-lanyard-badge" : "X26-lanyard-stand";
      try {
        if (!frame.current) throw Error("The CAD editor is not loaded.");
        const blob = await exportStl(frame.current, solid.current, name);
        setStl(old => { if (old) URL.revokeObjectURL(old.url); return { url: URL.createObjectURL(blob), name: `${name}.stl`, size: blob.size }; });
        narrate("STL exported and ready to print.");
      } catch (e) { setError(`STL export failed: ${(e as Error).message}`); }
    });
  }, [design, narrate]);

  // Handlers change with each design; keep the latest in a ref so the event stream stays open.
  const handlers = useRef({ build, approve, narrate });
  useEffect(() => { handlers.current = { build, approve, narrate }; }, [build, approve, narrate]);

  useEffect(() => {
    if (!api) return;
    const source = new EventSource(`${api}/api/events`);
    source.onmessage = message => {
      const event = JSON.parse(message.data) as FikEvent;
      if (event.type === "design.requested" || event.type === "design.revised") {
        setStage("Described"); handlers.current.build(event.design, event.revision);
      } else if (event.type === "design.approved") handlers.current.approve();
      else if (event.type === "order.status") {
        setStage(/ship|deliver/i.test(event.status) ? "Shipped" : "In production"); handlers.current.narrate(event.status);
      }
    };
    return () => source.close();
  }, []);

  const stand = design?.recipe === "phone_stand" ? design.params : null;
  const local = (d: { recipe: string; params?: Record<string, unknown> }) => build(d, revision + 1);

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
        <p className={styles.credit}>Built on open-source SolidCraft</p>
      </main>

      <aside className={styles.side}>
        <h2>{design ? (design.recipe === "lanyard_badge" ? "X26 lanyard badge" : "X26 lanyard phone stand") : "No design yet"}</h2>
        {design && <p className={styles.meta}>Revision {revision}</p>}
        {design && (
          <dl className={styles.params}>
            {Object.entries(design.params).map(([k, v]) => (
              <div key={k}><dt>{k.replace(/_mm$|_deg$/, "").replaceAll("_", " ")}</dt><dd>{String(v)}{k.endsWith("_mm") ? " mm" : k.endsWith("_deg") ? "°" : ""}</dd></div>
            ))}
          </dl>
        )}
        {result && <p className={styles.meta}>Checked: {Math.round(result.volume_mm3).toLocaleString()} mm³ of solid, matches the design.</p>}

        {stl && <a className={styles.download} href={stl.url} download={stl.name}>Download {stl.name} ({Math.round(stl.size / 1024)} KB)</a>}

        <h3>Build log</h3>
        <ol className={styles.log}>{log.map((l, i) => <li key={i}>{l}</li>)}</ol>

        <details className={styles.fallback}>
          <summary>Controls without voice</summary>
          <div className={styles.buttons}>
            <button disabled={!ready} onClick={() => local({ recipe: "lanyard_badge" })}>Make the X26 badge</button>
            <button disabled={!ready} onClick={() => local({ recipe: "phone_stand", params: stand ?? {} })}>Turn it into a phone stand</button>
            <button disabled={!ready || !stand} onClick={() => local({ recipe: "phone_stand", params: { ...stand, viewing_angle_deg: 60 } })}>Angle 60°</button>
            <button disabled={!ready || !stand} onClick={() => local({ recipe: "phone_stand", params: { ...stand, viewing_angle_deg: 70 } })}>Angle 70°</button>
            <button disabled={!ready || !result} onClick={approve}>Approve and export STL</button>
          </div>
        </details>
      </aside>
    </div>
  );
}
