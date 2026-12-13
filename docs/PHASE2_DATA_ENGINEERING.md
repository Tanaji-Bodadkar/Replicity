# Phase 2 — benchmark data engineering

**Project:** Replicity — location-independent traffic prediction and forecasting  
**Status:** Initial preprocessing complete; ready for review before Phase 3  
**Prepared:** 12 December 2026

## Reproduce the pipeline

From the repository root:

```powershell
python -m pip install -e ".\apps\api[data]"
python .\scripts\preprocess_benchmarks.py
```

The pipeline reads the raw Zenodo CSVs and writes ignored/generated artifacts under `data/processed/`. `summary.json` records the source MD5, units, schema, missingness, cadence, and chronological splits for each dataset.

## Processing rules

- Source columns are sensor identifiers; the first column is the timestamp.
- Source speeds are interpreted as mph and converted to km/h using `km/h = mph × 1.609344`.
- Zero speeds are the benchmark's missing-value sentinel. They are converted to nulls and counted, not treated as measured standstill. This preserves the canonical missing-data mask for later training and scoring. See the DCRNN-format dataset description and [research review of METR-LA/PEMS-BAY missing values](https://link.springer.com/article/10.1007/s10618-022-00903-7).
- Other missing or non-numeric readings remain null. No interpolation, forward fill, or imputation is performed.
- Negative readings and readings above 100 mph are excluded as invalid; none were present in these files.
- Source timestamps are retained as timezone-naive wall times because the CSVs do not encode a timezone. Calendar features are derived from those source values; no conversion to UTC is claimed.
- Splits use chronological row order: 70% train, 10% validation, 20% test. The split manifest indexes target rows; later sequence construction may use preceding context but must never take target labels across a split boundary.
- Any normalization statistics for model inputs must be fitted on training data only. That is deferred to the modeling phase.

## Current audit results

| Dataset | Rows | Sensors | Range in source | Zero sentinel readings | Missing after cleaning | Timestamp cadence |
|---|---:|---:|---|---:|---:|---|
| METR-LA | 34,272 | 207 | 2012-03-01 00:00 through 2012-06-27 23:55 | 575,302 (8.11%) | 8.11% | 5 minutes throughout |
| PEMS-BAY | 52,116 | 325 | 2017-01-01 00:00 through 2017-06-30 23:55 | 521 (0.0031%) | 0.0031% | One wall-clock jump from 01:55 to 03:00 on 12 March; likely daylight-saving transition, since source timezone is not explicit |

No duplicate or out-of-order timestamps were found. The raw numeric cells contain no blank values; missingness is represented by zero in these benchmark files. Therefore METR-LA's 8.11% zeros become nulls, while PEMS-BAY has 521 nulls after cleaning.

## Generated artifacts

Each `data/processed/<dataset>/` contains:

- `speed_kmh.parquet`: timestamp and a km/h speed column per sensor; missing observations are null.
- `time_features.parquet`: source timestamp, minute of day, weekday, weekend flag, and cyclic hour/weekday encodings.
- `sensor_metadata.csv`: sensor identifiers and available PEMS-BAY road/location metadata. Target-derived statistics are kept out of static sensor features to prevent accidental leakage into later models.
- `summary.json`: preprocessing version, source checksum, audit counts, feature list, and split index/timestamp boundaries.

`data/processed/index.json` lists the prepared datasets. The complete arrays are kept out of version control; the raw inputs are still retained in `data/raw/`.

## Review notes and next gate

Phase 2 has established a reproducible clean representation and saved split definitions. The wall-clock jump in PEMS-BAY needs timezone-aware interpretation before constructing elapsed-time lags; do not insert a synthetic hour or mistake it for 12 absent five-minute rows. Sensor-to-road matching and actual feature-window generation are not included yet.

Please review the generated manifests and processing assumptions before Phase 3 (geospatial integration) begins. Training and model evaluation remain in Phase 4.
