@echo off
cd /d "%~dp0server"
python -m pip install -r requirements.txt
python app.py
pause
