/**
 * PRINATURA — Admin Portal Controller
 * Protected Executive Dashboard, Order Status Updates, Product CRUD, Categories, Customers & Store Settings
 */

const adminState = {
  token: localStorage.getItem('rr_admin_token') || null,
  admin: null,
  orders: [],
  products: [],
  categories: [],
  customers: [],
  stats: null,
  settings: {},
  activeTab: 'orders', // 'orders', 'products', 'categories', 'customers', 'settings'
  orderStatusFilter: 'All'
};

document.addEventListener('DOMContentLoaded', async () => {
  await verifyAdminSession();
});

// ==========================================================================
// Authentication
// ==========================================================================

async function verifyAdminSession() {
  if (!adminState.token) {
    showLoginView();
    return;
  }

  try {
    const res = await fetch('/api/admin/check', {
      headers: { 'Authorization': `Bearer ${adminState.token}` }
    });
    const data = await res.json();
    if (data.success && data.user && data.user.role === 'admin') {
      adminState.admin = data.user;
      showDashboardView();
      await loadDashboardData();
    } else {
      adminLogout(false);
    }
  } catch (err) {
    console.error('Session verify error:', err);
    adminLogout(false);
  }
}

async function handleAdminLogin(e) {
  e.preventDefault();
  const email = document.getElementById('admin-login-email').value.trim();
  const password = document.getElementById('admin-login-password').value;
  const errorEl = document.getElementById('admin-login-error');
  const btn = document.getElementById('btn-admin-login-submit');

  errorEl.style.display = 'none';
  btn.disabled = true;
  btn.textContent = 'Authenticating...';

  try {
    const res = await fetch('/api/admin/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password })
    });
    const data = await res.json();
    if (data.success && data.token && data.user.role === 'admin') {
      adminState.token = data.token;
      adminState.admin = data.user;
      localStorage.setItem('rr_admin_token', data.token);
      showDashboardView();
      await loadDashboardData();
    } else {
      errorEl.textContent = data.error || 'Invalid administrator credentials.';
      errorEl.style.display = 'block';
    }
  } catch (err) {
    errorEl.textContent = 'Server connection failed.';
    errorEl.style.display = 'block';
  } finally {
    btn.disabled = false;
    btn.textContent = 'Sign In to Operations Console';
  }
}

function adminLogout(notify = true) {
  if (adminState.token) {
    fetch('/api/auth/logout', {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${adminState.token}` }
    }).catch(() => {});
  }
  adminState.token = null;
  adminState.admin = null;
  localStorage.removeItem('rr_admin_token');
  showLoginView();
  if (notify) showToast('Logged out from Admin Portal');
}

function showLoginView() {
  document.getElementById('admin-login-view').style.display = 'flex';
  document.getElementById('admin-dashboard-view').style.display = 'none';
}

function showDashboardView() {
  document.getElementById('admin-login-view').style.display = 'none';
  document.getElementById('admin-dashboard-view').style.display = 'block';
  const displayName = adminState.settings?.admin_name || adminState.settings?.contact_person || adminState.admin?.name || 'Store Manager';
  document.getElementById('admin-display-name').textContent = displayName;
  const logoUrl = adminState.settings?.logo_url || '/images/logo.png';
  document.querySelectorAll('.site-logo-img').forEach(img => {
    img.src = logoUrl;
  });
}

// ==========================================================================
// Dashboard Data Loading
// ==========================================================================

async function loadDashboardData() {
  await Promise.all([
    loadStats(),
    loadOrders(),
    loadProducts(),
    loadCategories(),
    loadCustomers(),
    loadSettings()
  ]);
}

async function loadStats() {
  try {
    const res = await fetch('/api/admin/stats', {
      headers: { 'Authorization': `Bearer ${adminState.token}` }
    });
    const data = await res.json();
    if (data.success && data.stats) {
      adminState.stats = data.stats;
      renderStats();
    }
  } catch (err) {
    console.error('Failed to load stats:', err);
  }
}

function renderStats() {
  if (!adminState.stats) return;
  const sym = adminState.settings.currency_symbol || '₹';
  document.getElementById('stat-total-revenue').textContent = `${sym}${adminState.stats.total_revenue.toFixed(2)}`;
  document.getElementById('stat-total-orders').textContent = adminState.stats.total_orders;
  document.getElementById('stat-pending-orders').textContent = adminState.stats.pending_orders;
  document.getElementById('stat-total-products').textContent = adminState.stats.total_products;
  document.getElementById('stat-total-users').textContent = adminState.stats.total_users;

  // Sidebar pending orders badge
  const pendingBadge = document.getElementById('sidebar-pending-badge');
  if (pendingBadge) {
    pendingBadge.textContent = adminState.stats.pending_orders;
    pendingBadge.style.display = adminState.stats.pending_orders > 0 ? 'inline-block' : 'none';
  }

  // Low stock alert box
  const lowStockBox = document.getElementById('admin-low-stock-alert');
  if (lowStockBox) {
    const lowItems = adminState.stats.low_stock || [];
    if (lowItems.length > 0) {
      lowStockBox.style.display = 'block';
      lowStockBox.innerHTML = `
        <strong>⚠️ Low Inventory Alert:</strong> The following herbal powders have 25 or fewer units remaining:
        <ul style="margin-top: 6px; padding-left: 20px;">
          ${lowItems.map(it => `<li><strong>${escapeHtml(it.name)}</strong> (${it.stock} remaining in stock)</li>`).join('')}
        </ul>
      `;
    } else {
      lowStockBox.style.display = 'none';
    }
  }
}

// ==========================================================================
// Orders Management & Live Status Updates
// ==========================================================================

async function loadOrders() {
  try {
    let url = '/api/admin/orders';
    if (adminState.orderStatusFilter && adminState.orderStatusFilter !== 'All') {
      url += `?status=${encodeURIComponent(adminState.orderStatusFilter)}`;
    }
    const res = await fetch(url, {
      headers: { 'Authorization': `Bearer ${adminState.token}` }
    });
    const data = await res.json();
    if (data.success && data.orders) {
      adminState.orders = data.orders;
      renderOrdersList();
    }
  } catch (err) {
    console.error('Failed to load orders:', err);
  }
}

function filterOrdersByStatus(status) {
  adminState.orderStatusFilter = status;
  document.querySelectorAll('.order-filter-btn').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.status === status);
  });
  loadOrders();
}

function renderOrdersList() {
  const container = document.getElementById('admin-orders-container');
  if (!container) return;

  if (adminState.orders.length === 0) {
    container.innerHTML = `
      <div style="text-align: center; padding: 60px 20px; color: var(--text-muted); background: white; border-radius: 12px; border: 1px solid var(--border-light);">
        <p style="font-weight: 700; color: var(--forest-deep); font-size: 1.15rem; margin-bottom: 6px;">No orders found</p>
        <p style="font-size: 0.9rem;">Customer order requests submitted via WhatsApp will appear here with live dispatch controls.</p>
      </div>
    `;
    return;
  }

  const sym = adminState.settings.currency_symbol || '₹';

  container.innerHTML = adminState.orders.map(ord => {
    let statusClass = 'status-pending';
    const st = (ord.status || '').toLowerCase();
    if (st.includes('confirm')) statusClass = 'status-confirmed';
    else if (st.includes('process')) statusClass = 'status-processing';
    else if (st.includes('ship')) statusClass = 'status-shipped';
    else if (st.includes('deliver') || st.includes('complet')) statusClass = 'status-delivered';
    else if (st.includes('cancel')) statusClass = 'status-cancelled';

    const cleanCustomerPhone = ord.customer_phone.replace(/[^0-9]/g, '');

    // Direct WhatsApp message link to customer
    const customerWaMsg = encodeURIComponent(
      `Hello ${ord.customer_name}! 🌿 This is ${adminState.settings.store_name || 'Prinatura'}. ` +
      `Your order #${ord.id} status is now: *${ord.status.toUpperCase()}*. ` +
      `Total: ${sym}${ord.total_amount.toFixed(2)}. ` +
      `Please let us know if you have any questions or need usage guidance!`
    );
    const customerWaLink = `https://api.whatsapp.com/send?phone=${cleanCustomerPhone}&text=${customerWaMsg}`;

    // Item rows
    const itemsRows = ord.items.map(it => `
      <div style="display: flex; justify-content: space-between; font-size: 0.88rem; padding: 5px 0; border-bottom: 1px dashed #f1f5f9;">
        <span><strong>${escapeHtml(it.name)}</strong> (${escapeHtml(it.variant || '100g')}) × ${it.quantity}</span>
        <span>${sym}${(it.price * it.quantity).toFixed(2)}</span>
      </div>
    `).join('');

    const fullAddress = [ord.shipping_address, ord.city, ord.state, ord.postal_code].filter(Boolean).join(', ');

    return `
      <div class="admin-order-card" id="order-card-${ord.id}">
        <div class="admin-order-header">
          <div>
            <div style="display: flex; align-items: center; gap: 10px; flex-wrap: wrap;">
              <span class="order-id-tag" style="font-size: 1.15rem;">#${ord.id}</span>
              <span class="status-badge ${statusClass}" id="badge-${ord.id}">${ord.status}</span>
              <span style="font-size: 0.78rem; font-weight: 700; background: #e0f2fe; color: #0369a1; padding: 2px 8px; border-radius: 9999px;">
                💳 ${escapeHtml(ord.payment_method || 'Online (Pending Gateway)')}
              </span>
            </div>
            <div style="font-size: 0.8rem; color: var(--text-muted); margin-top: 4px;">
              Placed on ${new Date(ord.created_at).toLocaleString()}
            </div>
          </div>

          <div style="text-align: right;">
            <div style="font-size: 0.8rem; color: var(--text-muted);">Total Order Amount</div>
            <strong style="font-size: 1.3rem; color: var(--forest-deep);">${sym}${ord.total_amount.toFixed(2)}</strong>
          </div>
        </div>

        <div class="admin-order-body">
          <!-- Left: Customer & Address -->
          <div style="flex: 1.1; min-width: 250px;">
            <h5 style="font-size: 0.82rem; text-transform: uppercase; color: var(--primary); font-weight: 800; margin-bottom: 8px;">Customer & Shipping</h5>
            <div style="font-size: 0.95rem; font-weight: 700; color: var(--text-main);">${escapeHtml(ord.customer_name)}</div>
            <div style="font-size: 0.85rem; color: #475569; margin-top: 2px;">📧 ${escapeHtml(ord.customer_email)}</div>
            <div style="font-size: 0.85rem; color: #475569; margin-top: 2px;">📱 Phone: <strong>${escapeHtml(ord.customer_phone)}</strong></div>
            <div style="font-size: 0.85rem; color: #334155; margin-top: 8px; background: #fbf9f4; padding: 10px; border-radius: 6px; border: 1px solid #e2e8f0;">
              📍 <strong>Delivery Address:</strong><br />${escapeHtml(fullAddress)}
            </div>
            ${ord.notes ? `
              <div style="font-size: 0.82rem; color: #b45309; background: #fef3c7; padding: 6px 10px; border-radius: 6px; margin-top: 6px;">
                📝 <strong>Customer Note:</strong> ${escapeHtml(ord.notes)}
              </div>
            ` : ''}
          </div>

          <!-- Middle: Items & Internal Notes -->
          <div style="flex: 1.4; min-width: 280px; background: #ffffff; border: 1px solid var(--border-light); border-radius: 8px; padding: 14px; display: flex; flex-direction: column; justify-content: space-between;">
            <div>
              <h5 style="font-size: 0.82rem; text-transform: uppercase; color: var(--text-muted); font-weight: 700; margin-bottom: 8px;">Items Ordered (${ord.items.length})</h5>
              <div style="max-height: 120px; overflow-y: auto;">
                ${itemsRows}
              </div>
              <div style="display: flex; justify-content: space-between; font-size: 0.85rem; margin-top: 8px; padding-top: 6px; border-top: 1px solid #e2e8f0;">
                <span>Subtotal: ${sym}${ord.subtotal.toFixed(2)}</span>
                <span>Delivery: ${ord.shipping_fee === 0 ? 'FREE' : `${sym}${ord.shipping_fee.toFixed(2)}`}</span>
              </div>
            </div>

            <!-- Internal Admin Notes -->
            <div style="margin-top: 12px; padding-top: 10px; border-top: 1px dashed var(--border-light);">
              <label style="font-size: 0.78rem; font-weight: 700; color: var(--text-muted);">Internal Staff Notes:</label>
              <div style="display: flex; gap: 6px; margin-top: 4px;">
                <input type="text" id="internal-note-${ord.id}" value="${escapeHtml(ord.internal_notes || '')}" placeholder="e.g. Courier tracking #1234, dispatched via Bluedart" style="flex: 1; font-size: 0.82rem; padding: 6px 10px;" />
                <button class="btn-primary" style="padding: 6px 12px; font-size: 0.78rem;" onclick="saveInternalNote('${ord.id}')">Save</button>
              </div>
            </div>
          </div>

          <!-- Right: Live Status Controller -->
          <div style="flex: 1; min-width: 240px; background: #fbf9f4; border: 1px solid var(--border-organic); border-radius: 8px; padding: 14px; display: flex; flex-direction: column; justify-content: space-between;">
            <div>
              <label style="display: block; font-size: 0.85rem; font-weight: 800; color: var(--forest-deep); margin-bottom: 6px;">
                Live Fulfillment Status:
              </label>
              <select id="status-select-${ord.id}" style="width: 100%; font-weight: 700; margin-bottom: 10px;" onchange="updateOrderStatus('${ord.id}', this.value)">
                <option value="Order Placed (Pending Payment)" ${(ord.status || '').includes('Pending') ? 'selected' : ''}>⏳ Pending Payment / Verification</option>
                <option value="Confirmed" ${ord.status === 'Confirmed' ? 'selected' : ''}>✅ Confirmed</option>
                <option value="Processing" ${ord.status === 'Processing' ? 'selected' : ''}>🌿 Processing</option>
                <option value="Shipped" ${ord.status === 'Shipped' ? 'selected' : ''}>🚚 Shipped</option>
                <option value="Completed" ${ord.status === 'Completed' ? 'selected' : ''}>🎉 Completed</option>
                <option value="Cancelled" ${ord.status === 'Cancelled' ? 'selected' : ''}>❌ Cancelled</option>
              </select>
            </div>

            <div style="display: flex; flex-direction: column; gap: 8px;">
              <span style="font-size: 0.76rem; color: var(--forest-deep); text-align: center; font-weight: 600; background: #edf7ed; padding: 6px; border-radius: 4px;">
                ⚡ Updates appear immediately in customer account
              </span>
            </div>
          </div>
        </div>
      </div>
    `;
  }).join('');
}

async function updateOrderStatus(orderId, newStatus) {
  try {
    const res = await fetch(`/api/admin/orders/${orderId}/status`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${adminState.token}`
      },
      body: JSON.stringify({ status: newStatus })
    });
    const data = await res.json();
    if (data.success && data.order) {
      showToast(`Order #${orderId} status updated to: ${newStatus}`);

      // Update badge in UI
      const badge = document.getElementById(`badge-${orderId}`);
      if (badge) {
        let statusClass = 'status-pending';
        const st = newStatus.toLowerCase();
        if (st.includes('confirm')) statusClass = 'status-confirmed';
        else if (st.includes('process')) statusClass = 'status-processing';
        else if (st.includes('ship')) statusClass = 'status-shipped';
        else if (st.includes('deliver') || st.includes('complet')) statusClass = 'status-delivered';
        else if (st.includes('cancel')) statusClass = 'status-cancelled';

        badge.className = `status-badge ${statusClass}`;
        badge.textContent = newStatus;
      }

      // Update state
      const ord = adminState.orders.find(o => o.id === orderId);
      if (ord) ord.status = newStatus;

      loadStats();
    } else {
      alert(data.error || 'Failed to update order status');
    }
  } catch (err) {
    console.error('Status update error:', err);
    alert('Failed to communicate with server');
  }
}

async function saveInternalNote(orderId) {
  const noteInput = document.getElementById(`internal-note-${orderId}`);
  if (!noteInput) return;

  const currentSelect = document.getElementById(`status-select-${orderId}`);
  const currentStatus = currentSelect ? currentSelect.value : 'Confirmed';

  try {
    const res = await fetch(`/api/admin/orders/${orderId}/status`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${adminState.token}`
      },
      body: JSON.stringify({
        status: currentStatus,
        internal_notes: noteInput.value.trim()
      })
    });
    const data = await res.json();
    if (data.success) {
      showToast('Internal note saved!');
    } else {
      alert(data.error || 'Failed to save note');
    }
  } catch (err) {
    alert('Communication error');
  }
}

// ==========================================================================
// Product Management (CRUD & Pack Size Variants)
// ==========================================================================

async function loadProducts() {
  try {
    const res = await fetch('/api/admin/products', {
      headers: { 'Authorization': `Bearer ${adminState.token}` }
    });
    const data = await res.json();
    if (data.success && data.products) {
      adminState.products = data.products;
      renderAdminProductsTable();
      populateHeroProductDropdown();
    }
  } catch (err) {
    console.error('Failed to load products:', err);
  }
}

function renderAdminProductsTable() {
  const tbody = document.getElementById('admin-products-table-body');
  if (!tbody) return;

  const sym = adminState.settings.currency_symbol || '₹';
  const heroId = String(adminState.settings.hero_product_id || '1');

  if (adminState.products.length === 0) {
    tbody.innerHTML = `<tr><td colspan="7" style="text-align: center; padding: 30px; color: var(--text-muted);">No products found.</td></tr>`;
    return;
  }

  tbody.innerHTML = adminState.products.map(p => {
    const isHero = String(p.id) === heroId;
    const variantsList = p.variants && p.variants.length > 0
      ? p.variants.map(v => `${v.size}: ${sym}${v.price}`).join(', ')
      : `${sym}${p.price.toFixed(2)}`;

    return `
      <tr style="${isHero ? 'background: #f0fdf4;' : ''}">
        <td>
          <div style="display: flex; align-items: center; gap: 12px;">
            <img src="${p.image_url}" alt="${escapeHtml(p.name)}" style="width: 44px; height: 44px; border-radius: 8px; object-fit: cover; background: #f7f4eb;" />
            <div>
              <div style="display: flex; align-items: center; gap: 6px;">
                <span style="font-weight: 700; color: var(--text-main);">${escapeHtml(p.name)}</span>
                ${isHero ? `<span style="background: #fef08a; color: #854d0e; border: 1px solid #facc15; font-size: 0.68rem; font-weight: 800; padding: 2px 7px; border-radius: 999px;">⭐ HERO</span>` : ''}
              </div>
              ${p.botanical_name ? `<div style="font-size: 0.75rem; font-style: italic; color: var(--text-light);">${escapeHtml(p.botanical_name)}</div>` : ''}
              ${p.badge ? `<span class="product-badge-pill" style="position: static; font-size: 0.65rem; padding: 2px 6px;">${escapeHtml(p.badge)}</span>` : ''}
            </div>
          </div>
        </td>
        <td><strong>${escapeHtml(p.category)}</strong></td>
        <td>
          <div style="font-size: 0.85rem; color: var(--forest-deep); font-weight: 700;">${variantsList}</div>
        </td>
        <td>
          <span style="font-weight: 700; color: ${p.stock <= 25 ? '#b45309' : 'inherit'};">
            ${p.stock} units
          </span>
          ${p.stock <= 25 ? '<span style="color: #b45309; font-size: 0.72rem; display: block;">(Low Stock)</span>' : ''}
        </td>
        <td>
          <span style="display: inline-block; padding: 3px 8px; border-radius: 9999px; font-size: 0.75rem; font-weight: 700; background: ${p.is_active ? '#dcfce7' : '#fee2e2'}; color: ${p.is_active ? '#15803d' : '#b91c1c'};">
            ${p.is_active ? 'Active' : 'Archived'}
          </span>
        </td>
        <td>
          <div style="display: flex; gap: 6px; align-items: center; flex-wrap: wrap;">
            ${isHero ? `
              <span style="display: inline-flex; align-items: center; padding: 4px 8px; font-size: 0.75rem; font-weight: 700; color: #15803d; background: #dcfce7; border-radius: 6px; border: 1px solid #86efac;">
                ✓ Active Hero
              </span>
            ` : `
              <button class="header-btn" style="padding: 4px 10px; font-size: 0.8rem; color: #15803d; border-color: #86efac; background: #f0fdf4;" onclick="setStoreHeroProduct(${p.id})">⭐ Make Hero</button>
            `}
            <button class="header-btn header-btn-ghost" style="padding: 4px 10px; font-size: 0.8rem;" onclick="openEditProductModal(${p.id})">Edit</button>
            <button class="header-btn" style="padding: 4px 10px; font-size: 0.8rem; color: #b45309;" onclick="archiveProduct(${p.id})">Archive</button>
            <button class="header-btn" style="padding: 4px 10px; font-size: 0.8rem; color: #ef4444;" onclick="permanentlyDeleteProduct(${p.id})">Delete</button>
          </div>
        </td>
      </tr>
    `;
  }).join('');
}

function openAddProductModal() {
  document.getElementById('product-form-modal-title').textContent = 'Add New Herbal Powder Product';
  document.getElementById('edit-product-id').value = '';
  document.getElementById('prod-form-name').value = '';
  document.getElementById('prod-form-botanical').value = '';
  populateCategorySelect();
  document.getElementById('prod-form-price').value = '199.00';
  document.getElementById('prod-form-compare').value = '249.00';
  document.getElementById('prod-form-stock').value = '100';
  document.getElementById('prod-form-badge').value = 'BESTSELLER';
  document.getElementById('prod-form-image').value = 'https://images.unsplash.com/photo-1608571423902-eed4a5ad8108?auto=format&fit=crop&w=800&q=80';
  document.getElementById('prod-form-desc').value = '';
  document.getElementById('prod-form-ingredients').value = '100% Pure Organic Plant Powder. Zero binders or fillers.';
  document.getElementById('prod-form-certifications').value = 'Batch-tested heavy metal safe • Shade-dried • FSSAI compliant facility';
  
  // Default variant pack sizes
  document.getElementById('prod-form-variants').value = JSON.stringify([
    { "size": "100 g", "price": 199.0, "stock": 50 },
    { "size": "250 g", "price": 449.0, "stock": 35 },
    { "size": "500 g", "price": 799.0, "stock": 15 }
  ], null, 2);

  document.getElementById('product-form-modal').classList.add('open');
}

function openEditProductModal(id) {
  const prod = adminState.products.find(p => p.id === id);
  if (!prod) return;

  document.getElementById('product-form-modal-title').textContent = 'Edit Herbal Product';
  document.getElementById('edit-product-id').value = prod.id;
  document.getElementById('prod-form-name').value = prod.name;
  document.getElementById('prod-form-botanical').value = prod.botanical_name || '';
  populateCategorySelect(prod.category);
  document.getElementById('prod-form-price').value = prod.price;
  document.getElementById('prod-form-compare').value = prod.compare_price || '';
  document.getElementById('prod-form-stock').value = prod.stock;
  document.getElementById('prod-form-badge').value = prod.badge || '';
  document.getElementById('prod-form-image').value = prod.image_url;
  document.getElementById('prod-form-desc').value = prod.description;
  document.getElementById('prod-form-ingredients').value = prod.ingredients || '';
  document.getElementById('prod-form-certifications').value = prod.certifications || '';
  document.getElementById('prod-form-variants').value = prod.variants ? JSON.stringify(prod.variants, null, 2) : '[]';

  document.getElementById('product-form-modal').classList.add('open');
}

function populateCategorySelect(selected = '') {
  const select = document.getElementById('prod-form-category');
  if (!select) return;

  const cats = adminState.categories.length > 0 ? adminState.categories : [
    { name: 'Herbal Powders' },
    { name: 'Ayurvedic Roots' },
    { name: 'Immunity & Wellness' },
    { name: 'Skin & Hair Botanicals' }
  ];

  select.innerHTML = cats.map(c => `
    <option value="${escapeHtml(c.name)}" ${c.name === selected ? 'selected' : ''}>${escapeHtml(c.name)}</option>
  `).join('');
}

function closeProductFormModal() {
  document.getElementById('product-form-modal').classList.remove('open');
}

async function handleProductFormSubmit(e) {
  e.preventDefault();
  const id = document.getElementById('edit-product-id').value;
  const isEditing = Boolean(id);

  let parsedVariants = [];
  try {
    const rawVariants = document.getElementById('prod-form-variants').value.trim();
    if (rawVariants) parsedVariants = JSON.parse(rawVariants);
  } catch (err) {
    alert('Variants JSON is invalid. Please format as: [{"size": "100 g", "price": 199, "stock": 50}]');
    return;
  }

  const payload = {
    name: document.getElementById('prod-form-name').value.trim(),
    botanical_name: document.getElementById('prod-form-botanical').value.trim(),
    category: document.getElementById('prod-form-category').value.trim(),
    price: parseFloat(document.getElementById('prod-form-price').value),
    compare_price: document.getElementById('prod-form-compare').value ? parseFloat(document.getElementById('prod-form-compare').value) : null,
    stock: parseInt(document.getElementById('prod-form-stock').value || '100'),
    badge: document.getElementById('prod-form-badge').value.trim(),
    image_url: document.getElementById('prod-form-image').value.trim(),
    description: document.getElementById('prod-form-desc').value.trim(),
    ingredients: document.getElementById('prod-form-ingredients').value.trim(),
    certifications: document.getElementById('prod-form-certifications').value.trim(),
    variants: parsedVariants
  };

  const url = isEditing ? `/api/admin/products/${id}` : '/api/admin/products';

  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${adminState.token}`
      },
      body: JSON.stringify(payload)
    });
    const data = await res.json();
    if (data.success) {
      showToast(isEditing ? 'Product updated successfully' : 'Product created successfully');
      closeProductFormModal();
      await loadProducts();
      await loadStats();
    } else {
      alert(data.error || 'Failed to save product');
    }
  } catch (err) {
    alert('Server communication error');
  }
}

async function archiveProduct(id) {
  if (!confirm('Are you sure you want to archive this product? It will be hidden from the customer storefront.')) return;
  try {
    const res = await fetch(`/api/admin/products/${id}`, {
      method: 'DELETE',
      headers: { 'Authorization': `Bearer ${adminState.token}` }
    });
    const data = await res.json();
    if (data.success) {
      showToast('Product archived');
      await loadProducts();
      await loadStats();
    }
  } catch (err) {
    alert('Failed to archive product');
  }
}

async function permanentlyDeleteProduct(id) {
  if (!confirm('DANGER: Are you sure you want to PERMANENTLY delete this product? This cannot be undone.')) return;
  try {
    const res = await fetch(`/api/admin/products/${id}/permanent`, {
      method: 'DELETE',
      headers: { 'Authorization': `Bearer ${adminState.token}` }
    });
    const data = await res.json();
    if (data.success) {
      showToast('Product permanently deleted');
      await loadProducts();
      await loadStats();
    } else {
      alert(data.error || 'Failed to delete');
    }
  } catch (err) {
    alert('Communication error');
  }
}

// ==========================================================================
// Categories Management
// ==========================================================================

async function loadCategories() {
  try {
    const res = await fetch('/api/admin/categories', {
      headers: { 'Authorization': `Bearer ${adminState.token}` }
    });
    const data = await res.json();
    if (data.success && data.categories) {
      adminState.categories = data.categories;
      renderAdminCategoriesTable();
    }
  } catch (err) {
    console.error('Failed to load categories:', err);
  }
}

function renderAdminCategoriesTable() {
  const tbody = document.getElementById('admin-categories-table-body');
  if (!tbody) return;

  tbody.innerHTML = adminState.categories.map(c => `
    <tr>
      <td><span style="font-size: 1.3rem;">${c.icon || '🌿'}</span></td>
      <td><strong>${escapeHtml(c.name)}</strong></td>
      <td><code style="font-size: 0.8rem; background: #f1f5f9; padding: 2px 6px; border-radius: 4px;">${escapeHtml(c.slug)}</code></td>
      <td style="font-size: 0.85rem; color: var(--text-muted);">${escapeHtml(c.description || '—')}</td>
      <td><strong>${c.product_count || 0}</strong> products</td>
      <td>
        <button class="header-btn" style="padding: 4px 10px; font-size: 0.8rem; color: #ef4444;" onclick="deleteCategory(${c.id})">Delete</button>
      </td>
    </tr>
  `).join('');
}

async function handleAddCategorySubmit(e) {
  e.preventDefault();
  const name = document.getElementById('cat-form-name').value.trim();
  const icon = document.getElementById('cat-form-icon').value.trim();
  const desc = document.getElementById('cat-form-desc').value.trim();

  try {
    const res = await fetch('/api/admin/categories', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${adminState.token}`
      },
      body: JSON.stringify({ name, icon, description: desc })
    });
    const data = await res.json();
    if (data.success) {
      showToast('Category created!');
      document.getElementById('cat-form-name').value = '';
      document.getElementById('cat-form-desc').value = '';
      await loadCategories();
    } else {
      alert(data.error || 'Failed to create category');
    }
  } catch (err) {
    alert('Communication error');
  }
}

async function deleteCategory(id) {
  if (!confirm('Are you sure you want to delete this category?')) return;
  try {
    const res = await fetch(`/api/admin/categories/${id}`, {
      method: 'DELETE',
      headers: { 'Authorization': `Bearer ${adminState.token}` }
    });
    const data = await res.json();
    if (data.success) {
      showToast('Category deleted');
      await loadCategories();
    }
  } catch (err) {
    alert('Failed to delete category');
  }
}

// ==========================================================================
// Customers Directory
// ==========================================================================

async function loadCustomers() {
  try {
    const res = await fetch('/api/admin/customers', {
      headers: { 'Authorization': `Bearer ${adminState.token}` }
    });
    const data = await res.json();
    if (data.success && data.customers) {
      adminState.customers = data.customers;
      renderAdminCustomersTable();
    }
  } catch (err) {
    console.error('Failed to load customers:', err);
  }
}

function renderAdminCustomersTable() {
  const tbody = document.getElementById('admin-customers-table-body');
  if (!tbody) return;

  const sym = adminState.settings.currency_symbol || '₹';

  if (adminState.customers.length === 0) {
    tbody.innerHTML = `<tr><td colspan="6" style="text-align: center; padding: 30px; color: var(--text-muted);">No registered customers yet.</td></tr>`;
    return;
  }

  tbody.innerHTML = adminState.customers.map(c => `
    <tr>
      <td>
        <strong>${escapeHtml(c.name)}</strong>
        <div style="font-size: 0.75rem; color: var(--text-muted);">${new Date(c.created_at).toLocaleDateString()}</div>
      </td>
      <td>${escapeHtml(c.email)}</td>
      <td>📱 ${escapeHtml(c.phone)}</td>
      <td>${escapeHtml([c.city, c.state, c.postal_code].filter(Boolean).join(', ') || '—')}</td>
      <td><strong>${c.order_count}</strong> orders</td>
      <td><strong style="color: var(--forest-deep);">${sym}${c.total_spent.toFixed(2)}</strong></td>
    </tr>
  `).join('');
}

// ==========================================================================
// Store & WhatsApp Settings
// ==========================================================================

async function loadSettings() {
  try {
    const res = await fetch('/api/settings?t=' + Date.now(), { cache: 'no-store' });
    const data = await res.json();
    if (data.success && data.settings) {
      adminState.settings = data.settings;
      renderSettingsForm();
    }
    if (adminState.token) {
      const rzpRes = await fetch('/api/admin/razorpay-config?t=' + Date.now(), {
        headers: { 'Authorization': `Bearer ${adminState.token}` },
        cache: 'no-store'
      });
      const rzpData = await rzpRes.json();
      if (rzpData.success) {
        updateRazorpayAdminUI(rzpData);
      }
    }
  } catch (err) {
    console.error('Failed to load settings:', err);
  }
}

function updateRazorpayAdminUI(cfg) {
  const setVal = (id, val) => {
    const el = document.getElementById(id);
    if (el) el.value = val !== undefined && val !== null ? val : '';
  };
  setVal('settings-razorpay-enabled', cfg.razorpay_enabled || '0');
  setVal('settings-razorpay-mode', cfg.razorpay_mode || 'test');
  setVal('settings-razorpay-key-id', cfg.razorpay_key_id || '');
  const secInput = document.getElementById('settings-razorpay-key-secret');
  if (secInput) secInput.value = '';

  const hint = document.getElementById('razorpay-secret-hint');
  if (hint) {
    hint.textContent = cfg.has_secret ? `Saved (${cfg.secret_hint})` : 'Not set yet';
    hint.style.color = cfg.has_secret ? '#16a34a' : '#dc2626';
  }

  const badge = document.getElementById('razorpay-status-badge');
  if (badge) {
    const ready = cfg.razorpay_enabled === '1' && cfg.razorpay_key_id && cfg.has_secret;
    if (ready) {
      badge.textContent = cfg.razorpay_mode === 'live' ? '● Live Active' : '● Test Mode Active';
      badge.style.background = '#dcfce7';
      badge.style.color = '#15803d';
    } else {
      badge.textContent = cfg.razorpay_enabled === '1' ? 'Missing Keys' : 'Disabled';
      badge.style.background = '#fee2e2';
      badge.style.color = '#b91c1c';
    }
  }
}

function populateHeroProductDropdown() {
  const sel = document.getElementById('settings-hero-product');
  if (!sel) return;
  const currentHero = String(adminState.settings.hero_product_id || '1');
  if (adminState.products && adminState.products.length > 0) {
    sel.innerHTML = adminState.products.map(p => `
      <option value="${p.id}" ${String(p.id) === currentHero ? 'selected' : ''}>
        ${escapeHtml(p.name)} (${p.botanical_name || p.category}) - ID #${p.id}
      </option>
    `).join('');
  } else {
    sel.value = currentHero;
  }
}

async function setStoreHeroProduct(productId) {
  try {
    const res = await fetch('/api/admin/set-hero-product', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${adminState.token}`
      },
      body: JSON.stringify({ product_id: productId })
    });
    const data = await res.json();
    if (data.success) {
      adminState.settings.hero_product_id = String(productId);
      showToast(`⭐ Hero product changed to: ${data.product_name}!`);
      renderAdminProductsTable();
      populateHeroProductDropdown();
    } else {
      alert(data.error || 'Failed to update hero product');
    }
  } catch (err) {
    alert('Communication error updating hero product');
  }
}

function updateLogoPreview(url) {
  const preview = document.getElementById('settings-logo-preview');
  if (preview && url) {
    preview.src = url;
  }
}

function resetDefaultLogo() {
  const input = document.getElementById('settings-logo-url');
  if (input) input.value = '/images/logo.png';
  updateLogoPreview('/images/logo.png');
  showToast('Logo reset to default. Click Save to apply.');
}

async function handleAdminLogoFileUpload(e) {
  const file = e.target.files && e.target.files[0];
  if (!file) return;

  if (!file.type.startsWith('image/')) {
    alert('Please select an image file (PNG, JPG, WebP, SVG).');
    return;
  }

  if (file.size > 5 * 1024 * 1024) {
    alert('Image file size must be under 5MB.');
    return;
  }

  const reader = new FileReader();
  reader.onload = async () => {
    const base64Data = reader.result;
    showToast('Uploading logo image...');
    try {
      const res = await fetch('/api/admin/upload-logo', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${adminState.token}`
        },
        body: JSON.stringify({
          image_data: base64Data,
          filename: file.name
        })
      });
      const data = await res.json();
      if (data.success && data.logo_url) {
        adminState.settings.logo_url = data.logo_url;
        const logoInput = document.getElementById('settings-logo-url');
        if (logoInput) logoInput.value = data.logo_url;
        updateLogoPreview(data.logo_url);
        document.querySelectorAll('.site-logo-img').forEach(img => {
          img.src = data.logo_url;
        });
        showToast('Logo image uploaded and updated successfully!');
      } else {
        alert(data.error || 'Failed to upload logo image');
      }
    } catch (err) {
      alert('Communication error uploading logo');
    }
  };
  reader.readAsDataURL(file);
}

async function handleAdminProfileSubmit(e) {
  if (e) e.preventDefault();
  const newName = (document.getElementById('profile-admin-name')?.value || '').trim();
  const alertEl = document.getElementById('admin-profile-alert');
  const btn = document.getElementById('btn-save-admin-name');

  if (!newName) {
    alert('Please enter a valid administrator name.');
    return;
  }

  btn.disabled = true;
  btn.textContent = 'Updating...';

  try {
    const res = await fetch('/api/admin/update-profile', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${adminState.token}`
      },
      body: JSON.stringify({ name: newName })
    });
    const data = await res.json();
    if (data.success) {
      if (adminState.settings) {
        adminState.settings.admin_name = newName;
        adminState.settings.contact_person = newName;
      }
      const adminNameDisplay = document.getElementById('admin-display-name');
      if (adminNameDisplay) adminNameDisplay.textContent = newName;
      const settingsAdminInput = document.getElementById('settings-admin-name');
      if (settingsAdminInput) settingsAdminInput.value = newName;

      if (alertEl) {
        alertEl.style.display = 'block';
        alertEl.style.background = '#dcfce7';
        alertEl.style.border = '1px solid #86efac';
        alertEl.style.color = '#15803d';
        alertEl.textContent = 'Administrator profile name updated successfully!';
      }
      showToast('Admin name updated successfully!');
    } else {
      if (alertEl) {
        alertEl.style.display = 'block';
        alertEl.style.background = '#fee2e2';
        alertEl.style.border = '1px solid #fca5a5';
        alertEl.style.color = '#b91c1c';
        alertEl.textContent = data.error || 'Failed to update name';
      }
    }
  } catch (err) {
    alert('Network error while updating profile');
  } finally {
    btn.disabled = false;
    btn.textContent = 'Update Admin Name';
  }
}

function renderSettingsForm() {
  const s = adminState.settings;
  const setVal = (id, val) => {
    const el = document.getElementById(id);
    if (el) el.value = val || '';
  };

  const currentAdminName = s.admin_name || s.contact_person || (adminState.admin && adminState.admin.name) || 'Prateek Mishra';
  setVal('settings-admin-name', currentAdminName);
  setVal('profile-admin-name', currentAdminName);
  const adminNameDisplay = document.getElementById('admin-display-name');
  if (adminNameDisplay) adminNameDisplay.textContent = currentAdminName;

  const logoUrl = s.logo_url || '/images/logo.png';
  setVal('settings-logo-url', logoUrl);
  updateLogoPreview(logoUrl);
  document.querySelectorAll('.site-logo-img').forEach(img => {
    img.src = logoUrl;
  });

  setVal('settings-store-name', s.store_name);
  setVal('settings-hero-headline', s.hero_headline || 'Pure Indian Herbal Powders,');
  setVal('settings-tagline', s.tagline);
  populateHeroProductDropdown();
  setVal('settings-hero-product', s.hero_product_id || '1');
  setVal('settings-wa-number', s.whatsapp_number);
  setVal('settings-email', s.support_email);
  setVal('settings-phone', s.support_phone);
  setVal('settings-address', s.address);
  setVal('settings-currency', s.currency_symbol);
  setVal('settings-free-ship', s.free_shipping_threshold);
  setVal('settings-std-ship', s.standard_shipping_fee);
  setVal('settings-announcement', s.announcement_bar);
  setVal('settings-story-subtitle', s.story_subtitle || 'Ethical Sourcing & Heritage');
  setVal('settings-story-title', s.story_title || 'Rooted in Nature, Verified by Modern Science');
  setVal('settings-story', s.brand_story);
  setVal('settings-story-p1-title', s.story_pillar1_title || 'Smallholder Farms');
  setVal('settings-story-p1-desc', s.story_pillar1_desc || 'Direct fair-trade procurement supporting regenerative soil practices across rural India.');
  setVal('settings-story-p2-title', s.story_pillar2_title || 'Shade Dehydration');
  setVal('settings-story-p2-desc', s.story_pillar2_desc || 'Drying below 40°C prevents heat destruction of delicate enzymes, tannins, and vitamins.');
  setVal('settings-story-p3-title', s.story_pillar3_title || 'Transparent Testing');
  setVal('settings-story-p3-desc', s.story_pillar3_desc || 'Every production run is screened for microbials and heavy metals before packaging.');
  setVal('settings-quality', s.quality_promise);
  setVal('settings-shipping-policy', s.shipping_policy);
  setVal('settings-returns-policy', s.returns_policy);
  setVal('settings-privacy-policy', s.privacy_policy);
  setVal('settings-terms-policy', s.terms_policy);

  // Footer Herbal Collection Section
  setVal('settings-footer-herbal-title', s.footer_herbal_title || 'Herbal Collection');
  const herbalContainer = document.getElementById('footer-herbal-items-container');
  if (herbalContainer) {
    herbalContainer.innerHTML = '';
    let items = [];
    if (s.footer_herbal_links) {
      try {
        items = typeof s.footer_herbal_links === 'string' ? JSON.parse(s.footer_herbal_links) : s.footer_herbal_links;
      } catch (e) {
        items = [];
      }
    }
    if (!Array.isArray(items) || items.length === 0) {
      items = [
        { label: 'Organic Moringa Leaf Powder', url: '#catalog' },
        { label: 'Wild Awla (Amla) Powder', url: '#catalog' },
        { label: 'Pure Single-Origin Turmeric Powder', url: '#catalog' }
      ];
    }
    items.forEach(item => {
      addFooterHerbalItemRow(item.label || item.name || '', item.url || '#catalog');
    });
  }
}

function addFooterHerbalItemRow(label = '', url = '#catalog') {
  const container = document.getElementById('footer-herbal-items-container');
  if (!container) return;

  const row = document.createElement('div');
  row.className = 'footer-herbal-row';
  row.style.cssText = 'display: flex; gap: 10px; align-items: center; background: #fafaf9; border: 1.5px solid var(--border-light); padding: 8px 12px; border-radius: 6px;';
  
  row.innerHTML = `
    <span style="color: var(--primary); font-size: 1.1rem; user-select: none;">🌿</span>
    <input type="text" class="footer-herbal-label-input" placeholder="Display Label (e.g. Organic Moringa Leaf)" value="${escapeHtml(label)}" style="flex: 2; padding: 8px 10px; font-size: 0.88rem; border: 1px solid var(--border-light); border-radius: 4px;" required />
    <input type="text" class="footer-herbal-url-input" placeholder="URL / Anchor (e.g. #catalog)" value="${escapeHtml(url)}" style="flex: 1.5; padding: 8px 10px; font-size: 0.88rem; border: 1px solid var(--border-light); border-radius: 4px;" />
    <button type="button" onclick="this.closest('.footer-herbal-row').remove()" title="Delete this link" style="background: transparent; border: none; color: #dc2626; font-size: 1.1rem; cursor: pointer; padding: 4px 6px; border-radius: 4px;">
      🗑️
    </button>
  `;
  container.appendChild(row);
}

function autoPopulateFooterHerbalLinks() {
  const container = document.getElementById('footer-herbal-items-container');
  if (!container) return;

  container.innerHTML = '';
  const products = (adminState && adminState.products && adminState.products.length > 0)
    ? adminState.products
    : [
        { name: 'Organic Moringa Leaf Powder' },
        { name: 'Wild Awla (Amla) Powder' },
        { name: 'Pure Single-Origin Turmeric Powder' }
      ];

  products.forEach(p => {
    addFooterHerbalItemRow(p.name, '#catalog');
  });

  showToast('Populated footer herbal collection links from active catalog! 🌿');
}

function getFooterHerbalItemsData() {
  const rows = document.querySelectorAll('.footer-herbal-row');
  const items = [];
  rows.forEach(r => {
    const label = (r.querySelector('.footer-herbal-label-input')?.value || '').trim();
    const url = (r.querySelector('.footer-herbal-url-input')?.value || '').trim() || '#catalog';
    if (label) {
      items.push({ label, url, category: 'Herbal Powders' });
    }
  });
  return items;
}

async function saveDeliveryChargesQuick() {
  const stdInput = document.getElementById('settings-std-ship');
  const freeInput = document.getElementById('settings-free-ship');
  const btn = document.getElementById('btn-quick-save-delivery');
  const stdVal = parseFloat(stdInput?.value);
  const freeVal = parseFloat(freeInput?.value);

  if (Number.isNaN(stdVal) || stdVal < 0 || Number.isNaN(freeVal) || freeVal < 0) {
    alert('Please enter valid non-negative numbers (0 or higher) for Delivery Charge and Free Delivery Threshold.');
    return;
  }

  if (btn) {
    btn.disabled = true;
    btn.textContent = 'Saving...';
  }
  try {
    const res = await fetch('/api/admin/settings', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${adminState.token}`
      },
      body: JSON.stringify({
        standard_shipping_fee: String(stdVal),
        free_shipping_threshold: String(freeVal)
      })
    });
    const data = await res.json();
    if (data.success && data.settings) {
      adminState.settings = data.settings;
      showToast(`Delivery charges updated (₹${stdVal}, free above ₹${freeVal})! 🚚`);
    } else {
      alert(data.error || 'Failed to update delivery charges');
    }
  } catch (err) {
    alert('Connection error while saving delivery charges');
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = '✓ Update Delivery Charges';
    }
  }
}

async function handleSettingsSubmit(e) {
  e.preventDefault();
  const btn = document.getElementById('btn-save-settings');
  btn.disabled = true;
  btn.textContent = 'Saving Store Configuration...';

  const getVal = (id) => (document.getElementById(id)?.value || '').trim();

  const payload = {
    store_name: getVal('settings-store-name'),
    hero_headline: getVal('settings-hero-headline') || 'Pure Indian Herbal Powders,',
    tagline: getVal('settings-tagline'),
    logo_url: getVal('settings-logo-url') || '/images/logo.png',
    admin_name: getVal('settings-admin-name'),
    contact_person: getVal('settings-admin-name'),
    hero_product_id: getVal('settings-hero-product') || '1',
    whatsapp_number: getVal('settings-wa-number'),
    support_email: getVal('settings-email'),
    support_phone: getVal('settings-phone'),
    address: getVal('settings-address'),
    currency_symbol: getVal('settings-currency'),
    free_shipping_threshold: getVal('settings-free-ship'),
    standard_shipping_fee: getVal('settings-std-ship'),
    announcement_bar: getVal('settings-announcement'),
    story_subtitle: getVal('settings-story-subtitle'),
    story_title: getVal('settings-story-title'),
    brand_story: getVal('settings-story'),
    story_pillar1_title: getVal('settings-story-p1-title'),
    story_pillar1_desc: getVal('settings-story-p1-desc'),
    story_pillar2_title: getVal('settings-story-p2-title'),
    story_pillar2_desc: getVal('settings-story-p2-desc'),
    story_pillar3_title: getVal('settings-story-p3-title'),
    story_pillar3_desc: getVal('settings-story-p3-desc'),
    quality_promise: getVal('settings-quality'),
    shipping_policy: getVal('settings-shipping-policy'),
    returns_policy: getVal('settings-returns-policy'),
    privacy_policy: getVal('settings-privacy-policy'),
    terms_policy: getVal('settings-terms-policy'),
    footer_herbal_title: getVal('settings-footer-herbal-title') || 'Herbal Collection',
    footer_herbal_links: JSON.stringify(getFooterHerbalItemsData()),
    razorpay_enabled: getVal('settings-razorpay-enabled') || '0',
    razorpay_mode: getVal('settings-razorpay-mode') || 'test',
    razorpay_key_id: getVal('settings-razorpay-key-id')
  };
  const rzpSecret = getVal('settings-razorpay-key-secret');
  if (rzpSecret) {
    payload.razorpay_key_secret = rzpSecret;
  }

  try {
    const res = await fetch('/api/admin/settings', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${adminState.token}`
      },
      body: JSON.stringify(payload)
    });
    const data = await res.json();
    if (data.success && data.settings) {
      adminState.settings = data.settings;
      const logoUrl = adminState.settings.logo_url || '/images/logo.png';
      document.querySelectorAll('.site-logo-img').forEach(img => {
        img.src = logoUrl;
      });
      const newAdminName = adminState.settings.admin_name || getVal('settings-admin-name');
      const adminNameDisplay = document.getElementById('admin-display-name');
      if (adminNameDisplay && newAdminName) adminNameDisplay.textContent = newAdminName;
      const profileNameInput = document.getElementById('profile-admin-name');
      if (profileNameInput && newAdminName) profileNameInput.value = newAdminName;

      await loadSettings();
      showToast('Store settings, Razorpay config & admin profile saved successfully!');
      renderStats();
      renderAdminProductsTable();
      populateHeroProductDropdown();
    } else {
      alert(data.error || 'Failed to save settings');
    }
  } catch (err) {
    alert('Communication error while updating settings');
  } finally {
    btn.disabled = false;
    btn.textContent = 'Save All Store Settings';
  }
}

// Change Admin Password
async function handleAdminChangePassword(e) {
  if (e) e.preventDefault();
  const currentPwd = document.getElementById('admin-current-pwd').value;
  const newPwd = document.getElementById('admin-new-pwd').value;
  const confirmPwd = document.getElementById('admin-confirm-pwd').value;
  const alertEl = document.getElementById('admin-pwd-alert');
  const btn = document.getElementById('btn-change-pwd');

  alertEl.style.display = 'none';

  if (!currentPwd || !newPwd || !confirmPwd) {
    alertEl.style.display = 'block';
    alertEl.style.background = '#FEF2F2';
    alertEl.style.color = '#B91C1C';
    alertEl.style.border = '1px solid #FECACA';
    alertEl.textContent = 'All password fields are required.';
    return;
  }

  if (newPwd.length < 6) {
    alertEl.style.display = 'block';
    alertEl.style.background = '#FEF2F2';
    alertEl.style.color = '#B91C1C';
    alertEl.style.border = '1px solid #FECACA';
    alertEl.textContent = 'New password must be at least 6 characters.';
    return;
  }

  if (newPwd !== confirmPwd) {
    alertEl.style.display = 'block';
    alertEl.style.background = '#FEF2F2';
    alertEl.style.color = '#B91C1C';
    alertEl.style.border = '1px solid #FECACA';
    alertEl.textContent = 'New passwords do not match. Please re-enter.';
    return;
  }

  btn.disabled = true;
  btn.textContent = 'Updating Password...';

  try {
    const res = await fetch('/api/admin/change-password', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${adminState.token}`
      },
      body: JSON.stringify({
        current_password: currentPwd,
        new_password: newPwd
      })
    });
    const data = await res.json();
    if (data.success) {
      alertEl.style.display = 'block';
      alertEl.style.background = '#ECFDF5';
      alertEl.style.color = '#065F46';
      alertEl.style.border = '1px solid #A7F3D0';
      alertEl.textContent = '✓ Admin password changed successfully!';
      showToast('Admin password updated successfully!');
      document.getElementById('admin-current-pwd').value = '';
      document.getElementById('admin-new-pwd').value = '';
      document.getElementById('admin-confirm-pwd').value = '';
    } else {
      alertEl.style.display = 'block';
      alertEl.style.background = '#FEF2F2';
      alertEl.style.color = '#B91C1C';
      alertEl.style.border = '1px solid #FECACA';
      alertEl.textContent = data.error || 'Failed to update password.';
    }
  } catch (err) {
    alertEl.style.display = 'block';
    alertEl.style.background = '#FEF2F2';
    alertEl.style.color = '#B91C1C';
    alertEl.style.border = '1px solid #FECACA';
    alertEl.textContent = 'Communication error while updating password.';
  } finally {
    btn.disabled = false;
    btn.textContent = 'Update Admin Password';
  }
}

// Navigation Tabs
function switchAdminTab(tab) {
  adminState.activeTab = tab;
  document.querySelectorAll('.admin-nav-item').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.tab === tab);
  });

  const panes = ['orders', 'products', 'categories', 'customers', 'settings'];
  panes.forEach(p => {
    const el = document.getElementById(`admin-pane-${p}`);
    if (el) el.style.display = p === tab ? 'block' : 'none';
  });
}

// Toast
function showToast(message) {
  const container = document.getElementById('toast-container');
  if (!container) return;

  const toast = document.createElement('div');
  toast.className = 'toast';
  toast.innerHTML = `<span>⚙️</span> <span>${escapeHtml(message)}</span>`;
  container.appendChild(toast);

  setTimeout(() => toast.classList.add('show'), 10);
  setTimeout(() => {
    toast.classList.remove('show');
    setTimeout(() => toast.remove(), 300);
  }, 3200);
}

function escapeHtml(text) {
  if (!text) return '';
  return text.toString()
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}
