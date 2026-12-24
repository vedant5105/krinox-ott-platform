async function seal(items, env) {
  if (!env.KRINOX_DELIVERY_SECRET) throw new Error("Delivery encryption is not configured.");
  const data = new TextEncoder().encode(JSON.stringify(items));
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(env.KRINOX_DELIVERY_SECRET));
  const key = await crypto.subtle.importKey("raw", digest, {name:"AES-GCM"}, false, ["encrypt"]);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cipher = await crypto.subtle.encrypt({name:"AES-GCM",iv},key,data);
  const b64 = x => btoa(String.fromCharCode(...new Uint8Array(x)));
  return {delivery_ciphertext:b64(cipher),delivery_iv:b64(iv)};
}
async function unseal(ciphertext, ivText, env) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(env.KRINOX_DELIVERY_SECRET));
  const key = await crypto.subtle.importKey("raw", digest, {name:"AES-GCM"}, false, ["decrypt"]);
  const bytes = value => Uint8Array.from(atob(value), c => c.charCodeAt(0));
  const plain = await crypto.subtle.decrypt({name:"AES-GCM",iv:bytes(ivText)},key,bytes(ciphertext));
  return JSON.parse(new TextDecoder().decode(plain));
}
export async function onRequestPost({ request, env }) {
  try {
    if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) {
      return Response.json({ error: "Tracking is temporarily unavailable." }, { status: 503 });
    }
    const body = await request.json();
    const orderNumber = String(body.order_number || "").trim().toUpperCase();
    const email = String(body.email || "").trim().toLowerCase();
    if (!/^KX-[A-F0-9]{12}$/.test(orderNumber) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
      return Response.json({ error: "Enter a valid order number and the email used at checkout." }, { status: 400 });
    }
    const query = new URLSearchParams({
      order_number: "eq." + orderNumber,
      customer_email: "eq." + email,
      select: "order_number,product_name,quantity,total_amount,payment_status,order_status,created_at,updated_at,provider_order_id,fulfillment_status,fulfillment_message,provider_status,delivery_ciphertext,delivery_iv"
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
    if (order.payment_status === "Paid" && order.provider_order_id &&
        ["accepted","pending_activation","processing"].includes(order.fulfillment_status) && env.CSX_API_KEY) {
      try {
        const pr = await fetch("https://api.cssx.store/api/v1/order/" + encodeURIComponent(order.provider_order_id), {
          headers: {"X-API-Key":env.CSX_API_KEY}, signal:AbortSignal.timeout(12000)
        });
        const pd = await pr.json(), po = pd.order || pd;
        if (pr.ok && pd.success === true) {
          const status = String(po.status || "");
          const patch = {provider_status:status,updated_at:new Date().toISOString()};
          if (Array.isArray(po.products) && po.products.length) {
            Object.assign(patch, await seal(po.products, env));
            patch.fulfillment_status = "delivered";
            patch.fulfillment_message = "Your order items are ready.";
          } else if (status === "pending_activation") {
            patch.fulfillment_status = "pending_activation";
            patch.fulfillment_message = "Your order is being activated. Check back shortly.";
          } else if (status === "rejected") {
            patch.fulfillment_status = "failed";
            patch.fulfillment_message = "Provider rejected this order. Contact support.";
          }
          const saved = await fetch(env.SUPABASE_URL + "/rest/v1/orders?order_number=eq." + encodeURIComponent(orderNumber), {
            method:"PATCH",
            headers:{apikey:env.SUPABASE_SERVICE_ROLE_KEY,Authorization:"Bearer "+env.SUPABASE_SERVICE_ROLE_KEY,"Content-Type":"application/json"},
            body:JSON.stringify(patch)
          });
          if (saved.ok) Object.assign(order, patch);
        }
      } catch {}
    }
    if (order.delivery_ciphertext && order.delivery_iv && env.KRINOX_DELIVERY_SECRET) {
      try { order.delivery_items = await unseal(order.delivery_ciphertext, order.delivery_iv, env); } catch {}
    }
    delete order.delivery_ciphertext; delete order.delivery_iv; delete order.provider_order_id;
    return Response.json({order}, {headers:{"Cache-Control":"no-store"}});
  } catch {
    return Response.json({ error: "Tracking request failed. Please try again." }, { status: 500 });
  }
}