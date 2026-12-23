async function isAdmin(request, env) {
  const token = request.headers.get("Authorization")?.replace(/^Bearer\s+/i, "");
  if (!token) return false;
  const auth = await fetch(`${env.SUPABASE_URL}/auth/v1/user`, {
    headers: { apikey: env.SUPABASE_SERVICE_ROLE_KEY, Authorization: `Bearer ${token}` }
  });
  if (!auth.ok) return false;
  const user = await auth.json();
  const profile = await fetch(`${env.SUPABASE_URL}/rest/v1/profiles?id=eq.${encodeURIComponent(user.id)}&select=is_admin`, {
    headers: { apikey: env.SUPABASE_SERVICE_ROLE_KEY, Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}` }
  });
  if (!profile.ok) return false;
  const rows = await profile.json();
  return rows[0]?.is_admin === true;
}

async function loadData(env) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  let catalogRes, settingsRes, overridesRes;
  try {
    [catalogRes, settingsRes, overridesRes] = await Promise.all([
      fetch("https://api.cssx.store/api/v1/products", { headers: { "X-API-Key": env.CSX_API_KEY }, signal: controller.signal }),
      fetch(`${env.SUPABASE_URL}/rest/v1/store_settings?id=eq.true&select=markup_percent`, {
        headers: { apikey: env.SUPABASE_SERVICE_ROLE_KEY, Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}` }, signal: controller.signal
      }),
      fetch(`${env.SUPABASE_URL}/rest/v1/product_price_overrides?select=product_id,selling_price`, {
        headers: { apikey: env.SUPABASE_SERVICE_ROLE_KEY, Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}` }, signal: controller.signal
      })
    ]);
  } catch (error) {
    if (error?.name === "AbortError") throw new Error("Product pricing request timed out while contacting CSxStore or Supabase.");
    throw error;
  } finally {
    clearTimeout(timer);
  }
  if (!catalogRes.ok || !settingsRes.ok || !overridesRes.ok) throw new Error("Could not load products or pricing settings. Check the product_price_overrides table.");
  const catalog = await catalogRes.json(), settings = await settingsRes.json(), overrides = await overridesRes.json();
  if (!Array.isArray(catalog.services)) throw new Error("Invalid provider catalog.");
  const markup = Number(settings[0]?.markup_percent ?? 20);
  const map = new Map(overrides.map(x => [String(x.product_id), Number(x.selling_price)]));
  const products = catalog.services.map(p => {
    const id = String(p.service_id), cost = Number(p.price);
    const standard = Number((cost * (1 + markup / 100)).toFixed(2));
    const custom = map.has(id) ? map.get(id) : null;
    return { id, name: p.name, provider_cost: cost, default_price: standard, custom_price: custom, selling_price: custom ?? standard, currency: "USD", stock: Number(p.stock ?? 0) };
  });
  return { products, markup_percent: markup };
}

export async function onRequestGet({ request, env }) {
  try {
    if (!await isAdmin(request, env)) return Response.json({ error: "Admin access denied." }, { status: 403 });
    return Response.json(await loadData(env), { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return Response.json({ error: e.message || "Could not load product prices." }, { status: 502 });
  }
}

export async function onRequestPost({ request, env }) {
  try {
    if (!await isAdmin(request, env)) return Response.json({ error: "Admin access denied." }, { status: 403 });
    const body = await request.json();
    const id = String(body.product_id || "").trim();
    if (!id || id.length > 80) return Response.json({ error: "Choose a valid product." }, { status: 400 });
    const { products } = await loadData(env);
    const product = products.find(p => p.id === id);
    if (!product) return Response.json({ error: "Product not found in the live catalog." }, { status: 404 });
    const headers = {
      apikey: env.SUPABASE_SERVICE_ROLE_KEY,
      Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
      "Content-Type": "application/json",
      Prefer: "resolution=merge-duplicates,return=representation"
    };
    if (body.reset === true) {
      const del = await fetch(`${env.SUPABASE_URL}/rest/v1/product_price_overrides?product_id=eq.${encodeURIComponent(id)}`, { method: "DELETE", headers });
      if (!del.ok) return Response.json({ error: "Could not reset custom price.", details: await del.text() }, { status: 500 });
      return Response.json({ success: true, message: "Product restored to global markup price." });
    }
    const price = Number(body.selling_price);
    if (!Number.isFinite(price) || price < product.provider_cost || price > 1000000) {
      return Response.json({ error: `Enter a price between provider cost ($${product.provider_cost.toFixed(2)}) and $1,000,000.` }, { status: 400 });
    }
    const save = await fetch(`${env.SUPABASE_URL}/rest/v1/product_price_overrides`, {
      method: "POST", headers,
      body: JSON.stringify({ product_id: id, selling_price: Number(price.toFixed(2)), updated_at: new Date().toISOString() })
    });
    if (!save.ok) return Response.json({ error: "Could not save custom price.", details: await save.text() }, { status: 500 });
    return Response.json({ success: true, product_id: id, selling_price: Number(price.toFixed(2)) });
  } catch (e) {
    return Response.json({ error: e.message || "Product price update failed." }, { status: 500 });
  }
}
