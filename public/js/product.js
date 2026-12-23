/**
 * PRINATURA — Full Product Detail Page Controller
 * Shares state, cart, auth, and Razorpay checkout with app.js
 */

let pdpState = {
  product: null,
  quantity: 1,
  images: [],
  slideIndex: 0
};

function getProductRefFromUrl() {
  const params = new URLSearchParams(window.location.search);
  const qId = params.get('id') || params.get('slug');
  if (qId) return qId.trim();

  const path = window.location.pathname.replace(/\/+$/, '');
  const match = path.match(/^\/product\/([^/]+)$/);
  if (match && match[1]) {
    return decodeURIComponent(match[1]);
  }
  return null;
}

function getPreferredVariantFromUrl() {
  const params = new URLSearchParams(window.location.search);
  return params.get('variant');
}

function getVariantImages(prod, variant) {
  if (variant && Array.isArray(variant.images) && variant.images.length > 0) {
    return variant.images;
  }
  if (variant && variant.image_url) {
    return [variant.image_url];
  }
  if (prod && prod.image_url) {
    return [prod.image_url];
  }
  return [];
}

async function renderProductDetailPage() {
  const container = document.getElementById('pdp-root');
  if (!container) return;

  const ref = getProductRefFromUrl();
  if (!ref) {
    if (state.products && state.products.length > 0) {
      pdpState.product = state.products[0];
    }
  } else {
    pdpState.product = (state.products || []).find(
      p => String(p.id) === String(ref) || String(p.slug) === String(ref)
    );
    if (!pdpState.product) {
      try {
        const res = await fetch(`/api/products/${encodeURIComponent(ref)}`, { cache: 'no-store' });
        const data = await res.json();
        if (data.success && data.product) {
          pdpState.product = data.product;
        }
      } catch (e) {
        console.error('Failed to fetch product detail:', e);
      }
    }
  }

  const prod = pdpState.product;
  if (!prod) {
    container.innerHTML = `
      <div style="background: #ffffff; border: 1px solid var(--border-light); border-radius: var(--radius-lg); padding: 60px 24px; text-align: center;">
        <div style="font-size: 3rem; margin-bottom: 12px;">🌿</div>
        <h2 style="color: var(--forest-deep); margin-bottom: 10px;">Product Not Found</h2>
        <p style="color: var(--text-muted); margin-bottom: 24px;">The requested herbal powder could not be located in our catalog.</p>
        <a href="/" class="btn-primary">← Back to Storefront</a>
      </div>
    `;
    return;
  }

  const preferredSize = getPreferredVariantFromUrl();
  if (preferredSize && prod.variants && prod.variants.length > 0) {
    const matched = prod.variants.find(v => v.size === preferredSize);
    if (matched) {
      state.selectedVariants[prod.id] = matched;
    }
  }

  if (!state.selectedVariants[prod.id] && prod.variants && prod.variants.length > 0) {
    state.selectedVariants[prod.id] = prod.variants[0];
  }

  const currentVariant = state.selectedVariants[prod.id] || (prod.variants && prod.variants[0]) || {
    size: '200 g',
    price: prod.price,
    mrp: prod.compare_price,
    image_url: prod.image_url,
    images: [prod.image_url]
  };

  pdpState.images = getVariantImages(prod, currentVariant);
  if (pdpState.slideIndex >= pdpState.images.length) {
    pdpState.slideIndex = 0;
  }

  const sym = (state.settings && state.settings.currency_symbol) || '₹';
  const storeName = (state.settings && state.settings.store_name) || 'Prinatura';
  const freeThreshold = (state.settings && state.settings.free_shipping_threshold) || 499;
  const price = Number(currentVariant.price || prod.price);
  const mrp = currentVariant.mrp ? Number(currentVariant.mrp) : (prod.compare_price ? Number(prod.compare_price) : null);
  const discount = currentVariant.discount || (mrp && mrp > price ? Math.round(((mrp - price) / mrp) * 100) + '%' : '');

  document.title = `${prod.name} (${currentVariant.size}) — ${storeName}`;

  const variantsList = (prod.variants && prod.variants.length > 0)
    ? prod.variants
    : [{ size: '200 g', price: prod.price, mrp: prod.compare_price, image_url: prod.image_url }];

  const variantCardsHtml = variantsList.map(v => {
    const activeClass = v.size === currentVariant.size ? 'active' : '';
    const vMrp = v.mrp ? Number(v.mrp) : null;
    const vPrice = Number(v.price);
    const vDisc = v.discount || (vMrp && vMrp > vPrice ? Math.round(((vMrp - vPrice) / vMrp) * 100) + '%' : '');
    const vCount = getVariantImages(prod, v).length;
    return `
      <button type="button" class="pdp-variant-card ${activeClass}" onclick="selectPdpVariant('${escapeHtml(v.size)}')">
        <div style="display: flex; justify-content: space-between; align-items: center; gap: 8px;">
          <strong style="font-size: 0.95rem; color: var(--forest-deep);">${escapeHtml(v.size)}</strong>
          ${vDisc ? `<span style="background: #dcfce7; color: #15803d; font-size: 0.7rem; font-weight: 700; padding: 2px 6px; border-radius: 4px;">${vDisc.includes('off') ? vDisc : vDisc + ' off'}</span>` : ''}
        </div>
        <div style="margin-top: 4px; display: flex; align-items: baseline; justify-content: space-between; gap: 6px;">
          <div>
            <span style="font-size: 1.05rem; font-weight: 800; color: var(--primary);">${sym}${vPrice.toFixed(0)}</span>
            ${vMrp && vMrp > vPrice ? `<span style="font-size: 0.82rem; color: var(--text-light); text-decoration: line-through; margin-left: 4px;">${sym}${vMrp.toFixed(0)}</span>` : ''}
          </div>
          ${vCount > 1 ? `<span style="font-size: 0.7rem; color: var(--text-muted);">${vCount} photos</span>` : ''}
        </div>
      </button>
    `;
  }).join('');

  const slidesHtml = pdpState.images.map((imgUrl, idx) => `
    <div class="pdp-slide-item">
      <img src="${escapeHtml(imgUrl)}" alt="${escapeHtml(prod.name)} (${escapeHtml(currentVariant.size)}) — Image ${idx + 1}" />
    </div>
  `).join('');

  const hasMultiple = pdpState.images.length > 1;
  const dotsHtml = hasMultiple ? `
    <div class="pdp-slide-dots">
      ${pdpState.images.map((_, idx) => `
        <button type="button" class="pdp-slide-dot ${idx === pdpState.slideIndex ? 'active' : ''}" onclick="goToPdpSlide(${idx})" aria-label="View image ${idx + 1}"></button>
      `).join('')}
    </div>
  ` : '';

  const squareThumbsHtml = hasMultiple ? `
    <div class="pdp-thumb-strip" id="pdp-thumb-strip">
      ${pdpState.images.map((imgUrl, idx) => `
        <button type="button" class="pdp-thumb-square ${idx === pdpState.slideIndex ? 'active' : ''}" onclick="goToPdpSlide(${idx})" title="Image ${idx + 1}">
          <img src="${escapeHtml(imgUrl)}" alt="Thumbnail ${idx + 1}" loading="lazy" />
        </button>
      `).join('')}
    </div>
  ` : '';

  const related = (state.products || []).filter(p => String(p.id) !== String(prod.id));
  const relatedHtml = related.length > 0 ? `
    <div class="pdp-related-section">
      <div class="section-header" style="text-align: left; margin-bottom: 24px;">
        <span class="section-subtitle">Complete Your Wellness Routine</span>
        <h2 class="section-title" style="font-size: 1.75rem;">More Pure Indian Herbal Powders</h2>
      </div>
      <div class="products-grid">
        ${related.map(rp => {
          const rv = (rp.variants && rp.variants[0]) || { size: '200 g', price: rp.price, mrp: rp.compare_price };
          const rImg = rv.image_url || rp.image_url;
          const rPrice = Number(rv.price || rp.price);
          const rMrp = rv.mrp ? Number(rv.mrp) : (rp.compare_price ? Number(rp.compare_price) : null);
          return `
            <div class="product-card" style="cursor: pointer;" onclick="openProductPage(${rp.id})">
              <div class="product-image-box">
                <img src="${rImg}" alt="${escapeHtml(rp.name)}" loading="lazy" />
                ${rp.badge ? `<span class="product-badge-pill">${escapeHtml(rp.badge)}</span>` : ''}
              </div>
              <div class="product-info">
                <span class="product-category-text">${escapeHtml(rp.category)}</span>
                <h3 class="product-name">${escapeHtml(rp.name)}</h3>
                <div class="product-bottom-row" style="margin-top: 10px;">
                  <div class="price-container">
                    <span class="price-current">${sym}${rPrice.toFixed(0)}</span>
                    ${rMrp && rMrp > rPrice ? `<span class="price-compare">${sym}${rMrp.toFixed(0)}</span>` : ''}
                  </div>
                  <span style="font-size: 0.84rem; font-weight: 700; color: var(--primary);">View Product →</span>
                </div>
              </div>
            </div>
          `;
        }).join('')}
      </div>
    </div>
  ` : '';

  container.innerHTML = `
    <nav class="pdp-breadcrumb" aria-label="Breadcrumb">
      <a href="/">Home</a>
      <span>›</span>
      <a href="/?category=${encodeURIComponent(prod.category)}#catalog">${escapeHtml(prod.category)}</a>
      <span>›</span>
      <span style="color: var(--forest-deep); font-weight: 700;">${escapeHtml(prod.name)}</span>
    </nav>

    <div class="pdp-main-grid">
      <!-- Left Column: Product Packaging & Info Sliding Gallery -->
      <div class="pdp-gallery">
        <div class="pdp-image-stage" id="pdp-image-stage">
          <div class="pdp-slider-viewport" id="pdp-slider-viewport">
            <div class="pdp-slider-track" id="pdp-slider-track" style="transform: translateX(-${pdpState.slideIndex * 100}%);">
              ${slidesHtml}
            </div>
          </div>
          ${prod.badge ? `<span class="product-badge-pill" style="position: absolute; top: 14px; left: 14px; z-index: 4;">${escapeHtml(prod.badge)}</span>` : ''}
          ${hasMultiple ? `
            <button type="button" class="pdp-slide-arrow prev" onclick="slidePdpImage(-1)" aria-label="Previous image">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6"></polyline></svg>
            </button>
            <button type="button" class="pdp-slide-arrow next" onclick="slidePdpImage(1)" aria-label="Next image">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"></polyline></svg>
            </button>
            <span class="pdp-slide-counter" id="pdp-slide-counter">${pdpState.slideIndex + 1} / ${pdpState.images.length}</span>
            ${dotsHtml}
          ` : ''}
        </div>
        ${squareThumbsHtml}
      </div>

      <!-- Right Column: Full Product Details & Purchase Controls -->
      <div class="pdp-info-panel">
        <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 8px;">
          <span class="product-category-text">${escapeHtml(prod.category)}</span>
          <span style="font-size: 0.8rem; font-weight: 700; color: #15803d; background: #dcfce7; padding: 3px 10px; border-radius: 9999px;">
            ✓ In Stock • Ready to Dispatch
          </span>
        </div>

        <h1 class="pdp-title">${escapeHtml(prod.name)}</h1>
        ${prod.botanical_name ? `<div class="pdp-botanical">Botanical Name: ${escapeHtml(prod.botanical_name)}</div>` : ''}

        <div class="product-rating" style="margin-bottom: 4px;">
          <span class="rating-stars">★★★★★</span>
          <strong>${prod.rating || '4.9'}</strong>
          <span>(${prod.reviews_count || '50'} verified customer reviews)</span>
        </div>

        <div class="pdp-price-row">
          <span class="pdp-price-main" id="pdp-price">${sym}${price.toFixed(0)}</span>
          ${mrp && mrp > price ? `<span class="price-compare" id="pdp-mrp" style="font-size: 1.15rem;">${sym}${mrp.toFixed(0)}</span>` : `<span class="price-compare" id="pdp-mrp" style="display: none;"></span>`}
          ${discount ? `<span class="price-discount-tag" id="pdp-discount" style="font-size: 0.85rem; padding: 4px 10px;">${discount.includes('off') ? discount : discount + ' off'}</span>` : `<span class="price-discount-tag" id="pdp-discount" style="display: none;"></span>`}
          <span style="font-size: 0.8rem; color: var(--text-muted); margin-left: auto;">Inclusive of all taxes</span>
        </div>

        <div style="margin-bottom: 18px;">
          <label style="display: block; font-size: 0.86rem; font-weight: 800; color: var(--forest-deep);">
            Select Pack Weight: <span id="pdp-selected-size-label" style="color: var(--primary);">${escapeHtml(currentVariant.size)}</span>
          </label>
          <div class="pdp-variant-grid">
            ${variantCardsHtml}
          </div>
        </div>

        <div class="pdp-qty-actions">
          <div class="pdp-qty-stepper" aria-label="Quantity selector">
            <button type="button" onclick="changePdpQuantity(-1)" title="Decrease quantity">−</button>
            <span id="pdp-qty-value">${pdpState.quantity}</span>
            <button type="button" onclick="changePdpQuantity(1)" title="Increase quantity">+</button>
          </div>

          <button type="button" class="btn-primary pdp-action-btn" onclick="pdpAddToBag()">
            <span>🛒 Add to Bag</span>
          </button>

          <button type="button" class="btn-checkout-primary pdp-action-btn" onclick="pdpBuyNow()" style="margin-top: 0;">
            <span>⚡ Buy Now</span>
          </button>
        </div>

        <div class="pdp-trust-strip">
          <div class="pdp-trust-box">
            <strong style="display: block; color: var(--forest-deep);">🚚 Free Shipping</strong>
            <span>On orders above ${sym}${freeThreshold}</span>
          </div>
          <div class="pdp-trust-box">
            <strong style="display: block; color: var(--forest-deep);">🧪 Lab Screened</strong>
            <span>Heavy metal &amp; purity tested</span>
          </div>
          <div class="pdp-trust-box">
            <strong style="display: block; color: var(--forest-deep);">🌿 100% Pure</strong>
            <span>Zero fillers or preservatives</span>
          </div>
        </div>

        <div style="margin-top: 18px;">
          <h3 style="font-size: 1.05rem; font-weight: 800; color: var(--forest-deep); margin-bottom: 8px;">About This Botanical Powder</h3>
          <p style="font-size: 0.95rem; line-height: 1.7; color: var(--text-main);">${escapeHtml(prod.description)}</p>
        </div>

        <div class="pdp-spec-blocks">
          <div class="pdp-spec-card">
            <div style="font-size: 0.78rem; font-weight: 800; color: var(--primary); text-transform: uppercase;">Botanical Ingredients</div>
            <div style="font-size: 0.9rem; color: var(--text-main); margin-top: 4px;">${escapeHtml(prod.ingredients || '100% Pure Single-Origin Plant Powder')}</div>
          </div>

          <div class="pdp-spec-card" style="background: #fef9ee; border-color: #fde68a;">
            <div style="font-size: 0.78rem; font-weight: 800; color: var(--accent-gold); text-transform: uppercase;">Lab Purity &amp; Certifications</div>
            <div style="font-size: 0.88rem; color: #92400e; margin-top: 4px;">${escapeHtml(prod.certifications || 'Shade-dried • Heavy metal tested • FSSAI compliant facility')}</div>
          </div>

          <div class="pdp-spec-card" style="background: #f0fdf4; border-color: #bbf7d0;">
            <div style="font-size: 0.78rem; font-weight: 800; color: #15803d; text-transform: uppercase;">Suggested Daily Use &amp; Storage</div>
            <div style="font-size: 0.88rem; color: #166534; margin-top: 4px;">
              Mix ½ to 1 teaspoon daily in warm water, smoothies, or herbal infusions, or as directed by an Ayurvedic practitioner. Reseal pouch tightly after use and store in a cool, dry place away from direct sunlight.
            </div>
          </div>
        </div>
      </div>
    </div>

    ${relatedHtml}
  `;

  setupPdpTouchSwipe();
}

function updatePdpSliderPosition() {
  const track = document.getElementById('pdp-slider-track');
  if (track) {
    track.style.transform = `translateX(-${pdpState.slideIndex * 100}%)`;
  }
  const counter = document.getElementById('pdp-slide-counter');
  if (counter) {
    counter.textContent = `${pdpState.slideIndex + 1} / ${pdpState.images.length}`;
  }
  document.querySelectorAll('.pdp-slide-dot').forEach((dot, idx) => {
    dot.classList.toggle('active', idx === pdpState.slideIndex);
  });
  const thumbStrip = document.getElementById('pdp-thumb-strip');
  document.querySelectorAll('.pdp-thumb-square').forEach((th, idx) => {
    const isActive = idx === pdpState.slideIndex;
    th.classList.toggle('active', isActive);
    if (isActive && thumbStrip) {
      const left = th.offsetLeft - thumbStrip.clientWidth / 2 + th.clientWidth / 2;
      thumbStrip.scrollTo({ left: Math.max(0, left), behavior: 'smooth' });
    }
  });
}

function goToPdpSlide(index) {
  if (!pdpState.images || pdpState.images.length === 0) return;
  const total = pdpState.images.length;
  pdpState.slideIndex = ((index % total) + total) % total;
  updatePdpSliderPosition();
}

function slidePdpImage(delta) {
  goToPdpSlide(pdpState.slideIndex + delta);
}

function setupPdpTouchSwipe() {
  const viewport = document.getElementById('pdp-slider-viewport');
  if (!viewport || pdpState.images.length <= 1) return;
  let startX = 0;
  viewport.addEventListener('touchstart', (e) => {
    if (e.touches && e.touches.length === 1) {
      startX = e.touches[0].clientX;
    }
  }, { passive: true });
  viewport.addEventListener('touchend', (e) => {
    if (!e.changedTouches || e.changedTouches.length === 0) return;
    const diff = startX - e.changedTouches[0].clientX;
    if (Math.abs(diff) > 40) {
      slidePdpImage(diff > 0 ? 1 : -1);
    }
  }, { passive: true });
}

document.addEventListener('keydown', (e) => {
  if (!document.getElementById('pdp-slider-track') || pdpState.images.length <= 1) return;
  if (e.key === 'ArrowLeft') slidePdpImage(-1);
  if (e.key === 'ArrowRight') slidePdpImage(1);
});

function selectPdpVariant(size) {
  const prod = pdpState.product;
  if (!prod || !prod.variants) return;
  const found = prod.variants.find(v => v.size === size);
  if (!found) return;

  state.selectedVariants[prod.id] = found;
  pdpState.slideIndex = 0;

  try {
    const url = new URL(window.location.href);
    url.searchParams.set('id', prod.id);
    url.searchParams.set('variant', size);
    window.history.replaceState({}, '', url.toString());
  } catch (e) {}

  renderProductDetailPage();
}

function changePdpQuantity(delta) {
  pdpState.quantity = Math.max(1, Math.min(20, pdpState.quantity + delta));
  const qtyEl = document.getElementById('pdp-qty-value');
  if (qtyEl) qtyEl.textContent = pdpState.quantity;
}

function pdpAddToBag() {
  const prod = pdpState.product;
  if (!prod) return;
  const variant = state.selectedVariants[prod.id] || (prod.variants && prod.variants[0]);
  addToCart(prod.id, pdpState.quantity, variant);
  openCartDrawer();
}

function pdpBuyNow() {
  const prod = pdpState.product;
  if (!prod) return;
  const variant = state.selectedVariants[prod.id] || (prod.variants && prod.variants[0]);
  addToCart(prod.id, pdpState.quantity, variant);
  handleCheckoutClick();
}
