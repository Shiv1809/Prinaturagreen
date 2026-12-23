/**
 * PRINATURA — Storefront & Customer Portal
 * Indian Organic Herbal Powders & WhatsApp Checkout Engine
 */

const state = {
  products: [],
  categories: [],
  cart: JSON.parse(localStorage.getItem('rr_cart') || '[]'),
  user: null,
  token: localStorage.getItem('rr_token') || null,
  settings: {
    store_name: 'Prinatura',
    tagline: 'Pure Indian Herbal Botanicals & Traditional Powders',
    whatsapp_number: '919424704981',
    support_email: 'prinaturagreen@gmail.com',
    support_phone: '+91 94247 04981',
    address: '42 Veda Herbals Estate, Bengaluru, Karnataka 560076',
    currency_symbol: '₹',
    currency_code: 'INR',
    free_shipping_threshold: 499,
    standard_shipping_fee: 49,
    announcement_bar: '🌿 Pure Single-Herb Indian Botanicals • Independent Lab-Tested • Free Delivery Above ₹499'
  },
  activeCategory: 'All',
  searchQuery: '',
  sortOrder: 'featured',
  checkoutPending: false,
  selectedVariants: {}, // Map product.id -> selected variant object
  cardImageIndices: {}  // Map product.id -> current image slide index on card
};

// ==========================================================================
// Initialization
// ==========================================================================

document.addEventListener('DOMContentLoaded', async () => {
  const urlParams = new URLSearchParams(window.location.search);
  const urlCategory = urlParams.get('category');
  if (urlCategory) {
    state.activeCategory = urlCategory;
  }
  await loadSettings();
  await checkAuth();
  await loadCategories();
  await loadProducts();
  setupEventListeners();
  updateCartUI();
});

// ==========================================================================
// API & Data Fetching
// ==========================================================================

function getShippingConfig() {
  const parsedFree = parseFloat(state.settings.free_shipping_threshold);
  const parsedStd = parseFloat(state.settings.standard_shipping_fee);
  return {
    freeThreshold: Number.isFinite(parsedFree) && parsedFree >= 0 ? parsedFree : 499,
    standardShipping: Number.isFinite(parsedStd) && parsedStd >= 0 ? parsedStd : 49
  };
}

async function loadSettings() {
  try {
    const res = await fetch('/api/settings?t=' + Date.now(), { cache: 'no-store' });
    const data = await res.json();
    if (data.success && data.settings) {
      state.settings = { ...state.settings, ...data.settings };
      const cfg = getShippingConfig();
      state.settings.free_shipping_threshold = cfg.freeThreshold;
      state.settings.standard_shipping_fee = cfg.standardShipping;
      applySettingsToUI();
      if (typeof updateCartUI === 'function') {
        updateCartUI();
      }
    }
  } catch (err) {
    console.error('Failed to load settings:', err);
  }
}

async function loadCategories() {
  try {
    const res = await fetch('/api/categories');
    const data = await res.json();
    if (data.success && data.categories) {
      state.categories = data.categories;
      renderCategoryFilters();
    }
  } catch (err) {
    console.error('Failed to load categories:', err);
  }
}

async function checkAuth() {
  if (!state.token) {
    renderUserNav();
    return;
  }
  try {
    const res = await fetch('/api/auth/me', {
      headers: { 'Authorization': `Bearer ${state.token}` }
    });
    const data = await res.json();
    if (data.success && data.user) {
      state.user = data.user;
    } else {
      logout(false);
    }
  } catch (err) {
    console.error('Auth verification error:', err);
    logout(false);
  }
  renderUserNav();
}

async function loadProducts() {
  const container = document.getElementById('products-grid');

  if (container) {
    container.innerHTML = `
      <div style="grid-column: 1 / -1; text-align: center; padding: 50px 20px; color: var(--text-muted);">
        <div class="float-subtle" style="font-size: 2rem; margin-bottom: 12px;">🌿</div>
        <p style="font-weight: 600;">Sourcing pure botanical powders...</p>
      </div>
    `;
  }

  try {
    const params = new URLSearchParams();
    if (state.activeCategory && state.activeCategory !== 'All') {
      params.append('category', state.activeCategory);
    }
    if (state.searchQuery) {
      params.append('search', state.searchQuery);
    }
    if (state.sortOrder) {
      params.append('sort', state.sortOrder);
    }

    const res = await fetch(`/api/products?${params.toString()}`, { cache: 'no-store' });
    const data = await res.json();
    if (data.success) {
      state.products = data.products;
      // Default initial variant for each product
      state.products.forEach(p => {
        if (p.variants && p.variants.length > 0 && !state.selectedVariants[p.id]) {
          state.selectedVariants[p.id] = p.variants[0];
        }
      });
      renderProducts();
      renderHeroProduct();
      if (typeof renderProductDetailPage === 'function') {
        renderProductDetailPage();
      }
    }
  } catch (err) {
    if (container) {
      container.innerHTML = `
        <div style="grid-column: 1 / -1; text-align: center; padding: 40px; color: #b91c1c;">
          <p>Could not connect to the apothecary catalog. Please refresh or try again.</p>
        </div>
      `;
    }
  }
}

function openProductPage(productId) {
  const selected = state.selectedVariants[productId];
  const variantQuery = selected && selected.size ? `&variant=${encodeURIComponent(selected.size)}` : '';
  window.location.href = `/product?id=${encodeURIComponent(productId)}${variantQuery}`;
}

// ==========================================================================
// UI Updates & Dynamic Settings
// ==========================================================================

function applySettingsToUI() {
  const s = state.settings;
  const sym = s.currency_symbol || '₹';

  // Site Logo
  const logoUrl = s.logo_url || '/images/logo.png';
  document.querySelectorAll('.site-logo-img').forEach(img => {
    img.src = logoUrl;
  });

  // Currency symbols
  document.querySelectorAll('.currency-sym').forEach(el => el.textContent = sym);

  // Store name
  document.querySelectorAll('.store-name-text').forEach(el => el.textContent = s.store_name);

  // Big Front Hero Headline & Tagline
  const heroHeadlineEl = document.getElementById('hero-headline-text');
  if (heroHeadlineEl && s.hero_headline) {
    heroHeadlineEl.textContent = s.hero_headline;
  }
  const heroTaglineEl = document.getElementById('hero-tagline-text');
  if (heroTaglineEl && s.tagline) {
    heroTaglineEl.textContent = s.tagline;
  }

  // Announcement bar
  const annEl = document.getElementById('announcement-bar-text');
  if (annEl && s.announcement_bar) {
    annEl.textContent = s.announcement_bar;
  }

  // Brand story & Our Story section
  const storySubtitleEl = document.getElementById('story-subtitle-text');
  if (storySubtitleEl && s.story_subtitle) storySubtitleEl.textContent = s.story_subtitle;
  const storyTitleEl = document.getElementById('story-title-text');
  if (storyTitleEl && s.story_title) storyTitleEl.textContent = s.story_title;
  const storyEl = document.getElementById('brand-story-text');
  if (storyEl && s.brand_story) {
    storyEl.textContent = s.brand_story;
  }
  const p1Title = document.getElementById('story-p1-title');
  if (p1Title && s.story_pillar1_title) p1Title.textContent = s.story_pillar1_title;
  const p1Desc = document.getElementById('story-p1-desc');
  if (p1Desc && s.story_pillar1_desc) p1Desc.textContent = s.story_pillar1_desc;
  const p2Title = document.getElementById('story-p2-title');
  if (p2Title && s.story_pillar2_title) p2Title.textContent = s.story_pillar2_title;
  const p2Desc = document.getElementById('story-p2-desc');
  if (p2Desc && s.story_pillar2_desc) p2Desc.textContent = s.story_pillar2_desc;
  const p3Title = document.getElementById('story-p3-title');
  if (p3Title && s.story_pillar3_title) p3Title.textContent = s.story_pillar3_title;
  const p3Desc = document.getElementById('story-p3-desc');
  if (p3Desc && s.story_pillar3_desc) p3Desc.textContent = s.story_pillar3_desc;

  // Quality promise
  const qualityEl = document.getElementById('quality-promise-text');
  if (qualityEl && s.quality_promise) {
    qualityEl.textContent = s.quality_promise;
  }

  // Contact details in footer
  const emailEl = document.getElementById('footer-contact-email');
  if (emailEl) emailEl.textContent = s.support_email;
  const emailCareBtn = document.getElementById('footer-email-care-btn');
  if (emailCareBtn && s.support_email) {
    emailCareBtn.href = `mailto:${s.support_email}`;
  }
  const phoneEl = document.getElementById('footer-contact-phone');
  if (phoneEl) phoneEl.textContent = s.support_phone;
  const addrEl = document.getElementById('footer-contact-address');
  if (addrEl) addrEl.textContent = s.address;

  // Fallback modal contact
  const fbEmail = document.getElementById('fallback-email-text');
  if (fbEmail && s.support_email) fbEmail.textContent = s.support_email;
  const fbPhone = document.getElementById('fallback-phone-text');
  if (fbPhone && s.support_phone) fbPhone.textContent = s.support_phone;

  // WhatsApp hotline links
  const waLinks = document.querySelectorAll('.dynamic-wa-link');
  const cleanWa = (s.whatsapp_number || '919424704981').replace(/[^0-9]/g, '');
  waLinks.forEach(a => {
    a.href = `https://api.whatsapp.com/send?phone=${cleanWa}&text=${encodeURIComponent(`Hi ${s.store_name}! I have a question about your natural herbal powders.`)}`;
  });

  // Footer Herbal Collection Section
  const herbalHeadingEl = document.getElementById('footer-herbal-heading');
  if (herbalHeadingEl && s.footer_herbal_title) {
    herbalHeadingEl.textContent = s.footer_herbal_title;
  }

  const herbalListEl = document.getElementById('footer-herbal-list');
  if (herbalListEl) {
    let items = [];
    if (s.footer_herbal_links) {
      try {
        items = typeof s.footer_herbal_links === 'string' ? JSON.parse(s.footer_herbal_links) : s.footer_herbal_links;
      } catch (e) {
        items = [];
      }
    }
    if (Array.isArray(items) && items.length > 0) {
      herbalListEl.innerHTML = items.map(item => {
        const url = item.url || '#catalog';
        const label = item.label || item.name || '';
        const isHash = url.startsWith('#');
        const onclickAttr = isHash ? `onclick="filterCategory('All')"` : '';
        return `<li><a href="${escapeHtml(url)}" ${onclickAttr}>${escapeHtml(label)}</a></li>`;
      }).join('');
    }
  }

  renderHeroProduct();
}

function renderCategoryFilters() {
  const container = document.getElementById('category-filter-tabs');
  if (!container) return;

  let html = `<button class="cat-tab-btn ${state.activeCategory === 'All' ? 'active' : ''}" data-category="All" onclick="filterCategory('All')">All Herbal Powders</button>`;
  state.categories.forEach(cat => {
    const isActive = state.activeCategory === cat.name ? 'active' : '';
    html += `<button class="cat-tab-btn ${isActive}" data-category="${escapeHtml(cat.name)}" onclick="filterCategory('${escapeHtml(cat.name)}')">${cat.icon || '🌿'} ${escapeHtml(cat.name)}</button>`;
  });
  container.innerHTML = html;
}

function renderProducts() {
  const container = document.getElementById('products-grid');
  if (!container) return;

  if (state.products.length === 0) {
    container.innerHTML = `
      <div style="grid-column: 1 / -1; text-align: center; padding: 60px 20px; color: var(--text-muted); background: #ffffff; border-radius: var(--radius-md); border: 1px solid var(--border-light);">
        <p style="font-size: 1.15rem; font-weight: 700; color: var(--forest-deep); margin-bottom: 8px;">No herbal powders match your criteria</p>
        <p style="font-size: 0.9rem; max-width: 400px; margin: 0 auto 18px auto;">Try searching for generic herbs like moringa, neem, or ashwagandha, or clear your category filter.</p>
        <button onclick="filterCategory('All')" class="btn-primary" style="padding: 10px 24px; font-size: 0.9rem;">View Complete Collection</button>
      </div>
    `;
    return;
  }

  const sym = state.settings.currency_symbol || '₹';

  container.innerHTML = state.products.map(p => {
    const currentVariant = state.selectedVariants[p.id] || (p.variants && p.variants[0]) || { size: '200 g', price: p.price, mrp: p.compare_price };
    const displayPrice = currentVariant.price || p.price;
    const displayMrp = currentVariant.mrp || p.compare_price;
    const displayDiscount = currentVariant.discount || (displayMrp && displayMrp > displayPrice ? Math.round(((displayMrp - displayPrice) / displayMrp) * 100) + '%' : '');

    // Variant pills for 200g, 400g
    let variantPillsHtml = '';
    if (p.variants && p.variants.length > 0) {
      variantPillsHtml = `
        <div class="card-variant-selector">
          ${p.variants.map(v => `
            <button
              class="variant-pill-btn ${v.size === currentVariant.size ? 'active' : ''}"
              onclick="selectProductVariant(${p.id}, '${escapeHtml(v.size)}', event)"
              title="${escapeHtml(v.size)} — ${sym}${v.price}"
            >
              ${escapeHtml(v.size)}
            </button>
          `).join('')}
        </div>
      `;
    }

    const variantImages = (Array.isArray(currentVariant.images) && currentVariant.images.length > 0)
      ? currentVariant.images
      : [currentVariant.image_url || p.image_url];
    const imgIdx = Math.min(state.cardImageIndices[p.id] || 0, variantImages.length - 1);
    const displayImg = variantImages[imgIdx] || currentVariant.image_url || p.image_url;
    const hasGallery = variantImages.length > 1;

    return `
      <div class="product-card" data-id="${p.id}">
        <div class="product-image-box" onclick="openProductPage(${p.id})" style="cursor: pointer;">
          <img id="card-img-${p.id}" src="${displayImg}" alt="${escapeHtml(p.name)}" loading="lazy" />
          ${p.badge ? `<span class="product-badge-pill">${escapeHtml(p.badge)}</span>` : ''}
          <button type="button" class="card-slide-arrow prev" id="card-prev-${p.id}" onclick="cycleCardImage(${p.id}, -1, event)" aria-label="Previous image" ${hasGallery ? '' : 'style="display: none;"'}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6"></polyline></svg>
          </button>
          <button type="button" class="card-slide-arrow next" id="card-next-${p.id}" onclick="cycleCardImage(${p.id}, 1, event)" aria-label="Next image" ${hasGallery ? '' : 'style="display: none;"'}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"></polyline></svg>
          </button>
          <span class="card-slide-counter" id="card-counter-${p.id}" ${hasGallery ? '' : 'style="display: none;"'}>${hasGallery ? `${imgIdx + 1} / ${variantImages.length}` : ''}</span>
          <button class="quick-view-btn" onclick="event.stopPropagation(); openProductPage(${p.id});">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
            View Product Details
          </button>
        </div>
        <div class="product-info">
          <div style="display: flex; justify-content: space-between; align-items: baseline; margin-bottom: 4px;">
            <span class="product-category-text">${escapeHtml(p.category)}</span>
            ${p.botanical_name ? `<span style="font-size: 0.75rem; font-style: italic; color: var(--text-light);">${escapeHtml(p.botanical_name)}</span>` : ''}
          </div>
          <h3 class="product-name" title="${escapeHtml(p.name)}" onclick="openProductPage(${p.id})" style="cursor: pointer;">
            ${escapeHtml(p.name)}
          </h3>

          <div class="product-rating">
            <span class="rating-stars">★★★★★</span>
            <strong>${p.rating || '4.9'}</strong>
            <span>(${p.reviews_count || '50'} verified)</span>
          </div>

          <!-- Pack Size Variants Pill Selector -->
          ${variantPillsHtml}

          <div class="product-bottom-row">
            <div class="price-container">
              <span class="price-current" id="card-price-${p.id}">${sym}${displayPrice.toFixed(0)}</span>
              ${displayMrp && displayMrp > displayPrice ? `<span class="price-compare" id="card-mrp-${p.id}">${sym}${displayMrp.toFixed(0)}</span>` : ''}
              ${displayDiscount ? `<span class="price-discount-tag" id="card-discount-${p.id}">${displayDiscount.includes('off') ? displayDiscount : displayDiscount + ' off'}</span>` : ''}
            </div>
            <button class="btn-add-cart" onclick="addToCart(${p.id})" title="Add ${escapeHtml(currentVariant.size || '200 g')} to Bag">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><line x1="12" y1="5" x2="12" y2="19"></line><line x1="5" y1="12" x2="19" y2="12"></line></svg>
            </button>
          </div>
        </div>
      </div>
    `;
  }).join('');
}

function selectProductVariant(productId, size, event) {
  if (event) event.stopPropagation();
  const prod = state.products.find(p => p.id === productId);
  if (!prod || !prod.variants) return;

  const found = prod.variants.find(v => v.size === size);
  if (found) {
    state.selectedVariants[productId] = found;
    const sym = state.settings.currency_symbol || '₹';
    const priceEl = document.getElementById(`card-price-${productId}`);
    const mrpEl = document.getElementById(`card-mrp-${productId}`);
    const discEl = document.getElementById(`card-discount-${productId}`);

    if (priceEl) {
      priceEl.textContent = `${sym}${found.price.toFixed(0)}`;
    }
    if (mrpEl) {
      if (found.mrp && found.mrp > found.price) {
        mrpEl.style.display = 'inline';
        mrpEl.textContent = `${sym}${found.mrp.toFixed(0)}`;
      } else {
        mrpEl.style.display = 'none';
      }
    }
    if (discEl) {
      const disc = found.discount || (found.mrp && found.mrp > found.price ? Math.round(((found.mrp - found.price) / found.mrp) * 100) + '%' : '');
      if (disc) {
        discEl.style.display = 'inline-block';
        discEl.textContent = disc.includes('off') ? disc : `${disc} off`;
      } else {
        discEl.style.display = 'none';
      }
    }
    // Update product image & gallery controls to match selected weight packaging
    state.cardImageIndices[productId] = 0;
    syncCardGalleryUI(prod, found);

    // Update active pill styling
    const card = document.querySelector(`.product-card[data-id="${productId}"]`);
    if (card) {
      card.querySelectorAll('.variant-pill-btn').forEach(b => {
        b.classList.toggle('active', b.textContent.trim() === size);
      });
    }

    // If this product is also currently in hero card, update hero card
    if (String(productId) === String(state.settings.hero_product_id || '1')) {
      renderHeroProduct();
    }
  }
}

function getCardVariantImages(prod, variant) {
  if (variant && Array.isArray(variant.images) && variant.images.length > 0) {
    return variant.images;
  }
  return [variant && variant.image_url ? variant.image_url : prod.image_url];
}

function syncCardGalleryUI(prod, variant) {
  const imgs = getCardVariantImages(prod, variant);
  const idx = Math.min(state.cardImageIndices[prod.id] || 0, imgs.length - 1);
  state.cardImageIndices[prod.id] = idx;

  const imgEl = document.getElementById(`card-img-${prod.id}`);
  if (imgEl && imgs[idx]) {
    imgEl.src = imgs[idx];
  }
  const prevBtn = document.getElementById(`card-prev-${prod.id}`);
  const nextBtn = document.getElementById(`card-next-${prod.id}`);
  const counterEl = document.getElementById(`card-counter-${prod.id}`);
  const show = imgs.length > 1;
  if (prevBtn) prevBtn.style.display = show ? 'flex' : 'none';
  if (nextBtn) nextBtn.style.display = show ? 'flex' : 'none';
  if (counterEl) {
    counterEl.style.display = show ? 'inline-block' : 'none';
    if (show) counterEl.textContent = `${idx + 1} / ${imgs.length}`;
  }
}

function cycleCardImage(productId, delta, event) {
  if (event) event.stopPropagation();
  const prod = state.products.find(p => p.id === productId);
  if (!prod) return;
  const variant = state.selectedVariants[productId] || (prod.variants && prod.variants[0]) || {};
  const imgs = getCardVariantImages(prod, variant);
  if (imgs.length <= 1) return;
  const cur = state.cardImageIndices[productId] || 0;
  state.cardImageIndices[productId] = (cur + delta + imgs.length) % imgs.length;
  syncCardGalleryUI(prod, variant);
}

function renderHeroProduct() {
  if (!state.products || state.products.length === 0) return;
  const sym = state.settings.currency_symbol || '₹';
  const heroId = state.settings.hero_product_id ? String(state.settings.hero_product_id) : '1';
  
  // Find product matching hero_product_id or fallback to first product
  let heroProd = state.products.find(p => String(p.id) === heroId);
  if (!heroProd) {
    heroProd = state.products[0];
  }
  if (!heroProd) return;

  const cardImg = document.getElementById('hero-card-img');
  const cardBadge = document.getElementById('hero-card-badge');
  const cardCategory = document.getElementById('hero-card-category');
  const cardTitle = document.getElementById('hero-card-title');
  const cardBotanical = document.getElementById('hero-card-botanical');
  const cardDesc = document.getElementById('hero-card-desc');
  const cardPrice = document.getElementById('hero-card-price');
  const cardMrp = document.getElementById('hero-card-mrp');
  const cardDiscount = document.getElementById('hero-card-discount');
  const cardVariants = document.getElementById('hero-card-variants');
  const btnAdd = document.getElementById('hero-card-btn-add');
  const btnView = document.getElementById('hero-card-btn-view');

  const currentVariant = state.selectedVariants[heroProd.id] || (heroProd.variants && heroProd.variants[0]) || { size: '200 g', price: heroProd.price, mrp: heroProd.compare_price };

  if (cardImg) {
    cardImg.src = currentVariant.image_url || heroProd.image_url;
    cardImg.alt = heroProd.name;
    cardImg.onclick = () => openProductPage(heroProd.id);
  }
  if (cardBadge) cardBadge.textContent = heroProd.badge || 'FEATURED HERO';
  if (cardCategory) cardCategory.textContent = heroProd.category;
  if (cardTitle) {
    cardTitle.textContent = heroProd.name;
    cardTitle.onclick = () => openProductPage(heroProd.id);
  }
  if (cardBotanical) cardBotanical.textContent = heroProd.botanical_name || '';
  if (cardDesc) cardDesc.textContent = heroProd.description;
  const price = currentVariant.price || heroProd.price;
  const mrp = currentVariant.mrp || heroProd.compare_price;
  const discount = currentVariant.discount || (mrp && mrp > price ? Math.round(((mrp - price) / mrp) * 100) + '%' : '');

  if (cardPrice) cardPrice.innerHTML = `<span class="currency-sym">${sym}</span>${price.toFixed(0)}`;
  if (cardMrp) {
    if (mrp && mrp > price) {
      cardMrp.style.display = 'inline';
      cardMrp.textContent = `${sym}${mrp.toFixed(0)}`;
    } else {
      cardMrp.style.display = 'none';
    }
  }
  if (cardDiscount) {
    if (discount) {
      cardDiscount.style.display = 'inline-block';
      cardDiscount.textContent = discount.includes('off') ? discount : `${discount} off`;
    } else {
      cardDiscount.style.display = 'none';
    }
  }

  // Render variant pills inside hero card
  if (cardVariants && heroProd.variants && heroProd.variants.length > 0) {
    cardVariants.innerHTML = heroProd.variants.map(v => `
      <button
        class="variant-pill-btn ${v.size === currentVariant.size ? 'active' : ''}"
        onclick="selectHeroVariant(${heroProd.id}, '${escapeHtml(v.size)}', event)"
        title="${escapeHtml(v.size)} — ${sym}${v.price}"
        style="padding: 5px 14px; font-size: 0.85rem;"
      >
        ${escapeHtml(v.size)}
      </button>
    `).join('');
  }

  if (btnAdd) {
    btnAdd.title = `Add ${heroProd.name} (${currentVariant.size}) to Bag`;
    btnAdd.onclick = () => {
      addToCart(heroProd.id, 1, state.selectedVariants[heroProd.id] || (heroProd.variants && heroProd.variants[0]));
    };
  }
  if (btnView) {
    btnView.onclick = () => {
      openProductPage(heroProd.id);
    };
  }
}

function selectHeroVariant(productId, size, event) {
  if (event) event.stopPropagation();
  const prod = state.products.find(p => p.id === productId);
  if (!prod || !prod.variants) return;
  const found = prod.variants.find(v => v.size === size);
  if (found) {
    state.selectedVariants[productId] = found;
    renderHeroProduct();
    // Also sync the card pill if present
    const card = document.querySelector(`.product-card[data-id="${productId}"]`);
    if (card) {
      card.querySelectorAll('.variant-pill-btn').forEach(b => {
        b.classList.toggle('active', b.textContent.trim() === size);
      });
      const sym = state.settings.currency_symbol || '₹';
      const priceEl = document.getElementById(`card-price-${productId}`);
      if (priceEl) priceEl.textContent = `${sym}${found.price.toFixed(0)}`;
      state.cardImageIndices[productId] = 0;
      syncCardGalleryUI(prod, found);
    }
  }
}

function renderUserNav() {
  const container = document.getElementById('user-nav-slot');
  if (!container) return;

  if (state.user) {
    const initials = state.user.name.split(' ').map(n => n[0]).join('').substring(0, 2).toUpperCase();
    container.innerHTML = `
      <div class="user-menu-wrapper">
        <button class="user-badge-btn" onclick="toggleUserDropdown(event)">
          <div class="user-avatar-circle">${initials}</div>
          <span>${escapeHtml(state.user.name.split(' ')[0])}</span>
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="6 9 12 15 18 9"></polyline></svg>
        </button>
        <div class="user-dropdown-card" id="user-dropdown-menu">
          <div style="padding: 8px 12px; border-bottom: 1px solid var(--border-light); margin-bottom: 4px;">
            <div style="font-weight: 700; font-size: 0.9rem; color: var(--forest-deep);">${escapeHtml(state.user.name)}</div>
            <div style="font-size: 0.75rem; color: var(--text-muted);">${escapeHtml(state.user.email)}</div>
          </div>
          <button class="user-dropdown-item" onclick="openUserOrdersModal()">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M6 2L3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z"/><line x1="3" y1="6" x2="21" y2="6"/><path d="M16 10a4 4 0 0 1-8 0"/></svg>
            My Orders & Status
          </button>
          <button class="user-dropdown-item" onclick="openUserProfileModal()">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>
            Profile & Saved Addresses
          </button>
          ${state.user.role === 'admin' ? `
            <a href="/admin" class="user-dropdown-item" style="color: var(--primary); font-weight: 700;">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/></svg>
              Admin Dashboard
            </a>
          ` : ''}
          <div style="border-top: 1px solid var(--border-light); margin-top: 4px; padding-top: 4px;">
            <button class="user-dropdown-item danger" onclick="logout()">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/></svg>
              Sign Out
            </button>
          </div>
        </div>
      </div>
    `;
  } else {
    container.innerHTML = `
      <button class="header-btn header-btn-ghost" onclick="openAuthModal('login')">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>
        Sign In / Join
      </button>
    `;
  }
}

function toggleUserDropdown(e) {
  e.stopPropagation();
  const menu = document.getElementById('user-dropdown-menu');
  if (menu) menu.classList.toggle('show');
}

// ==========================================================================
// Cart Management (With Variants & Pack Sizes)
// ==========================================================================

function addToCart(productId, qty = 1, variantOverride = null) {
  const prod = state.products.find(p => p.id === productId);
  if (!prod) return;

  const currentVariant = variantOverride || state.selectedVariants[productId] || (prod.variants && prod.variants[0]) || { size: '100 g', price: prod.price };
  const variantSize = currentVariant.size || '100 g';
  const unitPrice = currentVariant.price || prod.price;

  // Cart item uniqueness is combination of product id + variant size
  const cartKey = `${prod.id}_${variantSize}`;
  const existing = state.cart.find(it => it.cartKey === cartKey);

  if (existing) {
    existing.quantity += qty;
  } else {
    state.cart.push({
      cartKey: cartKey,
      id: prod.id,
      name: prod.name,
      variant: variantSize,
      price: unitPrice,
      image_url: currentVariant.image_url || prod.image_url,
      quantity: qty
    });
  }

  saveCart();
  updateCartUI();
  showToast(`Added ${prod.name} (${variantSize}) to your bag 🍃`);
}

function updateCartQty(cartKey, delta) {
  const item = state.cart.find(it => it.cartKey === cartKey);
  if (!item) return;
  item.quantity += delta;
  if (item.quantity <= 0) {
    state.cart = state.cart.filter(it => it.cartKey !== cartKey);
  }
  saveCart();
  updateCartUI();
}

function removeCartItem(cartKey) {
  state.cart = state.cart.filter(it => it.cartKey !== cartKey);
  saveCart();
  updateCartUI();
  showToast('Item removed from bag');
}

function saveCart() {
  localStorage.setItem('rr_cart', JSON.stringify(state.cart));
}

function updateCartUI() {
  const countBadge = document.getElementById('cart-badge-count');
  const itemsContainer = document.getElementById('cart-drawer-items');
  const subtotalEl = document.getElementById('cart-subtotal-val');
  const totalEl = document.getElementById('cart-total-val');
  const shippingEl = document.getElementById('cart-shipping-val');
  const meterText = document.getElementById('shipping-meter-status');
  const meterFill = document.getElementById('shipping-meter-bar');

  const totalCount = state.cart.reduce((sum, it) => sum + it.quantity, 0);
  if (countBadge) countBadge.textContent = totalCount;

  if (!itemsContainer) return;

  const sym = state.settings.currency_symbol || '₹';
  const subtotal = state.cart.reduce((sum, it) => sum + (it.price * it.quantity), 0);
  const { freeThreshold, standardShipping } = getShippingConfig();
  const shippingFee = (subtotal >= freeThreshold || standardShipping <= 0 || state.cart.length === 0) ? 0 : standardShipping;
  const grandTotal = subtotal + shippingFee;

  if (subtotalEl) subtotalEl.textContent = `${sym}${subtotal.toFixed(2)}`;
  if (shippingEl) shippingEl.textContent = shippingFee === 0 ? 'FREE' : `${sym}${shippingFee.toFixed(2)}`;
  if (totalEl) totalEl.textContent = `${sym}${grandTotal.toFixed(2)}`;

  // Free shipping progress meter
  if (meterText && meterFill) {
    if (standardShipping <= 0 || freeThreshold <= 0 || subtotal >= freeThreshold) {
      meterText.innerHTML = `🎉 <strong>Congratulations!</strong> You unlocked FREE Eco-Delivery!`;
      meterFill.style.width = '100%';
    } else {
      const remaining = freeThreshold - subtotal;
      const pct = Math.min(100, Math.round((subtotal / freeThreshold) * 100));
      meterText.innerHTML = `Add <strong>${sym}${remaining.toFixed(2)}</strong> more for <strong>FREE Delivery</strong>!`;
      meterFill.style.width = `${pct}%`;
    }
  }

  // Render items in cart drawer
  if (state.cart.length === 0) {
    itemsContainer.innerHTML = `
      <div class="cart-empty-state">
        <div style="font-size: 3rem; margin-bottom: 12px;">🌱</div>
        <p style="font-weight: 700; color: var(--forest-deep); margin-bottom: 4px; font-size: 1.1rem;">Your Botanical Bag is Empty</p>
        <p style="font-size: 0.88rem;">Explore our single-herb organic powders to begin your daily wellness ritual.</p>
      </div>
    `;
    const checkoutBtn = document.getElementById('btn-checkout-trigger');
    if (checkoutBtn) checkoutBtn.disabled = true;
  } else {
    const checkoutBtn = document.getElementById('btn-checkout-trigger');
    if (checkoutBtn) checkoutBtn.disabled = false;

    itemsContainer.innerHTML = state.cart.map(item => `
      <div class="cart-item">
        <img class="cart-item-img" src="${item.image_url}" alt="${escapeHtml(item.name)}" />
        <div class="cart-item-details">
          <div class="cart-item-name">${escapeHtml(item.name)}</div>
          <div style="font-size: 0.78rem; font-weight: 700; color: var(--accent-gold); margin-top: 2px;">Pack: ${escapeHtml(item.variant)}</div>
          <div class="cart-item-price">${sym}${(item.price * item.quantity).toFixed(2)}</div>
          <div class="cart-item-qty-row">
            <div class="qty-stepper">
              <button class="qty-btn" onclick="updateCartQty('${item.cartKey}', -1)">−</button>
              <span class="qty-display">${item.quantity}</span>
              <button class="qty-btn" onclick="updateCartQty('${item.cartKey}', 1)">+</button>
            </div>
            <button class="cart-item-remove-btn" onclick="removeCartItem('${item.cartKey}')" title="Remove item">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
            </button>
          </div>
        </div>
      </div>
    `).join('');
  }
}

async function openCartDrawer() {
  document.getElementById('cart-drawer-overlay').classList.add('open');
  document.getElementById('cart-drawer').classList.add('open');
  await loadSettings();
}

function closeCartDrawer() {
  document.getElementById('cart-drawer-overlay').classList.remove('open');
  document.getElementById('cart-drawer').classList.remove('open');
}

// ==========================================================================
// WhatsApp Ordering Flow
// ==========================================================================

// ==========================================================================
// Checkout & Payment Options Flow
// ==========================================================================

function handleCheckoutClick() {
  if (state.cart.length === 0) {
    showToast('Your bag is empty!');
    return;
  }

  // Account check rule
  if (!state.user) {
    state.checkoutPending = true;
    closeCartDrawer();
    openAuthModal('register', 'Account Required: Please create an account or sign in to complete your order. This secures your order details and allows you to view live status anytime!');
    return;
  }

  openCheckoutModal();
}

function selectPaymentMethod(type) {
  const onlineCard = document.getElementById('card-pay-online');
  const onlineRadio = document.getElementById('pay-opt-online');
  if (onlineRadio) onlineRadio.checked = true;
  if (onlineCard) onlineCard.classList.add('active');
  state.selectedPayment = 'Online Payment (Pending Gateway)';
}

async function openCheckoutModal() {
  closeCartDrawer();
  const modal = document.getElementById('checkout-modal');
  if (!modal) return;

  await loadSettings();

  const sym = state.settings.currency_symbol || '₹';
  const subtotal = state.cart.reduce((sum, it) => sum + (it.price * it.quantity), 0);
  const { freeThreshold, standardShipping } = getShippingConfig();
  const shippingFee = (subtotal >= freeThreshold || standardShipping <= 0) ? 0 : standardShipping;
  const grandTotal = subtotal + shippingFee;

  // Default payment selection
  selectPaymentMethod('online');

  // Prefill user data
  document.getElementById('checkout-customer-name').textContent = state.user.name;
  document.getElementById('checkout-customer-email').textContent = state.user.email;
  document.getElementById('checkout-phone-input').value = state.user.phone || '';
  document.getElementById('checkout-address-input').value = state.user.address || '';
  document.getElementById('checkout-city-input').value = state.user.city || 'Jabalpur';
  document.getElementById('checkout-state-input').value = state.user.state || 'Madhya Pradesh';
  document.getElementById('checkout-postal-input').value = state.user.postal_code || '';

  // Order summary display
  document.getElementById('checkout-subtotal').textContent = `${sym}${subtotal.toFixed(2)}`;
  document.getElementById('checkout-shipping').textContent = shippingFee === 0 ? 'FREE' : `${sym}${shippingFee.toFixed(2)}`;
  document.getElementById('checkout-grand-total').textContent = `${sym}${grandTotal.toFixed(2)}`;

  const btnTotal = document.getElementById('btn-order-total-amount');
  if (btnTotal) btnTotal.textContent = `${sym}${grandTotal.toFixed(2)}`;

  const isRzpReady = state.settings && state.settings.razorpay_ready === '1';
  const payBadge = document.getElementById('checkout-payment-badge');
  const payDesc = document.getElementById('checkout-payment-desc');
  const confirmBtn = document.getElementById('btn-confirm-order');
  if (payBadge) {
    payBadge.textContent = isRzpReady ? 'Razorpay Secured' : 'Gateway Not Configured';
    payBadge.style.background = isRzpReady ? '#dcfce7' : '#fef3c7';
    payBadge.style.color = isRzpReady ? '#15803d' : '#b45309';
  }
  if (payDesc) {
    payDesc.innerHTML = isRzpReady
      ? 'Pay securely via <strong>UPI (GPay, PhonePe, Paytm), Cards, Netbanking, or Wallets</strong> powered by Razorpay.'
      : 'Razorpay keys are not enabled yet in Admin Panel. Order will be recorded as <strong>Pending Payment</strong>.';
  }
  if (confirmBtn) {
    confirmBtn.innerHTML = isRzpReady
      ? `<span>🔒 Pay Securely • <span id="btn-order-total-amount">${sym}${grandTotal.toFixed(2)}</span></span>`
      : `<span>Place Order • <span id="btn-order-total-amount">${sym}${grandTotal.toFixed(2)}</span></span>`;
  }

  // Render items preview in checkout
  const itemsPreview = document.getElementById('checkout-items-preview');
  if (itemsPreview) {
    itemsPreview.innerHTML = state.cart.map(it => `
      <div style="display: flex; justify-content: space-between; font-size: 0.85rem; padding: 4px 0;">
        <span><strong>${escapeHtml(it.name)}</strong> (${escapeHtml(it.variant)}) × ${it.quantity}</span>
        <span>${sym}${(it.price * it.quantity).toFixed(2)}</span>
      </div>
    `).join('');
  }

  modal.classList.add('open');
}

function closeCheckoutModal() {
  const modal = document.getElementById('checkout-modal');
  if (modal) modal.classList.remove('open');
}

async function submitStoreOrder() {
  const phone = document.getElementById('checkout-phone-input').value.trim();
  const address = document.getElementById('checkout-address-input').value.trim();
  const city = document.getElementById('checkout-city-input').value.trim();
  const stateVal = document.getElementById('checkout-state-input').value.trim();
  const postalCode = document.getElementById('checkout-postal-input').value.trim();
  const notes = document.getElementById('checkout-notes-input').value.trim();
  const btn = document.getElementById('btn-confirm-order');

  // Validate required fields
  if (!phone || phone.replace(/[^0-9]/g, '').length < 10) {
    alert('Please enter a valid 10-digit contact phone number.');
    return;
  }
  if (!address || !city || !postalCode) {
    alert('Please provide your complete street address, city, and 6-digit PIN code.');
    return;
  }

  const isRzpReady = state.settings && state.settings.razorpay_ready === '1';

  btn.disabled = true;
  btn.innerHTML = isRzpReady ? `<span>⏳ Initializing Razorpay...</span>` : `<span>⏳ Processing order...</span>`;

  const resetCheckoutBtn = () => {
    btn.disabled = false;
    const sym = state.settings.currency_symbol || '₹';
    const sub = state.cart.reduce((sum, it) => sum + (it.price * it.quantity), 0);
    const { freeThreshold, standardShipping } = getShippingConfig();
    const total = sub + ((sub >= freeThreshold || standardShipping <= 0) ? 0 : standardShipping);
    btn.innerHTML = isRzpReady
      ? `<span>🔒 Pay Securely • <span id="btn-order-total-amount">${sym}${total.toFixed(2)}</span></span>`
      : `<span>Place Order • <span id="btn-order-total-amount">${sym}${total.toFixed(2)}</span></span>`;
  };

  try {
    if (isRzpReady) {
      if (typeof window.Razorpay !== 'function') {
        alert('Razorpay checkout library failed to load. Please check your internet connection and reload.');
        resetCheckoutBtn();
        return;
      }

      const createRes = await fetch('/api/payments/razorpay/create-order', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${state.token}`
        },
        body: JSON.stringify({
          items: state.cart,
          customer_phone: phone,
          shipping_address: address,
          city: city,
          state: stateVal,
          postal_code: postalCode,
          notes: notes
        })
      });
      const createData = await createRes.json();
      if (!createData.success || !createData.razorpay_order_id) {
        alert(createData.error || 'Could not start Razorpay payment.');
        resetCheckoutBtn();
        return;
      }

      const options = {
        key: createData.key_id,
        amount: createData.amount,
        currency: createData.currency || 'INR',
        name: createData.store_name || state.settings.store_name || 'Prinatura',
        description: `Order #${createData.order_id}`,
        order_id: createData.razorpay_order_id,
        prefill: {
          name: createData.customer_name || '',
          email: createData.customer_email || '',
          contact: createData.customer_phone || ''
        },
        theme: { color: '#26522e' },
        handler: async function (response) {
          btn.disabled = true;
          btn.innerHTML = `<span>⏳ Verifying payment...</span>`;
          try {
            const verRes = await fetch('/api/payments/razorpay/verify', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${state.token}`
              },
              body: JSON.stringify({
                order_id: createData.order_id,
                razorpay_order_id: response.razorpay_order_id,
                razorpay_payment_id: response.razorpay_payment_id,
                razorpay_signature: response.razorpay_signature
              })
            });
            const verData = await verRes.json();
            if (verData.success) {
              state.cart = [];
              saveCart();
              updateCartUI();
              closeCheckoutModal();
              openOrderSuccessModal(verData);
            } else {
              alert(verData.error || 'Payment verification failed. Please contact support.');
            }
          } catch (e) {
            alert('Network error while verifying payment. Please check My Orders.');
          } finally {
            resetCheckoutBtn();
          }
        },
        retry: { enabled: true, max_count: 3 },
        modal: {
          confirm_close: true,
          ondismiss: function () {
            fetch('/api/payments/razorpay/mark-failed', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${state.token}`
              },
              body: JSON.stringify({ order_id: createData.order_id })
            }).catch(() => {});
            openCheckoutModal();
            showToast('Payment window closed. You can retry whenever ready.');
            resetCheckoutBtn();
          }
        }
      };

      const rzp = new window.Razorpay(options);
      rzp.on('payment.failed', function (resp) {
        const desc = (resp && resp.error && resp.error.description) ? resp.error.description : 'Payment failed.';
        openCheckoutModal();
        alert(`Payment failed: ${desc}`);
        resetCheckoutBtn();
      });
      closeCheckoutModal();
      rzp.open();
      return;
    }

    const chosenPayment = state.selectedPayment || 'Online Payment (Pending Gateway)';
    const res = await fetch('/api/orders', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${state.token}`
      },
      body: JSON.stringify({
        items: state.cart,
        customer_phone: phone,
        shipping_address: address,
        city: city,
        state: stateVal,
        postal_code: postalCode,
        notes: notes,
        payment_method: chosenPayment
      })
    });

    const data = await res.json();
    if (data.success && data.order_id) {
      state.cart = [];
      saveCart();
      updateCartUI();
      closeCheckoutModal();
      openOrderSuccessModal(data);
    } else {
      alert(data.error || 'Failed to place order. Please check required fields.');
    }
    resetCheckoutBtn();
  } catch (err) {
    console.error('Order creation error:', err);
    alert('An unexpected error occurred while placing your order. Please check your network.');
    resetCheckoutBtn();
  }
}

// Backward compatibility alias
const submitOrderToWhatsApp = submitStoreOrder;

function openOrderSuccessModal(orderData) {
  const modal = document.getElementById('order-success-modal');
  if (!modal) return;

  const sym = orderData.currency || state.settings.currency_symbol || '₹';

  const orderIdEl = document.getElementById('success-order-id');
  if (orderIdEl) orderIdEl.textContent = `#${orderData.order_id}`;

  const totalEl = document.getElementById('success-order-total');
  if (totalEl) totalEl.textContent = `${sym}${orderData.total_amount.toFixed(2)}`;

  const paymentEl = document.getElementById('success-payment-method');
  if (paymentEl) paymentEl.textContent = orderData.payment_method || 'Online Payment (Pending Gateway)';

  const statusEl = document.getElementById('success-order-status');
  if (statusEl) statusEl.textContent = orderData.status || 'Order Placed (Pending Payment)';

  const custEl = document.getElementById('success-customer-name');
  if (custEl) custEl.textContent = orderData.customer_name || state.user?.name || 'Customer';

  modal.classList.add('open');
}

function closeOrderSuccessModal() {
  const modal = document.getElementById('order-success-modal');
  if (modal) modal.classList.remove('open');
}

// ==========================================================================
// Authentication (Login, Register & Password Recovery)
// ==========================================================================

function openAuthModal(mode = 'login', alertMessage = null) {
  const modal = document.getElementById('auth-modal');
  if (!modal) return;

  switchAuthTab(mode);
  const alertEl = document.getElementById('auth-gate-alert');
  if (alertMessage) {
    alertEl.textContent = alertMessage;
    alertEl.style.display = 'flex';
  } else {
    alertEl.style.display = 'none';
  }

  modal.classList.add('open');
}

function closeAuthModal() {
  const modal = document.getElementById('auth-modal');
  if (modal) modal.classList.remove('open');
  if (otpVerificationState.timerInterval) {
    clearInterval(otpVerificationState.timerInterval);
    otpVerificationState.timerInterval = null;
  }
}

// ==========================================================================
// Email Validation & OTP Verification State
// ==========================================================================
let otpVerificationState = {
  email: '',
  tempToken: '',
  purpose: 'login',
  timerInterval: null,
  countdown: 30
};

function validateEmailFormat(email) {
  if (!email) return { valid: false, message: 'Email is required' };
  
  const emailRegex = /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*$/;
  if (!emailRegex.test(email)) {
    return { valid: false, message: 'Please enter a valid email format (e.g. name@example.com)' };
  }
  
  const parts = email.split('@');
  if (parts.length !== 2) return { valid: false, message: 'Invalid email address' };
  
  const domain = parts[1].toLowerCase();
  if (!domain.includes('.')) {
    return { valid: false, message: 'Domain must include an extension (e.g. .com, .in)' };
  }
  
  const domainParts = domain.split('.');
  const tld = domainParts[domainParts.length - 1];
  if (tld.length < 2 || !/^[a-zA-Z]+$/.test(tld)) {
    return { valid: false, message: 'Invalid domain extension (TLD)' };
  }
  
  const typos = {
    'gamil.com': 'gmail.com',
    'gmai.com': 'gmail.com',
    'gmial.com': 'gmail.com',
    'yaho.com': 'yahoo.com',
    'hotmial.com': 'hotmail.com',
    'outlok.com': 'outlook.com',
    'icld.com': 'icloud.com'
  };
  if (typos[domain]) {
    return { valid: false, suggestion: true, message: `Did you mean @${typos[domain]}?` };
  }
  
  const disposable = [
    'mailinator.com', 'tempmail.com', 'guerrillamail.com', '10minutemail.com',
    'throwawaymail.com', 'yopmail.com', 'sharklasers.com', 'getairmail.com',
    'dispostable.com', 'fakemailgenerator.com'
  ];
  if (disposable.includes(domain)) {
    return { valid: false, message: 'Disposable or temporary email addresses are not permitted.' };
  }
  
  return { valid: true, message: 'Valid email format' };
}

async function handleEmailInputValidation(inputId, feedbackId) {
  const input = document.getElementById(inputId);
  const feedback = document.getElementById(feedbackId);
  if (!input || !feedback) return;
  
  const val = input.value.trim();
  if (!val) {
    feedback.style.display = 'none';
    feedback.innerHTML = '';
    return;
  }
  
  const result = validateEmailFormat(val);
  feedback.style.display = 'block';
  if (!result.valid) {
    feedback.className = result.suggestion ? 'email-feedback-suggestion' : 'email-feedback-error';
    feedback.innerHTML = `⚠️ <span>${result.message}</span>`;
  } else {
    feedback.className = 'email-feedback-success';
    feedback.innerHTML = `✓ <span>Valid email address</span>`;
  }
}

async function handleEmailBlurValidation(inputId, feedbackId) {
  const input = document.getElementById(inputId);
  const feedback = document.getElementById(feedbackId);
  if (!input || !feedback) return;
  
  const val = input.value.trim();
  if (!val) {
    feedback.style.display = 'none';
    return;
  }
  
  try {
    const res = await fetch('/api/auth/validate-email', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: val })
    });
    const data = await res.json();
    feedback.style.display = 'block';
    if (!data.valid) {
      feedback.className = data.suggestion ? 'email-feedback-suggestion' : 'email-feedback-error';
      feedback.innerHTML = `⚠️ <span>${data.message || 'Invalid email address'}</span>`;
    } else {
      feedback.className = 'email-feedback-success';
      feedback.innerHTML = `✓ <span>Verified valid email</span>`;
    }
  } catch (err) {
    // fallback to client-side validation
  }
}

function switchAuthTab(tab) {
  const loginPane = document.getElementById('login-form-pane');
  const registerPane = document.getElementById('register-form-pane');
  const forgotPane = document.getElementById('forgot-form-pane');
  const otpPane = document.getElementById('otp-verify-pane');
  const authTabs = document.querySelector('.auth-tabs');
  const tabLogin = document.getElementById('tab-btn-login');
  const tabRegister = document.getElementById('tab-btn-register');

  if (loginPane) loginPane.style.display = 'none';
  if (registerPane) registerPane.style.display = 'none';
  if (forgotPane) forgotPane.style.display = 'none';
  if (otpPane) otpPane.style.display = 'none';
  if (authTabs) authTabs.style.display = 'flex';

  if (tab === 'login') {
    if (loginPane) loginPane.style.display = 'block';
    if (tabLogin) tabLogin.classList.add('active');
    if (tabRegister) tabRegister.classList.remove('active');
  } else if (tab === 'register') {
    if (registerPane) registerPane.style.display = 'block';
    if (tabRegister) tabRegister.classList.add('active');
    if (tabLogin) tabLogin.classList.remove('active');
  } else if (tab === 'forgot') {
    if (forgotPane) forgotPane.style.display = 'block';
    if (tabLogin) tabLogin.classList.remove('active');
    if (tabRegister) tabRegister.classList.remove('active');
  }
}

function showOtpVerificationPane(email, tempToken, purpose, demoOtp) {
  otpVerificationState.email = email;
  otpVerificationState.tempToken = tempToken || '';
  otpVerificationState.purpose = purpose || 'login';

  const loginPane = document.getElementById('login-form-pane');
  const registerPane = document.getElementById('register-form-pane');
  const forgotPane = document.getElementById('forgot-form-pane');
  const otpPane = document.getElementById('otp-verify-pane');
  const authTabs = document.querySelector('.auth-tabs');
  const targetEmailEl = document.getElementById('otp-target-email');
  const demoAlert = document.getElementById('otp-demo-alert');
  const demoCodeEl = document.getElementById('otp-demo-code');
  const errorEl = document.getElementById('otp-error-msg');

  if (loginPane) loginPane.style.display = 'none';
  if (registerPane) registerPane.style.display = 'none';
  if (forgotPane) forgotPane.style.display = 'none';
  if (authTabs) authTabs.style.display = 'none';
  if (otpPane) otpPane.style.display = 'block';
  if (errorEl) errorEl.style.display = 'none';

  if (targetEmailEl) targetEmailEl.textContent = email;

  if (demoOtp && demoAlert && demoCodeEl) {
    demoCodeEl.textContent = demoOtp;
    demoAlert.style.display = 'block';
  } else if (demoAlert) {
    demoAlert.style.display = 'none';
  }

  // Clear inputs
  const inputs = document.querySelectorAll('.otp-digit-input');
  inputs.forEach(inp => {
    inp.value = '';
    inp.classList.remove('filled');
  });
  const hiddenInput = document.getElementById('otp-code-combined');
  if (hiddenInput) hiddenInput.value = '';

  if (inputs.length > 0) {
    inputs[0].focus();
  }

  startOtpTimer();
}

function startOtpTimer() {
  if (otpVerificationState.timerInterval) {
    clearInterval(otpVerificationState.timerInterval);
  }
  otpVerificationState.countdown = 30;
  const timerText = document.getElementById('otp-timer-text');
  const countdownEl = document.getElementById('otp-countdown');
  const resendBtn = document.getElementById('btn-resend-otp');

  if (resendBtn) resendBtn.disabled = true;
  if (timerText) timerText.style.display = 'inline';
  if (countdownEl) countdownEl.textContent = `${otpVerificationState.countdown}s`;

  otpVerificationState.timerInterval = setInterval(() => {
    otpVerificationState.countdown--;
    if (countdownEl) countdownEl.textContent = `${otpVerificationState.countdown}s`;
    if (otpVerificationState.countdown <= 0) {
      clearInterval(otpVerificationState.timerInterval);
      otpVerificationState.timerInterval = null;
      if (resendBtn) resendBtn.disabled = false;
      if (timerText) timerText.style.display = 'none';
    }
  }, 1000);
}

function updateCombinedOtpValue() {
  const inputs = document.querySelectorAll('.otp-digit-input');
  let combined = '';
  inputs.forEach(inp => combined += inp.value);
  const hiddenInput = document.getElementById('otp-code-combined');
  if (hiddenInput) hiddenInput.value = combined;
  return combined;
}

function setupOtpInputHandlers() {
  const inputs = document.querySelectorAll('.otp-digit-input');
  inputs.forEach((input, index) => {
    input.addEventListener('input', (e) => {
      const val = e.target.value.replace(/[^0-9]/g, '');
      e.target.value = val ? val[val.length - 1] : '';
      if (e.target.value) {
        e.target.classList.add('filled');
        if (index < inputs.length - 1) {
          inputs[index + 1].focus();
        }
      } else {
        e.target.classList.remove('filled');
      }
      updateCombinedOtpValue();
    });

    input.addEventListener('keydown', (e) => {
      if (e.key === 'Backspace' && !input.value && index > 0) {
        inputs[index - 1].focus();
      }
    });

    input.addEventListener('paste', (e) => {
      e.preventDefault();
      const pasteData = (e.clipboardData || window.clipboardData).getData('text').trim();
      const digits = pasteData.replace(/[^0-9]/g, '').slice(0, 6);
      if (digits) {
        for (let i = 0; i < inputs.length; i++) {
          inputs[i].value = digits[i] || '';
          if (inputs[i].value) inputs[i].classList.add('filled');
          else inputs[i].classList.remove('filled');
        }
        updateCombinedOtpValue();
        const focusIdx = Math.min(digits.length, inputs.length - 1);
        inputs[focusIdx].focus();
      }
    });
  });
}

async function handleOtpVerificationSubmit(e) {
  e.preventDefault();
  const code = updateCombinedOtpValue();
  const errorEl = document.getElementById('otp-error-msg');
  const btn = document.getElementById('btn-otp-verify-submit');

  if (errorEl) errorEl.style.display = 'none';

  if (!code || code.length !== 6) {
    if (errorEl) {
      errorEl.textContent = 'Please enter all 6 digits of your verification code.';
      errorEl.style.display = 'block';
    }
    return;
  }

  btn.disabled = true;
  btn.textContent = 'Verifying...';

  try {
    const res = await fetch('/api/auth/verify-otp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: otpVerificationState.email,
        otp: code,
        temp_token: otpVerificationState.tempToken
      })
    });
    const data = await res.json();
    if (data.success && data.token) {
      state.token = data.token;
      state.user = data.user;
      localStorage.setItem('rr_token', data.token);
      renderUserNav();
      closeAuthModal();
      showToast(data.message || `Welcome to ${state.settings.store_name}! 🌿`);

      if (state.checkoutPending) {
        state.checkoutPending = false;
        openCheckoutModal();
      }
    } else {
      if (errorEl) {
        errorEl.textContent = data.error || 'Invalid verification code. Please check and try again.';
        errorEl.style.display = 'block';
      }
    }
  } catch (err) {
    if (errorEl) {
      errorEl.textContent = 'Verification connection failed. Please try again.';
      errorEl.style.display = 'block';
    }
  } finally {
    btn.disabled = false;
    btn.textContent = 'Verify & Continue';
  }
}

async function handleResendOtp() {
  const btn = document.getElementById('btn-resend-otp');
  const errorEl = document.getElementById('otp-error-msg');
  const demoAlert = document.getElementById('otp-demo-alert');
  const demoCodeEl = document.getElementById('otp-demo-code');

  if (!otpVerificationState.email) return;

  btn.disabled = true;
  btn.textContent = 'Sending...';

  try {
    const res = await fetch('/api/auth/resend-otp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: otpVerificationState.email })
    });
    const data = await res.json();
    if (data.success) {
      showToast('A new 6-digit verification code has been dispatched! 📨');
      if (data.demo_otp && demoAlert && demoCodeEl) {
        demoCodeEl.textContent = data.demo_otp;
        demoAlert.style.display = 'block';
      }
      startOtpTimer();
    } else {
      if (errorEl) {
        errorEl.textContent = data.error || 'Failed to resend verification code.';
        errorEl.style.display = 'block';
      }
      btn.disabled = false;
      btn.textContent = '↻ Resend Code';
    }
  } catch (err) {
    if (errorEl) {
      errorEl.textContent = 'Failed to connect. Please try again.';
      errorEl.style.display = 'block';
    }
    btn.disabled = false;
    btn.textContent = '↻ Resend Code';
  }
}

async function handleLoginSubmit(e) {
  e.preventDefault();
  const email = document.getElementById('login-email').value.trim();
  const password = document.getElementById('login-password').value;
  const errorEl = document.getElementById('login-error-msg');
  const btn = document.getElementById('btn-login-submit');

  errorEl.style.display = 'none';
  btn.disabled = true;
  btn.textContent = 'Signing in...';

  try {
    const res = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password })
    });
    const data = await res.json();
    if (data.success) {
      if (data.requires_otp) {
        showOtpVerificationPane(data.email, data.temp_token, 'login', data.demo_otp);
        return;
      } else if (data.token) {
        state.token = data.token;
        state.user = data.user;
        localStorage.setItem('rr_token', data.token);
        renderUserNav();
        closeAuthModal();
        showToast(`Welcome back, ${data.user.name}! 🌿`);

        if (state.checkoutPending) {
          state.checkoutPending = false;
          openCheckoutModal();
        }
      }
    } else {
      errorEl.textContent = data.error || 'Invalid email or password';
      errorEl.style.display = 'block';
    }
  } catch (err) {
    errorEl.textContent = 'Failed to connect. Please check your network.';
    errorEl.style.display = 'block';
  } finally {
    btn.disabled = false;
    btn.textContent = 'Sign In';
  }
}

async function handleRegisterSubmit(e) {
  e.preventDefault();
  const name = document.getElementById('reg-name').value.trim();
  const email = document.getElementById('reg-email').value.trim();
  const phone = document.getElementById('reg-phone').value.trim();
  const password = document.getElementById('reg-password').value;
  const address = document.getElementById('reg-address').value.trim();
  const city = document.getElementById('reg-city').value.trim();
  const stateVal = document.getElementById('reg-state').value.trim();
  const postalCode = document.getElementById('reg-postal').value.trim();
  const errorEl = document.getElementById('register-error-msg');
  const btn = document.getElementById('btn-register-submit');

  errorEl.style.display = 'none';
  btn.disabled = true;
  btn.textContent = 'Creating Account...';

  try {
    const res = await fetch('/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name, email, phone, password,
        address, city, state: stateVal, postal_code: postalCode
      })
    });
    const data = await res.json();
    if (data.success) {
      if (data.requires_otp) {
        showOtpVerificationPane(data.email, data.temp_token, 'register', data.demo_otp);
        return;
      } else if (data.token) {
        state.token = data.token;
        state.user = data.user;
        localStorage.setItem('rr_token', data.token);
        renderUserNav();
        closeAuthModal();
        showToast(`Account created! Welcome to ${state.settings.store_name} 🍃`);

        if (state.checkoutPending) {
          state.checkoutPending = false;
          openCheckoutModal();
        }
      }
    } else {
      errorEl.textContent = data.error || 'Registration failed';
      errorEl.style.display = 'block';
    }
  } catch (err) {
    errorEl.textContent = 'Registration failed. Please check required fields.';
    errorEl.style.display = 'block';
  } finally {
    btn.disabled = false;
    btn.textContent = 'Create My Account';
  }
}

async function handleForgotPasswordSubmit(e) {
  e.preventDefault();
  const email = document.getElementById('forgot-email').value.trim();
  const infoEl = document.getElementById('forgot-info-msg');
  const btn = document.getElementById('btn-forgot-submit');

  infoEl.style.display = 'none';
  btn.disabled = true;
  btn.textContent = 'Sending...';

  try {
    const res = await fetch('/api/auth/forgot-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email })
    });
    const data = await res.json();
    infoEl.style.display = 'block';
    if (data.reset_token) {
      infoEl.innerHTML = `
        <strong>Password Recovery Code Generated:</strong><br />
        Token: <code>${data.reset_token}</code><br />
        <small>Enter this code in the password reset form or check your email.</small>
      `;
    } else {
      infoEl.textContent = data.message || 'If an account exists, instructions have been sent.';
    }
  } catch (err) {
    infoEl.style.display = 'block';
    infoEl.textContent = 'Request failed. Please try again.';
  } finally {
    btn.disabled = false;
    btn.textContent = 'Send Recovery Link';
  }
}

function logout(notify = true) {
  if (state.token) {
    fetch('/api/auth/logout', {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${state.token}` }
    }).catch(() => {});
  }
  state.token = null;
  state.user = null;
  localStorage.removeItem('rr_token');
  renderUserNav();
  if (notify) showToast('Signed out successfully');
}

// ==========================================================================
// Customer Orders & Addresses
// ==========================================================================

async function openUserOrdersModal() {
  const menu = document.getElementById('user-dropdown-menu');
  if (menu) menu.classList.remove('show');

  const modal = document.getElementById('user-orders-modal');
  if (!modal) return;

  modal.classList.add('open');
  const container = document.getElementById('user-orders-list');
  container.innerHTML = `
    <div style="text-align: center; padding: 40px; color: var(--text-muted);">
      <p>Loading your orders...</p>
    </div>
  `;

  try {
    const res = await fetch('/api/user/orders', {
      headers: { 'Authorization': `Bearer ${state.token}` }
    });
    const data = await res.json();
    if (data.success && data.orders) {
      renderUserOrdersList(data.orders);
    } else {
      container.innerHTML = `<p style="color: #ef4444; text-align: center;">Failed to load orders.</p>`;
    }
  } catch (err) {
    container.innerHTML = `<p style="color: #ef4444; text-align: center;">Error loading orders.</p>`;
  }
}

function closeUserOrdersModal() {
  const modal = document.getElementById('user-orders-modal');
  if (modal) modal.classList.remove('open');
}

function renderUserOrdersList(orders) {
  const container = document.getElementById('user-orders-list');
  if (!container) return;

  if (orders.length === 0) {
    container.innerHTML = `
      <div style="text-align: center; padding: 50px 20px; color: var(--text-muted);">
        <p style="font-weight: 700; color: var(--forest-deep); margin-bottom: 6px; font-size: 1.1rem;">No orders yet</p>
        <p style="font-size: 0.88rem;">Add pure herbal powders to your bag and start your WhatsApp order request.</p>
      </div>
    `;
    return;
  }

  const sym = state.settings.currency_symbol || '₹';
  const waNum = (state.settings.whatsapp_number || '919424704981').replace(/[^0-9]/g, '');

  container.innerHTML = orders.map(ord => {
    let statusClass = 'status-pending';
    const st = (ord.status || '').toLowerCase();
    if (st.includes('confirm')) statusClass = 'status-confirmed';
    else if (st.includes('process')) statusClass = 'status-processing';
    else if (st.includes('ship')) statusClass = 'status-shipped';
    else if (st.includes('deliver') || st.includes('complet')) statusClass = 'status-delivered';
    else if (st.includes('cancel')) statusClass = 'status-cancelled';

    const itemsList = ord.items.map(it => `
      <div style="display: flex; justify-content: space-between; font-size: 0.88rem; color: #475569; margin-top: 4px;">
        <span><strong>${escapeHtml(it.name)}</strong> (${escapeHtml(it.variant || '100g')}) × ${it.quantity}</span>
        <span style="font-weight: 600;">${sym}${(it.price * it.quantity).toFixed(2)}</span>
      </div>
    `).join('');

    const waChatMsg = encodeURIComponent(`Hi ${state.settings.store_name}! I would like to check on my order #${ord.id}. Current status: ${ord.status}.`);
    const waLink = `https://api.whatsapp.com/send?phone=${waNum}&text=${waChatMsg}`;

    return `
      <div class="order-history-card">
        <div class="order-header-row">
          <div>
            <span class="order-id-tag">#${ord.id}</span>
            <div style="font-size: 0.78rem; color: var(--text-muted); margin-top: 2px;">
              ${new Date(ord.created_at).toLocaleString()}
            </div>
          </div>
          <span class="status-badge ${statusClass}">${ord.status}</span>
        </div>
        <div style="margin: 12px 0; padding: 12px; background: #fbf9f4; border: 1px solid var(--border-light); border-radius: var(--radius-sm);">
          ${itemsList}
        </div>
        <div style="display: flex; justify-content: space-between; align-items: center; padding-top: 8px; border-top: 1px dashed var(--border-light);">
          <div>
            <span style="font-size: 0.82rem; color: var(--text-muted);">Total Order Value:</span>
            <strong style="color: var(--forest-deep); font-size: 1.05rem; margin-left: 6px;">${sym}${ord.total_amount.toFixed(2)}</strong>
          </div>
          <a href="${waLink}" target="_blank" class="btn-whatsapp-pill" style="padding: 6px 14px; font-size: 0.82rem;">
            💬 WhatsApp Status
          </a>
        </div>
      </div>
    `;
  }).join('');
}

// User Profile & Addresses
async function openUserProfileModal() {
  const menu = document.getElementById('user-dropdown-menu');
  if (menu) menu.classList.remove('show');

  const modal = document.getElementById('user-profile-modal');
  if (!modal || !state.user) return;

  document.getElementById('profile-name-input').value = state.user.name || '';
  document.getElementById('profile-email-display').textContent = state.user.email || '';
  document.getElementById('profile-phone-input').value = state.user.phone || '';
  document.getElementById('profile-address-input').value = state.user.address || '';
  document.getElementById('profile-city-input').value = state.user.city || '';
  document.getElementById('profile-state-input').value = state.user.state || '';
  document.getElementById('profile-postal-input').value = state.user.postal_code || '';

  modal.classList.add('open');
}

function closeUserProfileModal() {
  const modal = document.getElementById('user-profile-modal');
  if (modal) modal.classList.remove('open');
}

async function handleProfileSave(e) {
  e.preventDefault();
  const btn = document.getElementById('btn-save-profile');
  btn.disabled = true;
  btn.textContent = 'Saving...';

  const payload = {
    name: document.getElementById('profile-name-input').value.trim(),
    phone: document.getElementById('profile-phone-input').value.trim(),
    address: document.getElementById('profile-address-input').value.trim(),
    city: document.getElementById('profile-city-input').value.trim(),
    state: document.getElementById('profile-state-input').value.trim(),
    postal_code: document.getElementById('profile-postal-input').value.trim()
  };

  try {
    const res = await fetch('/api/user/profile', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${state.token}`
      },
      body: JSON.stringify(payload)
    });
    const data = await res.json();
    if (data.success && data.user) {
      state.user = data.user;
      renderUserNav();
      showToast('Profile and address updated!');
      closeUserProfileModal();
    } else {
      alert(data.error || 'Failed to update profile');
    }
  } catch (err) {
    alert('Communication error');
  } finally {
    btn.disabled = false;
    btn.textContent = 'Save Profile Changes';
  }
}

// ==========================================================================
// Product Quick-View & Details Modal
// ==========================================================================

function openProductModal(productId) {
  const prod = state.products.find(p => p.id === productId);
  if (!prod) return;

  const modal = document.getElementById('product-details-modal');
  if (!modal) return;

  const sym = state.settings.currency_symbol || '₹';
  const currentVariant = state.selectedVariants[prod.id] || (prod.variants && prod.variants[0]) || { size: '200 g', price: prod.price, mrp: prod.compare_price };
  const price = currentVariant.price || prod.price;
  const mrp = currentVariant.mrp || prod.compare_price;

  document.getElementById('modal-prod-img').src = currentVariant.image_url || prod.image_url;
  document.getElementById('modal-prod-img').alt = prod.name;
  document.getElementById('modal-prod-category').textContent = prod.category;
  document.getElementById('modal-prod-botanical').textContent = prod.botanical_name ? `Latin Binomial: ${prod.botanical_name}` : '';
  document.getElementById('modal-prod-title').textContent = prod.name;
  document.getElementById('modal-prod-price').textContent = `${sym}${price.toFixed(0)}`;

  const compEl = document.getElementById('modal-prod-compare');
  if (compEl) {
    if (mrp && mrp > price) {
      compEl.textContent = `${sym}${mrp.toFixed(0)}`;
      compEl.style.display = 'inline';
    } else {
      compEl.style.display = 'none';
    }
  }

  document.getElementById('modal-prod-desc').textContent = prod.description;
  document.getElementById('modal-prod-ingredients').textContent = prod.ingredients || '100% Pure Organic Plant Powder';
  document.getElementById('modal-prod-certifications').textContent = prod.certifications || 'Third-party heavy metal tested • Chemical-free drying • FSSAI compliant facility';

  // Render variant buttons in modal
  const variantContainer = document.getElementById('modal-variant-options');
  if (variantContainer) {
    if (prod.variants && prod.variants.length > 0) {
      variantContainer.innerHTML = `
        <label style="display: block; font-size: 0.82rem; font-weight: 700; color: var(--text-muted); margin-bottom: 6px;">Select Pack Size:</label>
        <div style="display: flex; gap: 8px; flex-wrap: wrap;">
          ${prod.variants.map(v => `
            <button
              class="variant-pill-btn ${v.size === currentVariant.size ? 'active' : ''}"
              onclick="updateModalVariant(${prod.id}, '${escapeHtml(v.size)}')"
              style="padding: 6px 14px; font-size: 0.88rem;"
            >
              ${escapeHtml(v.size)} — ${sym}${v.price.toFixed(0)} ${v.mrp ? `<span style="text-decoration:line-through; font-size:0.75rem; opacity:0.65; margin-left:4px;">${sym}${v.mrp}</span>` : ''} ${v.discount ? `<span style="color:#16a34a; font-weight:700; font-size:0.75rem; margin-left:4px;">(${v.discount})</span>` : ''}
            </button>
          `).join('')}
        </div>
      `;
    } else {
      variantContainer.innerHTML = '';
    }
  }

  const addBtn = document.getElementById('modal-btn-add-cart');
  addBtn.onclick = () => {
    addToCart(prod.id, 1, state.selectedVariants[prod.id]);
    closeProductModal();
  };

  modal.classList.add('open');
}

function updateModalVariant(productId, size) {
  const prod = state.products.find(p => p.id === productId);
  if (!prod || !prod.variants) return;
  const found = prod.variants.find(v => v.size === size);
  if (!found) return;

  const sym = state.settings.currency_symbol || '₹';
  state.selectedVariants[productId] = found;

  const modalImg = document.getElementById('modal-prod-img');
  if (modalImg && (found.image_url || prod.image_url)) {
    modalImg.src = found.image_url || prod.image_url;
  }

  const priceEl = document.getElementById('modal-prod-price');
  if (priceEl) priceEl.textContent = `${sym}${found.price.toFixed(0)}`;

  const compEl = document.getElementById('modal-prod-compare');
  if (compEl) {
    if (found.mrp && found.mrp > found.price) {
      compEl.textContent = `${sym}${found.mrp.toFixed(0)}`;
      compEl.style.display = 'inline';
    } else {
      compEl.style.display = 'none';
    }
  }

  const container = document.getElementById('modal-variant-options');
  if (container) {
    container.querySelectorAll('.variant-pill-btn').forEach(b => {
      b.classList.toggle('active', b.textContent.includes(size));
    });
  }
}

function closeProductModal() {
  const modal = document.getElementById('product-details-modal');
  if (modal) modal.classList.remove('open');
}

// ==========================================================================
// Policy Modals (About, FAQ, Shipping, Returns, Privacy, Terms)
// ==========================================================================

function openPolicyModal(type) {
  const modal = document.getElementById('policy-view-modal');
  if (!modal) return;

  const s = state.settings;
  const titleEl = document.getElementById('policy-modal-title');
  const bodyEl = document.getElementById('policy-modal-body');

  const policies = {
    about: {
      title: `About ${s.store_name}`,
      body: `
        <p style="font-size: 1.05rem; line-height: 1.7; color: var(--text-main); margin-bottom: 16px;">
          ${escapeHtml(s.brand_story)}
        </p>
        <div style="background: #fbf9f4; border: 1px solid var(--border-light); border-radius: var(--radius-sm); padding: 18px; margin: 20px 0;">
          <h4 style="color: var(--forest-deep); margin-bottom: 6px; font-weight: 800;">Our Purity Standard</h4>
          <p style="font-size: 0.9rem; color: var(--text-muted); line-height: 1.6;">${escapeHtml(s.quality_promise)}</p>
        </div>
        <p style="font-size: 0.88rem; color: var(--text-muted);">
          Registered Address: ${escapeHtml(s.address)}<br />
          Contact Concierge: <a href="mailto:${escapeHtml(s.support_email)}" style="color: var(--primary); font-weight: 700;">${escapeHtml(s.support_email)}</a>
        </p>
      `
    },
    faq: {
      title: 'Frequently Asked Questions',
      body: `
        <div class="faq-item">
          <h4>How do I place an order via WhatsApp?</h4>
          <p>Add your chosen herbal powders and pack sizes to the bag, click Checkout, verify your delivery address, and tap "Continue on WhatsApp". Your order is saved in our database with a reference ID and WhatsApp opens with your order pre-formatted. Our team confirms availability and payment details right there.</p>
        </div>
        <div class="faq-item">
          <h4>Are these single-herb powders 100% pure?</h4>
          <p>Yes. We use single-origin whole plant leaves and roots. No binders, no maltodextrin, no artificial anti-caking agents, and no synthetics. Each batch is micro-pulverized and heavy metal tested.</p>
        </div>
        <div class="faq-item">
          <h4>How should I store these botanical powders?</h4>
          <p>Keep the pouch tightly sealed in a cool, dry place away from direct sunlight. Once opened, consume within 6 months for peak freshness.</p>
        </div>
        <div class="faq-item">
          <h4>How long does delivery take?</h4>
          <p>Deliveries to Bengaluru, Mumbai, Delhi, Hyderabad, and Chennai arrive in 2-3 business days. Other pin codes take 4-5 business days.</p>
        </div>
      `
    },
    shipping: {
      title: 'Shipping & Delivery Policy',
      body: `<p style="line-height: 1.7; color: var(--text-muted); font-size: 0.95rem;">${escapeHtml(s.shipping_policy)}</p>`
    },
    returns: {
      title: 'Returns & Refund Policy',
      body: `<p style="line-height: 1.7; color: var(--text-muted); font-size: 0.95rem;">${escapeHtml(s.returns_policy)}</p>`
    },
    privacy: {
      title: 'Privacy Policy',
      body: `<p style="line-height: 1.7; color: var(--text-muted); font-size: 0.95rem;">${escapeHtml(s.privacy_policy)}</p>`
    },
    terms: {
      title: 'Terms of Service & Botanical Disclaimer',
      body: `<p style="line-height: 1.7; color: var(--text-muted); font-size: 0.95rem;">${escapeHtml(s.terms_policy)}</p>`
    }
  };

  const item = policies[type] || policies.about;
  titleEl.textContent = item.title;
  bodyEl.innerHTML = item.body;
  modal.classList.add('open');
}

function closePolicyModal() {
  const modal = document.getElementById('policy-view-modal');
  if (modal) modal.classList.remove('open');
}

// ==========================================================================
// Event Listeners & Filtering
// ==========================================================================

function setupEventListeners() {
  // Setup OTP inputs
  setupOtpInputHandlers();

  // Search input with debounce
  const searchInput = document.getElementById('catalog-search-input');
  if (searchInput) {
    let timer;
    searchInput.addEventListener('input', (e) => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        state.searchQuery = e.target.value.trim();
        loadProducts();
      }, 300);
    });
  }

  // Sorting selector
  const sortSelect = document.getElementById('catalog-sort-select');
  if (sortSelect) {
    sortSelect.addEventListener('change', (e) => {
      state.sortOrder = e.target.value;
      loadProducts();
    });
  }

  // Close menus on outside click
  window.addEventListener('click', (e) => {
    const userMenu = document.getElementById('user-dropdown-menu');
    if (userMenu && !e.target.closest('.user-menu-wrapper')) {
      userMenu.classList.remove('show');
    }
  });
}

function filterCategory(cat) {
  const grid = document.getElementById('products-grid');
  if (!grid) {
    window.location.href = `/?category=${encodeURIComponent(cat)}#catalog`;
    return;
  }
  state.activeCategory = cat;
  document.querySelectorAll('.cat-tab-btn').forEach(b => {
    b.classList.toggle('active', b.dataset.category === cat);
  });
  loadProducts();
}

function handleNewsletterSubmit(e) {
  e.preventDefault();
  const input = document.getElementById('newsletter-email-input');
  if (input && input.value) {
    showToast('Thank you for joining our herbal wellness circle! 🌿');
    input.value = '';
  }
}

// Toast
function showToast(message) {
  const container = document.getElementById('toast-container');
  if (!container) return;

  const toast = document.createElement('div');
  toast.className = 'toast';
  toast.innerHTML = `<span>🌿</span> <span>${escapeHtml(message)}</span>`;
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
