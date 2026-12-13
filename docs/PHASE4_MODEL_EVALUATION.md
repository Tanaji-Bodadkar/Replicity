# Phase 4 — benchmark forecasting and evaluation

**Project:** Replicity — location-independent traffic prediction and forecasting  
**Status:** Benchmark training and evaluation complete; review before Phase 5  
**Prepared:** 12 December 2026

## Reproduce

From the repository root, install the optional model dependency and run:

```powershell
python -m pip install -e ".\apps\api[ml]"
python .\scripts\train_benchmarks.py
python .\scripts\evaluate_transfer.py
```

The scripts use the Phase 2 Parquet data and its chronological split manifests. Models, model cards, and metrics are generated under `data/processed/model_artifacts/` (ignored by version control).

## Method

- Forecast average sensor speed at 15, 30, and 60 minutes: 3, 6, or 12 steps on the five-minute series.
- Compare persistence, a per-sensor time-of-week mean using training observations only, and a pooled XGBoost regressor.
- XGBoost uses current speed, 5/15/30/60-minute lag speeds, and known target-time calendar features. Missing lag features are retained as null for XGBoost's missing-value handling.
- Train target timestamps remain inside the training period. Validation target timestamps select the stopping iteration; test target timestamps are held out. Test scoring requires both an observed target and observed current speed; zero sentinels stay masked.
- Cap model fitting at 250,000 sampled rows per dataset/horizon and validation at 60,000. Each test row is scored when eligible.
- Speeds and errors are reported in km/h. The 60-minute model predicts directly from the forecast origin; it is not a recursively chained forecast.

## Held-out test results

Lower is better. Each cell is `MAE / RMSE` in km/h, over the same eligible test observations for its dataset and horizon.

| Benchmark | Horizon | Persistence | Train-only time-of-week mean | XGBoost |
|---|---:|---:|---:|---:|
| METR-LA | 15 min | 5.57 / 10.15 | 6.71 / 12.58 | **5.11 / 9.21** |
| METR-LA | 30 min | 6.67 / 12.74 | 6.71 / 12.57 | **6.28 / 11.22** |
| METR-LA | 60 min | 8.54 / 16.44 | **6.71 / 12.57** | 7.89 / 13.61 |
| PEMS-BAY | 15 min | 2.56 / 5.45 | 4.23 / 8.41 | **2.38 / 4.88** |
| PEMS-BAY | 30 min | 3.50 / 7.97 | 4.23 / 8.41 | **3.18 / 6.72** |
| PEMS-BAY | 60 min | 4.91 / 11.27 | 4.23 / **8.41** | **4.15** / 8.49 |

The pooled model improves both errors against persistence for the 15- and 30-minute in-network tests. At 60 minutes, the time-of-week average is better on METR-LA and has lower RMSE than XGBoost on PEMS-BAY. This is a mixed benchmark result; it does not justify replacing the baseline at every horizon.

## Zero-shot network transfer

The saved XGBoost model was evaluated directly on the other California benchmark without retraining there. It did not reliably improve on the target network's persistence baseline: it was worse in five of the six target/horizon combinations and slightly better only for a 60-minute METR-LA transfer (MAE 8.42 vs 8.54 km/h), while the METR-LA training-only time-of-week baseline remained better at 6.71 km/h. This warns against assuming training on one sensor network transfers to another, and the two datasets do not establish performance in India or arbitrary locations.

Full per-horizon/split results are in `metrics.csv` and `metrics.json`; the transfer table is in `transfer_metrics.csv` and `transfer_metrics.json`. `METR-LA/model_card.json` and `PEMS-BAY/model_card.json` record each model's inputs, training caps, and limitations. The six trained model files are JSON under their respective directories.

## Use and limitations

- These are benchmark-only models trained on historic California freeway speeds. They are research artifacts, not deployed/live forecasts for your location.
- They do not use sensor ID, road graph, OSM matching, weather, local GPS, or a live traffic provider. There is no validation for Indian mixed traffic or urban roads.
- Prediction quality is not uniform across horizons; the 60-minute time-of-week baseline remains stronger in some cases.
- No route travel-time estimate is produced from the models yet. That requires joining forecasts to road segments and evaluating route-level error.
- The model files are not loaded by the dashboard/API. Live collection and model integration remain later phases.

## Phase 5 gate

Review the baseline-vs-XGBoost and zero-shot transfer results before connecting a live source. Phase 5 should add an authorized live structured traffic provider and link its observations to local OSM road segments; GPS position alone is not a surrounding-road speed measurement.
