# Phase 5 — live location and traffic integration

**Project:** Replicity — location-independent traffic prediction and forecasting  
**Status:** Single-segment live read and ten-minute in-page refresh implemented  
**Prepared:** 12 December 2026

## What Phase 5 adds

- The existing browser location permission, map-place search, selected map point, and saved monitoring-location flow remain the inputs. GPS is only used after the user selects **Use my location**.
- `GET /traffic/flow-segment?lat=...&lon=...` is a backend TomTom adapter for the Flow Segment Data API. It returns the nearest segment's speed, free-flow speed, travel times, confidence, closure status, road geometry, and a transparent speed-ratio congestion score.
- The dashboard queries the selected point immediately, draws that segment, and replaces the current in-memory reading every ten minutes while the page stays open. The API response sets `Cache-Control: no-store`.
- The provider key stays server-side as `TOMTOM_API_KEY`. It is not sent to the browser.

TomTom documents Flow Segment Data as the nearest road fragment to the supplied coordinate and returns current/free-flow speeds, travel times, confidence, closure state, and segment coordinates. See the [Flow Segment Data API reference](https://docs.tomtom.com/traffic-api/documentation/tomtom-maps/v1/traffic-flow/flow-segment-data).

## Enable it

Add the TomTom Traffic API key to `apps/api/.env` without quotes:

```dotenv
TOMTOM_API_KEY=your_key_here
```

Restart the API. The browser then polls for the point the user selected. If a key is not configured or the account does not include Flow Segment Data, the dashboard reports that instead of showing fabricated readings.

The API can be called directly for a point:

```text
http://127.0.0.1:8000/traffic/flow-segment?lat=19.9975&lon=73.7898
```

## Current scope and data handling

- Each request observes **one nearest road segment**. It does not measure every road in a city. Clicking or choosing another location changes the sampled segment; this is not a complete area-wide traffic feed.
- Each successful response is returned for display and used for the current speed-ratio calculation. Previous readings are replaced in browser memory and are **not written** to the snapshots database, training datasets, or local storage.
- The API response's `fetched_at` is when Replicity requested the live result; it is not a timestamp supplied by TomTom for the underlying traffic sample.
- TomTom API documentation and account-specific terms can change. This phase keeps live results ephemeral; enable a persistent archive or use these results for training only after confirming that the specific product/account license permits retention and historical analysis. The latest published [TomTom terms](https://www.tomtom.com/en-gb/legal/third-party-product-terms/) identify the permitted-use conditions; check any additional terms shown in the API account.
- The benchmark XGBoost models are not used to convert this single current reading into a future forecast. Local, multi-road history is still needed before a local forecast is supported.

## Remaining work before Phase 6

1. Choose a defined set of sample points or route links if area-wide coverage is needed; a single click point only returns one segment.
2. Confirm allowed retention/training use for the exact TomTom API product attached to the API key. If not permitted, keep TomTom for display and use separately licensed or user-owned GPS observations for training.
3. Once local historical and permitted live observations are available, calibrate and evaluate a location-specific forecast, then combine it with route geometry for predicted journey times.
