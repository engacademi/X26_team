// Use the same Railway origin as /api/health. Keep the browser on Vercel
// so session cookies, build events and STL downloads all use one origin.
const backend = new URL(process.env.FIK_API_URL);
if (backend.protocol !== "https:" || backend.username || backend.password)
  throw new Error("Set FIK_API_URL to the HTTPS Railway service origin.");

// Everything except Vercel's own /api/health function goes to the unified Studio on Railway: the page,
// /solidcraft, /health and every Studio route (/api/session, /api/events, /api/chat, /api/commands,
// /api/build-result, /api/artifacts). Cookies and the VoiceOS x-fik-pair header pass through unchanged.
export const config = {
  rewrites: [
    { source: "/", destination: backend.origin + "/" },
    { source: "/:path((?!api/health$).*)", destination: backend.origin + "/:path" },
  ],
};
