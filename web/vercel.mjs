// Use the same Railway origin as /api/health. Keep the browser on Vercel
// so session cookies, build events and STL downloads all use one origin.
const backend = new URL(process.env.FIK_API_URL);
if (backend.protocol !== "https:" || backend.username || backend.password)
  throw new Error("Set FIK_API_URL to the HTTPS Railway service origin.");

const paths = [
  "/",
  "/rehearsal/:path*",
  "/solidcraft/:path*",
  "/api/session",
  "/api/events",
  "/api/commands",
  "/api/build-result",
  "/api/artifacts/:path*",
];

export const config = {
  rewrites: paths.map((source) => ({ source, destination: backend.origin + source })),
};
