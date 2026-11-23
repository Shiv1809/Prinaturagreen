@echo off
title Pinatura Green Live E-Commerce Server
echo ========================================================
echo   Starting Pinatura Green Anti-Gravity E-Commerce Store
echo ========================================================
echo Storefront:   http://localhost:5000
echo Admin Portal: http://localhost:5000/admin (admin@pinaturagreen.com / admin123)
echo.
cd /d "%~dp0"
python server.py
pause
