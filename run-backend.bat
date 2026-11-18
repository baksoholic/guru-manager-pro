@echo off
title HRMS Backend (FastAPI)
cd /d "%~dp0backend"

echo ========================================================
echo           HRMS Guru ^& Pegawai - Backend Server
echo ========================================================

:: 1. Cek apakah venv sudah terpasang
if exist "venv\Scripts\python.exe" (
    echo [OK] Python venv siap digunakan.
    goto RUN_SERVER
)

:: 2. Jika venv belum ada, cari executable Python yang terinstall
set "PY_CMD="
if exist "%LOCALAPPDATA%\Programs\Python\Python311\python.exe" (
    set "PY_CMD=%LOCALAPPDATA%\Programs\Python\Python311\python.exe"
) else if exist "C:\Program Files\Python311\python.exe" (
    set "PY_CMD=C:\Program Files\Python311\python.exe"
) else (
    where python >nul 2>nul
    if %errorlevel% equ 0 set "PY_CMD=python"
)

if "%PY_CMD%"=="" (
    echo [ERROR] Python 3.11 tidak ditemukan!
    echo Silakan jalankan installer di folder: installers\python-3.11.9-amd64.exe
    pause
    exit /b 1
)

echo [1/3] Membuat virtual environment venv...
"%PY_CMD%" -m venv venv
if %errorlevel% neq 0 (
    echo [ERROR] Gagal membuat venv!
    pause
    exit /b 1
)

echo [2/3] Menginstall dependencies backend...
call venv\Scripts\activate.bat
pip install -r requirements.txt

:RUN_SERVER
echo [1/2] Mengaktifkan environment backend...
call venv\Scripts\activate.bat

echo.
echo ========================================================
echo [Info] Pastikan MongoDB aktif (port 27017)
echo [2/2] Menjalankan server FastAPI di http://localhost:8000
echo       API Docs Swagger: http://localhost:8000/docs
echo ========================================================
echo.
uvicorn server:app --reload --host 0.0.0.0 --port 8000
if %errorlevel% neq 0 (
    echo.
    echo [ERROR] Server Backend berhenti.
    pause
)
