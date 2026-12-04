@echo off
chcp 65001 >nul
cd /d "%~dp0"
title نشر سريع - متجر ماركة

rem 1) شغّل السيرفر إذا ما كان شغال
curl -s http://localhost:5000/api/health >nul 2>nul
if errorlevel 1 (
  echo جارٍ تشغيل السيرفر...
  start "متجر ماركة - السيرفر" "%~dp0run_server.bat"
) else (
  echo السيرفر شغال مسبقاً.
)

rem 2) شغّل نفق Cloudflare ليعطيك رابط https عام
set "CF=%~dp0cloudflared.exe"
if not exist "%CF%" (
  where cloudflared >nul 2>nul
  if not errorlevel 1 set "CF=cloudflared"
)
if not exist "%CF%" (
  echo.
  echo ما لقيت cloudflared.exe
  echo نزّله من: https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/
  echo وضعه داخل مجلد market-app وبعدين شغّل الملف هذا again.
  pause
  exit /b
)

echo.
echo جارٍ إنشاء رابط عام... انسخ الرابط اللي بيطلع (https://....trycloudflare.com)
echo ولا تغلق النافذة هذه ولا نافذة السيرفر.
echo.
"%CF%" tunnel --url http://localhost:5000
pause
