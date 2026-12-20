@echo off
title Aetheris - dev mode
cd /d "%~dp0"
echo.
echo  Aetheris dev mode
echo  -----------------
echo  Screen changes update live. Backend (Rust) changes rebuild and relaunch automatically.
echo  Close the app window or press Ctrl+C here to stop.
echo.
where node >nul 2>nul || (echo [!] Node.js not found. Install it from https://nodejs.org then run this again. & pause & exit /b 1)
where cargo >nul 2>nul || (echo [!] Rust not found. Install it from https://rustup.rs then run this again. & pause & exit /b 1)
echo Installing / updating packages...
call npm install || (echo [!] npm install failed. & pause & exit /b 1)
echo Starting Aetheris (first start compiles the backend, this can take a few minutes)...
call npm run tauri dev
echo.
echo Dev mode stopped.
pause
