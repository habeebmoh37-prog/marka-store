[app]
title = ماركة - متجر إلكتروني
package.name = marka
package.domain = com.marka.store
source.dir = .
source.include_exts = py,kv,json,ttf,png,jpg
source.exclude_exts = spec
version = 1.0.0
requirements = python3,kivy==2.2.1,requests,pyjnius,openssl,charset_normalizer,idna,certifi,urllib3
orientation = portrait
fullscreen = 0
android.permissions = INTERNET
android.api = 35
android.minapi = 21
android.sdk = 35
android.ndk = 25b
p4a.branch = develop
android.accept_sdk_license = True

# ضع خط عربي (مثلاً NotoNaskhArabic-Regular.ttf) داخل هذا المجلد لتحسين عرض العربية
# وسيتم تضمينه تلقائياً بفضل source.include_exts = ttf

[buildozer]
log_level = 2
warn_on_root = 1
