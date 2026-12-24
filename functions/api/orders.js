export async function onRequestPost({ request, env }) {
  try {
    if (!env.CSX_API_KEY || !env.SUPABASE_SERVICE_ROLE_KEY || !env.SUPABASE_URL) return Response.json({error:"Server configuration missing."},{status:503});
    const form=await request.formData();
    const name=String(form.get("customer_name")||"").trim(),email=String(form.get("customer_email")||"").trim().toLowerCase();
    const productId=String(form.get("product_id")||"").trim(),whatsapp=String(form.get("customer_whatsapp")||"").trim();
    const paymentMethod=String(form.get("payment_method")||"").trim(),transactionId=String(form.get("transaction_id")||"").trim();
    const quantity=Number(form.get("quantity")),proof=form.get("payment_proof");
    if(name.length<2||name.length>100)return Response.json({error:"Enter your name."},{status:400});
    if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||email.length>254)return Response.json({error:"Enter a valid email."},{status:400});
    if(whatsapp.length<6||whatsapp.length>30)return Response.json({error:"Enter a valid WhatsApp number."},{status:400});
    if(!["FamPay","USDT (BEP-20)"].includes(paymentMethod))return Response.json({error:"Choose a valid payment method."},{status:400});
    if(paymentMethod==="USDT (BEP-20)"?!/^0x[a-fA-F0-9]{64}$/.test(transactionId):!/^[A-Za-z0-9-]{6,30}$/.test(transactionId))return Response.json({error:paymentMethod==="USDT (BEP-20)"?"Enter a valid USDT transaction hash.":"Enter a valid UPI UTR."},{status:400});
    if(!proof||typeof proof==="string"||proof.size<1||proof.size>5*1024*1024)return Response.json({error:"Upload a payment proof up to 5 MB."},{status:400});
    const types=["image/jpeg","image/png","image/webp","application/pdf"];if(!types.includes(proof.type))return Response.json({error:"Proof must be JPG, PNG, WEBP or PDF."},{status:400});
    if(!productId||productId.length>80||!Number.isInteger(quantity)||quantity<1||quantity>10)return Response.json({error:"Invalid product or quantity."},{status:400});
    const [catalogRes,settingsRes,overridesRes]=await Promise.all([
      fetch("https://api.cssx.store/api/v1/products",{headers:{"X-API-Key":env.CSX_API_KEY}}),
      fetch(env.SUPABASE_URL+"/rest/v1/store_settings?id=eq.true&select=markup_percent",{headers:{apikey:env.SUPABASE_SERVICE_ROLE_KEY,Authorization:"Bearer "+env.SUPABASE_SERVICE_ROLE_KEY}}),
      fetch(env.SUPABASE_URL+"/rest/v1/product_price_overrides?select=product_id,selling_price",{headers:{apikey:env.SUPABASE_SERVICE_ROLE_KEY,Authorization:"Bearer "+env.SUPABASE_SERVICE_ROLE_KEY}})
    ]);
    if(!catalogRes.ok||!settingsRes.ok||!overridesRes.ok)return Response.json({error:"Could not verify current price and stock."},{status:502});
    const catalog=await catalogRes.json(),settings=await settingsRes.json(),overrides=await overridesRes.json(),service=catalog.services?.find(x=>String(x.service_id)===productId);
    if(!service)return Response.json({error:"Product is no longer available."},{status:409});
    const cost=Number(service.price),stock=Number(service.stock??0),markup=Number(settings[0]?.markup_percent??20),maxQty=Math.min(10,Number(service.max_quantity??10));
    if(!Number.isFinite(cost)||cost<0||stock<quantity||quantity>maxQty)return Response.json({error:"Insufficient stock or quantity exceeds the product limit."},{status:409});
    const custom=overrides.find(x=>String(x.product_id)===productId);
    const unitPrice=custom?Number(custom.selling_price):Number((cost*(1+markup/100)).toFixed(2));
    if(!Number.isFinite(unitPrice)||unitPrice<cost)return Response.json({error:"Product price configuration is invalid."},{status:500});
    const total=Number((unitPrice*quantity).toFixed(2));
    const orderNumber="KX-"+crypto.randomUUID().replace(/-/g,"").slice(0,12).toUpperCase();
    const ext=proof.type==="application/pdf"?"pdf":proof.type==="image/png"?"png":proof.type==="image/webp"?"webp":"jpg";
    const proofPath=orderNumber+"/"+crypto.randomUUID()+"."+ext;
    const upload=await fetch(env.SUPABASE_URL+"/storage/v1/object/payment-proofs/"+proofPath,{method:"POST",headers:{apikey:env.SUPABASE_SERVICE_ROLE_KEY,Authorization:"Bearer "+env.SUPABASE_SERVICE_ROLE_KEY,"Content-Type":proof.type,"x-upsert":"false"},body:proof});
    if(!upload.ok)return Response.json({error:"Could not securely upload payment proof. Please try again."},{status:502});
    const insert=await fetch(env.SUPABASE_URL+"/rest/v1/orders",{method:"POST",headers:{apikey:env.SUPABASE_SERVICE_ROLE_KEY,Authorization:"Bearer "+env.SUPABASE_SERVICE_ROLE_KEY,"Content-Type":"application/json",Prefer:"return=representation"},body:JSON.stringify({order_number:orderNumber,customer_name:name,customer_email:email,customer_whatsapp:whatsapp,payment_method:paymentMethod,transaction_id:transactionId,payment_proof_path:proofPath,product_name:service.name,provider_service_id:String(service.service_id),activation_email_required:Boolean(service.requires_activation_email),quantity,total_amount:total,payment_status:"Pending",order_status:"Pending",fulfillment_status:"not_started"})});
    if(!insert.ok){await fetch(env.SUPABASE_URL+"/storage/v1/object/payment-proofs/"+proofPath,{method:"DELETE",headers:{apikey:env.SUPABASE_SERVICE_ROLE_KEY,Authorization:"Bearer "+env.SUPABASE_SERVICE_ROLE_KEY}});return Response.json({error:"Could not create order. Please try again."},{status:502});}
    return Response.json({success:true,order_number:orderNumber,total_amount:total,currency:"USD",payment_status:"Pending"},{status:201,headers:{"Cache-Control":"no-store"}});
  }catch{return Response.json({error:"Order request failed. Please try again."},{status:500});}
}