const BASE_URL = "https://api.cssx.store";

export async function onRequestGet({ request, env }) {
  if (!env.CSX_API_KEY) {
    return Response.json(
      { error: "Reseller API key is not configured." },
      { status: 503 }
    );
  }

  // Cache the live catalog for five minutes.
  const cache = caches.default;
  const cacheKey = new Request(
    new URL("/api/products", request.url).toString()
  );

  const cached = await cache.match(cacheKey);
  if (cached) return cached;

  try {
    const response = await fetch(`${BASE_URL}/api/v1/products`, {
      headers: {
        "X-API-Key": env.CSX_API_KEY,
        "Accept": "application/json"
      }
    });

    if (!response.ok) {
      return Response.json(
        { error: "Reseller catalog is temporarily unavailable." },
        { status: 502 }
      );
    }

    const data = await response.json();

    if (!Array.isArray(data.services)) {
      return Response.json(
        { error: "Invalid reseller catalog response." },
        { status: 502 }
      );
    }

    const markup = 1.20;

    const products = data.services.map(service => {
      const cost = Number(service.price);
      const stock = Number(service.stock ?? 0);

      return {
        id: String(service.service_id),
        provider_service_id: String(service.service_id),
        name: service.name,
        description: service.description || "",
        category: service.type || "Digital service",
        selling_price: Number((cost * markup).toFixed(2)),
        currency: "USD",
        stock_quantity: stock,
        stock_status: stock > 0 ? "In stock" : "Out of stock",
        activation_type: service.manual_activation
          ? "Manual"
          : service.type === "activation"
            ? "Auto"
            : "Standard",
        requires_activation_email:
          Boolean(service.requires_activation_email),
        max_quantity: service.max_quantity ?? null
      };
    });

    const result = Response.json(
      { products, synced_at: new Date().toISOString() },
      {
        headers: {
          "Cache-Control": "public, max-age=300"
        }
      }
    );

    await cache.put(cacheKey, result.clone());
    return result;

  } catch {
    return Response.json(
      { error: "Unable to connect to reseller API." },
      { status: 502 }
    );
  }
}
