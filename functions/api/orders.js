export async function onRequestPost({ request, env }) {
  try {
    if (!env.CSX_API_KEY || !env.SUPABASE_SERVICE_ROLE_KEY || !env.SUPABASE_URL) {
      return Response.json({ error: "Server configuration missing." }, { status: 503 });
    }
    const body = await request.json();
    const name = String(body.customer_name || "").trim();
    const email = String(body.customer_email || "").trim().toLowerCase();
    const productId = String(body.product_id || "").trim();
    const whatsapp = String(body.customer_whatsapp || "").trim();
    const paymentMethod = String(body.payment_method || "").trim();
    const transactionId = String(body.transaction_id || "").trim();
    const quantity = Number(body.quantity);

    if (name.length < 2 || name.length > 100) return Response.json({ error: "Enter your name (2–100 characters)." }, { status: 400 });
    if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return Response.json({ error: "Enter a valid email address." }, { status: 400 });
    if (whatsapp.length < 6 || whatsapp.length > 30) return Response.json({ error: "Enter a valid WhatsApp number." }, { status: 400 });
    if (!["FamPay", "USDT (BEP-20)"].includes(paymentMethod)) return Response.json({ error: "Choose a valid payment method." }, { status: 400 });
    if (!transactionId || transactionId.length > 120) return Response.json({ error: "Enter your transaction ID / UTR." }, { status: 400 });
    if (!productId || productId.length > 80) return Response.json({ error: "Choose a valid product." }, { status: 400 });
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 10) return Response.json({ error: "Quantity must be between 1 and 10." }, { status: 400 });

    const [catalogRes, settingsRes] = await Promise.all([
      fetch("https://api.cssx.store/api/v1/products", { headers: { "X-API-Key": env.CSX_API_KEY } }),
      fetch(env.SUPABASE_URL + "/rest/v1/store_settings?id=eq.true&select=markup_percent", {
        headers: { apikey: env.SUPABASE_SERVICE_ROLE_KEY, Authorization: "Bearer " + env.SUPABASE_SERVICE_ROLE_KEY }
      })
    ]);
    if (!catalogRes.ok || !settingsRes.ok) return Response.json({ error: "Could not verify current product price and availability. Please try again." }, { status: 502 });

    const catalog = await catalogRes.json();
    const settings = await settingsRes.json();
    const service = catalog.services?.find(x => String(x.service_id) === productId);
    if (!service) return Response.json({ error: "This product is no longer available." }, { status: 409 });

    const cost = Number(service.price);
    const stock = Number(service.stock ?? 0);
    const markup = Number(settings[0]?.markup_percent ?? 20);
    const maxQty = Math.min(10, Number(service.max_quantity ?? 10));
    if (!Number.isFinite(cost) || cost < 0 || stock < quantity || quantity > maxQty) {
      return Response.json({ error: "Insufficient stock or quantity exceeds the current product limit." }, { status: 409 });
    }

    const unitPrice = Number((cost * (1 + markup / 100)).toFixed(2));
    const total = Number((unitPrice * quantity).toFixed(2));
    const orderNumber = "KX-" + crypto.randomUUID().replace(/-/g, "").slice(0, 12).toUpperCase();

    const insert = await fetch(env.SUPABASE_URL + "/rest/v1/orders", {
      method: "POST",
      headers: {
        apikey: env.SUPABASE_SERVICE_ROLE_KEY,
        Authorization: "Bearer " + env.SUPABASE_SERVICE_ROLE_KEY,
        "Content-Type": "application/json",
        Prefer: "return=representation"
      },
      body: JSON.stringify({
        order_number: orderNumber,
        customer_name: name,
        customer_email: email,
        customer_whatsapp: whatsapp,
        payment_method: paymentMethod,
        transaction_id: transactionId,
        product_name: service.name,
        quantity,
        total_amount: total,
        payment_status: "Pending",
        order_status: "Pending"
      })
    });
    if (!insert.ok) return Response.json({ error: "Could not create your order. Please try again.", details: await insert.text() }, { status: 502 });
    return Response.json({
      success: true,
      order_number: orderNumber,
      total_amount: total,
      currency: "USD",
      payment_status: "Pending",
      message: "Order request saved. Verify payment manually."
    }, { status: 201, headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json({ error: "Order request failed. Please try again." }, { status: 500 });
  }
}