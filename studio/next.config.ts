import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  async rewrites() {
    // Hosted on Railway, the authenticated MySQL health check runs beside Studio on loopback.
    return process.env.FIK_HOSTED === "1" ? [{ source: "/health", destination: "http://127.0.0.1:8119/health" }] : [];
  },
};

export default nextConfig;
