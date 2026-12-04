# نشر متجر ماركة على الويب (رابط يفتحه الناس من أي هاتف)

جهّزت المشروع للنشر:
- السيرفر يشتغل بـ **gunicorn** بدل وضع التطوير (`debug` مغلق افتراضياً).
- يقرأ المنفذ من المتغير `PORT` (تطلبه الاستضافات السحابية).
- يفهم ترويسات الـ proxy، فـ Stripe يبني روابطه بـ **HTTPS والدومين الحقيقي** تلقائياً
  (ما تحتاج تضبط `site_url` يدوياً إلا إذا عندك دومين خاص).
- ملفات `Procfile` و`render.yaml` جاهزة للنشر بضغطة زر على Render.

---

## طريقة سريعة للتجربة (بدون حسابات — 5 دقائق)

تصلح عشان تجرّب وترسل الرابط لناس، بس لازم الكمبيوتر يبقى شغال:

1. نزّل `cloudflared.exe` من:
   https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/
   (اختر Windows 64-bit) وضعه داخل مجلد `market-app`.
2. دبل-كلك على **`quick_publish.bat`** — يشغّل السيرفر تلقائياً إذا ما كان شغال،
   ويعطيك الرابط مباشرة.
   أو يدوياً من CMD داخل `market-app`:
   ```bat
   cloudflared.exe tunnel --url http://localhost:5000
   ```
4. بيطلع لك رابط مثل:
   ```
   https://abc-xyz.trycloudflare.com
   ```
   هذا هو رابط متجرك — أرسله لأي شخص ويفتحه من هاتفه.
5. لوحة التحكم منه: `https://abc-xyz.trycloudflare.com/admin`

> ما تغلق نافذتي السيرفر والـ tunnel. أي إغلاق = الرابط يموت.

---

## طريقة دائمة ومجانية (Render — موصى بها)

الرابط يبقى شغال 24/7 حتى لو كمبيوترك مغلق.

### 1) ارفع الملفات إلى GitHub

1. أنشئ حساب في https://github.com (مجاني).
2. أنشئ Repository جديد باسم مثل `marka-store` (خاص Private أو عام — لا يهم).
3. ارفع محتويات مجلد `market-app` كاملة.
   - استخدم **GitHub Desktop** (أسهل) أو زر `Add file → Upload files` داخل GitHub.
   - ملف `data/market.db` ما ينرفع (موجود في `.gitignore`) — هذا مطلوب، السيرفر ينشئه من جديد تلقائياً.

### 2) انشر على Render

1. افتح https://render.com وسجّل الدخول بحساب GitHub.
2. اضغط **New + → Blueprint**.
3. اختر الـ repository `marka-store` → Render يقرأ `render.yaml` ويجهّز الخدمة تلقائياً.
4. اضغط **Apply** وانتظر دقيقتين حتى تصير الحالة **Live**.
5. خذ الرابط اللي يعطيك إياه (مثل `https://marka-store.onrender.com`) — هذا رابط متجرك.
6. لوحة التحكم: `https://marka-store.onrender.com/admin`

### 3) بعد النشر (مهم)

- غيّر كلمة مرور المدير:
  ```
  POST https://رابطك/api/auth/password
  Authorization: Bearer <توكن المدير>
  {"old_password":"admin123","new_password":"كلمة-قوية"}
  ```
  (أو قل لي أضيف لك شاشة تغيير كلمة مرور داخل لوحة التحكم).
- للدفع بالبطاقة: لوحة التحكم → الإعدادات → حط مفاتيح Stripe **Live**،
  وأضف في Stripe Dashboard الـ Webhook:
  ```
  https://رابطك/api/payments/stripe/webhook
  ```
  والحدث `checkout.session.completed`.
- الدفع عند الاستلام يشتغل مباشرة بدون أي إعداد.

### بديل: Railway

https://railway.app → New Project → Deploy from GitHub → اختر الـ repo →
في الإعدادات حط **Start Command**:
```
cd server && gunicorn app:app --bind 0.0.0.0:$PORT --workers 1
```
ثم توليدDomain من تبويب Settings.

---

## تنبيهات قبل النشر الحقيقي

1. **الخطة المجانية في Render تنام** بعد ~15 دقيقة عدم استخدام؛ أول زيارة بعدها تاخذ 30 ثانية.
   الترقية للخطة المدفوعة تحل المشكلة.
2. **قاعدة البيانات والصور المرفوعة على الخطة المجانية مؤقتة** — تختفي عند إعادة النشر.
   للتجربة تمام، وللحقيقي تحتاج Disk مدفوع أو Postgres (قل لي وأحوّل لك الكود له).
3. لا تضع مفاتيح Stripe الحقيقية قبل تفعيل HTTPS (Render يوفره مجاناً).
4. الناس يقدروا يضيفوا رابط المتجر لشاشة الهاتف الرئيسية فيظهر كأنه تطبيق.

---

## فحص سريع بعد النشر

افتح `https://رابطك/api/health` — يجب أن ترى:
```json
{"status": "ok", "store": "ماركة"}
```
