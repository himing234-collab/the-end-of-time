@echo off
cd /d "%~dp0"
title The End of Time - Local Server

if not exist node_modules (
  echo Installing dependencies...
  call npm install
)

echo Starting local server...
start "The End of Time Server" cmd /k "npm run dev -- --port 4173"
ping 127.0.0.1 -n 5 >nul
start "" "http://localhost:4173/"
exit
