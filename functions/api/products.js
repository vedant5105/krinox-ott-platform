export async function onRequestGet({ request, env }) {
  try {
    if (!env.CSX_API_KEY || !env.SUPABASE_SERVICE_ROLE_KEY || !env.SUPABASE_URL) {
      return Response.json({ error: "Server configuration missing." }, { status: 503 });
    }

    const [catalogRes, settingsRes] = await Promise.all([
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

    if (!catalogRes.ok || !settingsRes.ok) {
      return Response.json({ error: "Catalog temporarily unavailable." }, { status: 502 });
    }

    const catalog = await catalogRes.json();
    const settings = await settingsRes.json();

    if (!Array.isArray(catalog.services)) {
      return Response.json({ error: "Invalid catalog response." }, { status: 502 });
    }

    const markup = Number(settings[0]?.markup_percent ?? 20);

    const products = catalog.services.map(service => {
      const cost = Number(service.price);
      const stock = Number(service.stock ?? 0);

      return {
        id: String(service.service_id),
        provider_service_id: String(service.service_id),
        name: service.name,
        description: service.description || "",
        category: service.type || "Digital service",
        selling_price: Number((cost * (1 + markup / 100)).toFixed(2)),
        currency: "USD",
        stock_quantity: stock,
        stock_status: stock > 0 ? "In stock" : "Out of stock",
        activation_type: service.manual_activation
          ? "Manual"
          : service.type === "activation" ? "Auto" : "Standard",
        requires_activation_email: Boolean(service.requires_activation_email),
        max_quantity: service.max_quantity ?? null
      };
    });

    return Response.json(
      { products, markup_percent: markup, synced_at: new Date().toISOString() },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch {
    return Response.json({ error: "Unable to load catalog." }, { status: 502 });
  }
}
