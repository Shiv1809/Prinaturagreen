@echo off
title Push Prinatura Repository to GitHub
echo ========================================================
echo   Pushing Prinatura to GitHub:
echo   https://github.com/Shiv1809/Prinaturagreen.git
echo ========================================================
echo.
cd /d "%~dp0"
git push -u origin main
echo.
if %ERRORLEVEL% equ 0 (
    echo [SUCCESS] Successfully pushed all files to GitHub!
) else (
    echo [NOTE] If prompted, please sign in with your GitHub account in the browser or enter your GitHub Personal Access Token.
)
echo.
pause
