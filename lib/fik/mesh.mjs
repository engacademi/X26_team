import { createHash } from "node:crypto";
import { check } from "./validation.mjs";

export function inspectStl(base64) {
  check(
    typeof base64 === "string" &&
      base64.length > 0 &&
      base64.length <= 6_000_000 &&
      base64.length % 4 === 0 &&
      /^[A-Za-z0-9+/]+={0,2}$/.test(base64),
    "Provide an STL encoded as base64.",
  );
  const bytes = Buffer.from(base64, "base64");
  const min = [Infinity, Infinity, Infinity],
    max = [-Infinity, -Infinity, -Infinity];
  let volume6 = 0,
    facets = 0;
  function triangle(a, b, c) {
    for (const v of [a, b, c])
      v.forEach((n, i) => {
        check(Number.isFinite(n) && Math.abs(n) < 1e6, "Invalid STL vertex.");
        min[i] = Math.min(n, min[i]);
        max[i] = Math.max(n, max[i]);
      });
    volume6 +=
      a[0] * (b[1] * c[2] - b[2] * c[1]) +
      a[1] * (b[2] * c[0] - b[0] * c[2]) +
      a[2] * (b[0] * c[1] - b[1] * c[0]);
    facets++;
  }
  if (bytes.length >= 84 && 84 + bytes.readUInt32LE(80) * 50 === bytes.length) {
    for (let offset = 84; offset < bytes.length; offset += 50) {
      const vertex = (i) =>
        [0, 4, 8].map((k) => bytes.readFloatLE(offset + 12 + i * 12 + k));
      triangle(vertex(0), vertex(1), vertex(2));
    }
  } else {
    const content = bytes.toString("ascii").trim();
    check(
      /^solid\b/i.test(content) && /\bendsolid\b[^\r\n]*$/i.test(content),
      "Invalid STL file.",
    );
    let vertices = [];
    for (const match of content.matchAll(
      /^\s*vertex\s+(\S+)\s+(\S+)\s+(\S+)\s*$/gim,
    )) {
      vertices.push(match.slice(1, 4).map(Number));
      if (vertices.length === 3) {
        triangle(...vertices);
        vertices = [];
      }
    }
    check(vertices.length === 0, "Incomplete STL facet.");
  }
  const volumeMm3 = Math.abs(volume6) / 6;
  check(
    facets >= 4 && volumeMm3 > 0 && max.every((n, i) => n > min[i]),
    "STL must enclose a measurable volume.",
  );
  return {
    bytes,
    stats: {
      triangles: facets,
      boundsMm: max.map((n, i) => n - min[i]),
      volumeMm3,
    },
    sha256: createHash("sha256").update(bytes).digest("hex"),
  };
}
