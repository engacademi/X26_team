// Use the same Railway origin as /api/health. Keep the browser on Vercel
// so session cookies, build events and STL downloads all use one origin.
const backend = new URL(process.env.FIK_API_URL);
if (backend.protocol !== "https:" || backend.username || backend.password)
  throw new Error("Set FIK_API_URL to the HTTPS Railway service origin.");

// The unified Studio on Railway: the page, its Next.js assets, the embedded SolidCraft editor and every
// Studio route. Vercel's own /api/health stays here. Cookies and the VoiceOS x-fik-pair header pass through.
const paths = [
  "/",
  "/_next/:path*",
  "/favicon.ico",
  "/icon.svg",
  "/solidcraft/:path*",
  "/demo/:path*",
  "/api/session",
  "/api/events",
  "/api/chat",
  "/api/commands",
  "/api/build-result",
  "/api/artifacts",
  "/api/artifacts/:path*",
];

export const config = {
  rewrites: paths.map((source) => ({ source, destination: backend.origin + source })),
};
