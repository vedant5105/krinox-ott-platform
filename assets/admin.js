const SUPABASE_URL = "https://lqgqoqdvvetsgvrfatdz.supabase.co";
const SUPABASE_KEY = "sb_publishable_Gs-7dQ5_D6rFzh36QIWhUA_eQQXkrlR";
const client = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
const $ = id => document.getElementById(id);
function message(t){$("status").textContent=t;}
let adminProducts=[];
async function loadProductPrices(){
 const info=$("productPriceInfo"),select=$("priceProduct");
 if(!info||!select)return;
 info.textContent="Loading live product prices...";
 select.disabled=true;
 try{
  const s=await getSession();
  const controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(),20000);
  let r;
  try{r=await fetch("/api/admin/product-prices",{headers:{Authorization:"Bearer "+s.access_token},cache:"no-store",signal:controller.signal});}
  finally{clearTimeout(timer);}
  const raw=await r.text();
  let d;try{d=JSON.parse(raw);}catch{throw new Error("Pricing API returned an invalid response (HTTP "+r.status+").");}
  if(!r.ok)throw new Error(d.details||d.error||"Could not load product prices (HTTP "+r.status+").");
  adminProducts=Array.isArray(d.products)?d.products:[];
  select.replaceChildren();
  for(const p of adminProducts){const option=document.createElement("option");option.value=p.id;option.textContent=p.name+" (ID "+p.id+")";select.append(option);}
  if(!adminProducts.length){info.textContent="No products returned by CSxStore. Check the provider catalog/API key.";return;}
  showSelectedProductPrice();
 }catch(e){
  info.textContent=e.name==="AbortError"?"Request timed out. The provider or server is taking too long. Tap Refresh and try again.":(e.message||"Could not load product prices.");
 }finally{select.disabled=false;}
}
function showSelectedProductPrice(){
 const p=adminProducts.find(x=>x.id===$("priceProduct").value);
 if(!p)return;
 $("productPriceInput").value=Number(p.selling_price).toFixed(2);
 $("productPriceInfo").textContent="Provider cost: $"+Number(p.provider_cost).toFixed(2)+" | Global markup price: $"+Number(p.default_price).toFixed(2)+" | Current selling price: $"+Number(p.selling_price).toFixed(2)+(p.custom_price===null?" | Using global markup":" | Custom price active");
}
async function saveIndividualPrice(reset=false){
 const button=reset?$("resetProductPrice"):$("saveProductPrice"),info=$("productPriceInfo"),id=$("priceProduct").value;
 if(!id){info.textContent="Select a product first.";return;}
 const p=adminProducts.find(x=>x.id===id);
 if(!p){info.textContent="Selected product not found. Refresh the list.";return;}
 const price=Number($("productPriceInput").value);
 if(!reset&&(!Number.isFinite(price)||price<p.provider_cost)){info.textContent="Selling price must be at least the provider cost ($"+Number(p.provider_cost).toFixed(2)+").";return;}
 button.disabled=true;info.textContent=reset?"Restoring global markup...":"Saving product price...";
 try{
  const s=await getSession();
  const r=await fetch("/api/admin/product-prices",{method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+s.access_token},body:JSON.stringify(reset?{product_id:id,reset:true}:{product_id:id,selling_price:price})});
  const d=await r.json();if(!r.ok)throw new Error(d.details||d.error||"Could not update price.");
  await loadProductPrices();
  info.textContent=reset?"Global markup restored for this product.":"Custom selling price saved for this product.";
 }catch(e){info.textContent=e.message||"Price update failed.";}
 finally{button.disabled=false;}
}

let knownOrderIds=new Set(), knownOrderStates=new Map(), firstOrdersLoad=true, cachedOrders=[];
function adminNotify(title,body){
 let toast=document.getElementById("orderLiveToast");
 if(!toast){toast=document.createElement("div");toast.id="orderLiveToast";toast.setAttribute("role","status");toast.style.cssText="position:fixed;z-index:9999;left:50%;bottom:18px;transform:translateX(-50%);width:min(92vw,420px);padding:14px 16px;border:1px solid #8b70d8;border-radius:13px;background:#211b35;color:#fff;box-shadow:0 12px 40px #0009;font:600 14px/1.45 Arial;";document.body.append(toast);}
 toast.textContent=title+" — "+body;toast.style.display="block";clearTimeout(adminNotify.timer);adminNotify.timer=setTimeout(()=>toast.style.display="none",6500);
 if("Notification" in window&&Notification.permission==="granted"){try{new Notification(title,{body,tag:"krinox-admin-alert"});}catch{}}
}
async function getSession(){const {data,error}=await client.auth.getSession();if(error)throw error;if(!data.session)throw new Error("Please sign in again.");return data.session;}
async function checkAdmin(){
 const {data:{session},error}=await client.auth.getSession();if(error)throw error;
 if(!session){$("login").classList.remove("hidden");$("dashboard").classList.add("hidden");return false;}
 const {data:profile,error:pe}=await client.from("profiles").select("is_admin").eq("id",session.user.id).maybeSingle();if(pe)throw pe;
 if(!profile||profile.is_admin!==true){await client.auth.signOut();throw new Error("Admin permission not found.");}
 $("login").classList.add("hidden");$("dashboard").classList.remove("hidden");$("headerActions")?.classList.remove("hidden");return true;
}
async function loadOverview(){
 try{message("Loading dashboard...");const s=await getSession();const r=await fetch("/api/admin/overview",{headers:{Authorization:"Bearer "+s.access_token},cache:"no-store"});const d=await r.json();if(!r.ok)throw new Error(d.error||"Dashboard request failed.");
 $("wallet").textContent="$"+Number(d.wallet_balance).toFixed(2);$("totalProducts").textContent=d.total_products;$("availableProducts").textContent=d.available_products;$("outOfStock").textContent=d.out_of_stock;$("markupInput").value=d.markup_percent??20;$("syncTime").textContent="Last refreshed: "+new Date(d.synced_at).toLocaleString();message("Dashboard updated successfully.");
 }catch(e){message(e.message||"Unable to load dashboard.");}
}
let orderView="new";
function renderOrderTabs(activeCount,archivedCount){
 $("newOrdersTab").textContent="New Orders ("+activeCount+")";
 $("archiveOrdersTab").textContent="Completed / Cancelled ("+archivedCount+")";
 $("newOrdersTab").classList.toggle("secondary",orderView!=="new");
 $("archiveOrdersTab").classList.toggle("secondary",orderView!=="archive");
 $("archiveHint").classList.toggle("hidden",orderView!=="archive");
}
async function loadOrders(){
 const status=$("ordersStatus"),list=$("ordersList");status.textContent="Loading orders...";list.replaceChildren();
 try{
  const s=await getSession();const r=await fetch("/api/admin/orders",{headers:{Authorization:"Bearer "+s.access_token},cache:"no-store"});const d=await r.json();if(!r.ok)throw new Error(d.error||"Could not load orders.");
  const all=d.orders||[];cachedOrders=all; if($("ordersLoaded"))$("ordersLoaded").textContent=all.length; if($("ordersValue"))$("ordersValue").textContent="$"+all.reduce((sum,o)=>sum+Number(o.total_amount||0),0).toFixed(2);
  const active=all.filter(o=>!["Completed","Cancelled"].includes(o.order_status));
  const archived=all.filter(o=>["Completed","Cancelled"].includes(o.order_status));
  const incoming=all.filter(o=>!knownOrderIds.has(String(o.id))&&!["Completed","Cancelled"].includes(o.order_status));
  const changed=all.filter(o=>knownOrderStates.has(String(o.id))&&knownOrderStates.get(String(o.id))!==o.payment_status+"|"+o.order_status);
  if(!firstOrdersLoad&&incoming.length){$("newOrderBadge").classList.remove("hidden");adminNotify("New KRIINOX order",incoming.length===1?(incoming[0].order_number||"A new order")+" received":incoming.length+" new orders received");}
  else if(!firstOrdersLoad&&changed.length){const o=changed[0];adminNotify("Order updated",(o.order_number||"Order")+" · "+o.payment_status+" / "+o.order_status);}
  knownOrderIds=new Set(all.map(o=>String(o.id)));
  knownOrderStates=new Map(all.map(o=>[String(o.id),o.payment_status+"|"+o.order_status]));
  firstOrdersLoad=false;
  renderOrderTabs(active.length,archived.length);
  const visible=orderView==="new"?active:archived;
  status.textContent=visible.length?(orderView==="new"?"Showing active/new orders.":"Showing archived completed and cancelled orders."):(orderView==="new"?"No new or processing orders.":"No completed or cancelled orders yet.");
  for(const o of visible){
   const card=document.createElement("article");card.className="order-card";
   const h=document.createElement("div");h.className="order-heading";const title=document.createElement("strong");title.textContent=o.order_number||"Order #"+o.id;const date=document.createElement("span");date.textContent=new Date(o.created_at).toLocaleString();h.append(title,date);
   const detail=document.createElement("p");detail.textContent=(o.customer_name||"Customer")+" • "+(o.product_name||"Product")+" • Qty "+o.quantity+" • $"+Number(o.total_amount||0).toFixed(2);
   const email=document.createElement("p");email.className="muted";email.textContent=(o.customer_email||"No customer email")+" • WhatsApp: "+(o.customer_whatsapp||"Not provided");
   const payment=document.createElement("p");payment.className="muted";payment.textContent="Payment: "+(o.payment_method||"Not specified")+" • Reference: "+(o.transaction_id||"Not provided");
   const fulfillment=document.createElement("p");fulfillment.className="muted";fulfillment.textContent="CSxStore: "+(o.fulfillment_status||"not_started")+(o.fulfillment_message?" — "+o.fulfillment_message:"");
   const proof=document.createElement("p");proof.className="muted";if(o.payment_proof_url){const link=document.createElement("a");link.href=o.payment_proof_url;link.target="_blank";link.rel="noopener";link.textContent="View payment proof ↗";proof.append(link);}else{proof.textContent="No payment proof attached";}
   const controls=document.createElement("div");controls.className="order-controls";
   const pay=document.createElement("select");["Pending","Paid","Failed"].forEach(v=>{const x=document.createElement("option");x.value=v;x.textContent="Payment: "+v;pay.append(x);});pay.value=o.payment_status;
   const st=document.createElement("select");["Pending","Processing","Completed","Cancelled"].forEach(v=>{const x=document.createElement("option");x.value=v;x.textContent="Order: "+v;st.append(x);});st.value=o.order_status;
   const save=document.createElement("button");save.type="button";save.textContent="Save";
   save.addEventListener("click",async()=>{save.disabled=true;try{const ss=await getSession();const rr=await fetch("/api/admin/orders",{method:"PATCH",headers:{"Content-Type":"application/json",Authorization:"Bearer "+ss.access_token},body:JSON.stringify({id:o.id,payment_status:pay.value,order_status:st.value})});const result=await rr.json();if(!rr.ok)throw new Error(result.error||"Update failed.");status.textContent="Order "+(result.order.order_number||result.order.id)+" updated.";await loadOrders();}catch(e){status.textContent=e.message||"Update failed.";}finally{save.disabled=false;}});
   controls.append(pay,st,save);card.append(h,detail,email,payment,fulfillment,proof,controls);list.append(card);
  }
 }catch(e){status.textContent=e.message||"Could not load orders.";}
}
$("enableAdminNotifications")?.addEventListener("click",async()=>{if(!("Notification" in window)){message("Browser notifications are not supported on this device.");return;}const permission=await Notification.requestPermission();message(permission==="granted"?"Admin browser alerts enabled. Keep this dashboard open.":"Notifications were not enabled. The dashboard will still refresh every 15 seconds.");});
$("priceProduct")?.addEventListener("change",showSelectedProductPrice);
$("saveProductPrice")?.addEventListener("click",()=>saveIndividualPrice(false));
$("resetProductPrice")?.addEventListener("click",()=>saveIndividualPrice(true));
$("saveMarkupButton").addEventListener("click",async()=>{const b=$("saveMarkupButton"),out=$("markupStatus"),n=Number($("markupInput").value);if(!Number.isFinite(n)||n<0||n>100){out.textContent="Enter a value between 0 and 100.";return;}b.disabled=true;out.textContent="Saving markup...";try{const s=await getSession();const r=await fetch("/api/admin/settings",{method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+s.access_token},body:JSON.stringify({markup_percent:n})});const d=await r.json();if(!r.ok||d.success!==true)throw new Error(d.details||d.error||"Could not save markup.");out.textContent="Saved successfully: "+d.markup_percent+"%";await loadOverview();await loadProductPrices();}catch(e){out.textContent=e.message||"Save failed.";}finally{b.disabled=false;}});
$("refreshButton").addEventListener("click",async()=>{await loadOverview();await loadOrders();});
$("syncButton").addEventListener("click",async()=>{await loadOverview();await loadOrders();});
$("ordersRefreshButton").addEventListener("click",async()=>{await loadOrders();$("newOrderBadge").classList.add("hidden");});
$("newOrdersTab").addEventListener("click",()=>{orderView="new";loadOrders();});
$("archiveOrdersTab").addEventListener("click",()=>{orderView="archive";loadOrders();});

$("exportOrdersButton")?.addEventListener("click",()=>{
 if(!cachedOrders.length){$("ordersStatus").textContent="There are no loaded orders to export.";return;}
 const columns=["order_number","created_at","customer_name","customer_email","customer_whatsapp","product_name","quantity","total_amount","payment_method","transaction_id","payment_status","order_status"];
 const quote=v=>'"'+String(v??"").replace(/"/g,'""')+'"';
 const csv=[columns.join(","),...cachedOrders.map(o=>columns.map(k=>quote(o[k])).join(","))].join("\\r\\n");
 const blob=new Blob(["\uFEFF",csv],{type:"text/csv;charset=utf-8"});
 const url=URL.createObjectURL(blob),a=document.createElement("a");a.href=url;a.download="krinox-orders-"+new Date().toISOString().slice(0,10)+".csv";document.body.append(a);a.click();a.remove();URL.revokeObjectURL(url);
 $("ordersStatus").textContent="Exported "+cachedOrders.length+" orders to CSV.";
});

setInterval(()=>{if(!$("dashboard").classList.contains("hidden"))loadOrders();},15000);
$("loginForm").addEventListener("submit",async e=>{
 e.preventDefault();
 const button=$("loginButton"),status=$("loginStatus");
 button.disabled=true;status.textContent="Signing in...";
 try{
  const {error}=await client.auth.signInWithPassword({email:$("email").value.trim(),password:$("password").value});
  if(error)throw error;
  status.textContent="Login successful. Checking admin access...";
  if(await checkAdmin()){status.textContent="";await loadOverview();await loadOrders();await loadProductPrices();}
 }catch(x){
  status.textContent=x.message||"Login failed.";
 }finally{button.disabled=false;}
});
$("logoutButton").addEventListener("click",async()=>{await client.auth.signOut();$("dashboard").classList.add("hidden");$("login").classList.remove("hidden");$("headerActions")?.classList.add("hidden");message("Signed out.");});
async function start(){try{if(await checkAdmin()){await loadOverview();await loadOrders();await loadProductPrices();}}catch(e){$("loginStatus").textContent=e.message||"Unable to verify admin.";}}start();