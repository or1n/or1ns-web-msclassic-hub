@echo off
title MSClassic Hub
cd /d "%~dp0"
if /i not "%~1"=="/noopen" start "" http://127.0.0.1:8770/sin-funding/planner.html
node server.mjs
pause
