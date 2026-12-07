/* لوحة تحكم متجر ماركة - JavaScript عادي بدون أي مكتبات أو خطوة بناء */
(function () {
  'use strict';

  var TOKEN_KEY = 'marka_admin_token';

  var STATUS_LABELS = {
    pending: 'قيد الانتظار',
    paid: 'مدفوع',
    shipped: 'تم الشحن',
    delivered: 'تم التسليم',
    cancelled: 'ملغي'
  };
  var STATUS_BADGE = {
    pending: 'orange',
    paid: 'green',
    shipped: 'blue',
    delivered: 'green',
    cancelled: 'red'
  };
  var CURRENCY_LABELS = {
    SAR: 'ر.س',
    IQD: 'د.ع',
    JOD: 'د.أ',
    USD: '$',
    EGP: 'ج.م',
    AED: 'د.إ'
  };
  var PAGE_TITLES = {
    overview: ['نظرة عامة', 'ملخص سريع عن أداء متجر ماركة'],
    products: ['المنتجات', 'إضافة وتعديل وحذف منتجات المتجر'],
    orders: ['الطلبات', 'تابع الطلبات وغيّر حالتها مباشرة'],
    categories: ['الأقسام', 'نظّم منتجات المتجر في أقسام'],
    settings: ['الإعدادات', 'معلومات المتجر وربط بوابة الدفع Stripe'],
    password: ['تغيير كلمة المرور', 'حدّث كلمة مرور دخول لوحة التحكم'],
    ui: ['التحكم بالواجهة', 'عدّل البانر والأقسام وعناصر التطبيق والمتجر']
  };

  var SECTION_LABELS = {
    search: 'مربع البحث', categories: 'شريط الأقسام', deals: 'العروض',
    favorites: 'المفضلة', orders: 'طلباتي', profile: 'الحساب', cart: 'السلة'
  };

  var state = {
    token: null,
    user: null,
    stats: {},
    products: [],
    categories: [],
    orders: [],
    settings: {},
    currentTab: 'overview',
    productQuery: '',
    orderFilter: '',
    editProductId: null
  };

  function $(id) { return document.getElementById(id); }

  function esc(value) {
    return String(value === null || value === undefined ? '' : value).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function currencyLabel() {
    return CURRENCY_LABELS[state.settings.currency] || state.settings.currency || 'ر.س';
  }

  function money(value) {
    var n = Number(value || 0);
    if (!isFinite(n)) n = 0;
    return n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' ' + currencyLabel();
  }

  function formatDate(value) {
    if (!value) return '—';
    var d = new Date(String(value).replace(' ', 'T'));
    if (isNaN(d.getTime())) return String(value);
    try {
      return d.toLocaleString('ar-SA-u-ca-gregory', {
        year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit'
      });
    } catch (e) {
      return String(value);
    }
  }

  function paymentLabel(method) {
    if (method === 'stripe') return 'Stripe (بطاقة)';
    if (method === 'cod') return 'الدفع عند الاستلام';
    return method || '—';
  }

  /* ------------------------------ طلبات الـ API ------------------------------ */
  function api(path, options) {
    options = options || {};
    var init = { method: options.method || 'GET', headers: {} };
    if (state.token) init.headers['Authorization'] = 'Bearer ' + state.token;
    if (options.body !== undefined) {
      if (options.formData) {
        init.body = options.body;
      } else {
        init.headers['Content-Type'] = 'application/json';
        init.body = JSON.stringify(options.body);
      }
    }

    return fetch(path, init).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (data) {
        if (!res.ok) {
          if ((res.status === 401 || res.status === 403) && state.token) {
            forceLogout((data && data.error) || 'انتهت الجلسة، يرجى تسجيل الدخول مجدداً');
          }
          var error = new Error((data && data.error) || 'حدث خطأ غير متوقع، حاول مرة أخرى');
          error.status = res.status;
          throw error;
        }
        return data || {};
      });
    }).catch(function (err) {
      if (err && err.message && err.status) throw err;
      if (err instanceof TypeError) throw new Error('تعذر الاتصال بالسيرفر، تأكد من تشغيله');
      throw err;
    });
  }

  function uploadFile(file) {
    var fd = new FormData();
    fd.append('file', file);
    return api('/api/upload', { method: 'POST', body: fd, formData: true }).then(function (data) {
      if (!data.url) throw new Error('لم يُرجع السيرفر رابط الصورة');
      return data.url;
    });
  }

  /* --------------------------------- تنبيهات -------------------------------- */
  function toast(message, type) {
    type = type || 'success';
    var icons = { success: '✔', error: '✖', info: 'ℹ' };
    var el = document.createElement('div');
    el.className = 'toast ' + (type === 'success' ? '' : type);
    el.innerHTML = '<span class="toast-icon">' + (icons[type] || icons.info) + '</span><span>' + esc(message) + '</span>';
    $('toasts').appendChild(el);
    window.setTimeout(function () {
      el.style.transition = 'opacity .25s, transform .25s';
      el.style.opacity = '0';
      el.style.transform = 'translateX(15px)';
      window.setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 260);
    }, 4200);
  }

  function showLoginError(message) {
    var box = $('loginError');
    box.textContent = message || '';
    box.classList.toggle('show', !!message);
  }

  function setBusy(button, busy, label) {
    if (!button) return;
    if (busy) {
      if (!button.dataset.originalHtml) button.dataset.originalHtml = button.innerHTML;
      button.disabled = true;
      button.innerHTML = '<span class="spinner"></span>' + esc(label || 'جارٍ الحفظ...');
    } else {
      button.disabled = false;
      if (button.dataset.originalHtml) button.innerHTML = button.dataset.originalHtml;
    }
  }

  /* --------------------------------- النوافذ -------------------------------- */
  function openModal(config) {
    $('modalTitle').textContent = config.title || '';
    $('modalBody').innerHTML = config.body || '';
    $('modalFooter').innerHTML = config.footer || '';
    $('modalBox').classList.toggle('modal-wide', !!config.wide);
    $('modalOverlay').classList.remove('hidden');
    document.body.style.overflow = 'hidden';
    if (typeof config.onOpen === 'function') config.onOpen();
    window.setTimeout(function () {
      var first = $('modalBody').querySelector('input:not([type=file]), select, textarea');
      if (first) first.focus();
    }, 40);
  }

  function closeModal() {
    $('modalOverlay').classList.add('hidden');
    $('modalBody').innerHTML = '';
    $('modalFooter').innerHTML = '';
    document.body.style.overflow = '';
    state.editProductId = null;
  }

  function confirmDialog(message, onConfirm, dangerLabel) {
    openModal({
      title: 'تأكيد العملية',
      body: '<p class="confirm-text">' + esc(message) + '</p>',
      footer:
        '<button class="btn btn-ghost" type="button" id="confirmCancel">إلغاء</button>' +
        '<button class="btn btn-danger" type="button" id="confirmOk">' + esc(dangerLabel || 'تأكيد الحذف') + '</button>',
      onOpen: function () {
        $('confirmCancel').addEventListener('click', closeModal);
        $('confirmOk').addEventListener('click', function () {
          closeModal();
          onConfirm();
        });
      }
    });
  }

  /* ------------------------------- أدوات الصور ------------------------------- */
  function thumbHtml(url) {
    var src = String(url || '').trim();
    if (!src) return '<div class="thumb">🖼</div>';
    return '<div class="thumb"><img src="' + esc(src) + '" alt="صورة" onerror="this.style.display=\'none\'"></div>';
  }

  function setPreview(box, url) {
    var src = String(url || '').trim();
    box.innerHTML = src
      ? '<img src="' + esc(src) + '" alt="معاينة" onerror="this.style.display=\'none\'">'
      : '<span>لا توجد صورة</span>';
  }

  function parseImageList(text) {
    return String(text || '')
      .split(/[\n,،]+/)
      .map(function (s) { return s.trim(); })
      .filter(function (s) { return s.length > 0; });
  }

  /* ------------------------------- الدخول / الخروج --------------------------- */
  function showApp() {
    $('loginScreen').classList.add('hidden');
    $('appShell').classList.remove('hidden');
    var label = state.user && state.user.email ? String(state.user.email) : 'مدير المتجر';
    $('topUserEmail').textContent = label;
    $('userAvatar').textContent = (label.trim()[0] || 'م').toUpperCase();
  }

  function forceLogout(message) {
    if (state.token) localStorage.removeItem(TOKEN_KEY);
    state.token = null;
    state.user = null;
    closeModal();
    $('appShell').classList.add('hidden');
    $('loginScreen').classList.remove('hidden');
    showLoginError(message || '');
    toast(message || 'انتهت الجلسة، سجل الدخول مجدداً', 'error');
  }

  function doLogout() {
    localStorage.removeItem(TOKEN_KEY);
    state.token = null;
    state.user = null;
    closeModal();
    $('appShell').classList.add('hidden');
    $('loginScreen').classList.remove('hidden');
    showLoginError('');
    $('loginPassword').value = '';
    toast('تم تسجيل الخروج بنجاح', 'info');
  }

  /* -------------------------------- التحميل --------------------------------- */
  function loadStats() {
    return api('/api/admin/stats').then(function (data) {
      state.stats = data;
      $('statProducts').textContent = String(data.products || 0);
      $('statOrders').textContent = String(data.orders || 0);
      $('statUsers').textContent = String(data.users || 0);
      $('statRevenue').textContent = money(data.revenue || 0);
    }).catch(function (err) {
      toast('تعذر تحميل الإحصائيات: ' + err.message, 'error');
    });
  }

  function loadProducts() {
    return api('/api/admin/products').then(function (data) {
      state.products = data.products || [];
      $('navProductsCount').textContent = String(state.products.length);
      renderProducts();
    }).catch(function (err) {
      toast('تعذر تحميل المنتجات: ' + err.message, 'error');
    });
  }

  function loadCategories() {
    return api('/api/admin/categories').then(function (data) {
      state.categories = data.categories || [];
      $('navCategoriesCount').textContent = String(state.categories.length);
      renderCategories();
    }).catch(function (err) {
      toast('تعذر تحميل الأقسام: ' + err.message, 'error');
    });
  }

  function loadOrders() {
    return api('/api/admin/orders').then(function (data) {
      state.orders = data.orders || [];
      $('navOrdersCount').textContent = String(state.orders.length);
      renderOrders();
      renderRecentOrders();
    }).catch(function (err) {
      toast('تعذر تحميل الطلبات: ' + err.message, 'error');
    });
  }

  function loadSettings() {
    return api('/api/admin/settings').then(function (data) {
      state.settings = data.settings || {};
      $('setStoreName').value = state.settings.store_name || '';
      $('setCurrency').value = state.settings.currency || 'SAR';
      $('setSiteUrl').value = state.settings.site_url || '';
      // مفاتيح Stripe تُترك فارغة عمداً حتى لا تُستبدل القيم المحفوظة عند الحفظ
      $('setStripeSecret').value = '';
      $('setStripePublic').value = '';
      $('setStripeWebhook').value = '';
      setKeyState('stateStripeSecret', state.settings.stripe_secret_key);
      setKeyState('stateStripePublic', state.settings.stripe_public_key);
      setKeyState('stateStripeWebhook', state.settings.stripe_webhook_secret);
    }).catch(function (err) {
      toast('تعذر تحميل الإعدادات: ' + err.message, 'error');
    });
  }

  function setKeyState(id, value) {
    var el = $(id);
    var on = !!String(value || '').trim();
    el.textContent = on ? '✓ محفوظ على السيرفر' : 'غير مضبوط';
    el.className = 'key-state ' + (on ? 'on' : 'off');
  }

  function loadAll() {
    return Promise.all([loadStats(), loadCategories(), loadProducts(), loadOrders(), loadSettings(), loadUI()]);
  }

  /* -------------------------------- العرض ----------------------------------- */
  function switchTab(tab) {
    if (!PAGE_TITLES[tab]) return;
    state.currentTab = tab;
    document.querySelectorAll('.tab-panel').forEach(function (panel) {
      panel.classList.toggle('hidden', panel.id !== 'tab-' + tab);
    });
    document.querySelectorAll('.nav-item[data-tab]').forEach(function (btn) {
      btn.classList.toggle('active', btn.getAttribute('data-tab') === tab);
    });
    $('pageTitle').textContent = PAGE_TITLES[tab][0];
    $('pageSubtitle').textContent = PAGE_TITLES[tab][1];

    if (tab === 'products') loadProducts();
    else if (tab === 'orders') loadOrders();
    else if (tab === 'categories') loadCategories();
    else if (tab === 'settings') loadSettings();
    else if (tab === 'password') {
      $('pwdCurrent').value = '';
      $('pwdNew').value = '';
      $('pwdConfirm').value = '';
    } else if (tab === 'ui') loadUI();
    else { loadStats(); loadOrders(); }
  }

  function categoryName(id) {
    for (var i = 0; i < state.categories.length; i++) {
      if (String(state.categories[i].id) === String(id)) return state.categories[i].name;
    }
    return 'بدون قسم';
  }

  function statusBadge(status) {
    return '<span class="badge ' + (STATUS_BADGE[status] || 'gray') + '">' +
      esc(STATUS_LABELS[status] || status || '—') + '</span>';
  }

  function renderProducts() {
    var tbody = $('productsBody');
    var query = state.productQuery.trim().toLowerCase();
    var list = state.products.filter(function (p) {
      if (!query) return true;
      return String(p.name || '').toLowerCase().indexOf(query) !== -1 ||
        String(p.description || '').toLowerCase().indexOf(query) !== -1;
    });

    if (!list.length) {
      tbody.innerHTML = '<tr class="empty-row"><td colspan="7">' +
        (state.products.length ? 'لا توجد نتائج مطابقة للبحث' : 'لا توجد منتجات بعد — أضف منتجاً جديداً') + '</td></tr>';
      return;
    }

    tbody.innerHTML = list.map(function (p) {
      return '<tr>' +
        '<td>' + thumbHtml(p.image) + '</td>' +
        '<td><div class="cell-product"><div><strong title="' + esc(p.name) + '">' + esc(p.name) + '</strong>' +
          '<small>#' + esc(p.id) + ' · تقييم ' + esc(p.rating || 0) + ' (' + esc(p.reviews_count || 0) + ')</small></div></div></td>' +
        '<td><span class="price">' + esc(money(p.price)) + '</span></td>' +
        '<td><span class="badge ' + (Number(p.stock) > 0 ? 'green' : 'red') + '">' + esc(p.stock || 0) + '</span></td>' +
        '<td>' + esc(categoryName(p.category_id)) + '</td>' +
        '<td><button class="badge ' + (p.is_active ? 'green' : 'gray') + '" type="button" ' +
          'data-toggle-product="' + esc(p.id) + '" title="اضغط لتغيير الحالة">' +
          (p.is_active ? 'مفعّل' : 'موقوف') + '</button></td>' +
        '<td><div class="actions">' +
          '<button class="btn btn-ghost btn-sm" type="button" data-edit-product="' + esc(p.id) + '">تعديل</button>' +
          '<button class="btn btn-danger btn-sm" type="button" data-delete-product="' + esc(p.id) + '">حذف</button>' +
        '</div></td>' +
      '</tr>';
    }).join('');
  }

  function renderOrders() {
    var tbody = $('ordersBody');
    var list = state.orders.filter(function (o) {
      return !state.orderFilter || o.status === state.orderFilter;
    });
    if (!list.length) {
      tbody.innerHTML = '<tr class="empty-row"><td colspan="7">' +
        (state.orders.length ? 'لا توجد طلبات بهذه الحالة' : 'لا توجد طلبات بعد') + '</td></tr>';
      return;
    }
    tbody.innerHTML = list.map(function (o) {
      var customer = o.customer || {};
      var options = Object.keys(STATUS_LABELS).map(function (s) {
        return '<option value="' + s + '"' + (s === o.status ? ' selected' : '') + '>' + STATUS_LABELS[s] + '</option>';
      }).join('');
      return '<tr>' +
        '<td><strong>#' + esc(o.id) + '</strong></td>' +
        '<td><div class="cell-product"><div><strong>' + esc(customer.name || 'زبون') + '</strong>' +
          '<small dir="ltr">' + esc(customer.email || '') + '</small></div></div></td>' +
        '<td><span class="price">' + esc(money(o.total)) + '</span></td>' +
        '<td>' + esc(paymentLabel(o.payment_method)) + '</td>' +
        '<td><select class="select order-status" data-order-id="' + esc(o.id) + '" data-prev="' + esc(o.status) + '" ' +
          'style="min-width:130px;padding:6px 9px;font-size:13px">' + options + '</select></td>' +
        '<td><small>' + esc(formatDate(o.created_at)) + '</small></td>' +
        '<td><button class="btn btn-ghost btn-sm" type="button" data-view-order="' + esc(o.id) + '">تفاصيل</button></td>' +
      '</tr>';
    }).join('');
  }

  function renderRecentOrders() {
    var tbody = $('recentOrdersBody');
    var list = state.orders.slice(0, 5);
    if (!list.length) {
      tbody.innerHTML = '<tr class="empty-row"><td colspan="6">لا توجد طلبات بعد</td></tr>';
      return;
    }
    tbody.innerHTML = list.map(function (o) {
      var customer = o.customer || {};
      return '<tr>' +
        '<td><strong>#' + esc(o.id) + '</strong></td>' +
        '<td>' + esc(customer.name || 'زبون') + '<br><small class="muted">' + esc(customer.email || '') + '</small></td>' +
        '<td><span class="price">' + esc(money(o.total)) + '</span></td>' +
        '<td>' + statusBadge(o.status) + '</td>' +
        '<td><small>' + esc(formatDate(o.created_at)) + '</small></td>' +
        '<td><button class="btn btn-ghost btn-sm" type="button" data-view-order="' + esc(o.id) + '">عرض</button></td>' +
      '</tr>';
    }).join('');
  }

  function renderCategories() {
    var tbody = $('categoriesBody');
    if (!state.categories.length) {
      tbody.innerHTML = '<tr class="empty-row"><td colspan="4">لا توجد أقسام بعد — أضف قسماً جديداً</td></tr>';
      return;
    }
    tbody.innerHTML = state.categories.map(function (c) {
      return '<tr>' +
        '<td>' + thumbHtml(c.image) + '</td>' +
        '<td><strong>' + esc(c.name) + '</strong></td>' +
        '<td>' + esc(c.sort || 0) + '</td>' +
        '<td><button class="btn btn-danger btn-sm" type="button" data-delete-category="' + esc(c.id) + '">حذف</button></td>' +
      '</tr>';
    }).join('');
  }

  /* -------------------------------- المنتجات --------------------------------- */
  function productFormHtml(p) {
    var isEdit = !!p;
    var options = '<option value="">— بدون قسم —</option>' + state.categories.map(function (c) {
      var selected = p && String(p.category_id) === String(c.id) ? ' selected' : '';
      return '<option value="' + esc(c.id) + '"' + selected + '>' + esc(c.name) + '</option>';
    }).join('');
    var image = p ? (p.image || '') : '';
    var images = p && Array.isArray(p.images) ? p.images.join(', ') : '';
    var active = !p || !!p.is_active;

    return '<div class="form-grid">' +
      '<div class="field full"><label for="pfName">اسم المنتج *</label>' +
        '<input class="input" id="pfName" type="text" value="' + esc(p ? p.name : '') + '" placeholder="مثال: آيفون 15 برو"></div>' +

      '<div class="field full"><label for="pfDescription">الوصف</label>' +
        '<textarea class="textarea" id="pfDescription" placeholder="وصف مختصر للمنتج">' + esc(p ? p.description : '') + '</textarea></div>' +

      '<div class="field"><label for="pfPrice">السعر</label>' +
        '<input class="input" id="pfPrice" type="number" min="0" step="0.01" value="' + esc(p ? p.price : 0) + '"></div>' +
      '<div class="field"><label for="pfOldPrice">السعر القديم (قبل الخصم)</label>' +
        '<input class="input" id="pfOldPrice" type="number" min="0" step="0.01" value="' + esc(p ? p.old_price : 0) + '"></div>' +

      '<div class="field"><label for="pfCategory">القسم</label>' +
        '<select class="select" id="pfCategory">' + options + '</select></div>' +
      '<div class="field"><label for="pfStock">المخزون</label>' +
        '<input class="input" id="pfStock" type="number" min="0" step="1" value="' + esc(p ? p.stock : 100) + '"></div>' +

      '<div class="field"><label for="pfRating">التقييم (0 – 5)</label>' +
        '<input class="input" id="pfRating" type="number" min="0" max="5" step="0.1" value="' + esc(p ? p.rating : 4.8) + '"></div>' +
      '<div class="field"><label for="pfReviews">عدد التقييمات</label>' +
        '<input class="input" id="pfReviews" type="number" min="0" step="1" value="' + esc(p ? p.reviews_count : 0) + '"></div>' +

      '<div class="field"><label for="pfImage">رابط الصورة الرئيسية</label>' +
        '<div class="upload-row">' +
          '<div class="preview-box" id="pfImagePreview"><span>لا توجد صورة</span></div>' +
          '<input class="input" id="pfImage" type="text" dir="ltr" value="' + esc(image) + '" placeholder="/static/uploads/... أو https://...">' +
        '</div>' +
        '<small>ارفع صورة أو الصق رابطاً خارجياً. يُعرض الرابط المرفوع تلقائياً في الحقل.</small></div>' +

      '<div class="field"><label for="pfImageFile">رفع صورة رئيسية</label>' +
        '<input class="input" id="pfImageFile" type="file" accept="image/*">' +
        '<small>الصور المرفوعة تُحفظ على السيرفر عبر /api/upload.</small></div>' +

      '<div class="field full"><label for="pfImages">صور إضافية (روابط أو مسارات مفصولة بفاصلة)</label>' +
        '<textarea class="textarea" id="pfImages" dir="ltr" rows="2" placeholder="/static/uploads/a.jpg, /static/uploads/b.jpg">' + esc(images) + '</textarea>' +
        '<small>تُحفظ القيم كمصفوفة JSON في حقل images. يمكنك رفع عدة صور دفعة واحدة من الحقل التالي.</small></div>' +

      '<div class="field full"><label for="pfImagesFile">رفع صور إضافية (متعدد)</label>' +
        '<input class="input" id="pfImagesFile" type="file" accept="image/*" multiple></div>' +

      '<div class="field full"><label class="checkbox-row">' +
        '<input type="checkbox" id="pfActive"' + (active ? ' checked' : '') + '> مفعّل (يظهر في المتجر)</label></div>' +
    '</div>';
  }

  function openProductModal(product) {
    state.editProductId = product ? product.id : null;
    openModal({
      title: product ? 'تعديل المنتج #' + product.id : 'منتج جديد',
      wide: true,
      body: productFormHtml(product),
      footer:
        '<button class="btn btn-ghost" type="button" id="modalCancel">إلغاء</button>' +
        '<button class="btn btn-primary" type="button" id="modalSave">' + (product ? 'حفظ التعديلات' : 'إضافة المنتج') + '</button>',
      onOpen: function () {
        setPreview($('pfImagePreview'), $('pfImage').value);
        $('pfImage').addEventListener('input', function () { setPreview($('pfImagePreview'), this.value); });
        $('pfImageFile').addEventListener('change', function () {
          var file = this.files && this.files[0];
          if (!file) return;
          var btn = $('modalSave');
          setBusy(btn, true, 'جارٍ رفع الصورة...');
          uploadFile(file).then(function (url) {
            $('pfImage').value = url;
            setPreview($('pfImagePreview'), url);
            toast('تم رفع الصورة بنجاح');
          }).catch(function (err) { toast(err.message, 'error'); })
            .then(function () { setBusy(btn, false); });
        });
        $('pfImagesFile').addEventListener('change', function () {
          var files = Array.prototype.slice.call(this.files || []);
          if (!files.length) return;
          var btn = $('modalSave');
          setBusy(btn, true, 'جارٍ رفع الصور...');
          var existing = parseImageList($('pfImages').value);
          Promise.all(files.map(uploadFile)).then(function (urls) {
            $('pfImages').value = existing.concat(urls).join(', ');
            toast('تم رفع ' + urls.length + ' صورة بنجاح');
          }).catch(function (err) { toast(err.message, 'error'); })
            .then(function () { setBusy(btn, false); });
          this.value = '';
        });
        $('modalCancel').addEventListener('click', closeModal);
        $('modalSave').addEventListener('click', saveProduct);
      }
    });
  }

  function productPayloadFromForm() {
    return {
      name: $('pfName').value.trim(),
      description: $('pfDescription').value.trim(),
      price: Number($('pfPrice').value || 0),
      old_price: Number($('pfOldPrice').value || 0),
      image: $('pfImage').value.trim(),
      images: JSON.stringify(parseImageList($('pfImages').value)),
      category_id: $('pfCategory').value ? Number($('pfCategory').value) : 0,
      stock: Number($('pfStock').value || 0),
      rating: Number($('pfRating').value || 4.8),
      reviews_count: Number($('pfReviews').value || 0),
      is_active: $('pfActive').checked
    };
  }

  function saveProduct() {
    var payload = productPayloadFromForm();
    if (!payload.name) { toast('اسم المنتج مطلوب', 'error'); $('pfName').focus(); return; }
    var editing = !!state.editProductId;
    var btn = $('modalSave');
    setBusy(btn, true, 'جارٍ الحفظ...');
    var request = editing
      ? api('/api/admin/products/' + encodeURIComponent(state.editProductId), { method: 'PUT', body: payload })
      : api('/api/admin/products', { method: 'POST', body: payload });

    request.then(function () {
      closeModal();
      toast(editing ? 'تم تعديل المنتج بنجاح' : 'تمت إضافة المنتج بنجاح');
      return Promise.all([loadProducts(), loadStats()]);
    }).catch(function (err) {
      toast('تعذر حفظ المنتج: ' + err.message, 'error');
      setBusy(btn, false);
    });
  }

  function editProduct(id) {
    var product = state.products.filter(function (p) { return String(p.id) === String(id); })[0];
    if (!product) { toast('المنتج غير موجود في القائمة', 'error'); return; }
    openProductModal(product);
  }

  function deleteProduct(id) {
    var product = state.products.filter(function (p) { return String(p.id) === String(id); })[0];
    var name = product ? product.name : 'هذا المنتج';
    confirmDialog('هل تريد حذف «' + name + '» نهائياً؟ لا يمكن التراجع عن هذا الإجراء.', function () {
      api('/api/admin/products/' + encodeURIComponent(id), { method: 'DELETE' }).then(function () {
        toast('تم حذف المنتج بنجاح');
        return Promise.all([loadProducts(), loadStats()]);
      }).catch(function (err) { toast('تعذر حذف المنتج: ' + err.message, 'error'); });
    });
  }

  function toggleProduct(id) {
    var product = state.products.filter(function (p) { return String(p.id) === String(id); })[0];
    if (!product) return;
    var payload = {
      name: product.name,
      description: product.description || '',
      price: Number(product.price || 0),
      old_price: Number(product.old_price || 0),
      image: product.image || '',
      images: JSON.stringify(Array.isArray(product.images) ? product.images : []),
      category_id: product.category_id || 0,
      stock: Number(product.stock || 0),
      rating: Number(product.rating || 4.8),
      reviews_count: Number(product.reviews_count || 0),
      is_active: !product.is_active
    };
    api('/api/admin/products/' + encodeURIComponent(id), { method: 'PUT', body: payload }).then(function () {
      toast(payload.is_active ? 'تم تفعيل المنتج' : 'تم إيقاف المنتج');
      loadProducts();
    }).catch(function (err) { toast('تعذر تغيير الحالة: ' + err.message, 'error'); });
  }

  /* -------------------------------- الطلبات ---------------------------------- */
  function updateOrderStatus(select, id, status) {
    api('/api/admin/orders/' + encodeURIComponent(id), { method: 'PUT', body: { status: status } })
      .then(function () {
        var order = state.orders.filter(function (o) { return String(o.id) === String(id); })[0];
        if (order) order.status = status;
        toast('تم تحديث حالة الطلب #' + id + ' إلى «' + (STATUS_LABELS[status] || status) + '»');
        renderOrders();
        renderRecentOrders();
        loadStats();
      }).catch(function (err) {
        select.value = select.dataset.prev || 'pending';
        toast('تعذر تحديث الحالة: ' + err.message, 'error');
      });
  }

  function viewOrder(id) {
    var o = state.orders.filter(function (x) { return String(x.id) === String(id); })[0];
    if (!o) { toast('الطلب غير موجود في القائمة', 'error'); return; }
    var customer = o.customer || {};
    var items = o.items || [];
    var itemsHtml = items.length ? items.map(function (item) {
      return '<div class="mini-item">' + thumbHtml(item.image) +
        '<div class="mini-item-info"><strong>' + esc(item.name) + '</strong>' +
        '<small>' + esc(money(item.price)) + ' × ' + esc(item.qty) + '</small></div>' +
        '<span class="price">' + esc(money(Number(item.price || 0) * Number(item.qty || 0))) + '</span></div>';
    }).join('') : '<p class="muted">لا توجد عناصر في هذا الطلب.</p>';

    openModal({
      title: 'تفاصيل الطلب #' + o.id,
      wide: true,
      body:
        '<div class="detail-grid">' +
          '<div class="detail-item"><span>الزبون</span><strong>' + esc(customer.name || '—') + '</strong></div>' +
          '<div class="detail-item"><span>البريد الإلكتروني</span><strong dir="ltr">' + esc(customer.email || '—') + '</strong></div>' +
          '<div class="detail-item"><span>رقم الهاتف</span><strong dir="ltr">' + esc(o.phone || '—') + '</strong></div>' +
          '<div class="detail-item"><span>طريقة الدفع</span><strong>' + esc(paymentLabel(o.payment_method)) + '</strong></div>' +
          '<div class="detail-item"><span>الحالة</span><strong>' + statusBadge(o.status) + '</strong></div>' +
          '<div class="detail-item"><span>تاريخ الطلب</span><strong>' + esc(formatDate(o.created_at)) + '</strong></div>' +
          '<div class="detail-item full"><span>عنوان التوصيل</span><strong>' + esc(o.address || '—') + '</strong></div>' +
        '</div>' +
        '<div class="detail-section-title">المنتجات (' + items.length + ')</div>' + itemsHtml +
        '<div class="detail-item full" style="margin-top:16px;text-align:left"><span>إجمالي الطلب</span>' +
        '<strong style="font-size:20px">' + esc(money(o.total)) + '</strong></div>',
      footer: '<button class="btn btn-ghost" type="button" id="modalCancel">إغلاق</button>',
      onOpen: function () { $('modalCancel').addEventListener('click', closeModal); }
    });
  }

  /* -------------------------------- الأقسام ---------------------------------- */
  function categoryFormHtml() {
    return '<div class="form-grid">' +
      '<div class="field full"><label for="cfName">اسم القسم *</label>' +
        '<input class="input" id="cfName" type="text" placeholder="مثال: إلكترونيات"></div>' +
      '<div class="field"><label for="cfImage">رابط الصورة</label>' +
        '<div class="upload-row">' +
          '<div class="preview-box" id="cfImagePreview"><span>لا توجد صورة</span></div>' +
          '<input class="input" id="cfImage" type="text" dir="ltr" placeholder="https://... أو /static/uploads/...">' +
        '</div></div>' +
      '<div class="field"><label for="cfFile">أو ارفع صورة</label>' +
        '<input class="input" id="cfFile" type="file" accept="image/*"></div>' +
      '<div class="field full"><label for="cfSort">الترتيب</label>' +
        '<input class="input" id="cfSort" type="number" step="1" value="0">' +
        '<small>الأقسام ذات الترتيب الأقل تظهر أولاً.</small></div>' +
    '</div>';
  }

  function openCategoryModal() {
    openModal({
      title: 'قسم جديد',
      body: categoryFormHtml(),
      footer:
        '<button class="btn btn-ghost" type="button" id="modalCancel">إلغاء</button>' +
        '<button class="btn btn-primary" type="button" id="modalSave">إضافة القسم</button>',
      onOpen: function () {
        setPreview($('cfImagePreview'), '');
        $('cfImage').addEventListener('input', function () { setPreview($('cfImagePreview'), this.value); });
        $('cfFile').addEventListener('change', function () {
          var file = this.files && this.files[0];
          if (!file) return;
          var btn = $('modalSave');
          setBusy(btn, true, 'جارٍ رفع الصورة...');
          uploadFile(file).then(function (url) {
            $('cfImage').value = url;
            setPreview($('cfImagePreview'), url);
            toast('تم رفع الصورة بنجاح');
          }).catch(function (err) { toast(err.message, 'error'); })
            .then(function () { setBusy(btn, false); });
        });
        $('modalCancel').addEventListener('click', closeModal);
        $('modalSave').addEventListener('click', saveCategory);
      }
    });
  }

  function saveCategory() {
    var name = $('cfName').value.trim();
    if (!name) { toast('اسم القسم مطلوب', 'error'); $('cfName').focus(); return; }
    var payload = {
      name: name,
      image: $('cfImage').value.trim(),
      sort: Number($('cfSort').value || 0)
    };
    var btn = $('modalSave');
    setBusy(btn, true, 'جارٍ الحفظ...');
    api('/api/admin/categories', { method: 'POST', body: payload }).then(function () {
      closeModal();
      toast('تمت إضافة القسم بنجاح');
      return Promise.all([loadCategories(), loadProducts()]);
    }).catch(function (err) {
      toast('تعذر حفظ القسم: ' + err.message, 'error');
      setBusy(btn, false);
    });
  }

  function deleteCategory(id) {
    var category = state.categories.filter(function (c) { return String(c.id) === String(id); })[0];
    var name = category ? category.name : 'هذا القسم';
    confirmDialog('حذف قسم «' + name + '»؟ سيصبح منتجات هذا القسم بدون قسم.', function () {
      api('/api/admin/categories/' + encodeURIComponent(id), { method: 'DELETE' }).then(function () {
        toast('تم حذف القسم بنجاح');
        return Promise.all([loadCategories(), loadProducts()]);
      }).catch(function (err) { toast('تعذر حذف القسم: ' + err.message, 'error'); });
    });
  }

  /* -------------------------------- الإعدادات -------------------------------- */
  function saveSettings() {
    var storeName = $('setStoreName').value.trim();
    var siteUrl = $('setSiteUrl').value.trim();
    if (!storeName) { toast('اسم المتجر مطلوب', 'error'); $('setStoreName').focus(); return; }
    if (!siteUrl) { toast('رابط الموقع مطلوب لإنشاء روابط الدفع في Stripe', 'error'); $('setSiteUrl').focus(); return; }

    var payload = {
      store_name: storeName,
      currency: $('setCurrency').value,
      site_url: siteUrl,
      // الحقول الفارغة لا تُستبدل على السيرفر — تُترك كما هي لإبقاء القيم القديمة
      stripe_secret_key: $('setStripeSecret').value.trim(),
      stripe_public_key: $('setStripePublic').value.trim(),
      stripe_webhook_secret: $('setStripeWebhook').value.trim()
    };
    var btn = $('settingsSaveBtn');
    setBusy(btn, true, 'جارٍ الحفظ...');
    api('/api/admin/settings', { method: 'POST', body: payload }).then(function (data) {
      toast((data && data.message) || 'تم حفظ الإعدادات بنجاح');
      return loadSettings();
    }).catch(function (err) {
      toast('تعذر حفظ الإعدادات: ' + err.message, 'error');
    }).then(function () {
      setBusy(btn, false);
    });
  }

  /* ----------------------------- تغيير كلمة المرور --------------------------- */
  function changeAdminPassword(e) {
    if (e) e.preventDefault();
    var current = $('pwdCurrent').value;
    var next = $('pwdNew').value;
    var confirm = $('pwdConfirm').value;

    if (!current) { toast('أدخل كلمة المرور الحالية', 'error'); $('pwdCurrent').focus(); return; }
    if (next.length < 6) { toast('كلمة المرور الجديدة يجب أن تكون 6 أحرف على الأقل', 'error'); $('pwdNew').focus(); return; }
    if (next !== confirm) { toast('تأكيد كلمة المرور غير مطابق', 'error'); $('pwdConfirm').focus(); return; }
    if (next === current) { toast('اختر كلمة مرور مختلفة عن الحالية', 'error'); $('pwdNew').focus(); return; }

    var btn = $('passwordSaveBtn');
    setBusy(btn, true, 'جارٍ التحديث...');
    api('/api/auth/password', {
      method: 'POST',
      body: { old_password: current, new_password: next }
    }).then(function () {
      $('pwdCurrent').value = '';
      $('pwdNew').value = '';
      $('pwdConfirm').value = '';
      toast('تم تغيير كلمة المرور بنجاح — استخدم الجديدة عند الدخول القادم');
    }).catch(function (err) {
      toast('تعذر تغيير كلمة المرور: ' + err.message, 'error');
    }).then(function () {
      setBusy(btn, false);
    });
  }

  /* ----------------------------- التحكم بالواجهة ----------------------------- */
  function emptyBlock() {
    return { title: '', type: 'text', body: '', image: '', url: '',
             position: 'before_products', enabled: true, sort: 0 };
  }

  function renderBlocksEditor(blocks) {
    var box = $('uiBlocks');
    if (!box) return;
    box.innerHTML = '';
    (blocks || []).forEach(function (b, i) {
      var row = document.createElement('div');
      row.setAttribute('data-block', String(i));
      row.style.cssText = 'display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:8px;padding:12px;margin-bottom:10px;border:1px solid var(--line);border-radius:10px';
      row.innerHTML =
        '<div><label>العنوان</label><input class="input" data-f="title" value="' + esc(b.title || '') + '"></div>' +
        '<div><label>النوع</label><select class="select" data-f="type">' +
          ['text', 'image', 'link', 'html'].map(function (t) {
            return '<option value="' + t + '"' + (b.type === t ? ' selected' : '') + '>' + t + '</option>';
          }).join('') + '</select></div>' +
        '<div><label>المحتوى / HTML</label><textarea class="input" data-f="body" rows="2">' + esc(b.body || '') + '</textarea></div>' +
        '<div><label>رابط الصورة</label><input class="input" data-f="image" dir="ltr" value="' + esc(b.image || '') + '"></div>' +
        '<div><label>الرابط (لنوع link)</label><input class="input" data-f="url" dir="ltr" value="' + esc(b.url || '') + '"></div>' +
        '<div><label>المكان</label><select class="select" data-f="position">' +
          [['top', 'أعلى الصفحة'], ['hero', 'داخل البانر'], ['before_products', 'قبل المنتجات'], ['footer', 'قبل الفوتر']].map(function (p) {
            return '<option value="' + p[0] + '"' + (b.position === p[0] ? ' selected' : '') + '>' + p[1] + '</option>';
          }).join('') + '</select></div>' +
        '<div><label>الترتيب</label><input class="input" data-f="sort" type="number" value="' + Number(b.sort || 0) + '"></div>' +
        '<div style="display:flex;align-items:center;gap:8px"><label><input type="checkbox" data-f="enabled"' + (b.enabled ? ' checked' : '') + '> مفعّل</label>' +
        '<button type="button" class="btn btn-outline" data-remove-block="' + i + '">حذف</button></div>';
      box.appendChild(row);
    });
  }

  function collectBlocks() {
    return [].slice.call($('uiBlocks').querySelectorAll('[data-block]')).map(function (row) {
      function val(f) { var el = row.querySelector('[data-f="' + f + '"]'); return el ? el.value : ''; }
      return {
        title: val('title'), type: val('type'), body: val('body'),
        image: val('image'), url: val('url'), position: val('position'),
        sort: Number(val('sort') || 0),
        enabled: !!(row.querySelector('[data-f="enabled"]') || {}).checked
      };
    });
  }

  function loadUI() {
    return api('/api/admin/ui').then(function (data) {
      var u = data.ui || {};
      $('uiAppName').value = u.app_name || '';
      $('uiHeroPill').value = u.hero_pill || '';
      $('uiHeroTitle').value = u.hero_title || '';
      $('uiHeroSubtitle').value = u.hero_subtitle || '';
      $('uiHeroImage').value = u.hero_image || '';
      $('uiAnnouncement').value = u.announcement || '';
      $('uiNavHome').value = u.nav_home || '';
      $('uiNavCart').value = u.nav_cart || '';
      $('uiNavOrders').value = u.nav_orders || '';
      $('uiNavProfile').value = u.nav_profile || '';
      $('uiCustomCss').value = u.custom_css || '';
      renderBlocksEditor(u.blocks || []);

      var secBox = $('uiSections');
      secBox.innerHTML = '';
      Object.keys(SECTION_LABELS).forEach(function (key) {
        var label = document.createElement('label');
        label.style.cssText = 'display:flex;align-items:center;gap:6px';
        var cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.id = 'uiSec_' + key;
        cb.checked = !!(u.sections && u.sections[key]);
        label.appendChild(cb);
        label.appendChild(document.createTextNode(' ' + SECTION_LABELS[key]));
        secBox.appendChild(label);
      });

      var catBox = $('uiCategories');
      catBox.innerHTML = '';
      var selected = (u.category_ids || []).map(String);
      state.categories.forEach(function (c) {
        var label = document.createElement('label');
        label.style.cssText = 'display:flex;align-items:center;gap:6px';
        var cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.value = c.id;
        cb.checked = selected.length === 0 || selected.indexOf(String(c.id)) !== -1;
        label.appendChild(cb);
        label.appendChild(document.createTextNode(' ' + esc(c.name)));
        catBox.appendChild(label);
      });
    }).catch(function (err) {
      toast('تعذر تحميل إعدادات الواجهة: ' + err.message, 'error');
    });
  }

  function saveUI(e) {
    if (e) e.preventDefault();
    var sections = {};
    Object.keys(SECTION_LABELS).forEach(function (key) {
      sections[key] = $('uiSec_' + key).checked;
    });
    var checked = [].slice.call($('uiCategories').querySelectorAll('input:checked'))
      .map(function (cb) { return cb.value; });
    var all = [].slice.call($('uiCategories').querySelectorAll('input'));
    var categoryIds = checked.length === all.length ? [] : checked;

    var payload = {
      app_name: $('uiAppName').value.trim(),
      hero_pill: $('uiHeroPill').value.trim(),
      hero_title: $('uiHeroTitle').value,
      hero_subtitle: $('uiHeroSubtitle').value.trim(),
      hero_image: $('uiHeroImage').value.trim(),
      announcement: $('uiAnnouncement').value.trim(),
      nav_home: $('uiNavHome').value.trim(),
      nav_cart: $('uiNavCart').value.trim(),
      nav_orders: $('uiNavOrders').value.trim(),
      nav_profile: $('uiNavProfile').value.trim(),
      custom_css: $('uiCustomCss').value,
      blocks: collectBlocks(),
      sections: sections,
      category_ids: categoryIds
    };
    var btn = $('uiSaveBtn');
    setBusy(btn, true, 'جارٍ الحفظ...');
    api('/api/admin/ui', { method: 'POST', body: payload }).then(function (data) {
      toast((data && data.message) || 'تم حفظ إعدادات الواجهة');
    }).catch(function (err) {
      toast('تعذر حفظ إعدادات الواجهة: ' + err.message, 'error');
    }).then(function () { setBusy(btn, false); });
  }

  /* -------------------------------- الأحداث --------------------------------- */
  function wireEvents() {
    $('loginForm').addEventListener('submit', function (e) {
      e.preventDefault();
      var email = $('loginEmail').value.trim();
      var password = $('loginPassword').value;
      showLoginError('');
      var btn = $('loginBtn');
      setBusy(btn, true, 'جارٍ الدخول...');

      api('/api/auth/login', { method: 'POST', body: { email: email, password: password } })
        .then(function (data) {
          if (!data.user || data.user.is_admin !== true) {
            localStorage.removeItem(TOKEN_KEY);
            showLoginError('تم الرفض: هذا الحساب ليس مديراً، لا يمكنه دخول لوحة التحكم.');
            return;
          }
          if (!data.token) throw new Error('لم يستلم السيرفر توكن صالحاً');
          localStorage.setItem(TOKEN_KEY, data.token);
          state.token = data.token;
          state.user = data.user;
          showApp();
          return loadAll().then(function () { toast('مرحباً بك في لوحة تحكم ماركة'); });
        })
        .catch(function (err) { showLoginError(err.message); })
        .then(function () { setBusy(btn, false); });
    });

    $('logoutBtn').addEventListener('click', doLogout);
    $('modalClose').addEventListener('click', closeModal);
    $('modalOverlay').addEventListener('click', function (e) {
      if (e.target === $('modalOverlay')) closeModal();
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && !$('modalOverlay').classList.contains('hidden')) closeModal();
    });

    document.querySelectorAll('.nav-item[data-tab]').forEach(function (btn) {
      btn.addEventListener('click', function () { switchTab(btn.getAttribute('data-tab')); });
    });
    $('viewAllOrders').addEventListener('click', function () { switchTab('orders'); });

    $('productSearch').addEventListener('input', function () {
      state.productQuery = this.value;
      renderProducts();
    });
    $('addProductBtn').addEventListener('click', function () { openProductModal(null); });
    $('productsBody').addEventListener('click', function (e) {
      var edit = e.target.closest('[data-edit-product]');
      var del = e.target.closest('[data-delete-product]');
      var toggle = e.target.closest('[data-toggle-product]');
      if (edit) editProduct(edit.getAttribute('data-edit-product'));
      else if (del) deleteProduct(del.getAttribute('data-delete-product'));
      else if (toggle) toggleProduct(toggle.getAttribute('data-toggle-product'));
    });

    $('ordersBody').addEventListener('change', function (e) {
      if (e.target.classList.contains('order-status')) {
        updateOrderStatus(e.target, e.target.getAttribute('data-order-id'), e.target.value);
      }
    });
    $('recentOrdersBody').addEventListener('click', function (e) {
      var view = e.target.closest('[data-view-order]');
      if (view) viewOrder(view.getAttribute('data-view-order'));
    });
    $('ordersBody').addEventListener('click', function (e) {
      var view = e.target.closest('[data-view-order]');
      if (view) viewOrder(view.getAttribute('data-view-order'));
    });
    $('orderStatusFilter').addEventListener('change', function () {
      state.orderFilter = this.value;
      renderOrders();
    });

    $('addCategoryBtn').addEventListener('click', openCategoryModal);
    $('categoriesBody').addEventListener('click', function (e) {
      var del = e.target.closest('[data-delete-category]');
      if (del) deleteCategory(del.getAttribute('data-delete-category'));
    });

    $('settingsSaveBtn').addEventListener('click', saveSettings);
    $('passwordForm').addEventListener('submit', changeAdminPassword);
    $('uiForm').addEventListener('submit', saveUI);
    $('uiAddBlock').addEventListener('click', function () {
      var list = collectBlocks();
      list.push(emptyBlock());
      renderBlocksEditor(list);
    });
    $('uiBlocks').addEventListener('click', function (e) {
      var btn = e.target.closest('[data-remove-block]');
      if (!btn) return;
      var list = collectBlocks();
      list.splice(Number(btn.getAttribute('data-remove-block')), 1);
      renderBlocksEditor(list);
    });
  }

  /* -------------------------------- البداية ---------------------------------- */
  function bootstrap() {
    var btn = $('loginBtn');
    setBusy(btn, true, 'جارٍ التحقق من الجلسة...');
    // التحقق من صلاحية التوكن عبر نقطة مضمونة في عقد الـ API
    api('/api/admin/stats').then(function (data) {
      state.stats = data;
      showApp();
      $('statProducts').textContent = String(data.products || 0);
      $('statOrders').textContent = String(data.orders || 0);
      $('statUsers').textContent = String(data.users || 0);
      $('statRevenue').textContent = money(data.revenue || 0);
      return loadAll();
    }).catch(function (err) {
      if (state.token) forceLogout(err.message);
      else showLoginError(err.message);
    }).then(function () {
      setBusy(btn, false);
    });
  }

  function init() {
    wireEvents();
    var token = localStorage.getItem(TOKEN_KEY);
    if (token) {
      state.token = token;
      bootstrap();
    } else {
      $('loginScreen').classList.remove('hidden');
      $('appShell').classList.add('hidden');
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
