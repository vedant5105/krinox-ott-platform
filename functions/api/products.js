export async function onRequestGet({ request, env }) {
  const cacheKey = new Request(new URL("/api/products?catalog-cache=v4", request.url).toString(), { method: "GET" });
  const cache = caches.default;
  try {
    const cached = await cache.match(cacheKey);
    if (cached) return cached;

    if (!env.CSX_API_KEY || !env.SUPABASE_SERVICE_ROLE_KEY || !env.SUPABASE_URL) {
      return Response.json({ error: "Server configuration missing." }, { status: 503 });
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 12000);
    let catalogRes, settingsRes;
    try {
      [catalogRes, settingsRes] = await Promise.all([
        fetch("https://api.cssx.store/api/v1/products", {
          headers: { "X-API-Key": env.CSX_API_KEY },
          signal: controller.signal
        }),
        fetch(
          `${env.SUPABASE_URL}/rest/v1/store_settings?id=eq.true&select=markup_percent`,
          {
            headers: {
              apikey: env.SUPABASE_SERVICE_ROLE_KEY,
              Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`
            },
            signal: controller.signal
          }
        )
      ]);
    } finally {
      clearTimeout(timeout);
    }

    if (!catalogRes.ok || !settingsRes.ok) {
      return Response.json({ error: "Catalog temporarily unavailable. Please retry shortly." }, { status: 502 });
    }

    const catalog = await catalogRes.json();
    const settings = await settingsRes.json();
    const overridesRes = await fetch(`${env.SUPABASE_URL}/rest/v1/product_price_overrides?select=product_id,selling_price`, {
      headers: { apikey: env.SUPABASE_SERVICE_ROLE_KEY, Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}` }
    });
    let overrides = [];
    if (overridesRes.ok) {
      overrides = await overridesRes.json();
    } else {
      const overrideError = await overridesRes.text();
      // A missing optional overrides table must not take the entire public catalogue offline.
      // In that case, use the global markup until the table is created.
      let errorCode = "";
      try { errorCode = JSON.parse(overrideError).code || ""; } catch {}
      if (!["42P01", "PGRST205"].includes(errorCode)) {
        return Response.json({ error: "Product pricing temporarily unavailable. " + (errorCode || "Database request failed.") }, { status: 502, headers: { "Cache-Control": "no-store" } });
      }
    }
    const customPrices = new Map(overrides.map(x => [String(x.product_id), Number(x.selling_price)]));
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
        selling_price: customPrices.has(String(service.service_id)) ? customPrices.get(String(service.service_id)) : Number((cost * (1 + markup / 100)).toFixed(2)),
        currency: "USD",
        stock_quantity: stock,
        stock_status: stock > 0 ? "In stock" : "Out of stock",
        activation_type: service.manual_activation ? "Manual" : service.type === "activation" ? "Auto" : "Standard",
        requires_activation_email: Boolean(service.requires_activation_email),
        max_quantity: service.max_quantity ?? null
      };
    });

    const response = Response.json(
      { products, markup_percent: markup, synced_at: new Date().toISOString() },
      { headers: { "Cache-Control": "public, max-age=30, s-maxage=60, stale-while-revalidate=300" } }
    );
    await cache.put(cacheKey, response.clone());
    return response;
  } catch (error) {
    const message = error?.name === "AbortError"
      ? "The service provider is taking too long to respond. Please retry shortly."
      : "Unable to load catalog. Please retry shortly.";
    return Response.json({ error: message }, { status: 502, headers: { "Cache-Control": "no-store" } });
  }
}
