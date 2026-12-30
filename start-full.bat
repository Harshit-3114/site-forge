@echo off
title SiteForge (with accounts)
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo Node.js was not found on this PC.
  echo Install Node.js 18 or newer from https://nodejs.org, then run start-full.bat again.
  pause
  exit /b 1
)

echo Starting SiteForge WITH ACCOUNTS at http://localhost:4173 ...
echo ^(Sign up / Log in in the top bar. Data is stored in data\store.json - back it up.^)
start "" http://localhost:4173
node server\app-server.mjs

echo.
echo SiteForge stopped. Press any key to close.
pause >nul
