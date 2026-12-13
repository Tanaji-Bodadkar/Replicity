@echo off
setlocal
cd /d "%~dp0"
set "ROOT=%~dp0"
set "PY=%ROOT%.venv\Scripts\python.exe"

where py >nul 2>nul
if errorlevel 1 (
  set "PY_LAUNCHER=python"
) else (
  set "PY_LAUNCHER=py -3.12"
)

if not exist "%PY%" (
  echo Creating project Python environment...
  %PY_LAUNCHER% -m venv "%ROOT%.venv"
  if errorlevel 1 goto :failed
)

"%PY%" -c "import fastapi, sqlalchemy, osmnx, geopandas, cv2, pytest, PIL" >nul 2>nul
if errorlevel 1 (
  echo Installing backend and GIS/image dependencies...
  "%PY%" -m pip install -e ".\apps\api[geo,vision,test]"
  if errorlevel 1 goto :failed
)

if not exist "%ROOT%apps\api\.env" (
  echo Creating a local .env with a randomly generated secret key...
  "%PY%" -c "from pathlib import Path; import secrets; Path('apps/api/.env').write_text('DATABASE_URL=sqlite:///./transport.db\nSECRET_KEY='+secrets.token_urlsafe(48)+'\n', encoding='utf-8')"
  if errorlevel 1 goto :failed
)

if not exist "%ROOT%apps\web\node_modules" (
  echo Installing frontend dependencies...
  pushd "%ROOT%apps\web"
  call npm ci
  if errorlevel 1 (popd & goto :failed)
  popd
)

echo Starting the FastAPI backend and React dashboard...
start "TrafficAI API" /D "%ROOT%apps\api" cmd /k ""%PY%" -m uvicorn app.main:app --reload --host 127.0.0.1 --port 8000"
start "TrafficAI Dashboard" /D "%ROOT%apps\web" cmd /k "npm run dev -- --host 127.0.0.1"
timeout /t 4 /nobreak >nul
start "" http://127.0.0.1:5173
exit /b 0

:failed
echo Startup failed. Read the error above, then see README.md for manual setup.
pause
exit /b 1
