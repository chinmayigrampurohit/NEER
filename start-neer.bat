@echo off
title Neer - Bengaluru Drainage Platform
cd /d "%~dp0"
echo Starting Neer Bengaluru server on http://localhost:3000 ...
start "" "http://localhost:3000"
node neer-server.js
pause
