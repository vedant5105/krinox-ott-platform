export async function onRequestGet({ env }) {
  const headers = {
    "Content-Type": "application/json",
    "Cache-Control": "no-store"
  };

  try {
    const url = env.SUPABASE_URL;
    const key = env.SUPABASE_SERVICE_ROLE_KEY;

    if (!url || !key) {
      return Response.json(
        { error: "Database configuration missing" },
        { status: 500, headers }
      );
    }

    const endpoint =
      `${url.replace(/\/$/, "")}/rest/v1/products` +
      "?select=id,name,category,description,selling_price" +
      "&is_active=eq.true&order=id.asc";

    const response = await fetch(endpoint, {
      headers: {
        apikey: key,
        Authorization: `Bearer ${key}`
      }
    });

    if (!response.ok) {
      return Response.json(
        { error: "Could not load products" },
        { status: 502, headers }
      );
    }

    const products = await response.json();

    return Response.json(
      { products },
      { status: 200, headers }
    );

  } catch (error) {
    return Response.json(
      { error: "Server error loading products" },
      { status: 500, headers }
    );
  }
}
