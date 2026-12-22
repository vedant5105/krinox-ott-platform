const productsEl = document.querySelector('#products');
const searchEl = document.querySelector('#search');
const categoryEl = document.querySelector('#category');

const USDT_TO_INR = 100;
let products = [];

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;'
}[c]));

function render() {
  const q = (searchEl.value || '').toLowerCase();
  const cat = categoryEl.value;

  const filtered = products.filter(p =>
    (p.name || '').toLowerCase().includes(q) &&
    (!cat || p.category === cat)
  );

  document.querySelector('#count').textContent =
    `${filtered.length} services`;

  document.querySelector('#empty').classList.toggle(
    'hidden', filtered.length !== 0
  );

  productsEl.innerHTML = filtered.map(p => {
    const usdt = Number(p.selling_price || 0);
    const inr = usdt * USDT_TO_INR;

    const status = p.stock_status ||
      (Number(p.stock_quantity) === 0 ? 'Out of stock' : 'In stock');

    const quantity = p.stock_quantity;
    const activation = p.activation_type || 'Standard';

    const available = status === 'In stock' ||
      status === 'Auto activation' ||
      status === 'Manual activation';

    return `
      <article class="product">
        <div class="symbol">${esc((p.name || 'K').slice(0,1).toUpperCase())}</div>

        <h3>${esc(p.name)}</h3>

        <p>${esc(p.description || p.category || 'Digital service')}</p>

        <span class="pill">${esc(p.category || 'Service')}</span>

        <div class="product-price">
          <strong>${usdt.toFixed(4)} USDT</strong>
          <p>₹${inr.toFixed(2)} INR</p>
        </div>

        <div class="stock-info">
          <span class="pill">${esc(status)}</span>
          ${quantity !== null && quantity !== undefined
            ? `<small>${Number(quantity)} available</small>`
            : ''}
        </div>

        <small>Activation: ${esc(activation)}</small>

        ${p.provider_service_id !== undefined
          ? `<small>Service ID: ${esc(p.provider_service_id)}</small>`
          : ''}
      </article>
    `;
  }).join('');
}

async function load() {
  try {
    const r = await fetch('/api/products');
    if (!r.ok) throw new Error('API request failed');

    const data = await r.json();
    products = Array.isArray(data) ? data : (data.products || []);

    const cats = [...new Set(
      products.map(p => p.category).filter(Boolean)
    )];

    categoryEl.innerHTML =
      '<option value="">All categories</option>' +
      cats.map(c =>
        `<option value="${esc(c)}">${esc(c)}</option>`
      ).join('');

    render();

  } catch (e) {
    productsEl.innerHTML =
      '<div class="loading">Unable to load catalog. Please try again.</div>';

    document.querySelector('#count').textContent = 'Catalog unavailable';
  }
}

searchEl.addEventListener('input', render);
categoryEl.addEventListener('change', render);

document.querySelector('#year').textContent =
  new Date().getFullYear();

load();
