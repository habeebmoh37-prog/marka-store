"""طلبات الشبكة — تعمل في خيط منفصل حتى لا يتجمد التطبيق"""
import threading

import requests
from kivy.clock import Clock

from config import API_BASE_URL


def request(method, path, data=None, token=None, callback=None, files=None):
    """
    method: GET/POST/PUT/DELETE
    path:   مثال '/products?category=1'
    data:   dict يُرسل كـ JSON
    token:  توكن المستخدم (اختياري)
    callback: دالة تستقبل dict النتيجة. عند الفشل يحتوي على مفتاح 'error'
    """

    def worker():
        result = {}
        try:
            url = API_BASE_URL.rstrip("/") + path
            headers = {"Accept": "application/json"}
            if token:
                headers["Authorization"] = "Bearer " + token
            if files:
                resp = requests.request(
                    method, url, data=data or {}, files=files,
                    headers=headers, timeout=25
                )
            else:
                resp = requests.request(
                    method, url, json=data, headers=headers, timeout=25
                )
            try:
                result = resp.json()
            except ValueError:
                result = {"error": resp.text[:200] or "استجابة غير صالحة من السيرفر"}
            if not isinstance(result, dict):
                result = {"error": "صيغة استجابة غير متوقعة"}
            result["_status"] = resp.status_code
            if resp.status_code >= 400 and "error" not in result:
                result["error"] = "حدث خطأ في الطلب ({})".format(resp.status_code)
        except Exception as exc:  # لا نترك الخيط يموت بصمت
            result = {"error": str(exc), "_status": 0}

        if callback:
            Clock.schedule_once(lambda dt: callback(result), 0)

    threading.Thread(target=worker, daemon=True).start()
