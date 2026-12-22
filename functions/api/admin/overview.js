async function verifyAdmin(request, env) {
  const token = request.headers.get("Authorization")?.replace(/^Bearer\s+/i, "");
  if (!token) return null;

  const auth = await fetch(`${env.SUPABASE_URL}/auth/v1/user`, {
    headers: {
      apikey: env.SUPABASE_SERVICE_ROLE_KEY,
      Authorization: `Bearer ${token}`
    }
  });

  if (!auth.ok) return null;
  const user = await auth.json();

  const profileRes = await fetch(
    `${env.SUPABASE_URL}/rest/v1/profiles?id=eq.${encodeURIComponent(user.id)}&select=is_admin`,
    {
      headers: {
        apikey: env.SUPABASE_SERVICE_ROLE_KEY,
        Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`
      }
    }
  );

  if (!profileRes.ok) return null;
  const profiles = await profileRes.json();

  return profiles[0]?.is_admin === true ? user : null;
}

export async function onRequestGet({ request, env }) {
  try {
    const user = await verifyAdmin(request, env);
    if (!user) {
      return Response.json({ error: "Admin access denied." }, { status: 403 });
    }

    const [walletRes, catalogRes, settingsRes] = await Promise.all([
      fetch("https://api.cssx.store/api/v1/me", {
        headers: { "X-API-Key": env.CSX_API_KEY }
      }),
      fetch("https://api.cssx.store/api/v1/products", {
        headers: { "X-API-Key": env.CSX_API_KEY }
      }),
      fetch(
        `${env.SUPABASE_URL}/rest/v1/store_settings?id=eq.true&select=markup_percent`,
        {
          headers: {
            apikey: env.SUPABASE_SERVICE_ROLE_KEY,
            Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`
          }
        }
      )
    ]);

    if (!walletRes.ok || !catalogRes.ok || !settingsRes.ok) {
      return Response.json({ error: "Could not load dashboard data." }, { status: 502 });
    }

    const wallet = await walletRes.json();
    const catalog = await catalogRes.json();
    const settings = await settingsRes.json();

    if (wallet.success !== true || !Array.isArray(catalog.services)) {
      return Response.json({ error: "Invalid reseller response." }, { status: 502 });
    }

    const services = catalog.services;
    const markup = Number(settings[0]?.markup_percent ?? 20);

    return Response.json({
      wallet_balance: wallet.wallet_balance,
      total_products: services.length,
      available_products: services.filter(p => Number(p.stock) > 0).length,
      out_of_stock: services.filter(p => Number(p.stock) <= 0).length,
      markup_percent: markup,
      synced_at: new Date().toISOString()
    }, { headers: { "Cache-Control": "no-store" } });

  } catch {
    return Response.json({ error: "Dashboard request failed." }, { status: 500 });
  }
}
