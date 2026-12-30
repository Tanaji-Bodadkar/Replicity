# Replicity Argus V3 — Implementation plan (task list)

Design and order of work: `docs/03_IMPLEMENTATION_PLAN.md`. Audit: `docs/01_SYSTEM_AUDIT.md`,
`docs/02_CALCULATION_INVENTORY.md`, `docs/04_UI_UX_AUDIT.md`. Live status: `IMPLEMENTATION_STATUS.md`.

| Task | Title | Main files |
|---|---|---|
| ARG-001 | Existing system audit | docs/01_SYSTEM_AUDIT.md |
| ARG-002 | Calculation inventory | app/modules/explain/lib/metrics/registry.js → docs/02_CALCULATION_INVENTORY.md (generated) |
| ARG-003 | Project Manager redesign | app/modules/home/ui/home.js, app/core/lib/projects.js, app/main.js |
| ARG-004 | Guided project creation wizard | app/js/wizard.js |
| ARG-005 | Interactive study area selection | app/js/wizard.js, app/modules/places/ui/aoieditor.js |
| ARG-006 | Drag-and-drop geographic import | app/src/geoimport.js, app/js/wizard.js, app/main.js |
| ARG-007 | Interactive date selection | app/js/calendar.js, app/js/wizard.js |
| ARG-008 | Weekday selection and excluded dates | app/core/lib/schedule.js, app/js/calendar.js |
| ARG-009 | Time window scheduling | app/core/lib/schedule.js, app/js/wizard.js |
| ARG-010 | Interactive scheduling timeline | app/js/timeline.js |
| ARG-011 | Persistent scheduling engine | app/src/planrunner.js, app/modules/trafficmap/lib/capture.js, app/main.js, app/js/schedview.js |
| ARG-012 | Collection settings and project summary | app/js/wizard.js |
| ARG-013 | Beginner-friendly interface | app/js/v3views.js (guided mode, page guidance, tour) |
| ARG-014 | Analysis dashboard improvements | app/modules/dashboard/ui/dashboard.js, app/core/ui/app.js (rail) |
| ARG-015 | Metric explainability system | app/modules/explain/ui/explain.js, registry |
| ARG-016 | Interactive calculation explorer | app/modules/explain/lib/explain.js, app/modules/explain/ui/explain.js |
| ARG-017 | Centralized metric registry | app/modules/explain/lib/metrics/registry.js |
| ARG-018 | Scientific methodology and references | registry references, Methodology screen, docs/METHODOLOGY_REFERENCE_REGISTER.md |
| ARG-019 | Automatic result interpretation | app/modules/explain/lib/interpret.js, dashboard card |
| ARG-020 | Data quality assessment | app/src/dataquality.js, Data Quality screen |
| ARG-021 | User and methodology manuals | docs/manuals/*.md → DOCX/PDF |
| ARG-022 | Developer documentation | docs/manuals/DEVELOPER_MANUAL.md |
| ARG-023 | Performance optimization | measurements in TEST_RESULTS.md |
| ARG-024 | Cross-platform compatibility | path handling, time zones, review |
| ARG-025 | Testing and regression verification | test/unit/v3-*.test.js, test/e2e/run-e2e-v3.js |
| ARG-026 | Final integration and merge preparation | MERGE_NOTES.md, CHANGELOG.md |
