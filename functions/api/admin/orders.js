async function verifyAdmin(request, env) {
  const token = request.headers.get("Authorization")?.replace(/^Bearer\s+/i, "");
  if (!token) return null;
  const auth = await fetch(env.SUPABASE_URL + "/auth/v1/user", {
    headers: { apikey: env.SUPABASE_SERVICE_ROLE_KEY, Authorization: "Bearer " + token }
  });
  if (!auth.ok) return null;
  const user = await auth.json();
  const p = await fetch(env.SUPABASE_URL + "/rest/v1/profiles?id=eq." + encodeURIComponent(user.id) + "&select=is_admin", {
    headers: { apikey: env.SUPABASE_SERVICE_ROLE_KEY, Authorization: "Bearer " + env.SUPABASE_SERVICE_ROLE_KEY }
  });
  if (!p.ok) return null;
  const rows = await p.json();
  return rows[0]?.is_admin === true ? user : null;
}
export async function onRequestGet({ request, env }) {
  try {
    if (!await verifyAdmin(request, env)) return Response.json({ error: "Admin access denied." }, { status: 403 });
    const r = await fetch(env.SUPABASE_URL + "/rest/v1/orders?select=*&order=created_at.desc&limit=200", {
      headers: { apikey: env.SUPABASE_SERVICE_ROLE_KEY, Authorization: "Bearer " + env.SUPABASE_SERVICE_ROLE_KEY }
    });
    if (!r.ok) return Response.json({ error: "Could not load orders.", details: await r.text() }, { status: 502 });
    const orders=await r.json();
    await Promise.all(orders.map(async o=>{if(!o.payment_proof_path)return;o.payment_proof_url=null;const sr=await fetch(env.SUPABASE_URL+"/storage/v1/object/sign/payment-proofs/"+o.payment_proof_path,{method:"POST",headers:{apikey:env.SUPABASE_SERVICE_ROLE_KEY,Authorization:"Bearer "+env.SUPABASE_SERVICE_ROLE_KEY,"Content-Type":"application/json"},body:JSON.stringify({expiresIn:3600})});if(sr.ok){const signed=await sr.json();o.payment_proof_url=env.SUPABASE_URL+"/storage/v1"+signed.signedURL;}}));
    return Response.json({ orders }, { headers: { "Cache-Control": "no-store" } });
  } catch { return Response.json({ error: "Orders request failed." }, { status: 500 }); }
}
export async function onRequestPatch({ request, env }) {
  try {
    if (!await verifyAdmin(request, env)) return Response.json({ error: "Admin access denied." }, { status: 403 });
    const b = await request.json(), id = Number(b.id), patch = {};
    if (!Number.isInteger(id) || id < 1) return Response.json({ error: "Valid order ID required." }, { status: 400 });
    if (b.payment_status !== undefined) {
      if (!["Pending","Paid","Failed"].includes(b.payment_status)) return Response.json({ error: "Invalid payment status." }, { status: 400 });
      patch.payment_status = b.payment_status;
    }
    if (b.order_status !== undefined) {
      if (!["Pending","Processing","Completed","Cancelled"].includes(b.order_status)) return Response.json({ error: "Invalid order status." }, { status: 400 });
      patch.order_status = b.order_status;
    }
    if (!Object.keys(patch).length) return Response.json({ error: "No changes supplied." }, { status: 400 });
    patch.updated_at = new Date().toISOString();
    const r = await fetch(env.SUPABASE_URL + "/rest/v1/orders?id=eq." + id, {
      method: "PATCH",
      headers: { apikey: env.SUPABASE_SERVICE_ROLE_KEY, Authorization: "Bearer " + env.SUPABASE_SERVICE_ROLE_KEY, "Content-Type": "application/json", Prefer: "return=representation" },
      body: JSON.stringify(patch)
    });
    if (!r.ok) return Response.json({ error: "Could not update order.", details: await r.text() }, { status: 502 });
    const rows = await r.json();
    if (!rows.length) return Response.json({ error: "Order not found." }, { status: 404 });
    return Response.json({ success: true, order: rows[0] }, { headers: { "Cache-Control": "no-store" } });
  } catch { return Response.json({ error: "Order update failed." }, { status: 500 }); }
}