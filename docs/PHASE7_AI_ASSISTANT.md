# Phase 7 — evidence-grounded dashboard assistant

**Status:** Dashboard chat and backend evidence endpoint implemented; external LLM is optional

## What it does

- The dashboard sends the user's question, the currently displayed structured TomTom segment reading (if present), and calculated OSM route distance candidates (if present) to `POST /assistant/ask`.
- The API validates and limits the evidence fields, then returns an answer, the evidence facts, mode, and any limitations.
- With no model configured, a deterministic evidence summary is returned. With an LLM configured, the API sends only the question and curated traffic/route fields to an OpenAI-compatible Chat Completions endpoint. Provider credentials remain in the API process; they are never sent to the browser.
- The system prompt requires the LLM to use supplied evidence, not make up numerical forecasts, travel times, causes, or historical comparisons. The UI displays the evidence facts and identifies whether an LLM or deterministic fallback answered.

## Configure an LLM (optional)

Add these variables to `apps/api/.env` and restart the API:

```dotenv
LLM_API_KEY=your-provider-key
LLM_MODEL=your-provider-model-name
# Optional; defaults to the OpenAI Chat Completions URL.
LLM_API_BASE_URL=https://api.openai.com/v1/chat/completions
```

The service uses standard bearer-key Chat Completions. For an OpenAI-compatible provider, set its compatible endpoint and model name. If either the key or model is missing, or the provider request fails, the dashboard falls back to the deterministic evidence summary. Do not commit `.env` or put provider credentials in the web app.

## Current evidence limits

- The TomTom response is still the latest reading for one selected road segment and is transient; no historical snapshots are retained by the Phase 5 polling flow.
- Route candidates currently contain OSM distance and mapped-link count, not per-link traffic forecasts. The assistant must not call those a fastest route or provide an ETA.
- The Phase 6 benchmark forecast artifacts are California freeway benchmarks. The assistant does not apply them to arbitrary locations or claim they are local predictions.
- There is not yet a history store, time-window query, multi-segment traffic summary, or local forecast evidence retrieval. Questions needing those inputs should get an insufficient-evidence answer.
- When an LLM is configured, the question and selected structured traffic/route evidence are sent to that provider. The current payload excludes GPS coordinates and location names.

## API example

```json
{
  "question": "Why is congestion high?",
  "live_reading": {
    "current_speed_kmh": 18,
    "free_flow_speed_kmh": 42,
    "congestion_index": 57,
    "congestion_level": "moderate",
    "confidence": 0.8,
    "road_closure": false,
    "fetched_at": "2026-12-12T10:00:00Z"
  },
  "routes": []
}
```

The answer can state that speed is below the free-flow reference; it cannot infer why the slowdown happened.
