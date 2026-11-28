import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  async headers() {
    // Vercel proxies this page from Railway and would otherwise keep the prerendered HTML for a year,
    // hiding every later Railway deploy. Next overwrites Cache-Control, so use Vercel's own header.
    return [{ source: "/", headers: [{ key: "Vercel-CDN-Cache-Control", value: "no-store" }] }];
  },
  async rewrites() {
    // Hosted on Railway, the authenticated MySQL health check runs beside Studio on loopback.
    return process.env.FIK_HOSTED === "1" ? [{ source: "/health", destination: "http://127.0.0.1:8119/health" }] : [];
  },
};

export default nextConfig;
