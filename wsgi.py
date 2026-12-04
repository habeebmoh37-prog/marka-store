"""ملف الدخول للاستضافات اللي تستخدم WSGI (مثل PythonAnywhere)"""
import os
import sys

BASE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(BASE, "server"))

from app import app as application  # noqa: E402
