"use client";
import { useEffect, useRef, useState } from "react";
import styles from "./studio.module.css";

export const DEMO_VIDEO = "/demo/vision-demo.mp4";
export const DEMO_POSTER = "/demo/vision-demo-poster.jpg";
const DISMISSED = "vision-demo-dismissed";

/**
 * "Watch the demo": a card that pops up in the corner on a first visit, plus a rail button that stays.
 * Either opens a modal player that starts the recorded demo.
 */
export default function DemoVideo() {
  const dialog = useRef<HTMLDialogElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const [popup, setPopup] = useState(false);

  useEffect(() => {
    let seen = false;
    try { seen = localStorage.getItem(DISMISSED) === "1"; } catch {}
    if (seen) return;
    const timer = setTimeout(() => setPopup(true), 1200);
    return () => clearTimeout(timer);
  }, []);

  const dismiss = () => {
    setPopup(false);
    try { localStorage.setItem(DISMISSED, "1"); } catch {}
  };
  const open = () => {
    dismiss();
    dialog.current?.showModal();
    video.current?.play().catch(() => {});
  };
  const close = () => dialog.current?.close();

  return (
    <>
      <button type="button" className={styles.demoRail} onClick={open}>
        <span className={styles.demoPlayIcon} aria-hidden="true" />Watch the demo
      </button>

      {popup && (
        <div className={styles.demoPopup} role="complementary" aria-label="Demo video">
          <button type="button" className={styles.demoPopupMain} onClick={open}>
            <span className={styles.demoThumb} style={{ backgroundImage: `url(${DEMO_POSTER})` }}>
              <span className={styles.demoThumbPlay} aria-hidden="true" />
            </span>
            <span className={styles.demoPopupText}>
              <strong>Watch the demo</strong>
              <span>See Vision go from one sentence to a printed part, all by voice.</span>
            </span>
          </button>
          <button type="button" className={styles.demoClose} aria-label="Dismiss demo video" onClick={dismiss}>×</button>
        </div>
      )}

      <dialog ref={dialog} className={styles.demoDialog} aria-label="Vision demo video"
        onClose={() => video.current?.pause()}
        onClick={e => { if (e.target === dialog.current) close(); }}>
        <div className={styles.demoFrame}>
          <video ref={video} className={styles.demoVideo} src={DEMO_VIDEO} poster={DEMO_POSTER} controls playsInline preload="metadata" />
          <button type="button" className={styles.demoDialogClose} aria-label="Close demo video" onClick={close}>×</button>
        </div>
      </dialog>
    </>
  );
}
