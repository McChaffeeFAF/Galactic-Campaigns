@echo off
rem Galactic War fork (GPL-3.0-or-later): starts the launcher (war/launcher.mjs)
rem The ready-to-play download has a Node.js of its own in "node"; otherwise the one installed is used.
title Galactic Campaigns
cd /d "%~dp0"
set "GC_NODE=%~dp0node\node.exe"
if exist "%GC_NODE%" goto start
set "GC_NODE=node"
where node >nul 2>nul
if not errorlevel 1 goto start
echo Galactic Campaigns needs Node.js 24 or newer: https://nodejs.org
echo Or get the ready-to-play download, which has it inside:
echo https://github.com/McChaffeeFAF/Galactic-Campaigns/releases
pause
exit /b 1
:start
"%GC_NODE%" war\launcher.mjs %*
if errorlevel 1 pause
