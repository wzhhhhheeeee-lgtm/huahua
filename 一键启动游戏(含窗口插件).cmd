@echo off
cd /d "%~dp0"
node scripts\playWithExtension.mjs
if errorlevel 1 pause
