# نشر تطبيق ماركة على Google Play — المطلوب بالضبط

## ✅ جهّزته لك مسبقاً

- `android/config.py` صار يشير للسيرفر الحي:
  `https://markastore2026web.pythonanywhere.com/api`
- خط عربي مضمّن: `android/NotoNaskhArabic-Regular.ttf` (عشان الحروف تظهر موصولة).
- **سياسة الخصوصية جاهزة ومتاحة على الرابط:**
  ```
  https://markastore2026web.pythonanywhere.com/privacy.html
  ```
  (مطلوبة إلزامياً في Play لأن التطبيق يجمع بريد/هاتف/عنوان).
- خيار الدفع بالبطاقة **مُزال من التطبيق** لأن Stripe لا يدعم الدينار الأردني (JOD)؛
  التطبيق يعرض «الدفع عند الاستلام» فقط — وهذا يشتغل تماماً.
- `buildozer.spec` محدّث: `android.api = 36` + `INTERNET`.

---

## 1) حساب Google Play Developer

1. افتح https://play.google.com/console/signup وسجّل دخول بحساب Google.
2. ادفع **25$ مرة واحدة** (رسوم تسجيل المطوّر).
3. أكمل التحقق من الهوية (اسم/عنوان/رقم هاتف) — قد يستغرق يوم أو يومين.
4. اقبل اتفاقيات Play.

---

## 2) تجهيز مواد المتجر (Store Listing)

| العنصر | المواصفة |
|---|---|
| اسم التطبيق | ابو حبيب شوب |
| وصف قصير | تسوّق أحدث المنتجات واطلب بسهولة مع الدفع عند الاستلام |
| وصف كامل | اشرح الأقسام، العروض، السلة، الطلبات |
| أيقونة | PNG **512×512** |
| صورة ترويجية | PNG **1024×500** |
| لقطات شاشة | على الأقل 2 من الهاتف (PNG/JPG) |
| سياسة الخصوصية | الرابط أعلاه ✅ |
| تصنيف المحتوى | أكمل الاستبيان (كل شيء «لا يوجد» غالباً) |
| Data safety | حدد: بريد، هاتف، عنوان، معلومات الطلب — تُستخدم لتنفيذ الطلبات، ولا تُباع |
| الجمهور المستهدف | اختر «كل الأعمار» أو حسب رغبتك |

> أقدر أولّد لك الأيقونة والصور الترويجية إذا قلت لي «سوي لي الصور».

---

## 3) بناء ملف AAB (على Linux أو WSL — ما يشتغل على Windows مباشرة)

استخدم **Python 3.10–3.12** (Kivy ما عنده عجلات لـ 3.15):

```bash
sudo apt-get update
sudo apt-get install -y ant autoconf automake autopoint ccache cmake g++ gcc git \
  libffi-dev libltdl-dev libtool libssl-dev make openjdk-17-jdk patch pkg-config \
  python3 python3-dev python3-pip python3-venv unzip wget zip
pip install --user buildozer "cython==0.29.37"
```

من مجلد `android`:

```bash
cd android
keytool -genkey -v -keystore marka.keystore -alias marka \
  -keyalg RSA -keysize 2048 -validity 10000
# احفظ كلمة الـ keystore في مكان آمن — تحتاجها لكل تحديث لاحق
```

ثم ابنِ الحزمة:

```bash
p4a aab --private . \
  --package=com.marka.store \
  --name="ابو حبيب شوب" \
  --version=1.0 \
  --bootstrap=sdl2 \
  --requirements=python3,kivy==2.2.1,requests,pyjnius,openssl,charset_normalizer,idna,certifi,urllib3 \
  --permission=android.permission.INTERNET \
  --arch=arm64-v8a --arch=armeabi-v7a \
  --android_api=36 --release
```

الناتج: `android/bin/...aab`

أو عبر Buildozer: `buildozer -v android release` (يطلع APK؛ للـ Play استخدم `p4a aab` كما فوق).

---

## 4) الرفع على Play Console

1. Play Console → **Create app** → الاسم واللغة العربية.
2. افتح **Production → Create new release** → ارفع ملف `.aab`.
3. أكمل الاستبيانات: Data safety، Content rating، Target audience، Device catalog.
4. اضغط **Review release** → **Start rollout to Production**.
5. المراجعة تاخذ من يوم إلى عدة أيام.

---

## تنبيهات مهمة

- كل تحديث لاحق بنفس الـ keystore وإلا Play يرفضه.
- التطبيق يحتاج إنترنت — الصلاحية موجودة.
- الخطة الحالية للسيرفر مجانية؛ إذا زادت الطلبات، فكّر بترقية PythonAnywhere أو نقل السيرفر.
- الدومين المخصص `abohabibshop.com` يحتاج ترقية الاستضافة + شراء الدومين (كما شرحت سابقاً)، لكنه **ليس شرطاً** للـ Play.

---

## اللي أقدر أسويه عنك

- أجهّز الأيقونة والـ feature graphic واللقطات.
- أراجع الـ AAB بعد ما تبنيه وأصلح أخطاء البناء.
- أترجم الوصف الطويل للإنجليزية إذا تبي.

قول لي من أي خطوة تبي أبدأ.
