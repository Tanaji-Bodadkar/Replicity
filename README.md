# Replicity TrafficAI

A local traffic intelligence prototype combining an OpenStreetMap road network, timestamped observations, image-based candidate detection, historical playback, baseline forecasting, and a database-grounded assistant.

## Data and model limits

- The dashboard starts with clearly labeled synthetic sample observations so the screens work before real traffic data is connected.
- Road geometry can be extracted from OpenStreetMap for a selected place. OSM geometry alone does not contain live traffic speeds.
- Uploaded images can be analyzed with OpenCV. Color components are candidates, not verified road traffic readings. Road matching requires the exact image viewport bounds.
- Forecasts are same-weekday/time historical averages with 15, 30, 45, and 60 minute horizons. They need enough repeated data and do not claim calibrated confidence.
- The assistant queries the SQLite records first. An LLM is optional and receives only retrieved evidence; set `LLM_API_KEY`, `LLM_MODEL`, and optionally `LLM_BASE_URL` in `apps/api/.env` to enable it.
- A TomTom key is optional for the existing live flow overlay. Provider terms and retention rules apply to any data you store.

## Quick start on Windows

From the repository root (`E:\Replicity`), run:

```powershell
.\run.bat
```

The script creates a root `.venv`, installs the API/GIS/vision/test dependencies, writes a local `.env` with a random secret only if one does not already exist, starts the API and Vite in separate terminals, and opens the dashboard at <http://127.0.0.1:5173>.

Prerequisites: Python 3.12, Node.js with npm, and network access for the first dependency install, Leaflet, and map tiles. The initial install may take a few minutes because the optional GIS libraries are included.

## Manual start

Terminal 1, from `E:\Replicity`:

```powershell
py -3.12 -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -e ".\apps\api[geo,vision,test]"
$env:SECRET_KEY = python -c "import secrets; print(secrets.token_urlsafe(48))"
```

Then start the backend:

```powershell
Set-Location apps\api
python -m uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
```

Terminal 2:

```powershell
Set-Location E:\Replicity\apps\web
npm ci
npm run dev -- --host 127.0.0.1
```

The first API start initializes SQLite and seeds labeled sample history. The database file is `apps/api/transport.db`.

## Optional configuration

Copy `apps/api/.env.example` to `apps/api/.env` and set only the providers you want. Never commit `.env` or paste API keys into chat. The app remains usable without an LLM or TomTom key, using stored data and the OSM/CARTO basemaps.

## API and checks

- API docs: <http://127.0.0.1:8000/docs>
- Health: <http://127.0.0.1:8000/health>
- Traffic endpoints: `/api/roads`, `/api/traffic/current`, `/api/traffic/history`, `/api/traffic/compare`, `/api/snapshots`, `/api/predictions`, `/api/assistant/chat`.
- Extract roads: `POST /api/roads/extract` with `{"location":"Pune, Maharashtra, India","distance_m":2000}`. This queries OpenStreetMap and requires GIS dependencies and network access.
- Run tests from `apps/api`: `python -m pytest -q`.
- Build frontend from `apps/web`: `npm run build`.

Uploaded images are stored in `TrafficAI/data/snapshots/`; local OSM extraction outputs and caches are ignored by Git.
