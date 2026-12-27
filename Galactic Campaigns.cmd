@echo off
rem Galactic War fork (GPL-3.0-or-later): starts the launcher (war/launcher.mjs)
title Galactic Campaigns
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Galactic Campaigns needs Node.js 24 or newer: https://nodejs.org
  pause
  exit /b 1
)
node war\launcher.mjs %*
if errorlevel 1 pause
