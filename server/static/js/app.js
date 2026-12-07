/* ============================================================
   ماركة - منطق الواجهة (Vanilla JS)
   ============================================================ */
(function () {
  'use strict';

  const TOKEN_KEY = 'marka_token';
  const FAV_KEY = 'marka_favorites';

  const ICONS = {
    heart: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M12 21s-8-4.7-8-10.2A4.6 4.6 0 0 1 12 8.4a4.6 4.6 0 0 1 8 2.4C20 16.3 12 21 12 21Z"/></svg>'
  };

  // صورة بديلة تعمل بدون إنترنت
  window.__MARKA_PLACEHOLDER = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="480">' +
    '<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">' +
    '<stop offset="0" stop-color="#f6f6f6"/><stop offset="1" stop-color="#e3e3e3"/>' +
    '</linearGradient></defs><rect width="100%" height="100%" fill="url(#g)"/>' +
    '<g fill="none" stroke="#bdbdbd" stroke-width="7" stroke-linejoin="round" stroke-linecap="round">' +
    '<path d="M150 175h100l18 150H132z"/><path d="M175 180v-28a25 25 0 0 1 50 0v28"/>' +
    '</g></svg>'
  );

  const $ = function (id) { return document.getElementById(id); };
  const esc = function (v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  };

  function loadFavorites() {
    try {
      const raw = JSON.parse(localStorage.getItem(FAV_KEY) || '[]');
      return Array.isArray(raw) ? raw.map(Number) : [];
    } catch (e) { return []; }
  }

  const state = {
    settings: { store_name: 'ماركة', currency: 'SAR', currency_label: 'ر.س', payment_methods: ['stripe', 'cod'], stripe_public_key: '' },
    categories: [],
    catalog: [],
    products: [],
    total: 0,
    cart: { items: [], total: 0, count: 0 },
    user: null,
    favorites: new Set(loadFavorites()),
    filters: { category: '', search: '', sort: 'new', limit: 24, offset: 0 },
    showFavorites: false,
    qvProduct: null,
    qvQty: 1,
    pending: null,
    countdownEnd: Date.now() + 3 * 60 * 60 * 1000,
    searchTimer: null
  };

  /* ------------------------------ API ------------------------------ */
  async function api(path, options) {
    options = options || {};
    const token = localStorage.getItem(TOKEN_KEY);
    const isForm = options.body instanceof FormData;
    const headers = Object.assign({ Accept: 'application/json' }, options.headers || {});
    if (options.body && !isForm) headers['Content-Type'] = 'application/json';
    if (token) headers.Authorization = 'Bearer ' + token;

    let res;
    try {
      res = await fetch(path, {
        method: options.method || 'GET',
        headers: headers,
        body: isForm ? options.body : (options.body ? JSON.stringify(options.body) : undefined)
      });
    } catch (e) {
      throw new Error('تعذر الاتصال بالسيرفر، تأكد أنه يعمل');
    }

    let data = null;
    try { data = await res.json(); } catch (e) { /* استجابة غير JSON */ }

    if (res.status === 401 && path.indexOf('/auth/login') !== 0 && path.indexOf('/auth/register') !== 0) {
      localStorage.removeItem(TOKEN_KEY);
      state.user = null;
      updateUserUI();
    }
    if (!res.ok) {
      throw new Error((data && data.error) || ('حدث خطأ في الطلب (' + res.status + ')'));
    }
    return data;
  }

  /* ------------------------------ أدوات ------------------------------ */
  function money(value) {
    const label = state.settings.currency_label || state.settings.currency || 'ر.س';
    return Number(value || 0).toLocaleString('en-US', { maximumFractionDigits: 2 }) + ' ' + label;
  }

  function discountPercent(p) {
    if (p && p.old_price > 0 && p.price > 0 && p.old_price > p.price) {
      return Math.round((1 - p.price / p.old_price) * 100);
    }
    return 0;
  }

  function imgTag(url, alt, cls) {
    const src = url && String(url).trim() ? esc(url) : window.__MARKA_PLACEHOLDER;
    return '<img src="' + src + '" alt="' + esc(alt) + '" class="' + (cls || '') + '" loading="lazy" ' +
      'onerror="this.onerror=null;this.src=window.__MARKA_PLACEHOLDER">';
  }

  function toast(message, type) {
    type = type || 'info';
    const el = document.createElement('div');
    el.className = 'toast ' + type;
    el.innerHTML = '<span>' + (type === 'success' ? '✅' : type === 'error' ? '⚠️' : 'ℹ️') + '</span><span>' + esc(message) + '</span>';
    $('toastContainer').appendChild(el);
    setTimeout(function () {
      el.classList.add('out');
      setTimeout(function () { if (el.parentNode) el.remove(); }, 260);
    }, 3500);
  }

  function skeletonHtml() { return '<div class="skeleton"></div>'; }

  function productCard(p) {
    const d = discountPercent(p);
    const fav = state.favorites.has(Number(p.id));
    const soldOut = Number(p.stock || 0) <= 0;
    return '<article class="product-card" data-id="' + esc(p.id) + '">' +
      '<div class="product-media" data-act="quick-view" data-id="' + esc(p.id) + '">' +
        imgTag(p.image, p.name) +
        (d ? '<span class="discount-badge">-' + d + '%</span>' : '') +
        '<button class="fav-btn' + (fav ? ' active' : '') + '" data-act="toggle-fav" data-id="' + esc(p.id) + '" aria-label="المفضلة">' + ICONS.heart + '</button>' +
        (soldOut ? '<div class="out-of-stock">نفدت الكمية</div>' : '') +
      '</div>' +
      '<div class="product-body">' +
        '<h3 class="product-name" data-act="quick-view" data-id="' + esc(p.id) + '">' + esc(p.name) + '</h3>' +
        '<div class="product-rating"><span class="star">⭐</span> ' + Number(p.rating || 0).toFixed(1) + ' <span>(' + Number(p.reviews_count || 0) + ')</span></div>' +
        '<div class="product-price"><span class="price-now">' + money(p.price) + '</span>' +
          (p.old_price > p.price ? '<span class="price-old">' + money(p.old_price) + '</span>' : '') + '</div>' +
        '<button class="add-btn" data-act="add-to-cart" data-id="' + esc(p.id) + '"' + (soldOut ? ' disabled' : '') + '>' +
          (soldOut ? 'غير متوفر' : 'أضف للسلة') + '</button>' +
      '</div>' +
    '</article>';
  }

  /* ------------------------------ العرض ------------------------------ */
  function renderBlocks(ui) {
    const zones = {
      top: $('customTop'), hero: $('customHero'),
      before_products: $('customBeforeProducts'), footer: $('customFooter')
    };
    Object.keys(zones).forEach(function (k) { if (zones[k]) zones[k].innerHTML = ''; });
    const blocks = (ui.blocks || []).filter(function (b) { return b.enabled !== false; })
      .sort(function (a, b) { return Number(a.sort || 0) - Number(b.sort || 0); });
    blocks.forEach(function (b) {
      const el = document.createElement('div');
      el.className = 'custom-block';
      if (b.type === 'html') {
        el.innerHTML = b.body || '';
      } else {
        let html = '';
        if (b.title && b.type !== 'link') html += '<h3>' + esc(b.title) + '</h3>';
        if (b.type === 'image' && b.image) {
          html += '<img src="' + esc(b.image) + '" alt="' + esc(b.title || '') + '">';
        } else if (b.body) {
          html += '<p>' + esc(b.body).replace(/\n/g, '<br>') + '</p>';
        }
        if (b.type === 'link' && b.url) {
          html += '<a class="btn-link" href="' + esc(b.url) + '" target="_blank" rel="noopener">' +
            esc(b.title || 'فتح الرابط') + '</a>';
        }
        el.innerHTML = html;
      }
      const zone = zones[b.position] || zones.before_products;
      if (zone) zone.appendChild(el);
    });
  }

  function applySettings() {
    const s = state.settings;
    const ui = s.ui || {};
    const customStyle = $('customStyle');
    if (customStyle) customStyle.textContent = ui.custom_css || '';
    renderBlocks(ui);
    const name = ui.app_name || s.store_name || 'ماركة';
    document.title = name + ' | تسوّق أونلاين';
    document.querySelectorAll('.logo').forEach(function (el) {
      el.setAttribute('aria-label', name + ' - الرئيسية');
      el.innerHTML = esc(name) + '<span>.</span>';
    });
    const meta = $('metaDesc');
    if (meta) meta.setAttribute('content', name + ' - أثاث منزلي ومطبخي وأدوات منزلية وديكور بأفضل الأسعار');
    const copy = $('footerCopy');
    if (copy) copy.textContent = '© 2026 ' + name + '. جميع الحقوق محفوظة.';
    const search = $('searchInput');
    if (search) search.placeholder = 'ابحث في ' + name + '...';

    if ($('heroPill') && ui.hero_pill) $('heroPill').textContent = ui.hero_pill;
    if ($('heroTitle') && ui.hero_title) {
      $('heroTitle').innerHTML = esc(ui.hero_title).replace(/\n/g, '<br>');
    }
    if ($('heroSubtitle') && ui.hero_subtitle) $('heroSubtitle').textContent = ui.hero_subtitle;
    if ($('heroSection') && ui.hero_image && /^https?:\/\//i.test(ui.hero_image)) {
      $('heroSection').style.backgroundImage = 'url("' + ui.hero_image.replace(/"/g, '') + '")';
    }
    if ($('announcementInner') && ui.announcement) {
      $('announcementInner').innerHTML = ui.announcement.split('|')
        .map(function (x) { return '<span>' + esc(x.trim()) + '</span>'; })
        .join('<span class="announcement-dot">•</span>');
    }

    const sec = ui.sections || {};
    const map = {
      search: ['searchBox'], categories: ['categoriesSection', 'mainNav'],
      deals: ['dealsSection'], favorites: ['favBtn'], profile: ['userBtn'], cart: ['cartBtn']
    };
    Object.keys(map).forEach(function (key) {
      if (!(key in sec)) return;
      map[key].forEach(function (id) { const el = $(id); if (el) el.hidden = !sec[key]; });
    });
  }

  function renderNav() {
    let html = '<button class="nav-link nav-all' + (state.filters.category ? '' : ' active') + '" data-act="select-category" data-id="">كل المنتجات</button>';
    state.categories.forEach(function (c) {
      html += '<button class="nav-link' + (String(state.filters.category) === String(c.id) ? ' active' : '') +
        '" data-act="select-category" data-id="' + esc(c.id) + '">' + esc(c.name) + '</button>';
    });
    $('navLinks').innerHTML = html;
  }

  function renderCategories() {
    let html = '<button class="category-card' + (state.filters.category ? '' : ' active') + '" data-act="select-category" data-id="">' +
      imgTag('', 'كل المنتجات', 'category-img') + '<div class="category-name">كل الأقسام</div></button>';
    state.categories.forEach(function (c) {
      html += '<button class="category-card' + (String(state.filters.category) === String(c.id) ? ' active' : '') +
        '" data-act="select-category" data-id="' + esc(c.id) + '">' +
        imgTag(c.image, c.name, 'category-img') + '<div class="category-name">' + esc(c.name) + '</div></button>';
    });
    $('categoriesRow').innerHTML = html;
  }

  function renderDeals() {
    let list = state.catalog.filter(function (p) { return discountPercent(p) > 0; });
    list.sort(function (a, b) { return discountPercent(b) - discountPercent(a); });
    if (!list.length) list = state.catalog.slice();
    $('dealsGrid').innerHTML = list.slice(0, 4).map(productCard).join('');
  }

  function renderActiveFilters() {
    let chips = '';
    if (state.filters.category) {
      const cat = state.categories.find(function (c) { return String(c.id) === String(state.filters.category); });
      chips += '<span class="filter-chip">القسم: ' + esc(cat ? cat.name : state.filters.category) +
        ' <button data-act="clear-category" aria-label="إزالة">×</button></span>';
    }
    if (state.filters.search) {
      chips += '<span class="filter-chip">البحث: ' + esc(state.filters.search) +
        ' <button data-act="clear-search-filter" aria-label="إزالة">×</button></span>';
    }
    if (state.showFavorites) {
      chips += '<span class="filter-chip">المفضلة ❤️ <button data-act="clear-favorites" aria-label="إزالة">×</button></span>';
    }
    const box = $('activeFilters');
    box.innerHTML = chips;
    box.hidden = !chips;
  }

  function renderProducts(append) {
    const grid = $('productsGrid');
    let list = state.products;
    if (state.showFavorites) {
      list = state.catalog.filter(function (p) { return state.favorites.has(Number(p.id)); });
    }
    if (!list.length) {
      grid.innerHTML = '';
      $('productsEmpty').hidden = false;
      $('productsEmpty').querySelector('h3').textContent = state.showFavorites ? 'المفضلة فارغة' : 'لم نعثر على منتجات';
      $('productsEmpty').querySelector('p').textContent = state.showFavorites
        ? 'اضغط على القلب في أي منتج لإضافته إلى المفضلة.'
        : 'جرّب كلمة بحث أخرى أو أزل الفلاتر.';
      return;
    }
    $('productsEmpty').hidden = true;
    const html = list.map(productCard).join('');
    if (append) grid.insertAdjacentHTML('beforeend', html);
    else grid.innerHTML = html;
  }

  function renderResultsInfo() {
    const shown = state.showFavorites
      ? state.catalog.filter(function (p) { return state.favorites.has(Number(p.id)); }).length
      : state.products.length;
    $('resultsInfo').textContent = 'عرض ' + shown + ' من ' + state.total + ' منتج';
  }

  async function fetchProducts(append) {
    append = !!append;
    const f = state.filters;
    const params = new URLSearchParams();
    if (f.category) params.set('category', f.category);
    if (f.search) params.set('search', f.search);
    params.set('sort', f.sort);
    params.set('limit', String(f.limit));
    params.set('offset', String(append ? state.products.length : 0));

    if (!append) {
      $('productsGrid').innerHTML = Array(6).fill(skeletonHtml()).join('');
      $('productsEmpty').hidden = true;
    }
    try {
      const res = await api('/api/products?' + params.toString());
      state.total = Number(res.total || 0);
      let list = res.products || [];
      const allowed = (state.settings.ui && state.settings.ui.category_ids) || [];
      if (allowed.length) list = list.filter(function (p) {
        return allowed.indexOf(Number(p.category_id)) !== -1;
      });
      state.products = append ? state.products.concat(list) : list;
      renderProducts(append);
      renderResultsInfo();
      renderActiveFilters();
      $('loadMoreBtn').hidden = state.showFavorites || state.products.length >= state.total;
    } catch (e) {
      $('productsGrid').innerHTML = '';
      $('productsEmpty').hidden = false;
      $('productsEmpty').querySelector('h3').textContent = 'حدث خطأ';
      $('productsEmpty').querySelector('p').textContent = e.message;
      toast(e.message, 'error');
    }
  }

  /* ------------------------------ السلة ------------------------------ */
  function updateCartUI(cart) {
    state.cart = cart || { items: [], total: 0, count: 0 };
    const badge = $('cartBadge');
    badge.textContent = String(state.cart.count || 0);
    badge.hidden = !state.cart.count;
    $('drawerCount').textContent = '(' + (state.cart.count || 0) + ')';
    renderCartDrawer();
  }

  function renderCartDrawer() {
    const body = $('cartItems');
    const footer = $('cartFooter');
    const items = state.cart.items || [];
    if (!items.length) {
      body.innerHTML = '<div class="cart-empty"><span class="big">🛒</span><h3>سلتك فارغة</h3>' +
        '<p>أضف بعض المنتجات التي تعجبك وابدأ التسوق.</p>' +
        '<button class="btn btn-primary" data-act="close-cart">ابدأ التسوق</button></div>';
      footer.innerHTML = '';
      return;
    }
    body.innerHTML = items.map(function (item) {
      return '<div class="cart-item">' +
        imgTag(item.image, item.name) +
        '<div class="cart-item-info">' +
          '<h4 class="cart-item-name">' + esc(item.name) + '</h4>' +
          '<div class="cart-item-price">' + money(item.price) + '</div>' +
          '<div class="cart-item-actions">' +
            '<div class="qty-stepper">' +
              '<button data-act="cart-dec" data-id="' + esc(item.id) + '" aria-label="تقليل">−</button>' +
              '<span>' + Number(item.qty) + '</span>' +
              '<button data-act="cart-inc" data-id="' + esc(item.id) + '" aria-label="زيادة"' + (item.qty >= item.stock ? ' disabled' : '') + '>+</button>' +
            '</div>' +
            '<button class="remove-btn" data-act="cart-remove" data-id="' + esc(item.id) + '" aria-label="حذف">🗑️</button>' +
          '</div>' +
        '</div>' +
      '</div>';
    }).join('');
    footer.innerHTML =
      '<div class="cart-summary"><span>المجموع (' + (state.cart.count || 0) + ' قطعة)</span><strong>' + money(state.cart.total) + '</strong></div>' +
      '<button class="btn btn-primary btn-block" data-act="checkout">إتمام الطلب ←</button>' +
      '<button class="btn btn-outline btn-block" data-act="close-cart" style="margin-top:9px">متابعة التسوق</button>' +
      '<p class="cart-note">💵 الدفع عند الاستلام متاح | 🔒 دفع آمن عبر Stripe</p>';
  }

  function openCart() {
    $('cartOverlay').hidden = false;
    $('cartDrawer').classList.add('open');
    $('cartDrawer').setAttribute('aria-hidden', 'false');
    document.body.classList.add('no-scroll');
    $('cartItems').innerHTML = '<div class="cart-empty">جاري تحميل السلة...</div>';
    refreshCart();
  }

  function closeCart() {
    $('cartOverlay').hidden = true;
    $('cartDrawer').classList.remove('open');
    $('cartDrawer').setAttribute('aria-hidden', 'true');
    if ($('modalLayer').hidden) document.body.classList.remove('no-scroll');
  }

  async function refreshCart() {
    if (!localStorage.getItem(TOKEN_KEY)) {
      updateCartUI({ items: [], total: 0, count: 0 });
      return;
    }
    try {
      updateCartUI(await api('/api/cart'));
    } catch (e) {
      updateCartUI({ items: [], total: 0, count: 0 });
    }
  }

  async function addToCart(id, qty) {
    try {
      const cart = await api('/api/cart', { method: 'POST', body: { product_id: Number(id), qty: Number(qty) || 1 } });
      updateCartUI(cart);
      toast('تمت الإضافة إلى السلة 🛍️', 'success');
      closeModal();
      // ما نفتح السلة تلقائياً عشان ما نزعج الزبون — يفتحها بس لما يضغط أيقونة السلة
    } catch (e) { toast(e.message, 'error'); }
  }

  async function changeCartQty(id, qty) {
    try {
      updateCartUI(await api('/api/cart/' + id, { method: 'PUT', body: { qty: qty } }));
    } catch (e) { toast(e.message, 'error'); }
  }

  async function removeCartItem(id) {
    try {
      updateCartUI(await api('/api/cart/' + id, { method: 'DELETE' }));
      toast('تم حذف المنتج من السلة', 'info');
    } catch (e) { toast(e.message, 'error'); }
  }

  /* ------------------------------ نوافذ ------------------------------ */
  function openModal(html, wide) {
    const panel = $('modalPanel');
    panel.className = 'modal-panel' + (wide ? ' wide' : '');
    panel.innerHTML = html;
    $('modalLayer').hidden = false;
    document.body.classList.add('no-scroll');
  }

  function closeModal() {
    $('modalLayer').hidden = true;
    $('modalPanel').innerHTML = '';
    if (!$('cartDrawer').classList.contains('open')) document.body.classList.remove('no-scroll');
  }

  function modalCloseButton() {
    return '<button class="modal-close" data-act="close-modal" aria-label="إغلاق">×</button>';
  }

  async function openQuickView(id) {
    openModal(modalCloseButton() +
      '<div class="qv-layout"><div class="qv-media">جاري التحميل...</div>' +
      '<div class="qv-info"><h2>جاري تحميل المنتج...</h2></div></div>', true);
    try {
      const res = await api('/api/products/' + id);
      state.qvProduct = res.product;
      state.qvQty = 1;
      renderQuickView(res.product);
    } catch (e) {
      toast(e.message, 'error');
      closeModal();
    }
  }

  function renderQuickView(p) {
    const d = discountPercent(p);
    const images = [];
    if (p.image) images.push(p.image);
    (p.images || []).forEach(function (u) { if (u && images.indexOf(u) === -1) images.push(u); });
    if (!images.length) images.push('');
    const main = images[0];
    const stock = Number(p.stock || 0);

    let thumbs = '';
    if (images.length > 1) {
      thumbs = '<div class="qv-thumbs">' + images.map(function (u, i) {
        return imgTag(u, 'صورة المنتج ' + (i + 1), i === 0 ? 'active' : '').replace('<img ', '<img data-act="qv-thumb" data-src="' + esc(u) + '" ');
      }).join('') + '</div>';
    }

    $('modalPanel').innerHTML = modalCloseButton() +
      '<div class="qv-layout">' +
        '<div class="qv-media">' + imgTag(main, p.name, 'qv-main-img') + '</div>' +
        '<div class="qv-info">' +
          (d ? '<span class="discount-badge" style="position:static;display:inline-block;width:max-content">خصم ' + d + '%</span>' : '') +
          '<h2>' + esc(p.name) + '</h2>' +
          '<div class="product-rating"><span class="star">⭐</span> ' + Number(p.rating || 0).toFixed(1) +
            ' <span>(' + Number(p.reviews_count || 0) + ' تقييم)</span></div>' +
          '<p class="qv-desc">' + esc(p.description || 'لا يوجد وصف متاح لهذا المنتج.') + '</p>' +
          '<div class="qv-price"><span class="price-now">' + money(p.price) + '</span>' +
            (p.old_price > p.price ? '<span class="price-old">' + money(p.old_price) + '</span>' : '') + '</div>' +
          '<div class="qv-stock' + (stock > 0 && stock < 10 ? ' low' : '') + '">' +
            (stock > 0 ? '✅ متوفر — الكمية المتبقية: ' + stock : '❌ نفدت الكمية') + '</div>' +
          thumbs +
          '<div class="qv-row">' +
            '<div class="qty-stepper">' +
              '<button data-act="qv-dec" aria-label="تقليل">−</button>' +
              '<span id="qvQty">1</span>' +
              '<button data-act="qv-inc" aria-label="زيادة">+</button>' +
            '</div>' +
            '<button class="btn btn-primary" data-act="qv-add"' + (stock <= 0 ? ' disabled' : '') + '>أضف للسلة 🛍️</button>' +
          '</div>' +
        '</div>' +
      '</div>';
  }

  function openAuth(tab) {
    tab = tab === 'register' ? 'register' : 'login';
    const isReg = tab === 'register';
    openModal(modalCloseButton() +
      '<h2 class="modal-title">' + (isReg ? 'إنشاء حساب جديد' : 'أهلاً بعودتك 👋') + '</h2>' +
      '<p class="modal-subtitle">' + (isReg ? 'انضم إلينا واستمتع بعروض حصرية.' : 'سجّل الدخول لتتابع طلباتك وسلتك.') + '</p>' +
      '<div class="tabs">' +
        '<button class="tab' + (isReg ? '' : ' active') + '" data-act="auth-tab" data-tab="login">تسجيل الدخول</button>' +
        '<button class="tab' + (isReg ? ' active' : '') + '" data-act="auth-tab" data-tab="register">حساب جديد</button>' +
      '</div>' +
      '<div id="authError" class="form-error" hidden></div>' +
      (isReg
        ? '<form id="registerForm">' +
            '<div class="form-field"><label for="regName">الاسم الكامل</label><input id="regName" name="name" required placeholder="اسمك"></div>' +
            '<div class="form-field"><label for="regEmail">البريد الإلكتروني</label><input id="regEmail" name="email" type="email" required placeholder="you@example.com"></div>' +
            '<div class="form-field"><label for="regPhone">رقم الهاتف (اختياري)</label><input id="regPhone" name="phone" placeholder="05xxxxxxxx"></div>' +
            '<div class="form-field"><label for="regPass">كلمة المرور</label><input id="regPass" name="password" type="password" required minlength="6" placeholder="6 أحرف على الأقل"></div>' +
            '<button type="submit" class="btn btn-primary btn-block">إنشاء الحساب</button>' +
            '<p class="form-hint">لديك حساب؟ <button type="button" class="nav-link" style="display:inline;padding:0" data-act="auth-tab" data-tab="login">سجّل الدخول</button></p>' +
          '</form>'
        : '<form id="loginForm">' +
            '<div class="form-field"><label for="loginEmail">البريد الإلكتروني</label><input id="loginEmail" name="email" type="email" required placeholder="you@example.com" autocomplete="username"></div>' +
            '<div class="form-field"><label for="loginPass">كلمة المرور</label><input id="loginPass" name="password" type="password" required placeholder="••••••••" autocomplete="current-password"></div>' +
            '<button type="submit" class="btn btn-primary btn-block">دخول</button>' +
            '<p class="form-hint">ليس لديك حساب؟ <button type="button" class="nav-link" style="display:inline;padding:0" data-act="auth-tab" data-tab="register">أنشئ حساباً</button></p>' +
          '</form>')
    );
  }

  async function doAuth(form) {
    const isReg = form.id === 'registerForm';
    const fd = new FormData(form);
    const payload = isReg
      ? { name: String(fd.get('name') || '').trim(), email: String(fd.get('email') || '').trim(), password: String(fd.get('password') || ''), phone: String(fd.get('phone') || '') }
      : { email: String(fd.get('email') || '').trim(), password: String(fd.get('password') || '') };
    const btn = form.querySelector('[type="submit"]');
    const oldText = btn.textContent;
    btn.disabled = true;
    btn.textContent = 'جاري المعالجة...';
    try {
      const res = await api(isReg ? '/api/auth/register' : '/api/auth/login', { method: 'POST', body: payload });
      localStorage.setItem(TOKEN_KEY, res.token);
      state.user = res.user;
      closeModal();
      updateUserUI();
      await refreshCart();
      toast(isReg ? 'تم إنشاء حسابك بنجاح 🎉' : 'تم تسجيل الدخول بنجاح 👋', 'success');
      const pendingAction = state.pending;
      state.pending = null;
      if (pendingAction) pendingAction();
    } catch (e) {
      const box = $('authError');
      if (box) { box.hidden = false; box.textContent = e.message; }
      btn.disabled = false;
      btn.textContent = oldText;
    }
  }

  function requireAuth(callback) {
    if (localStorage.getItem(TOKEN_KEY)) { callback(); return; }
    state.pending = callback;
    openAuth('login');
    toast('سجّل الدخول أولاً لإكمال العملية', 'info');
  }

  function openAccount() {
    if (!localStorage.getItem(TOKEN_KEY)) { openAuth('login'); return; }
    const u = state.user || {};
    openModal(modalCloseButton() +
      '<h2 class="modal-title">حسابي</h2>' +
      '<p class="modal-subtitle">أهلاً بك، ' + esc(u.name || 'عميل ماركة') + '</p>' +
      '<div class="checkout-summary">' +
        '<div class="line"><span>الاسم</span><strong>' + esc(u.name || '—') + '</strong></div>' +
        '<div class="line"><span>البريد الإلكتروني</span><strong>' + esc(u.email || '—') + '</strong></div>' +
        '<div class="line"><span>الهاتف</span><strong>' + esc(u.phone || '—') + '</strong></div>' +
      '</div>' +
      '<button class="btn btn-primary btn-block" data-act="orders">📦 طلباتي</button>' +
      '<button class="btn btn-outline btn-block" data-act="logout" style="margin-top:9px">🚪 تسجيل الخروج</button>'
    );
  }

  function logout() {
    localStorage.removeItem(TOKEN_KEY);
    state.user = null;
    state.pending = null;
    updateUserUI();
    updateCartUI({ items: [], total: 0, count: 0 });
    closeModal();
    toast('تم تسجيل الخروج بنجاح', 'info');
  }

  function updateUserUI() {
    const btn = $('userBtn');
    if (btn) btn.setAttribute('aria-label', state.user ? 'حسابي: ' + state.user.name : 'تسجيل الدخول');
    updateFavDot();
  }

  function updateFavDot() {
    $('favDot').hidden = state.favorites.size === 0;
  }

  function showCheckoutError(message) {
    const box = $('checkoutError');
    if (box) { box.hidden = false; box.textContent = message; }
  }

  function openCheckout() {
    const items = state.cart.items || [];
    if (!items.length) { toast('سلتك فارغة، أضف منتجات أولاً', 'info'); openCart(); return; }
    const methods = state.settings.payment_methods && state.settings.payment_methods.length
      ? state.settings.payment_methods : ['cod'];
    const hasStripe = methods.indexOf('stripe') !== -1;
    const hasCod = methods.indexOf('cod') !== -1;
    const stripeChecked = hasStripe ? 'checked' : '';
    const codChecked = !hasStripe && hasCod ? 'checked' : '';

    openModal(modalCloseButton() +
      '<h2 class="modal-title">إتمام الطلب</h2>' +
      '<p class="modal-subtitle">خطوة واحدة تفصلك عن طلبك 🎉</p>' +
      '<div class="checkout-summary">' +
        '<div class="line"><span>عدد المنتجات</span><strong>' + state.cart.count + ' قطعة</strong></div>' +
        '<div class="line"><span>المجموع</span><strong>' + money(state.cart.total) + '</strong></div>' +
        '<div class="total">الإجمالي المستحق: ' + money(state.cart.total) + '</div>' +
      '</div>' +
      '<form id="checkoutForm">' +
        '<div class="form-field"><label for="coAddress">عنوان التوصيل</label>' +
          '<textarea id="coAddress" name="address" required placeholder="الشارع، المدينة، رقم المبنى"></textarea></div>' +
        '<div class="form-field"><label for="coPhone">رقم الهاتف</label>' +
          '<input id="coPhone" name="phone" type="tel" required value="' + esc((state.user && state.user.phone) || '') + '" placeholder="05xxxxxxxx"></div>' +
        '<div class="form-field" style="margin-bottom:12px"><label>طريقة الدفع</label></div>' +
        '<div class="pay-methods">' +
          (hasStripe ? '<label class="pay-option"><input type="radio" name="payment_method" value="stripe" ' + stripeChecked + '><span class="pay-icon">💳</span><span><strong>الدفع بالبطاقة</strong><small>آمن عبر Stripe — تحويل لصفحة الدفع</small></span></label>' : '') +
          (hasCod ? '<label class="pay-option"><input type="radio" name="payment_method" value="cod" ' + codChecked + '><span class="pay-icon">💵</span><span><strong>الدفع عند الاستلام</strong><small>ادفع نقداً للمندوب عند وصول طلبك</small></span></label>' : '') +
        '</div>' +
        '<div id="checkoutError" class="form-error" hidden></div>' +
        '<button type="submit" class="btn btn-primary btn-block" id="coSubmit">تأكيد الطلب</button>' +
      '</form>'
    );
  }

  async function doCheckout(form) {
    const fd = new FormData(form);
    const paymentMethod = String(fd.get('payment_method') || '');
    const address = String(fd.get('address') || '').trim();
    const phone = String(fd.get('phone') || '').trim();
    if (!address || !phone) { showCheckoutError('العنوان ورقم الهاتف مطلوبان'); return; }
    if (!paymentMethod) { showCheckoutError('يرجى اختيار طريقة الدفع'); return; }
    const btn = $('coSubmit');
    const oldText = btn.textContent;
    btn.disabled = true;
    btn.textContent = 'جاري المعالجة...';
    try {
      const res = await api('/api/checkout', { method: 'POST', body: { payment_method: paymentMethod, address: address, phone: phone } });
      closeModal();
      if (res.checkout_url) {
        toast('تم إنشاء جلسة الدفع، جاري التحويل...', 'success');
        window.location.assign(res.checkout_url);
        return;
      }
      toast(res.message || 'تم استلام طلبك بنجاح 🎉', 'success');
      await refreshCart();
      openOrders();
    } catch (e) {
      showCheckoutError(e.message);
      btn.disabled = false;
      btn.textContent = oldText;
    }
  }

  const STATUS = {
    pending: 'قيد الانتظار', paid: 'مدفوع', shipped: 'تم الشحن', delivered: 'تم التوصيل', cancelled: 'ملغي'
  };

  async function openOrders() {
    if (!localStorage.getItem(TOKEN_KEY)) { requireAuth(openOrders); return; }
    openModal(modalCloseButton() +
      '<h2 class="modal-title">طلباتي 📦</h2>' +
      '<p class="modal-subtitle">تابع حالة طلباتك السابقة.</p>' +
      '<div id="ordersBody"><p class="modal-subtitle">جاري تحميل الطلبات...</p></div>'
    );
    try {
      const res = await api('/api/orders');
      const orders = res.orders || [];
      if (!orders.length) {
        $('ordersBody').innerHTML = '<div class="cart-empty"><span class="big">📦</span><h3>لا توجد طلبات بعد</h3><p>أول طلبك بانتظارك!</p>' +
          '<button class="btn btn-primary" data-act="close-modal">تسوّق الآن</button></div>';
        return;
      }
      $('ordersBody').innerHTML = orders.map(function (o) {
        const st = STATUS[o.status] || o.status;
        const items = (o.items || []).map(function (i) {
          return '<div class="order-item">' + imgTag(i.image, i.name) +
            '<span>' + esc(i.name) + '</span><span>' + Number(i.qty) + ' × ' + money(i.price) + '</span></div>';
        }).join('');
        return '<div class="order-card">' +
          '<div class="order-top"><div><strong>طلب رقم #' + esc(o.id) + '</strong>' +
            '<div class="order-meta">' + esc(o.created_at || '') + ' | ' + (o.payment_method === 'stripe' ? '💳 بطاقة' : '💵 عند الاستلام') + '</div></div>' +
            '<span class="status ' + esc(o.status) + '">' + esc(st) + '</span></div>' +
          items +
          '<div class="order-total"><span>إجمالي الطلب</span><b>' + money(o.total) + '</b></div>' +
        '</div>';
      }).join('');
    } catch (e) {
      $('ordersBody').innerHTML = '<div class="form-error">' + esc(e.message) + '</div>';
    }
  }

  /* ------------------------------ الإجراءات ------------------------------ */
  function toggleFavorite(id) {
    id = Number(id);
    if (state.favorites.has(id)) { state.favorites.delete(id); toast('أُزيل من المفضلة', 'info'); }
    else { state.favorites.add(id); toast('أُضيف إلى المفضلة ❤️', 'success'); }
    localStorage.setItem(FAV_KEY, JSON.stringify(Array.from(state.favorites)));
    updateFavDot();
    document.querySelectorAll('[data-act="toggle-fav"][data-id="' + id + '"]').forEach(function (btn) {
      btn.classList.toggle('active', state.favorites.has(id));
    });
    if (state.showFavorites) { renderProducts(); renderResultsInfo(); }
  }

  function toggleFavoritesView() {
    state.showFavorites = !state.showFavorites;
    state.filters.offset = 0;
    fetchProducts(false);
    toast(state.showFavorites ? 'عرض المنتجات المفضلة ❤️' : 'تم إلغاء فلتر المفضلة', 'info');
  }

  function selectCategory(id) {
    state.filters.category = id ? String(id) : '';
    state.filters.offset = 0;
    state.showFavorites = false;
    renderNav();
    renderCategories();
    fetchProducts(false);
    $('productsSection').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function resetFilters() {
    state.filters = { category: '', search: '', sort: 'new', limit: 24, offset: 0 };
    state.showFavorites = false;
    $('searchInput').value = '';
    $('clearSearch').hidden = true;
    $('sortSelect').value = 'new';
    renderNav();
    renderCategories();
    fetchProducts(false);
  }

  function startCountdown() {
    function tick() {
      let diff = Math.max(0, state.countdownEnd - Date.now());
      const h = Math.floor(diff / 3600000);
      const m = Math.floor((diff % 3600000) / 60000);
      const s = Math.floor((diff % 60000) / 1000);
      $('cdH').textContent = String(h).padStart(2, '0');
      $('cdM').textContent = String(m).padStart(2, '0');
      $('cdS').textContent = String(s).padStart(2, '0');
    }
    tick();
    setInterval(tick, 1000);
  }

  function handleUrlParams() {
    const params = new URLSearchParams(window.location.search);
    const payment = params.get('payment');
    if (!payment) return;
    if (payment === 'success') {
      toast('تم الدفع بنجاح! شكراً لطلبك 🎉', 'success');
      (async function () {
        try { await api('/api/cart', { method: 'DELETE' }); } catch (e) { /* السلة فارغة أصلاً */ }
        await refreshCart();
        if (localStorage.getItem(TOKEN_KEY)) openOrders();
      })();
    } else if (payment === 'cancel') {
      toast('تم إلغاء الدفع، يمكنك إكمال طلبك في أي وقت', 'info');
      refreshCart();
    }
    try { history.replaceState(null, '', window.location.pathname); } catch (e) { /* تجاهل */ }
  }

  /* ------------------------------ الأحداث ------------------------------ */
  function handleClick(e) {
    const el = e.target.closest('[data-act]');
    if (!el) return;
    const act = el.dataset.act;
    const id = el.dataset.id;

    switch (act) {
      case 'menu-toggle': $('mainNav').classList.toggle('open'); break;
      case 'hero-shop': $('productsSection').scrollIntoView({ behavior: 'smooth' }); break;
      case 'go-deals': $('dealsSection').scrollIntoView({ behavior: 'smooth' }); break;
      case 'all-products': resetFilters(); $('productsSection').scrollIntoView({ behavior: 'smooth' }); break;
      case 'open-cart': openCart(); break;
      case 'close-cart': closeCart(); break;
      case 'close-modal': closeModal(); break;
      case 'favorites': toggleFavoritesView(); break;
      case 'account': openAccount(); break;
      case 'orders': closeModal(); requireAuth(openOrders); break;
      case 'logout': logout(); break;
      case 'checkout': closeCart(); requireAuth(openCheckout); break;
      case 'quick-view': openQuickView(id); break;
      case 'toggle-fav': toggleFavorite(id); break;
      case 'add-to-cart': requireAuth(function () { addToCart(id, 1); }); break;
      case 'qv-inc':
        if (state.qvProduct && state.qvQty < Number(state.qvProduct.stock || 1)) {
          state.qvQty++; $('qvQty').textContent = String(state.qvQty);
        }
        break;
      case 'qv-dec':
        if (state.qvQty > 1) { state.qvQty--; $('qvQty').textContent = String(state.qvQty); }
        break;
      case 'qv-add':
        if (state.qvProduct) requireAuth(function () { addToCart(state.qvProduct.id, state.qvQty); });
        break;
      case 'qv-thumb': {
        const main = document.querySelector('.qv-main-img');
        if (main) { main.onerror = null; main.src = el.dataset.src; }
        document.querySelectorAll('.qv-thumbs img').forEach(function (img) { img.classList.remove('active'); });
        el.classList.add('active');
        break;
      }
      case 'select-category': selectCategory(id); $('mainNav').classList.remove('open'); break;
      case 'clear-category': state.filters.category = ''; state.filters.offset = 0; renderNav(); renderCategories(); fetchProducts(false); break;
      case 'clear-search-filter':
        state.filters.search = ''; $('searchInput').value = ''; $('clearSearch').hidden = true; state.filters.offset = 0; fetchProducts(false);
        break;
      case 'clear-favorites': state.showFavorites = false; fetchProducts(false); break;
      case 'clear-search':
        $('searchInput').value = ''; $('clearSearch').hidden = true;
        state.filters.search = ''; state.filters.offset = 0; fetchProducts(false);
        break;
      case 'reset-filters': resetFilters(); break;
      case 'load-more':
        el.disabled = true;
        state.filters.offset = state.products.length;
        fetchProducts(true).then(function () { const b = $('loadMoreBtn'); if (b) b.disabled = false; });
        break;
      case 'auth-tab': openAuth(el.dataset.tab); break;
      case 'cart-inc': {
        const item = (state.cart.items || []).find(function (i) { return String(i.id) === String(id); });
        if (item && item.qty < item.stock) changeCartQty(id, item.qty + 1);
        break;
      }
      case 'cart-dec': {
        const item = (state.cart.items || []).find(function (i) { return String(i.id) === String(id); });
        if (item) {
          if (item.qty <= 1) removeCartItem(id);
          else changeCartQty(id, item.qty - 1);
        }
        break;
      }
      case 'cart-remove': removeCartItem(id); break;
      default: break;
    }
  }

  function handleSubmit(e) {
    if (e.target.id === 'loginForm' || e.target.id === 'registerForm') {
      e.preventDefault();
      doAuth(e.target);
    } else if (e.target.id === 'checkoutForm') {
      e.preventDefault();
      doCheckout(e.target);
    }
  }

  function handleChange(e) {
    if (e.target.id === 'sortSelect') {
      state.filters.sort = e.target.value;
      state.filters.offset = 0;
      fetchProducts(false);
    }
  }

  function bindEvents() {
    document.addEventListener('click', handleClick);
    document.addEventListener('submit', handleSubmit);
    document.addEventListener('change', handleChange);
    $('searchInput').addEventListener('input', function (e) {
      const value = e.target.value.trim();
      $('clearSearch').hidden = !value;
      clearTimeout(state.searchTimer);
      state.searchTimer = setTimeout(function () {
        state.filters.search = value;
        state.filters.offset = 0;
        fetchProducts(false);
      }, 280);
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') { closeModal(); closeCart(); }
    });
  }

  /* ------------------------------ البدء ------------------------------ */
  async function init() {
    bindEvents();
    $('productsGrid').innerHTML = Array(6).fill(skeletonHtml()).join('');
    startCountdown();
    updateFavDot();

    try {
      const settings = await api('/api/settings/public');
      state.settings = Object.assign(state.settings, settings);
      applySettings();
    } catch (e) { /* إعدادات افتراضية عند تعذر الاتصال */ }

    const results = await Promise.allSettled([
      api('/api/categories'),
      api('/api/products?limit=200')
    ]);
    const allowed = (state.settings.ui && state.settings.ui.category_ids) || [];
    if (results[0].status === 'fulfilled') {
      state.categories = results[0].value.categories || [];
      if (allowed.length) state.categories = state.categories.filter(function (c) {
        return allowed.indexOf(Number(c.id)) !== -1;
      });
    }
    if (results[1].status === 'fulfilled') {
      state.catalog = results[1].value.products || [];
      if (allowed.length) state.catalog = state.catalog.filter(function (p) {
        return allowed.indexOf(Number(p.category_id)) !== -1;
      });
    }

    renderNav();
    renderCategories();
    renderDeals();

    if (localStorage.getItem(TOKEN_KEY)) {
      try {
        const me = await api('/api/auth/me');
        state.user = me.user;
      } catch (e) { state.user = null; }
      updateUserUI();
    } else {
      updateCartUI({ items: [], total: 0, count: 0 });
    }

    await fetchProducts(false);
    await refreshCart();
    handleUrlParams();
  }

  init();
})();
