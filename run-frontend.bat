@echo off
title HRMS Frontend (React)
cd /d "%~dp0frontend"

echo ========================================================
echo           HRMS Guru ^& Pegawai - Frontend App
echo ========================================================

if not exist "node_modules" (
    echo [1/2] Menginstall node_modules frontend...
    call npm.cmd install --legacy-peer-deps
)

echo.
echo ========================================================
echo [2/2] Menjalankan server React di http://localhost:3000
echo ========================================================
echo.
call npm.cmd start
if %errorlevel% neq 0 (
    echo.
    echo [ERROR] Server Frontend berhenti.
    pause
)
