// Public catalog endpoint. Implement a Supabase query that returns active products only.
// Never expose purchase_cost, margins, API keys, or admin-only fields.
export async function onRequestGet() {
  return Response.json({ products: [], setup: "Connect Supabase and implement the public catalog query." }, {
    headers: { "Cache-Control": "no-store" }
  });
}
