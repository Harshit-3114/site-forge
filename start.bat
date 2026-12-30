@echo off
title SiteForge
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo Node.js was not found on this PC.
  echo Install Node.js 18 or newer from https://nodejs.org, then run start.bat again.
  pause
  exit /b 1
)

echo Starting SiteForge at http://localhost:4173 ...
start "" http://localhost:4173
node server.mjs

echo.
echo SiteForge stopped. Press any key to close.
pause >nul
