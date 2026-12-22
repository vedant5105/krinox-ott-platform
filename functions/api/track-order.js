export async function onRequestPost({ request, env }) {
  try {
    if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) {
      return Response.json({ error: "Tracking is temporarily unavailable." }, { status: 503 });
    }
    const body = await request.json();
    const orderNumber = String(body.order_number || "").trim().toUpperCase();
    const email = String(body.email || "").trim().toLowerCase();
    if (!/^KX-[A-F0-9]{12}$/.test(orderNumber) || !/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(email) || email.length > 254) {
      return Response.json({ error: "Enter a valid order number and the email used at checkout." }, { status: 400 });
    }
    const query = new URLSearchParams({
      order_number: "eq." + orderNumber,
      customer_email: "eq." + email,
      select: "order_number,product_name,quantity,total_amount,payment_status,order_status,created_at,updated_at"
    });
    const response = await fetch(env.SUPABASE_URL + "/rest/v1/orders?" + query.toString(), {
      headers: {
        apikey: env.SUPABASE_SERVICE_ROLE_KEY,
        Authorization: "Bearer " + env.SUPABASE_SERVICE_ROLE_KEY
      }
    });
    if (!response.ok) return Response.json({ error: "Could not check this order right now." }, { status: 502 });
    const rows = await response.json();
    if (!rows.length) return Response.json({ error: "No matching order found. Check your order number and checkout email." }, { status: 404 });
    const order = rows[0];
    return Response.json({ order }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json({ error: "Tracking request failed. Please try again." }, { status: 500 });
  }
}