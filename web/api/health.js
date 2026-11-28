export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).end();
  }
  const { FIK_API_URL, FIK_SERVICE_TOKEN } = process.env;
  if (!FIK_API_URL || !FIK_SERVICE_TOKEN) {
    return res.status(503).json({ error: "Vercel configuration missing" });
  }
  try {
    const endpoint = new URL("/health", FIK_API_URL);
    if (endpoint.protocol !== "https:") throw new Error("HTTPS required");
    const upstream = await fetch(endpoint, {
      headers: { Authorization: `Bearer ${FIK_SERVICE_TOKEN}` },
      redirect: "error",
      signal: AbortSignal.timeout(10000),
    });
    if (upstream.status === 401) {
      return res.status(502).json({ error: "Railway rejected the service token" });
    }
    if (!upstream.ok || (await upstream.json()).database !== "ok") {
      return res.status(503).json({ error: "Railway health check failed" });
    }
    return res.status(200).json({ railway: "ok", database: "ok" });
  } catch {
    return res.status(502).json({ error: "Railway API unreachable" });
  }
}
