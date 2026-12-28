@echo off
rem Starts ARGUS on Windows. This window closes by itself when ARGUS is running.
rem Add --foreground to keep it open and see the messages of ARGUS.
setlocal
title ARGUS
set "NODE=%~dp0.runtime\node\node.exe"
if exist "%NODE%" goto :run
set "NODE="
for %%I in (node.exe) do set "NODE=%%~$PATH:I"
if defined NODE goto :run
echo ARGUS is not set up yet. Double-click setup.bat in this folder first:
echo "%~dp0"
goto :failed
:run
"%NODE%" "%~dp0scripts\launch.js" %*
if not "%ERRORLEVEL%"=="0" goto :failed
exit /b 0
:failed
echo.
if not "%ARGUS_NO_PAUSE%"=="1" pause
exit /b 1
