// Small parametric reference mesh for exercising the browser build-result contract.
export function standMesh(p) {
  const width = p.stand_width_mm;
  const heel = 5 + p.device_thickness_mm;
  const run = 76 / Math.tan((p.viewing_angle_deg * Math.PI) / 180);
  const stations = p.cable_slot
    ? [0, width / 2 - 6, width / 2 + 6, width]
    : [0, width];
  const faces = new Map();
  function boundary(points) {
    const key = points
      .map((v) => v.join(","))
      .sort()
      .join("|");
    if (faces.has(key)) faces.delete(key);
    else faces.set(key, points);
  }
  function prism(x, end, profile) {
    const a = profile.map(([y, z]) => [x, y, z]),
      b = profile.map(([y, z]) => [end, y, z]);
    boundary([...a].reverse());
    boundary(b);
    for (let i = 0; i < a.length; i++) {
      const j = (i + 1) % a.length;
      boundary([a[i], a[j], b[j], b[i]]);
    }
  }
  const rect = (a, b, z, h) => [
    [a, z],
    [b, z],
    [b, h],
    [a, h],
  ];
  for (let i = 1; i < stations.length; i++) {
    const extrude = (shape) => prism(stations[i - 1], stations[i], shape);
    const edges = [0, 4, heel, heel + 4, 72];
    for (let k = 1; k < edges.length; k++)
      extrude(rect(edges[k - 1], edges[k], 0, 4));
    extrude(rect(0, 4, 4, 7));
    if (!p.cable_slot || i !== 2) extrude(rect(0, 4, 7, 16));
    extrude([
      [heel, 4],
      [heel + 4, 4],
      [heel + 4 + run, 80],
      [heel + run, 80],
    ]);
  }
  return [...faces.values()].flatMap(([a, b, c, d]) => [
    [a, b, c],
    [a, c, d],
  ]);
}
export function normal([a, b, c]) {
  const u = b.map((v, i) => v - a[i]),
    v = c.map((n, i) => n - a[i]);
  const n = [
    u[1] * v[2] - u[2] * v[1],
    u[2] * v[0] - u[0] * v[2],
    u[0] * v[1] - u[1] * v[0],
  ];
  const length = Math.hypot(...n);
  return n.map((x) => x / length);
}
export function stlBytes(mesh) {
  const bytes = new Uint8Array(84 + mesh.length * 50);
  const view = new DataView(bytes.buffer);
  view.setUint32(80, mesh.length, true);
  mesh.forEach((t, i) =>
    [...normal(t), ...t.flat()].forEach((v, j) =>
      view.setFloat32(84 + i * 50 + j * 4, v, true),
    ),
  );
  return bytes;
}
