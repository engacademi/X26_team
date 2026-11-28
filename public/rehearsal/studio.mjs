import { standMesh, normal, stlBytes } from "./mesh.mjs";
import { buildCad, waitForSolid } from "./cad.mjs";
const el = (id) => document.getElementById(id);
const canvas = el("model"),
  ctx = canvas.getContext("2d");
let state,
  feed,
  building = 0,
  seq = 0,
  yaw = -0.67,
  tilt = 0.36,
  shape = [],
  recordedRevision = -1;
const demo = {
  device_thickness_mm: 9,
  stand_width_mm: 90,
  viewing_angle_deg: 65,
  cable_slot: false,
  logo_text: "",
};
const reference =
  new URLSearchParams(location.search).get("renderer") === "reference";
const frame = el("cadFrame");
let engine,
  cadQueue = Promise.resolve();
if (!reference) {
  frame.src = "/solidcraft/index.html?webgl";
  engine = waitForSolid(frame);
  engine.catch((err) => (el("message").textContent = err.message));
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function paint() {
  const { width: w, height: h } = canvas.getBoundingClientRect();
  const scale = Math.min(w / 160, h / 123);
  const dpr = Math.min(devicePixelRatio, 2);
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const width = state?.parameters.stand_width_mm ?? 90;
  function view([x, y, z]) {
    x -= width / 2;
    y -= 32;
    z -= 36;
    const u = Math.cos(yaw) * x - Math.sin(yaw) * y,
      v = Math.sin(yaw) * x + Math.cos(yaw) * y;
    return [
      w / 2 + scale * u,
      h / 2 - scale * (z * Math.cos(tilt) + v * Math.sin(tilt)),
      v * Math.cos(tilt) - z * Math.sin(tilt),
    ];
  }
  ctx.strokeStyle = "#99ac9647";
  ctx.lineWidth = 0.7;
  for (let n = -180; n < 260; n += 10)
    for (const [a, b] of [
      [
        [n, -180, 0],
        [n, 260, 0],
      ],
      [
        [-180, n, 0],
        [260, n, 0],
      ],
    ]) {
      ctx.beginPath();
      ctx.moveTo(...view(a).slice(0, 2));
      ctx.lineTo(...view(b).slice(0, 2));
      ctx.stroke();
    }
  const tris = shape
    .map((t) => ({ v: t.map(view), n: normal(t) }))
    .filter(
      ({ n }) =>
        n[0] * Math.sin(yaw) * Math.cos(tilt) +
          n[1] * Math.cos(yaw) * Math.cos(tilt) -
          n[2] * Math.sin(tilt) <
        0,
    );
  tris.sort(
    (a, b) =>
      b.v.reduce((s, v) => s + v[2], 0) - a.v.reduce((s, v) => s + v[2], 0),
  );
  for (const { v, n } of tris) {
    const light = Math.max(0, n[2] * 0.75 - n[1] * 0.4 + n[0] * 0.25);
    ctx.fillStyle = "hsl(153 22% " + (29 + light * 32) + "%)";
    ctx.strokeStyle = ctx.fillStyle;
    ctx.lineWidth = 0.75;
    ctx.beginPath();
    ctx.moveTo(v[0][0], v[0][1]);
    ctx.lineTo(v[1][0], v[1][1]);
    ctx.lineTo(v[2][0], v[2][1]);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }
}
new ResizeObserver(paint).observe(canvas);
canvas.onpointerdown = (e) => canvas.setPointerCapture(e.pointerId);
canvas.onpointermove = (e) => {
  if (canvas.hasPointerCapture(e.pointerId)) {
    yaw += e.movementX * 0.009;
    tilt = Math.max(0.05, Math.min(0.95, tilt + e.movementY * 0.005));
    paint();
  }
};
canvas.onkeydown = (e) => {
  if (["ArrowLeft", "ArrowRight"].includes(e.key)) {
    e.preventDefault();
    yaw += e.key === "ArrowLeft" ? -0.12 : 0.12;
    paint();
  }
};
el("resetView").onclick = () => {
  yaw = -0.67;
  tilt = 0.36;
  paint();
};
el("angle").oninput = () =>
  (el("degrees").textContent = el("angle").value + "°");
async function api(path, body) {
  const res = await fetch(
    "/api/" + path,
    body
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }
      : { cache: "no-store" },
  );
  const info = await res.json();
  if (!res.ok) throw Error(info.error ?? "Studio request failed.");
  return info;
}
function show(s) {
  if (state && s.seq < state.seq) return;
  state = s;
  el("revision").textContent = s.revision
    ? "REV " + String(s.revision).padStart(2, "0")
    : "UNBUILT";
  el("build").textContent = s.revision ? "Apply revision" : "Build stand";
  el("approve").disabled = s.stage !== "review" || !s.build?.hasStl;
  el("fabricate").disabled = !s.approvedRevision;
  el("download").hidden = !s.artifact;
  if (s.artifact) el("download").href = s.artifact.url;
  if (s.approvedRevision) el("production").open = true;
  if (recordedRevision !== s.revision) {
    recordedRevision = s.revision;
    const p = s.parameters;
    if (s.brief) el("brief").value = s.brief;
    el("thickness").value = p.device_thickness_mm;
    el("width").value = p.stand_width_mm;
    el("angle").value = p.viewing_angle_deg;
    el("angle").oninput();
    el("slot").checked = p.cable_slot;
    shape = standMesh(s.revision ? p : demo);
    paint();
    if (!reference && s.revision) {
      canvas.hidden = true;
      document.querySelector(".canvas-footer").hidden = true;
      document.querySelector(".view-label").hidden = true;
      if (s.stage !== "building") queueCad(s, false);
    }
  }
  updateBuildLabel();
  const order = s.order;
  const lines = [];
  if (order)
    lines.push(
      "Simulated order " + order.id,
      order.quantity +
        " × " +
        order.material +
        " · $" +
        (order.quote.totalCents / 100).toFixed(2) +
        " including shipping",
      order.timeline.map((m) => m.status).join(" → "),
    );
  if (s.rfq) lines.push("RFQ draft", s.rfq.subject, s.rfq.body);
  el("record").textContent =
    lines.join("\n") || "Approve a revision to select a fabrication route.";
  el("message").textContent = {
    idle: "Adjust the sample or ask VoiceOS to build your stand.",
    building: s.build?.caption,
    review: "Review the fit, then approve revision " + s.revision + ".",
    approved: "STL ready. Choose a fabrication route.",
    fulfillment: "Simulated order · " + order?.status,
    rfq: "RFQ ready for review. Download the approved STL to attach.",
    failed: s.build?.caption,
  }[s.stage];
  if (s.stage === "building" && building !== s.revision)
    runBuild(s).catch((err) => (el("message").textContent = err.message));
}
async function runBuild(s) {
  building = s.revision;
  if (!reference) {
    await queueCad(s, true);
    return;
  }
  const report = (body) =>
    api("build-result", { revision: s.revision, ...body });
  const mesh = standMesh(s.parameters);
  for (const [caption, part] of [
    [
      "Sketching the side profile",
      mesh.filter((t) => t.every((v) => v[0] === 0)),
    ],
    ["Extruding " + s.parameters.stand_width_mm + " mm", mesh],
  ]) {
    if (building !== s.revision || state.revision !== s.revision) return;
    shape = part;
    paint();
    await report({ status: "step", caption });
    await sleep(
      matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 550,
    );
  }
  if (building !== s.revision || state.revision !== s.revision) return;
  await report({
    status: "completed",
    stlBase64: btoa(String.fromCharCode(...stlBytes(mesh))),
  });
}
function queueCad(s, report) {
  cadQueue = cadQueue.then(async () => {
    if (state.revision !== s.revision) return;
    const result = (body) =>
      api("build-result", { revision: s.revision, ...body });
    try {
      const apiEngine = await engine;
      if (state.revision !== s.revision) return;
      const outstanding = [];
      const built = await buildCad(
        frame,
        apiEngine,
        s.parameters,
        s.revision,
        (caption) => {
          if (state.revision !== s.revision) return;
          el("message").textContent = caption;
          if (report)
            outstanding.push(
              result({ status: "step", caption }).catch(() => {}),
            );
        },
        report,
      );
      await Promise.all(outstanding);
      if (report && state.revision === s.revision)
        await result({ status: "completed", ...built });
    } catch (error) {
      if (state.revision !== s.revision) return;
      el("message").textContent = error.message;
      if (report)
        await result({
          status: "failed",
          caption: error.message.slice(0, 300),
        }).catch(() => {});
    }
  });
  return cadQueue;
}
function log(e) {
  const row = document.createElement("li"),
    time = document.createElement("time");
  time.textContent = new Date(e.timestamp).toLocaleTimeString([], {
    hour12: false,
  });
  row.append(
    time,
    "r" +
      e.revision +
      " · " +
      (e.data.caption ?? e.data.status ?? e.type.replaceAll(".", " ")),
  );
  el("activity").prepend(row);
  if (el("activity").children.length > 8) el("activity").lastChild.remove();
}
async function refresh() {
  show(await api("session"));
}
async function boot() {
  await refresh();
  seq = state.seq;
  feed = new EventSource("/api/events?since=" + seq);
  feed.onopen = () => (el("conn").textContent = "Studio connected");
  feed.onerror = () => (el("conn").textContent = "Reconnecting…");
  feed.onmessage = (e) => {
    const item = JSON.parse(e.data);
    if (item.seq <= seq) return;
    seq = item.seq;
    log(item);
    refresh().catch((err) => (el("message").textContent = err.message));
  };
  feed.addEventListener("reset", (e) => {
    const s = JSON.parse(e.data);
    seq = s.seq;
    state = undefined;
    recordedRevision = -1;
    building = 0;
    show(s);
  });
}
async function act(type, args) {
  try {
    show(await api("commands", { type, args }));
  } catch (err) {
    el("message").textContent = err.message;
  }
}
el("design").onsubmit = (e) => {
  e.preventDefault();
  const args = {
    device_thickness_mm: Number(el("thickness").value),
    stand_width_mm: Number(el("width").value),
    viewing_angle_deg: Number(el("angle").value),
    cable_slot: el("slot").checked,
  };
  if (state.revision && el("brief").value.trim() === state.brief)
    act("revise_design", { ...args, revision: state.revision });
  else
    act("design_object", { ...args, brief: el("brief").value, logo_text: "" });
};
function updateBuildLabel() {
  if (!state?.revision) return;
  el("build").textContent = el("brief").value.trim() === state.brief ? "Apply revision" : "Build new stand";
}
el("brief").oninput = updateBuildLabel;
el("approve").onclick = () =>
  act("approve_design", { revision: state.revision });
el("fabrication").onsubmit = (e) => {
  e.preventDefault();
  act("fabricate", {
    revision: state.revision,
    route: el("route").value,
    quantity: Number(el("qty").value),
    material: el("material").value,
    ship_to: el("dest").value,
  });
};
boot().catch((err) => (el("message").textContent = err.message));
