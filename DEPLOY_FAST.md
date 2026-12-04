# تحويل المتجر لرابط دائم — خطوات بالضغطة

الملف الجاهز للرفع:
```
D:\لقطه شاشه\market-app-web-ready.zip
```
داخله كل الكود + **قاعدة بياناتك الحالية** (يعني منتجاتك وطلباتك وكلمة المرور الجديدة محفوظة).

> ما أقدر أسجّل بحسابك على GitHub/Render (يحتاج بريدك وتحققك)، بس كل ملفات النشر جاهزة.

---

## الطريقة الموصى بها: GitHub + Render (مجاني ورابط 24/7)

### 1) أنشئ repository على GitHub
1. افتح https://github.com/new وسجّل الدخول أو أنشئ حساب.
2. الاسم: `marka-store` — اختر **Private** (أو Public) — **لا** تضع علامة README.
3. اضغط **Create repository**.

### 2) انقل الملفات (أسهل بـ GitHub Desktop)
1. نزّل وثبّت https://desktop.github.com/ وسجّل الدخول بحسابك.
2. **File → Clone repository** → اختر `marka-store` →احفظه في أي مجلد (مثلاً `Documents\marka-store`).
3. افتح الـ zip `market-app-web-ready.zip` و**انسخ محتوياته كلها** إلى داخل مجلد `marka-store`
   (المهم: ملفات مثل `Procfile` و`render.yaml` تصير مباشرة داخل المجلد، مو داخل مجلد فرعي).
4. GitHub Desktop يعرض قائمة التغييرات → اكتب في الخانة `deploy` → اضغط **Commit to main** → **Push origin**.

### 3) انشر على Render
1. افتح https://dashboard.render.com/ وسجّل الدخول بـ **GitHub** (أسهل).
2. اضغط **New + → Blueprint**.
3. اختر `marka-store` → اضغط **Apply**.
4. انتظر دقيقتين حتى تصير الحالة **Live** (أول مرة ياخذ وقت أطول).
5. الرابط اللي يعطيك إياه هو رابط متجرك الدائم:
   ```
   https://marka-store.onrender.com
   ```
   ولوحة التحكم:
   ```
   https://marka-store.onrender.com/admin
   ```
   سجّل الدخول بـ **كلمة المرور الجديدة اللي غيرتها**.

---

## طريقة بدون GitHub: PythonAnywhere (مجاني أيضاً)

1. أنشئ حساب Beginner في https://www.pythonanywhere.com/.
2. تبويب **Files** → ارفع `market-app-web-ready.zip`.
3. تبويب **Bash** واكتب:
   ```bash
   mkdir -p marka && cd marka && unzip ~/market-app-web-ready.zip
   python3.10 -m pip install --user -r server/requirements.txt
   ```
4. تبويب **Web** → **Add a new web app** → **Manual configuration** → Python 3.10.
5. في إعدادات الـ Web:
   - **Source code directory:** `/home/<اسم-المستخدم>/marka`
   - افتح **WSGI configuration file** واستبدل محتواه بـ:
     ```python
     import sys
     path = "/home/<اسم-المستخدم>/marka"
     if path not in sys.path:
         sys.path.insert(0, path)
     from wsgi import application
     ```
   - أضف **Static files mapping**: URL `/static/` ← Directory `/home/<اسم-المستخدم>/marka/server/static`
6. اضغط **Reload** وافتح الرابط اللي يعطيك إياه.

---

## بعد النشر (مهم)

1. غيّر رابط الـ Webhook في Stripe إلى:
   ```
   https://رابطك الجديد/api/payments/stripe/webhook
   ```
2. الدفع عند الاستلام يشتغل مباشرة بدون إعداد.
3. الخطة المجانية عند Render تنام بعد 15 دقيقة عدم استخدام (أول زيارة بطيئة شوي).
4. قاعدة البيانات مرفقة في الـ zip، بس أي تعديلات تسويها **بعد** النشر قد تختفي عند إعادة النشر.
   إذا تبي بيانات دائمة 100% قل لي أحوّلها إلى Postgres.

---

## الرابط المؤقت الحالي (لحد ما تنشر)

```
https://acute-athletics-indication-haven.trycloudflare.com/admin
```
يعمل طول ما الكمبيوتر والجلسة شغالين.

أي خطوة وقفت عندها، صوّرها أو انسخ رسالة الخطأ وأعطيني وأكمل معاك.
