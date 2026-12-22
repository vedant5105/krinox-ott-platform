

export async function onRequestGet({ request, env }) {
  const headers = {
    "Content-Type": "application/json",
    "Cache-Control": "no-store"
  };

  const fail = (message, status) =>
    new Response(JSON.stringify({ error: message }), {
      status,
      headers
    });

  const token = request.headers.get("Authorization")?.replace(/^Bearer\s+/i, "");

  if (!token) return fail("Please sign in.", 401);

  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY || !env.CSX_API_KEY) {
    return fail("Server configuration is incomplete.", 503);
  }

  try {
    const authResponse = await fetch(
      `${env.SUPABASE_URL}/auth/v1/user`,
      {
        headers: {
          apikey: env.SUPABASE_SERVICE_ROLE_KEY,
          Authorization: `Bearer ${token}`
        }
      }
    );

    if (!authResponse.ok) return fail("Invalid login session.", 401);

    const user = await authResponse.json();

    const profileResponse = await fetch(
      `${env.SUPABASE_URL}/rest/v1/profiles?id=eq.${encodeURIComponent(user.id)}&select=is_admin`,
      {
        headers: {
          apikey: env.SUPABASE_SERVICE_ROLE_KEY,
          Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`
        }
      }
    );

    if (!profileResponse.ok) return fail("Could not verify admin access.", 403);

    const profiles = await profileResponse.json();

    if (!profiles[0] || profiles[0].is_admin !== true) {
      return fail("Admin access required.", 403);
    }

    const [walletResponse, catalogResponse] = await Promise.all([
      fetch("https://api.cssx.store/api/v1/me", {
        headers: { "X-API-Key": env.CSX_API_KEY }
      }),
      fetch("https://api.cssx.store/api/v1/products", {
        headers: { "X-API-Key": env.CSX_API_KEY }
      })
    ]);

    if (!walletResponse.ok || !catalogResponse.ok) {
      return fail("Reseller API is temporarily unavailable.", 502);
    }

    const wallet = await walletResponse.json();
    const catalog = await catalogResponse.json();

    if (!wallet.success || !Array.isArray(catalog.services)) {
      return fail("Unexpected reseller API response.", 502);
    }

    const services = catalog.services;
    const inStock = services.filter(s => Number(s.stock) > 0).length;

    return new Response(JSON.stringify({
      wallet_balance: wallet.wallet_balance,
      currency: "USD",
      total_products: services.length,
      in_stock: inStock,
      out_of_stock: services.length - inStock,
      markup_percent: 20,
      synced_at: new Date().toISOString()
    }), { status: 200, headers });

  } catch {
    return fail("Unable to load admin overview.", 502);
  }
}
