async function encryptDelivery(items, env) {
  if (!env.KRINOX_DELIVERY_SECRET) throw new Error("Set KRINOX_DELIVERY_SECRET before enabling delivery.");
  const bytes = new TextEncoder().encode(JSON.stringify(items));
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(env.KRINOX_DELIVERY_SECRET));
  const key = await crypto.subtle.importKey("raw", digest, {name:"AES-GCM"}, false, ["encrypt"]);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cipher = await crypto.subtle.encrypt({name:"AES-GCM",iv}, key, bytes);
  const b64 = x => btoa(String.fromCharCode(...new Uint8Array(x)));
  return {delivery_ciphertext:b64(cipher),delivery_iv:b64(iv)};
}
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
    const r = await fetch(env.SUPABASE_URL + "/rest/v1/orders?select=id,order_number,customer_name,customer_email,customer_whatsapp,product_name,quantity,total_amount,payment_method,transaction_id,payment_proof_path,payment_status,order_status,created_at,updated_at,provider_service_id,provider_order_id,activation_email_required,fulfillment_status,fulfillment_message,provider_status&order=created_at.desc&limit=200", {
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
    if(b.payment_status==="Paid"&&(["not_started","failed"].includes(order.fulfillment_status)||(order.fulfillment_status==="accepted"&&!order.provider_order_id))){
      if(!env.CSX_API_KEY)return Response.json({success:true,order,warning:"CSxStore API key is missing; fulfillment was not started."});
      if(!env.KRINOX_DELIVERY_SECRET)return Response.json({success:true,order,warning:"Delivery encryption secret is missing; provider order was not submitted."});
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
          if(data.pending_approval===true){
            fulfillment={status:"pending_approval",message:"CSxStore requires approval"+(data.approval_id?" (approval ID: "+String(data.approval_id)+")":"")+". No customer delivery is available yet."};
          } else if(!pr.ok||data.success!==true){
            fulfillment={status:"failed",message:"CSxStore rejected the request (HTTP "+pr.status+"): "+String(data.error||data.message||"No provider error details returned. Check CSxStore before retrying.")};
          } else {
            const providerId=String(data.order_id||"").trim();
            if(!providerId){
              fulfillment={status:"failed",message:"CSxStore returned success without an order_id. Acceptance is unverified; check CSxStore order history before retrying."};
            } else {
              fulfillment={status:data.status==="pending_activation"?"pending_activation":"accepted",message:data.status==="pending_activation"?"CSxStore queued the activation order.":"CSxStore returned provider order ID "+providerId+".",provider_order_id:providerId,provider_status:String(data.status||"processing")};
              if(Array.isArray(data.products)&&data.products.length){fulfillment.delivery=await encryptDelivery(data.products,env);fulfillment.status="delivered";fulfillment.message="CSxStore delivered the order items.";}
            }
          }
        }catch{fulfillment={status:"failed",message:"Provider response unavailable. A retry uses the same idempotency key."};}
        const fields={fulfillment_status:fulfillment.status,fulfillment_message:fulfillment.message,updated_at:new Date().toISOString()};
        if(fulfillment.provider_order_id)fields.provider_order_id=fulfillment.provider_order_id;
        if(fulfillment.provider_status)fields.provider_status=fulfillment.provider_status;
        if(fulfillment.delivery){fields.delivery_ciphertext=fulfillment.delivery.delivery_ciphertext;fields.delivery_iv=fulfillment.delivery.delivery_iv;delete fulfillment.delivery;}
        if(fulfillment.status==="accepted"&&order.order_status==="Pending")fields.order_status="Processing";
        const saved=await fetch(base,{method:"PATCH",headers:{apikey:env.SUPABASE_SERVICE_ROLE_KEY,Authorization:"Bearer "+env.SUPABASE_SERVICE_ROLE_KEY,"Content-Type":"application/json",Prefer:"return=representation"},body:JSON.stringify(fields)});
        if(!saved.ok)return Response.json({error:"Provider request was made but its result could not be saved. Do not create a separate provider order; retry only through this same admin action.",details:await saved.text()},{status:502});
        rows=await saved.json();order=rows[0]||order;
      }
    }
    return Response.json({success:true,order,fulfillment},{headers:{"Cache-Control":"no-store"}});
  }catch{return Response.json({error:"Order update failed."},{status:500});}
}