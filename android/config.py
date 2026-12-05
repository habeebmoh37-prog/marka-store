"""إعدادات تطبيق الأندرويد — غيّر الرابط إلى IP جهاز الكمبيوتر الذي يشغّل السيرفر"""
import os

# للتجربة على الكمبيوتر: http://localhost:5000/api
# على الهاتف (نفس شبكة Wi-Fi): http://192.168.x.x:5000/api
API_BASE_URL = os.environ.get(
    "MARKA_API_URL",
    "https://markastore2026web.pythonanywhere.com/api",
)

APP_NAME = "ماركة"
