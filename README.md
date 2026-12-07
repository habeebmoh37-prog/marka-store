# متجر «ماركة» — نظام متجر إلكتروني شبيه بشي إن

يتكوّن المشروع من ثلاثة أجزاء تشتغل مع بعض:

```
market-app/
├── server/          سيرفر Flask + قاعدة SQLite + بوابة Stripe + واجهة الويب (HTML)
│   ├── app.py
│   ├── db.py
│   ├── templates/admin.html     لوحة التحكم
│   ├── static/index.html        نسخة الويب (HTML/CSS/JS)
│   ├── static/css/style.css
│   ├── static/js/app.js
│   └── static/js/admin.js
├── android/         تطبيق أندرويد مكتوب ببايثون (Kivy)
│   ├── main.py
│   ├── store.kv
│   ├── api.py
│   ├── config.py
│   ├── requirements.txt
│   └── buildozer.spec
└── start_server.bat
```

السيرفر واحد للاثنين: موقع HTML وتطبيق الأندرويد كلاهما يستدعي نفس الـ REST API،
وجداول المنتجات/الطلبات/المستخدمين محفوظة في قاعدة بيانات واحدة (`server/data/market.db`).

---

## 1) تشغيل السيرفر

```bat
cd server
pip install -r requirements.txt
python app.py
```

أو ببساطة شغّل `start_server.bat` من المجلد الرئيسي.

ثم افتح:

- المتجر: http://localhost:5000
- لوحة التحكم: http://localhost:5000/admin
- حساب المدير الافتراضي: `admin@marka.local` / `admin123` (غيّره بعد أول دخول)

عند أول تشغيل تُنشأ قاعدة البيانات تلقائياً مع 12 منتجاً و5 أقسام وصور تجريبية.
تقدر تضيف/تعدل/تحذف المنتجات والصور من لوحة التحكم، وترفع صورك الخاصة.

### فتح المتجر من الهاتف

السيرفر يشغّل على `0.0.0.0`،所以要 من الهاتف نفسه شبكة Wi-Fi:

1. اعرف IP الكمبيوتر: افتح CMD واكتب `ipconfig` وابحث عن `IPv4 Address` (مثال `192.168.1.5`).
2. من متصفح الهاتف افتح `http://192.168.1.5:5000`.
3. لو عندك جدار ناري (Firewall)، اسمح لبايثون/المنفذ 5000.

---

## 2) إعداد الدفع الحقيقي (Stripe)

1. أنشئ حساب على [stripe.com](https://stripe.com) وخذ المفاتيح من Dashboard
   (`Developers → API keys`). ابدأ بمفاتيح الاختبار `sk_test_...` / `pk_test_...`.
2. من لوحة التحكم → **الإعدادات** أدخل:
   - `Stripe Secret Key` = `sk_test_...`
   - `Stripe Publishable Key` = `pk_test_...`
   - `site_url` = الرابط العام للسيرفر (للتجربة على الهاتف: `http://192.168.1.5:5000`،
     وللإنترنت الحقيقي استخدم نطاق مع HTTPS مثل `https://shop.example.com` عبر ngrok أو Cloudflare Tunnel).
   - العملة: `SAR` (أو عملة مدعومة من Stripe؛ ملاحظة: Stripe لا يدعم IQD حالياً).
3. **Webhook (مهم لتأكيد الطلب تلقائياً):**
   - من Stripe Dashboard أضف endpoint:
     `http://192.168.1.5:5000/api/payments/stripe/webhook`
   - اختر الحدث `checkout.session.completed`.
   - انسخ `Signing secret` (`whsec_...`) وضعه في حقل `Stripe Webhook Secret` بالإعدادات.
   - للتجربة محلياً تقدر تستخدم Stripe CLI:
     ```bat
     stripe listen --forward-to localhost:5000/api/payments/stripe/webhook
     ```
4. بطاقة الاختبار: `4242 4242 4242 4242`، أي تاريخ مستقبلي، وأي CVC.

> تنبيه: المفتاح Secret والمفتاح Webhook لا يُرسلان للتطبيق أو المتصفح أبداً؛
> يستخدمان على السيرفر فقط. لا تضع مفاتيح حقيقية قبل تفعيل HTTPS.

---

## 2.5) التحكم بالواجهة من لوحة التحكم

من تبويب **«التحكم بالواجهة»** في لوحة التحكم تقدر تعدّل بدون أي برمجة أو إعادة بناء:

- اسم التطبيق/المتجر، ونص/صورة البانر، وشريط الإعلان.
- إظهار أو إخفاء: البحث، الأقسام، العروض، المفضلة، طلباتي، الحساب، السلة.
- اختيار الأقسام الظاهرة في **المتجر وتطبيق الأندرويد** (شيل أي قسم ما يناسبك).
- أسماء أزرار القائمة السفلية في تطبيق الأندرويد.
- **إضافات حرة:** أضف أي عنصر (نص / صورة / رابط / HTML) واختر مكانه وترتيبه — يظهر في المتجر والتطبيق (شاشة «إضافات المتجر»).
- **CSS مخصص:** اكتب CSS من لوحة التحكم لتتحكم بالألوان والأشكال بالكامل بدون تعديل الملفات.

التغييرات تُحفظ في قاعدة البيانات وتظهر فوراً على الموقع، وتظهر في التطبيق عند إعادة فتحه.

---

## 3) نسخة الويب (HTML)

الملفات جاهزة في `server/static/` وتُقدَّم مباشرة من Flask:
- `index.html` — المتجر (بحث، أقسام، منتجات، عربة، تسجيل دخول، دفع Stripe أو عند الاستلام، طلباتي).
- `css/style.css` — تصميم عربي RTL متجاوب مع شاشة الهاتف.
- `js/app.js` — كل طلبات الـ API والتفاعل.

تقدر تعدّل الألوان والاسم من الـ CSS ومن إعدادات المتجر في لوحة التحكم.

---

## 4) تطبيق الأندرويد ببايثون (Kivy)

> Kivy لا يملك عجلات (wheels) لبايثون 3.15، استخدم **Python 3.10 – 3.12** لبناء التطبيق.
> السيرفر نفسه يعمل على 3.15 بدون مشكلة.

### أ) تجربة على الكمبيوتر

```bat
cd android
pip install -r requirements.txt
python main.py
```

### ب) إعداد الرابط للهاتف

عدّل `android/config.py`:

```python
API_BASE_URL = "http://192.168.1.5:5000/api"   # IP الكمبيوتر، وليس localhost
```

أو شغّل التطبيق مع متغير بيئة:

```bat
set MARKA_API_URL=http://192.168.1.5:5000/api
python main.py
```

### ج) عرض اللغة العربية بشكل صحيح

Kivy يحتاج خط عربي حقيقي shaping. ضع ملف خط مثل
`NotoNaskhArabic-Regular.ttf` أو `Amiri-Regular.ttf` داخل مجلد `android/`
وسيُكتشف تلقائياً في `main.py` (`_register_font`). بدون ملف سيحاول استخدام
خط النظام على ويندوز/أندرويد وقد تظهر الحروف مفصولة.

### د) بناء APK

البناء يتم على Linux أو WSL (أو Docker) لأن Buildozer لا يعمل على Windows مباشرة:

```bash
pip install buildozer cython==0.29.37
cd android
buildozer -v android debug
```

الملف الناتج: `android/bin/marka-1.0.0-debug.apk` — انسخه للهاتف وثبّته.
التطبيق يطلب صلاحية `INTERNET` فقط (موجودة في `buildozer.spec`).

> عند الدفع بـ Stripe من التطبيق، يُفتح رابط الدفع في متصفح الهاتف تلقائياً
> (صفحة Stripe Checkout الرسمية)، ثم يعود المتصفح للمتجر بعد الإتمام.

---

## 5) ملخص الـ API

| الطريقة | المسار | الوصف |
|---|---|---|
| GET | `/api/products` | قائمة المنتجات (فلترة/بحث/فرز) |
| GET | `/api/categories` | الأقسام |
| POST | `/api/auth/register` \| `/api/auth/login` | حساب المستخدم |
| GET/POST/PUT/DELETE | `/api/cart` | السلة |
| POST | `/api/checkout` | إنشاء طلب + جلسة Stripe |
| GET | `/api/orders` | طلبات المستخدم |
| POST | `/api/payments/stripe/webhook` | تأكيد الدفع |
| GET/POST/PUT/DELETE | `/api/admin/products` | إدارة المنتجات |
| GET/POST | `/api/admin/categories` | إدارة الأقسام |
| GET/PUT | `/api/admin/orders` | إدارة الطلبات |
| GET/POST | `/api/admin/settings` | إعدادات المتجر وStripe |
| POST | `/api/upload` | رفع الصور |

كل المسارات المحمية تحتاج هيدر:
`Authorization: Bearer <token>`

---

## 6) ملاحظات أمان مهمة قبل النشر

- غيّر كلمة مرور المدير الافتراضية فوراً عبر `POST /api/auth/password`
  بجسم `{"old_password":"admin123","new_password":"..."}` مع توكن المدير.
- استخدم HTTPS دائماً مع مفاتيح Stripe الحقيقية.
- تحقق من توقيع الـ Webhook (موجود أصلاً في الكود).
- لا تعرض مجلد `server/data/market.db` أو مفاتيح Stripe للعموم.
- للإنتاج، استخدم `gunicorn` بدل `app.run(debug=True)`، وفعّل قاعدة Postgres بدل SQLite إذا زادت الطلبات.
