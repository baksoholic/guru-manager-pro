@echo off
title HRMS Launcher
echo ========================================================
echo       Menjalankan HRMS Guru ^& Pegawai (Lokal)
echo ========================================================
echo Membuka Backend Server (FastAPI)...
start "HRMS Backend (FastAPI)" cmd /k "%~dp0run-backend.bat"

echo Menunggu backend inisialisasi (3 detik)...
timeout /t 3 /nobreak >nul

echo Membuka Frontend Server (React)...
start "HRMS Frontend (React)" cmd /k "%~dp0run-frontend.bat"

echo.
echo ========================================================
echo Kedua server telah dijalankan di jendela terpisah!
echo Backend : http://localhost:8000 (Swagger: /docs)
echo Frontend: http://localhost:3000
echo ========================================================
