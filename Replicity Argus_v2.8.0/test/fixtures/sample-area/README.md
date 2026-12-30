# Sample area fixture

`network.json.gz` is the processed OpenStreetMap context (roads, junctions, land use, places) that
Replicity Argus builds for a small study area in central Chhatrapati Sambhajinagar, Maharashtra, India:

- bounding box: south 19.855, west 75.305, north 19.890, east 75.355 (about 5.2 × 3.9 km)
- fetched with the app's own Overpass client (`app/src/osm.js`) on 2026-12-16
- © OpenStreetMap contributors, available under the Open Database Licence (ODbL 1.0),
  https://www.openstreetmap.org/copyright

The integration tests and the sample exports render **simulated** traffic tiles along these real roads
(`test/support/mock-tiles.js`). The traffic in those tests and samples is synthetic and must never be read
as observed congestion.
