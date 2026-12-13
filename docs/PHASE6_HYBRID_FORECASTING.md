# Phase 6 — hybrid forecasting and route-time calculation

**Project:** Replicity — location-independent traffic prediction and forecasting  
**Status:** Benchmark hybrid backtest and calculation APIs implemented; not deployed for arbitrary locations  
**Prepared:** 12 December 2026

## Hybrid method

For each sensor and forecast target time, calculate a typical time-of-week speed from the training period. Adjust that future profile by a validation-calibrated share of the difference between the latest measured speed and its typical speed at the forecast origin:

```text
future speed = typical future speed
             + alpha × (observed current speed − typical current speed)
```

The model estimates `alpha` separately for each benchmark and 15/30/60-minute horizon on the validation period. It also uses the validation absolute-error 90th percentile as a symmetric interval radius. The final test period is not used to fit the profile, alpha, or interval radius. The current speed in the backtest is the held-out observation at the forecast origin, standing in for a live reading.

## Held-out test results

MAE / RMSE in km/h; lower is better.

| Benchmark | Horizon | Persistence | Historical profile | XGBoost | Hybrid profile + live speed |
|---|---:|---:|---:|---:|---:|
| METR-LA | 15 min | 5.57 / 10.15 | 6.71 / 12.58 | **5.11 / 9.21** | 5.51 / 9.35 |
| METR-LA | 30 min | 6.67 / 12.74 | 6.71 / 12.57 | 6.28 / 11.22 | **6.12 / 10.73** |
| METR-LA | 60 min | 8.54 / 16.44 | 6.71 / 12.57 | 7.89 / 13.61 | **6.64 / 11.86** |
| PEMS-BAY | 15 min | 2.56 / 5.45 | 4.23 / 8.41 | **2.38 / 4.88** | 2.49 / 4.84 |
| PEMS-BAY | 30 min | 3.50 / 7.97 | 4.23 / 8.41 | 3.18 / 6.72 | **3.15 / 6.32** |
| PEMS-BAY | 60 min | 4.91 / 11.27 | 4.23 / 8.41 | 4.15 / 8.49 | **3.71 / 7.41** |

The hybrid improves over persistence at all six test horizons. It does not beat XGBoost at 15 minutes. Its test coverage for the nominal 90% intervals is about 89.4–90.2%; intervals are fairly wide (about 10.8–32.7 km/h total width), which is important when interpreting a particular estimate. These are California freeway benchmark results, not local-city evidence.

## API and route calculation

- `POST /forecast/benchmark-hybrid-speed` applies a saved benchmark calibration to caller-supplied historical-current, historical-target, and current-observed speeds. It returns the point estimate, a validation-calibrated interval, the chosen alpha, and an explicit California-benchmark limitation. It does not select a profile for a user's location.
- `POST /forecast/route-time` sums `length_km / forecast_speed_kmh × 60` for a supplied ordered list of road links. It returns a full ETA only when all links have a positive forecast speed; it reports length coverage and withholds the full ETA if any link is unknown or closed.
- These APIs are building blocks. The dashboard's OSM route-candidate call does not yet attach forecasts to every route edge, so it still cannot display a forecast-based ETA for an arbitrary route.

## Reproduce and inspect

Run from the repository root:

```powershell
python .\scripts\evaluate_hybrid.py
```

This reads Phase 2 data and Phase 4 XGBoost artifacts and writes:

- `data/processed/hybrid_artifacts/metrics.csv` and `metrics.json`
- `data/processed/hybrid_artifacts/calibration.json`

Those generated files are excluded from version control. Keep them locally for the benchmark API endpoints; regenerate them after changing the training data or calibration method.

## Local-use limitation

The TomTom adapter from Phase 5 returns one current road segment and replaces the last in-memory reading every ten minutes. It does not retain the sequence needed to create a local time-of-week profile. The benchmark calibration must not be applied to an arbitrary location and presented as a local forecast. Local hybrid predictions require a permitted location-specific traffic history, a matched current segment, sufficient recent speed lags, and a calibrated/evaluated model for that domain. Review the account's provider terms before retaining live results for training.
