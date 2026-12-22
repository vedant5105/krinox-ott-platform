const productsEl = document.querySelector('#products');
const searchEl = document.querySelector('#search');
const categoryEl = document.querySelector('#category');
const USDT_TO_INR = 100;
let products = [];
let selectedProduct = null;
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function chooseProduct(id) {
  selectedProduct = products.find(p => String(p.id) === String(id));
  if (!selectedProduct) return;
  document.querySelector('#selectedProduct').textContent = "Selected product: " + selectedProduct.name;
  document.querySelector('#orderSection').classList.remove('hidden');
  document.querySelector('#orderQuantity').value = 1;
  document.querySelector('#orderMessage').textContent = "No payment is collected at this stage.";
  document.querySelector('#orderSection').scrollIntoView({behavior:'smooth',block:'start'});
}
function render() {
  const q=(searchEl.value||'').toLowerCase(), cat=categoryEl.value;
  const filtered=products.filter(p=>(p.name||'').toLowerCase().includes(q)&&(!cat||p.category===cat));
  document.querySelector('#count').textContent=filtered.length+" services";
  document.querySelector('#empty').classList.toggle('hidden',filtered.length!==0);
  productsEl.innerHTML=filtered.map(p=>{
    const price=Number(p.selling_price||0), inr=price*USDT_TO_INR;
    const status=p.stock_status||(Number(p.stock_quantity)===0?'Out of stock':'In stock');
    const quantity=p.stock_quantity, activation=p.activation_type||'Standard';
    const available=status==='In stock'||status==='Auto activation'||status==='Manual activation';
    return `<article class="product">
      <div class="symbol">${esc((p.name||'K').slice(0,1).toUpperCase())}</div>
      <h3>${esc(p.name)}</h3><p>${esc(p.description||p.category||'Digital service')}</p>
      <span class="pill">${esc(p.category||'Service')}</span>
      <div class="product-price"><strong>${price.toFixed(2)} USD</strong><p>₹${inr.toFixed(2)} INR</p></div>
      <div class="stock-info"><span class="pill">${esc(status)}</span>${quantity!==null&&quantity!==undefined?`<small>${Number(quantity)} available</small>`:''}</div>
      <small>Activation: ${esc(activation)}</small>
      ${available?`<button class="primary order-product" type="button" data-product-id="${esc(p.id)}">Order now</button>`:'<button class="primary" type="button" disabled>Out of stock</button>'}
    </article>`;
  }).join('');
  productsEl.querySelectorAll('.order-product').forEach(button=>button.addEventListener('click',()=>chooseProduct(button.dataset.productId)));
}
async function load() {
  try {
    const r=await fetch('/api/products',{cache:'no-store'});if(!r.ok)throw new Error('API request failed');
    const data=await r.json();products=Array.isArray(data)?data:(data.products||[]);
    const cats=[...new Set(products.map(p=>p.category).filter(Boolean))];
    categoryEl.innerHTML='<option value="">All categories</option>'+cats.map(c=>`<option value="${esc(c)}">${esc(c)}</option>`).join('');
    render();
  } catch(e) {productsEl.innerHTML='<div class="loading">Unable to load catalog. Please try again.</div>';document.querySelector('#count').textContent='Catalog unavailable';}
}
searchEl.addEventListener('input',render);categoryEl.addEventListener('change',render);
document.querySelector('#year').textContent=new Date().getFullYear();
document.querySelector('#orderForm').addEventListener('submit',async event=>{
  event.preventDefault();
  const button=document.querySelector('#submitOrder'), output=document.querySelector('#orderMessage');
  if(!selectedProduct){output.textContent='Please select a product first.';return;}
  button.disabled=true;output.textContent='Submitting your order request...';
  try {
    const response=await fetch('/api/orders',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({
      product_id:selectedProduct.id,
      customer_name:document.querySelector('#customerName').value.trim(),
      customer_email:document.querySelector('#customerEmail').value.trim(),
      quantity:Number(document.querySelector('#orderQuantity').value)
    })});
    const result=await response.json();
    if(!response.ok)throw new Error(result.error||'Could not submit order.');
    output.textContent=`Request received! Order: ${result.order_number}. Total: $${Number(result.total_amount).toFixed(2)} USD. Payment is still pending; no payment was taken.`;
    document.querySelector('#orderForm').reset();
  } catch(error) {output.textContent=error.message||'Order submission failed.';}
  finally {button.disabled=false;}
});
load();