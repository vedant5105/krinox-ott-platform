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
    if (b.payment_status !== undefined) { if (!["Pending","Paid","Failed"].includes(b.payment_status)) return Response.json({ error: "Invalid payment status." }, { status: 400 }); patch.payment_status = b.payment_status; }
    if (b.order_status !== undefined) { if (!["Pending","Processing","Completed","Cancelled"].includes(b.order_status)) return Response.json({ error: "Invalid order status." }, { status: 400 }); patch.order_status = b.order_status; }
    if (!Object.keys(patch).length) return Response.json({ error: "No changes supplied." }, { status: 400 });
    patch.updated_at = new Date().toISOString();
    const base = env.SUPABASE_URL + "/rest/v1/orders?id=eq." + id;
    const r = await fetch(base,{method:"PATCH",headers:{apikey:env.SUPABASE_SERVICE_ROLE_KEY,Authorization:"Bearer "+env.SUPABASE_SERVICE_ROLE_KEY,"Content-Type":"application/json",Prefer:"return=representation"},body:JSON.stringify(patch)});
    if(!r.ok)return Response.json({error:"Could not update order.",details:await r.text()},{status:502});
    let rows=await r.json();if(!rows.length)return Response.json({error:"Order not found."},{status:404});
    let order=rows[0],fulfillment=null;
    if(b.payment_status==="Paid"&&["not_started","failed"].includes(order.fulfillment_status)){
      if(!env.CSX_API_KEY)return Response.json({success:true,order,warning:"CSxStore API key is missing; fulfillment was not started."});
      if(!order.provider_service_id)return Response.json({success:true,order,warning:"No provider service ID is stored for this order; it was not submitted."});
      const claim=await fetch(base+"&fulfillment_status=in.(not_started,failed)",{method:"PATCH",headers:{apikey:env.SUPABASE_SERVICE_ROLE_KEY,Authorization:"Bearer "+env.SUPABASE_SERVICE_ROLE_KEY,"Content-Type":"application/json",Prefer:"return=representation"},body:JSON.stringify({fulfillment_status:"processing",fulfillment_message:"Submitting to CSxStore.",updated_at:new Date().toISOString()})});
      if(!claim.ok)return Response.json({error:"Payment saved, but fulfillment could not be claimed.",details:await claim.text()},{status:502});
      const claimed=await claim.json();
      if(claimed.length){
        const key="KX-"+String(order.order_number||order.id).replace(/[^A-Za-z0-9_-]/g,"").slice(0,100);
        let data=null;
        try{
          const pr=await fetch("https://api.cssx.store/api/v1/order",{method:"POST",headers:{"X-API-Key":env.CSX_API_KEY,"Content-Type":"application/json","Idempotency-Key":key},body:JSON.stringify({service_id:String(order.provider_service_id),quantity:Number(order.quantity),external_order_id:key,...(order.activation_email_required?{activation_email:order.customer_email}:{})})});
          data=await pr.json();
          if(!pr.ok||data.success!==true)fulfillment={status:data.pending_approval===true?"pending_approval":"failed",message:data.pending_approval===true?"Provider requires approval before processing.":"CSxStore did not accept the order. Check provider status before retrying."};
          else fulfillment={status:"accepted",message:"CSxStore accepted the order. Delivery may still be pending.",provider_order_id:String(data.order_id||data.internal_order_id||"")};
        }catch{fulfillment={status:"failed",message:"Provider response unavailable. A retry uses the same idempotency key."};}
        const fields={fulfillment_status:fulfillment.status,fulfillment_message:fulfillment.message,updated_at:new Date().toISOString()};
        if(fulfillment.provider_order_id)fields.provider_order_id=fulfillment.provider_order_id;
        if(fulfillment.status==="accepted"&&order.order_status==="Pending")fields.order_status="Processing";
        const saved=await fetch(base,{method:"PATCH",headers:{apikey:env.SUPABASE_SERVICE_ROLE_KEY,Authorization:"Bearer "+env.SUPABASE_SERVICE_ROLE_KEY,"Content-Type":"application/json",Prefer:"return=representation"},body:JSON.stringify(fields)});
        if(!saved.ok)return Response.json({error:"Provider request was made but its result could not be saved. Do not create a separate provider order; retry only through this same admin action.",details:await saved.text()},{status:502});
        rows=await saved.json();order=rows[0]||order;
      }
    }
    return Response.json({success:true,order,fulfillment},{headers:{"Cache-Control":"no-store"}});
  }catch{return Response.json({error:"Order update failed."},{status:500});}
}