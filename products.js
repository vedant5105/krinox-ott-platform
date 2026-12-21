// Server-side provider proxy scaffold. Store both values as Cloudflare secrets.
// Verify current provider docs and response schema before enabling.
export async function onRequestGet({ env }) {
  if (!env.CSX_API_BASE_URL || !env.CSX_API_KEY) {
    return Response.json({ error: "Provider integration is not configured." }, { status: 503 });
  }
  const base = env.CSX_API_BASE_URL.replace(/\/+$/, "");
  const response = await fetch(`${base}/api/v1/products`, {
    headers: { "X-API-Key": env.CSX_API_KEY, "Accept": "application/json" }
  });
  return new Response(await response.text(), {
    status: response.status,
    headers: { "Content-Type": response.headers.get("Content-Type") || "application/json", "Cache-Control": "no-store" }
  });
}
