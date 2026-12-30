@echo off
rem Sets ARGUS up on Windows 10/11: double-click this file once after extracting the ZIP, and again after an update.
rem Options: --yes  --no-shortcut  --dev  --force  --uninstall   (explained in README.md)
setlocal
title ARGUS setup
if not exist "%~dp0setup.ps1" goto :notextracted
"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -ExecutionPolicy Bypass -File "%~dp0setup.ps1" %*
set "CODE=%ERRORLEVEL%"
echo.
if not "%CODE%"=="0" echo Setup did NOT finish. The reason is shown above.
goto :end
:notextracted
echo ARGUS has to be extracted first.
echo Close this window, right-click the ZIP file, choose "Extract All",
echo and double-click setup.bat in the extracted folder.
set "CODE=1"
:end
if not "%ARGUS_NO_PAUSE%"=="1" pause
exit /b %CODE%
