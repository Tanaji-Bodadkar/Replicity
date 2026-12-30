'use strict';
// Column definitions shared by the CSV and XLSX writers, so every format uses the same fields, units
// and data-type labels. k: dataset key, csv: CSV column name, h: header with unit, t: data type,
// fmt: Excel number format, w: preferred column width, v: optional value function (row, meta) -> value.
const O = 'Observed', D = 'Derived', E = 'Estimated', S = 'Setting', MB = 'From Mapbox';

function sevLabel(meta) { return meta.severityLabel || 'slow'; }
const first = (lines, i) => (lines && lines.length && lines[0].length ? lines[0][i === 'start' ? 0 : lines[0].length - 1] : null);
const last = lines => (lines && lines.length ? lines[lines.length - 1][lines[lines.length - 1].length - 1] : null);

const TABLES = {
  captures: {
    title: 'Capture History', csv: 'capture_history', rows: d => d.frames,
    note: m => `One row per snapshot. Pixel figures are traffic-map colour classes${m.studyArea.masked ? ' inside the study area' : ''}; congested lengths are matched to OpenStreetMap roads. Times are the project's local time. A snapshot without any traffic colour is marked "no traffic data": its congestion figures are empty, not zero.`,
    cols: [
      { k: 'label', csv: 'snapshot', h: 'Snapshot', t: O, w: 16, v: r => `${r.weekday} ${+r.date.slice(8)} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][+r.date.slice(5, 7) - 1]} ${r.time}` },
      { k: 'date', csv: 'date', h: 'Date', t: O, fmt: 'date' }, { k: 'time', csv: 'time', h: 'Time (local)', t: O, fmt: 'time' },
      { k: 'weekday', csv: 'weekday', h: 'Weekday', t: O }, { k: 'timestampLocal', csv: 'timestamp_local', h: 'Timestamp (ISO 8601, local)', t: O },
      { k: 'timestampUtc', csv: 'timestamp_utc', h: 'Timestamp (UTC)', t: O }, { k: 'utcOffset', csv: 'utc_offset', h: 'UTC offset', t: D },
      { k: 'provider', csv: 'traffic_source', h: 'Traffic source', t: O }, { k: 'zoom', csv: 'map_zoom', h: 'Map zoom', t: S, fmt: '0' },
      { k: 'missingTiles', csv: 'missing_tiles', h: 'Missing tiles', t: O, fmt: '0' }, { k: 'captureSeconds', csv: 'capture_duration_s', h: 'Capture duration (s)', t: O, fmt: '0.0' },
      { k: 'trafficPx', csv: 'traffic_px', h: 'Traffic pixels', t: O, fmt: '#,##0' }, { k: 'freePx', csv: 'free_flow_px', h: 'Free-flow pixels', t: O, fmt: '#,##0' },
      { k: 'slowPx', csv: 'slow_px', h: 'Slow pixels', t: O, fmt: '#,##0' }, { k: 'heavyPx', csv: 'heavy_px', h: 'Heavy pixels', t: O, fmt: '#,##0' },
      { k: 'severePx', csv: 'severe_px', h: 'Severe pixels', t: O, fmt: '#,##0' },
      { k: 'ci', csv: 'congestion_index', h: 'Congestion index (0–3)', t: D, fmt: '0.000', cf: 'ci' },
      { k: 'slowShare', csv: 'slow_moving_share', h: 'Slow-moving share', t: D, fmt: '0.0%' },
      { k: 'congKm', csv: 'congested_km', h: m => `Congested length, ${sevLabel(m)} or worse (km)`, t: D, fmt: '0.000', cf: 'bar' },
      { k: 'heavyKm', csv: 'heavy_severe_km', h: 'Heavy + severe length (km)', t: D, fmt: '0.000' },
      { k: 'coveredKm', csv: 'road_km_with_traffic', h: 'Road length with traffic colours (km)', t: D, fmt: '0.0' },
      { k: 'spots', csv: 'congested_spots', h: 'Congested spots', t: D, fmt: '0' },
      { k: 'sensitivity', csv: 'detection_sensitivity', h: 'Detection sensitivity', t: S }, { k: 'masked', csv: 'masked_to_study_area', h: 'Masked to study area', t: S },
      { k: 'simulated', csv: 'simulated', h: 'Simulated snapshot', t: S }, { k: 'retry', csv: 'retry', h: 'Retry (0 = on schedule)', t: O, fmt: '0' },
      { k: 'analysedAt', csv: 'analysed_at_utc', h: 'Analysed at (UTC)', t: O }, { k: 'matchedAt', csv: 'road_matched_at_utc', h: 'Road matching at (UTC)', t: O },
      { k: 'noData', csv: 'no_traffic_data', h: 'No traffic data', t: O, v: r => !!r.noData },
    ],
  },
  hotspots: {
    title: 'Congestion Hotspots', csv: 'congestion_hotspots', rows: d => d.hotspots,
    note: () => 'Recurring congestion points: congested spots clustered within 150 m across the selected snapshots. Frequency = share of snapshots with a spot at the location.',
    cols: [
      { k: 'id', csv: 'hotspot_id', h: 'Hotspot', t: D, fmt: '0' }, { k: 'label', csv: 'label', h: 'Location', t: D, w: 34 },
      { k: 'roads', csv: 'roads', h: 'Roads (OSM names)', t: O, w: 30 }, { k: 'junction', csv: 'nearest_junction', h: 'Junction within 150 m', t: D, w: 26 },
      { k: 'lat', csv: 'latitude', h: 'Latitude', t: D, fmt: '0.000000' }, { k: 'lon', csv: 'longitude', h: 'Longitude', t: D, fmt: '0.000000' },
      { k: 'frequency', csv: 'frequency_share', h: 'Frequency (share of snapshots)', t: D, fmt: '0.0%', cf: 'share' },
      { k: 'occurrences', csv: 'snapshots_with_spot', h: 'Snapshots with a spot', t: D, fmt: '0' },
      { k: 'severity', csv: 'severity', h: 'Severity (typical)', t: D, cf: 'sev' }, { k: 'worstSeverity', csv: 'worst_severity', h: 'Severity (worst)', t: D, cf: 'sev' },
      { k: 'meanIndex', csv: 'mean_severity_index', h: 'Mean severity index (1–3)', t: D, fmt: '0.00' }, { k: 'maxIndex', csv: 'max_severity_index', h: 'Max severity index (1–3)', t: D, fmt: '0.00' },
      { k: 'severeShare', csv: 'severe_share', h: 'Share of occurrences severe', t: D, fmt: '0.0%' },
      { k: 'typicalHours', csv: 'typical_hours', h: 'Typical hours (≥ 50 % of snapshots)', t: D, w: 22 },
      { k: 'peakDate', csv: 'peak_date', h: 'Worst date', t: D, fmt: 'date' }, { k: 'peakTime', csv: 'peak_time', h: 'Worst time', t: D, fmt: 'time' },
      { k: 'firstSeen', csv: 'first_seen_local', h: 'First seen (local)', t: D }, { k: 'lastSeen', csv: 'last_seen_local', h: 'Last seen (local)', t: D },
      { k: 'estLengthM', csv: 'est_congested_length_m', h: 'Congested length per occurrence (m, estimated)', t: E, fmt: '0' },
    ],
  },
  corridors: {
    title: 'Road Segment Analysis', csv: 'corridors', rows: d => d.corridors,
    note: m => `Road corridors (OSM ways grouped by road name or reference), ranked by congestion-hours: congested km × hours at ${sevLabel(m)} or worse. Recurrence = share of snapshots with at least 100 m congested. Same figures as the Hotspots screen.`,
    // The first ten CSV columns keep the v0.1 Hotspots CSV names and order.
    cols: [
      { k: 'rank', csv: 'rank', h: 'Rank', t: D, fmt: '0' }, { k: 'name', csv: 'corridor', h: 'Corridor', t: O, w: 34 },
      { k: 'classLabel', csv: 'road_class', h: 'Road class (OSM)', t: O, w: 20 }, { k: 'functional', csv: 'functional_class', h: 'Functional class', t: D },
      { k: 'kmh', csv: 'congestion_km_h', h: 'Congestion (km·h)', t: D, fmt: '0.00', cf: 'bar' }, { k: 'heavyKmh', csv: 'heavy_km_h', h: 'Heavy + severe (km·h)', t: D, fmt: '0.00' },
      { k: 'recurrence', csv: 'recurrence_share', h: 'Recurrence (share of snapshots)', t: D, fmt: '0.0%', cf: 'share' },
      { k: 'peakDate', csv: 'peak_date', h: 'Peak date', t: D, fmt: 'date' }, { k: 'peakTime', csv: 'peak_time', h: 'Peak time', t: D, fmt: 'time' },
      { k: 'peakCongM', csv: 'peak_congested_m', h: 'Congested at peak (m)', t: D, fmt: '#,##0' },
      { k: 'severeKmh', csv: 'severe_km_h', h: 'Severe (km·h)', t: D, fmt: '0.00' }, { k: 'framesCongested', csv: 'snapshots_congested', h: 'Snapshots ≥ 100 m congested', t: D, fmt: '0' },
      { k: 'days', csv: 'days_congested', h: 'Days congested', t: D, fmt: '0' }, { k: 'ways', csv: 'osm_ways', h: 'OSM ways', t: O, fmt: '0' },
      { k: 'maxSeverity', csv: 'max_severity', h: 'Worst class seen', t: D, cf: 'sev' },
      { k: 'worstLat', csv: 'worst_stretch_lat', h: 'Worst stretch latitude', t: D, fmt: '0.000000' }, { k: 'worstLon', csv: 'worst_stretch_lon', h: 'Worst stretch longitude', t: D, fmt: '0.000000' },
      { k: 'osmWayIds', csv: 'osm_way_ids', h: 'OSM way IDs', t: O, w: 30, v: r => r.rids.join(';') },
    ],
  },
  junctions: {
    title: 'Junction Analysis', csv: 'junctions', rows: d => d.junctions,
    note: () => 'Junctions detected from OpenStreetMap (3+ approaches on a collector or higher road, or signal/roundabout controlled). Congested = a congested spot within 150 m in that snapshot.',
    cols: [
      { k: 'id', csv: 'junction_id', h: 'Junction', t: D, fmt: '0' }, { k: 'label', csv: 'name', h: 'Name / roads', t: O, w: 34 },
      { k: 'shape', csv: 'type', h: 'Type', t: D, w: 20 }, { k: 'control', csv: 'control', h: 'Control', t: D, w: 26 },
      { k: 'legs', csv: 'legs', h: 'Approaches', t: D, fmt: '0' }, { k: 'signal', csv: 'signalised', h: 'Signalised', t: O }, { k: 'roundabout', csv: 'roundabout', h: 'Roundabout', t: O },
      { k: 'flyover', csv: 'flyover_above', h: 'Flyover above', t: D }, { k: 'maxRoadClass', csv: 'highest_road_class', h: 'Highest road class', t: O, w: 18 },
      { k: 'hierarchy', csv: 'road_hierarchy', h: 'Road hierarchy', t: O, w: 26 },
      { k: 'lat', csv: 'latitude', h: 'Latitude', t: D, fmt: '0.000000' }, { k: 'lon', csv: 'longitude', h: 'Longitude', t: D, fmt: '0.000000' },
      { k: 'framesCongested', csv: 'snapshots_congested', h: 'Snapshots congested', t: D, fmt: '0', cf: 'bar' },
      { k: 'recurrence', csv: 'recurrence_share', h: 'Recurrence (share of snapshots)', t: D, fmt: '0.0%', cf: 'share' },
      { k: 'spotWeight', csv: 'cumulative_spot_weight', h: 'Cumulative spot weight', t: D, fmt: '#,##0' },
      { k: 'peakDate', csv: 'peak_date', h: 'Worst date', t: D, fmt: 'date' }, { k: 'peakTime', csv: 'peak_time', h: 'Worst time', t: D, fmt: 'time' },
    ],
  },
  hourly: {
    title: 'Hourly Congestion Distribution', csv: 'hourly_distribution', rows: d => d.hourly,
    note: m => `Snapshots grouped by hour of day (all selected days pooled). Congested length at ${sevLabel(m)} or worse. Snapshots = those with traffic data, which the means are taken over.`,
    cols: [
      { k: 'label', csv: 'hour', h: 'Hour of day', t: D }, { k: 'frames', csv: 'snapshots', h: 'Snapshots', t: O, fmt: '0' }, { k: 'days', csv: 'days', h: 'Days', t: O, fmt: '0' },
      { k: 'meanCongKm', csv: 'mean_congested_km', h: 'Mean congested length (km)', t: D, fmt: '0.000', cf: 'bar' }, { k: 'maxCongKm', csv: 'max_congested_km', h: 'Max congested length (km)', t: D, fmt: '0.000' },
      { k: 'meanHeavyKm', csv: 'mean_heavy_severe_km', h: 'Mean heavy + severe (km)', t: D, fmt: '0.000' },
      { k: 'meanCi', csv: 'mean_congestion_index', h: 'Mean congestion index', t: D, fmt: '0.000', cf: 'ci' }, { k: 'meanSlowShare', csv: 'mean_slow_share', h: 'Mean slow-moving share', t: D, fmt: '0.0%' },
      { k: 'meanSpots', csv: 'mean_spots', h: 'Mean congested spots', t: D, fmt: '0.0' }, { k: 'congKmh', csv: 'congestion_km_h', h: 'Congestion (km·h)', t: D, fmt: '0.00' },
      { k: 'noData', csv: 'snapshots_without_traffic_data', h: 'Snapshots without traffic data', t: O, fmt: '0' },
    ],
  },
  daily: {
    title: 'Daily Congestion Distribution', csv: 'daily_distribution', rows: d => d.daily,
    note: () => 'One row per day. Snapshots = those with traffic data, which the means are taken over. Completeness = planned snapshots that were taken ÷ snapshots planned for that day, from the history of the captures (days captured with Argus 2.6 or earlier: estimated from the project\'s daily schedule); empty when nothing was planned.',
    cols: [
      { k: 'date', csv: 'date', h: 'Date', t: O, fmt: 'date' }, { k: 'weekday', csv: 'weekday', h: 'Weekday', t: O },
      { k: 'frames', csv: 'snapshots', h: 'Snapshots', t: O, fmt: '0' }, { k: 'first', csv: 'first_time', h: 'First', t: O, fmt: 'time' }, { k: 'last', csv: 'last_time', h: 'Last', t: O, fmt: 'time' },
      { k: 'completeness', csv: 'completeness', h: 'Capture completeness', t: E, fmt: '0%' },
      { k: 'meanCongKm', csv: 'mean_congested_km', h: 'Mean congested length (km)', t: D, fmt: '0.000', cf: 'bar' }, { k: 'maxCongKm', csv: 'max_congested_km', h: 'Max congested length (km)', t: D, fmt: '0.000' },
      { k: 'peakTime', csv: 'peak_time', h: 'Peak time', t: D, fmt: 'time' }, { k: 'meanCi', csv: 'mean_congestion_index', h: 'Mean congestion index', t: D, fmt: '0.000', cf: 'ci' },
      { k: 'maxCi', csv: 'max_congestion_index', h: 'Max congestion index', t: D, fmt: '0.000' }, { k: 'meanSpots', csv: 'mean_spots', h: 'Mean congested spots', t: D, fmt: '0.0' },
      { k: 'congKmh', csv: 'congestion_km_h', h: 'Congestion (km·h)', t: D, fmt: '0.00' },
      { k: 'planned', csv: 'snapshots_planned', h: 'Snapshots planned', t: O, fmt: '0' }, { k: 'onPlan', csv: 'planned_snapshots_taken', h: 'Planned snapshots taken', t: O, fmt: '0' },
      { k: 'noData', csv: 'snapshots_without_traffic_data', h: 'Snapshots without traffic data', t: O, fmt: '0' },
    ],
  },
  peaks: {
    title: 'Peak Period Analysis', csv: 'peak_periods', rows: d => d.peaks,
    note: () => 'Standard windows as on the Hotspots screen (AM peak 08:00–11:00, midday 11:00–16:00, PM peak 17:00–21:00) and the observed peak hour: the 60-minute window with the highest mean congestion.',
    cols: [
      { k: 'period', csv: 'period', h: 'Period', t: D, w: 22 }, { k: 'kind', csv: 'definition', h: 'Definition', t: D, w: 22 },
      { k: 'from', csv: 'from', h: 'From', t: S, fmt: 'time' }, { k: 'to', csv: 'to', h: 'To', t: S, fmt: 'time' },
      { k: 'frames', csv: 'snapshots', h: 'Snapshots', t: O, fmt: '0' }, { k: 'days', csv: 'days', h: 'Days', t: O, fmt: '0' },
      { k: 'meanCongKm', csv: 'mean_congested_km', h: 'Mean congested length (km)', t: D, fmt: '0.000', cf: 'bar' }, { k: 'maxCongKm', csv: 'max_congested_km', h: 'Max congested length (km)', t: D, fmt: '0.000' },
      { k: 'meanCi', csv: 'mean_congestion_index', h: 'Mean congestion index', t: D, fmt: '0.000', cf: 'ci' }, { k: 'meanSpots', csv: 'mean_spots', h: 'Mean congested spots', t: D, fmt: '0.0' },
      { k: 'congKmh', csv: 'congestion_km_h', h: 'Congestion (km·h)', t: D, fmt: '0.00' }, { k: 'topCorridors', csv: 'top_corridors', h: 'Most congested corridors', t: D, w: 50 },
    ],
  },
  roadSegments: {
    title: 'Road Network Segments', csv: 'road_segments', rows: d => d.roadSegments,
    note: () => 'OpenStreetMap ways (tertiary and above, plus any minor street that carried congestion) inside the area, with OSM attributes and congestion statistics. Frequency = share of snapshots with at least 40 m congested.',
    cols: [
      { k: 'osmWayId', csv: 'osm_way_id', h: 'OSM way ID', t: O, fmt: '0' }, { k: 'name', csv: 'name', h: 'Name', t: O, w: 28 }, { k: 'ref', csv: 'ref', h: 'Ref', t: O },
      { k: 'hw', csv: 'highway', h: 'OSM highway tag', t: O }, { k: 'classLabel', csv: 'road_class', h: 'Road class', t: O, w: 20 }, { k: 'functional', csv: 'functional_class', h: 'Functional class', t: D },
      { k: 'lanes', csv: 'lanes', h: 'Lanes (OSM)', t: O }, { k: 'oneway', csv: 'oneway', h: 'One-way', t: O }, { k: 'divided', csv: 'divided', h: 'Divided (derived)', t: D },
      { k: 'maxspeed', csv: 'maxspeed_tag', h: 'Speed limit tag (OSM)', t: O }, { k: 'surface', csv: 'surface', h: 'Surface', t: O }, { k: 'bridge', csv: 'bridge', h: 'Bridge', t: O },
      { k: 'lengthM', csv: 'length_m', h: 'Length (m)', t: D, fmt: '#,##0' }, { k: 'insideM', csv: 'length_in_area_m', h: 'Length in area (m)', t: D, fmt: '#,##0' },
      { k: 'framesCongested', csv: 'snapshots_congested', h: 'Snapshots ≥ 40 m congested', t: D, fmt: '0' },
      { k: 'frequency', csv: 'congestion_frequency', h: 'Congestion frequency', t: D, fmt: '0.0%', cf: 'share' },
      { k: 'kmh', csv: 'congestion_km_h', h: 'Congestion (km·h)', t: D, fmt: '0.000', cf: 'bar' }, { k: 'heavyKmh', csv: 'heavy_km_h', h: 'Heavy + severe (km·h)', t: D, fmt: '0.000' },
      { k: 'maxSeverity', csv: 'max_severity', h: 'Worst class seen', t: D, cf: 'sev' },
      { k: 'peakDate', csv: 'peak_date', h: 'Peak date', t: D, fmt: 'date' }, { k: 'peakTime', csv: 'peak_time', h: 'Peak time', t: D, fmt: 'time' },
      { k: 'startLat', csv: 'start_lat', h: 'Start latitude', t: O, fmt: '0.000000', v: r => { const p = first(r.lines, 'start'); return p && p[1]; } },
      { k: 'startLon', csv: 'start_lon', h: 'Start longitude', t: O, fmt: '0.000000', v: r => { const p = first(r.lines, 'start'); return p && p[0]; } },
      { k: 'endLat', csv: 'end_lat', h: 'End latitude', t: O, fmt: '0.000000', v: r => { const p = last(r.lines); return p && p[1]; } },
      { k: 'endLon', csv: 'end_lon', h: 'End longitude', t: O, fmt: '0.000000', v: r => { const p = last(r.lines); return p && p[0]; } },
    ],
  },
  recurring: {
    title: 'Recurring Congested Stretches', csv: 'recurring_stretches', rows: d => d.recurring,
    note: () => 'Stretches of road (20 m bins) congested in at least 5 % of the selected snapshots.',
    cols: [
      { k: 'road', csv: 'road', h: 'Road', t: O, w: 28 }, { k: 'rid', csv: 'osm_way_id', h: 'OSM way ID', t: O, fmt: '0' }, { k: 'classLabel', csv: 'road_class', h: 'Road class', t: O },
      { k: 'share', csv: 'share_of_snapshots', h: 'Share of snapshots congested', t: D, fmt: '0.0%', cf: 'share' },
      { k: 'fromM', csv: 'from_m', h: 'From (m along way)', t: D, fmt: '0' }, { k: 'toM', csv: 'to_m', h: 'To (m along way)', t: D, fmt: '0' }, { k: 'lengthM', csv: 'length_m', h: 'Length (m)', t: D, fmt: '0' },
      { k: 'startLat', csv: 'start_lat', h: 'Start latitude', t: D, fmt: '0.000000', v: r => r.geometry[0][1] }, { k: 'startLon', csv: 'start_lon', h: 'Start longitude', t: D, fmt: '0.000000', v: r => r.geometry[0][0] },
      { k: 'endLat', csv: 'end_lat', h: 'End latitude', t: D, fmt: '0.000000', v: r => r.geometry[r.geometry.length - 1][1] }, { k: 'endLon', csv: 'end_lon', h: 'End longitude', t: D, fmt: '0.000000', v: r => r.geometry[r.geometry.length - 1][0] },
    ],
  },
  stretches: {
    title: 'Congested Stretches by Snapshot', csv: 'congested_stretches', rows: d => d.stretches,
    note: m => `Every congested stretch (${sevLabel(m)} or worse, at least 40 m) in every selected snapshot, matched to OSM ways.`,
    cols: [
      { k: 'date', csv: 'date', h: 'Date', t: O, fmt: 'date' }, { k: 'time', csv: 'time', h: 'Time (local)', t: O, fmt: 'time' },
      { k: 'timestampLocal', csv: 'timestamp_local', h: 'Timestamp (ISO 8601, local)', t: O }, { k: 'timestampUtc', csv: 'timestamp_utc', h: 'Timestamp (UTC)', t: O },
      { k: 'road', csv: 'road', h: 'Road', t: O }, { k: 'rid', csv: 'osm_way_id', h: 'OSM way ID', t: O, fmt: '0' }, { k: 'hw', csv: 'highway', h: 'OSM highway tag', t: O },
      { k: 'severity', csv: 'severity', h: 'Severity (worst along stretch)', t: D, cf: 'sev' },
      { k: 'fromM', csv: 'from_m', h: 'From (m along way)', t: D, fmt: '0' }, { k: 'toM', csv: 'to_m', h: 'To (m along way)', t: D, fmt: '0' }, { k: 'lengthM', csv: 'length_m', h: 'Length (m)', t: D, fmt: '0' },
      { k: 'startLat', csv: 'start_lat', h: 'Start latitude', t: D, fmt: '0.000000', v: r => r.geometry[0][1] }, { k: 'startLon', csv: 'start_lon', h: 'Start longitude', t: D, fmt: '0.000000', v: r => r.geometry[0][0] },
      { k: 'endLat', csv: 'end_lat', h: 'End latitude', t: D, fmt: '0.000000', v: r => r.geometry[r.geometry.length - 1][1] }, { k: 'endLon', csv: 'end_lon', h: 'End longitude', t: D, fmt: '0.000000', v: r => r.geometry[r.geometry.length - 1][0] },
    ],
  },
  vertices: {
    title: 'Study Area Coordinates', csv: 'study_area_vertices', rows: d => d.studyArea.vertices,
    note: () => 'Boundary vertices in WGS84 (EPSG:4326) decimal degrees. Each ring is closed (the first vertex repeats implicitly).',
    cols: [
      { k: 'polygon', csv: 'polygon', h: 'Polygon', t: S, fmt: '0' }, { k: 'ring', csv: 'ring', h: 'Ring', t: S }, { k: 'vertex', csv: 'vertex', h: 'Vertex', t: S, fmt: '0' },
      { k: 'lat', csv: 'latitude', h: 'Latitude', t: S, fmt: '0.000000' }, { k: 'lon', csv: 'longitude', h: 'Longitude', t: S, fmt: '0.000000' },
    ],
  },
  // ---- ward and link analysis (modules/links/lib/linkanalytics.js; present when the project has an OSM network) ----
  wards: {
    title: 'Ward Congestion', csv: 'ward_congestion', rows: d => d.wards || [],
    note: m => `One row per ward. Only snapshots in which at least ${pct(m.linkSettings, 'wardMinCoverage')} of the ward's analysed road length had traffic colour count (valid ward snapshots); missing data is never counted as free flow. WCI = 100 × severity-weighted share of observed road length (weights ${weights(m.linkSettings)}).`,
    cols: [
      { k: 'rank', csv: 'rank', h: 'Rank (by WCI)', t: D, fmt: '0' }, { k: 'ward_id', csv: 'ward_id', h: 'Ward ID', t: S }, { k: 'name', csv: 'ward_name', h: 'Ward', t: S, w: 26 },
      { k: 'wci', csv: 'ward_congestion_index', h: 'Ward congestion index (0–100)', t: D, fmt: '0.0', cf: 'bar' },
      { k: 'pctCongested', csv: 'congested_share', h: 'Congested share of observed length (slow or worse)', t: D, fmt: '0.0%' },
      { k: 'pctHeavy', csv: 'heavy_share', h: 'Heavy or severe share', t: D, fmt: '0.0%' }, { k: 'pctSevere', csv: 'severe_share', h: 'Severe share', t: D, fmt: '0.0%' },
      { k: 'frequency', csv: 'congestion_frequency', h: m => `Congestion frequency (share of valid snapshots with ≥ ${pct(m.linkSettings, 'wardCongShare')} congested)`, t: D, fmt: '0.0%' },
      { k: 'congestedKm', csv: 'congested_km_mean', h: 'Congested length, mean per valid snapshot (km)', t: D, fmt: '0.000' },
      { k: 'roadKm', csv: 'road_km', h: 'Road length in ward, OSM (km)', t: D, fmt: '0.000' }, { k: 'analysedKm', csv: 'analysed_km', h: 'Analysed road length, observed at least once (km)', t: D, fmt: '0.000' },
      { k: 'coverage', csv: 'coverage', h: 'Coverage (analysed / road length)', t: D, fmt: '0.0%' },
      { k: 'snapshots', csv: 'snapshots', h: 'Snapshots in selection', t: O, fmt: '0' }, { k: 'valid', csv: 'valid_snapshots', h: 'Valid ward snapshots', t: D, fmt: '0' },
      { k: 'peakHour', csv: 'peak_hour', h: 'Peak hour (highest mean congested share)', t: D, v: r => (r.peakHour == null ? null : `${String(r.peakHour).padStart(2, '0')}:00`), fmt: 'time' },
      { k: 'peakDate', csv: 'peak_date', h: 'Worst snapshot: date', t: O, v: r => (r.peak ? r.peak.date : null), fmt: 'date' },
      { k: 'peakTime', csv: 'peak_time', h: 'Worst snapshot: time', t: O, v: r => (r.peak ? `${r.peak.hhmm.slice(0, 2)}:${r.peak.hhmm.slice(2)}` : null), fmt: 'time' },
      { k: 'peakKm', csv: 'peak_congested_km', h: 'Worst snapshot: congested km', t: D, v: r => (r.peak ? r.peak.congestedKm : null), fmt: '0.000' },
      { k: 'spots', csv: 'congested_spots', h: 'Congested spots in the ward (all snapshots)', t: D, fmt: '0' },
      { k: 'links', csv: 'links', h: 'Links (mainly in the ward)', t: D, fmt: '0' }, { k: 'recurringN', csv: 'recurring_links', h: 'Recurring congested links (frequency ≥ 50%)', t: D, v: r => (r.recurring ? r.recurring.length : 0), fmt: '0' },
    ],
  },
  wardHourly: {
    title: 'Ward Hourly Profile', csv: 'ward_hourly_profile', rows: d => (d.wards || []).flatMap(w => w.hourly.map(h => ({ ward_id: w.ward_id, name: w.name, hour: `${String(h.h).padStart(2, '0')}:00`, share: h.share, n: h.n }))),
    note: () => 'Mean congested share of observed road length by hour of day, over valid ward snapshots.',
    cols: [
      { k: 'ward_id', csv: 'ward_id', h: 'Ward ID', t: S }, { k: 'name', csv: 'ward_name', h: 'Ward', t: S, w: 26 }, { k: 'hour', csv: 'hour', h: 'Hour', t: O, fmt: 'time' },
      { k: 'share', csv: 'mean_congested_share', h: 'Mean congested share', t: D, fmt: '0.0%' }, { k: 'n', csv: 'valid_snapshots', h: 'Valid snapshots', t: D, fmt: '0' },
    ],
  },
  links: {
    title: 'Links', csv: 'links', rows: d => d.links || [],
    note: m => `Road links between junctions, derived from OpenStreetMap (stable IDs). A link observation is valid when ≥ ${pct(m.linkSettings, 'linkMinCoverage')} of its length had traffic colour, and congested when ≥ ${pct(m.linkSettings, 'linkCongShare')} of the observed length was slow or worse. Frequency = congested / valid observations. Values come from map colours: not speeds, volumes or travel times.`,
    cols: [
      { k: 'id', csv: 'link_id', h: 'Link ID', t: D }, { k: 'name', csv: 'name', h: 'Road name', t: O, w: 26 }, { k: 'ref', csv: 'ref', h: 'Road number', t: O },
      { k: 'hw', csv: 'osm_highway', h: 'OSM highway class', t: O }, { k: 'functional', csv: 'functional_class', h: 'Functional class', t: D },
      { k: 'dir', csv: 'direction', h: 'Direction (forward = one-way in drawing direction)', t: O }, { k: 'length', csv: 'length_m', h: 'Length (m)', t: D, fmt: '0.0' },
      { k: 'inArea', csv: 'in_study_area_m', h: 'Length in study area (m)', t: D, fmt: '0.0' }, { k: 'ward', csv: 'ward_id', h: 'Ward (most of the length)', t: D },
      { k: 'ways', csv: 'osm_way_ids', h: 'OSM way IDs', t: O, v: r => (r.ways || []).join(';') },
      { k: 'match', csv: 'match_confidence', h: 'Matching confidence (geometry)', t: D }, { k: 'amb', csv: 'ambiguous_share', h: 'Share of length near a parallel road', t: D, fmt: '0.0%' },
      { k: 'seen', csv: 'snapshots_with_colour', h: 'Snapshots with any colour', t: O, fmt: '0' }, { k: 'valid', csv: 'valid_observations', h: 'Valid observations', t: D, fmt: '0' },
      { k: 'cong', csv: 'congested_observations', h: 'Congested observations', t: D, fmt: '0' }, { k: 'freq', csv: 'congestion_frequency', h: 'Congestion frequency', t: D, fmt: '0.0%', cf: 'bar' },
      { k: 'heavyFreq', csv: 'heavy_frequency', h: 'Heavy-or-severe frequency', t: D, fmt: '0.0%' }, { k: 'meanCong', csv: 'mean_congested_share', h: 'Mean congested share', t: D, fmt: '0.0%' },
      { k: 'index', csv: 'congestion_index', h: 'Link congestion index (0–100)', t: D, fmt: '0.0' }, { k: 'coverage', csv: 'mean_coverage', h: 'Mean observed share of length', t: D, fmt: '0.0%' },
      { k: 'congHours', csv: 'congested_hours', h: 'Congested hours (observations × interval)', t: D, fmt: '0.0' },
      { k: 'peakHour', csv: 'peak_hour', h: 'Peak hour', t: D, v: r => (r.peakHour == null ? null : `${String(r.peakHour).padStart(2, '0')}:00`), fmt: 'time' },
      { k: 'peakDate', csv: 'peak_date', h: 'Worst snapshot: date', t: O, v: r => (r.peak ? r.peak.date : null), fmt: 'date' },
      { k: 'peakTime', csv: 'peak_time', h: 'Worst snapshot: time', t: O, v: r => (r.peak ? `${r.peak.hhmm.slice(0, 2)}:${r.peak.hhmm.slice(2)}` : null), fmt: 'time' },
      { k: 'sufficiency', csv: 'observation_sufficiency', h: 'Observation sufficiency', t: D }, { k: 'conf', csv: 'confidence', h: 'Overall confidence', t: D },
      { k: 'excluded', csv: 'excluded', h: 'Excluded by correction', t: S, v: r => !!r.excluded }, { k: 'verified', csv: 'verified', h: 'Matching verified', t: S, v: r => !!r.verified },
    ],
  },
  // Workbook only: the CSV files of travel times are written by modules/traveltimes/lib/ttexport.js.
  travelTimes: {
    title: 'Travel Times', csv: 'subpaths', rows: d => (d.travelTimes ? d.travelTimes.items : []),
    note: () => 'One row per subpath. Mapbox (Directions API, profile driving-traffic) gave the travel time, the typical time and the length of every reading; averages, delays and speeds are calculated by Argus. Typical is not free flow. Failed and missing readings are left out, never counted as zero.',
    cols: [
      { k: 'route', csv: 'route', h: 'Route', t: S }, { k: 'id', csv: 'subpath_id', h: 'Subpath ID', t: S }, { k: 'ref', csv: 'subpath_ref', h: 'Your ID', t: S }, { k: 'name', csv: 'name', h: 'Name', t: S, w: 26 },
      { k: 'from', csv: 'from', h: 'From', t: S, w: 20 }, { k: 'to', csv: 'to', h: 'To', t: S, w: 20 },
      { k: 'n', csv: 'readings', h: 'Valid readings', t: O, fmt: '0' }, { k: 'failed', csv: 'failed', h: 'Failed requests', t: O, fmt: '0' }, { k: 'missed', csv: 'missed', h: 'Readings not taken', t: D, fmt: '0' },
      { k: 'coverage', csv: 'coverage_pct', h: 'Coverage (valid ÷ expected)', t: D, fmt: '0.0%' },
      { k: 'travel', csv: 'mean_travel_time_min', h: 'Average travel time (min)', t: D, fmt: '0.00', cf: 'bar' }, { k: 'typical', csv: 'mean_typical_time_min', h: 'Average typical time (min)', t: D, fmt: '0.00' },
      { k: 'delay', csv: 'mean_delay_min', h: 'Average delay (min)', t: D, fmt: '0.00' }, { k: 'delayPct', csv: 'delay_pct', h: 'Delay (% of the typical time)', t: D, fmt: '0.0' },
      { k: 'speed', csv: 'mean_speed_kmh', h: 'Average speed (km/h)', t: D, fmt: '0.0' }, { k: 'min', csv: 'min_travel_time_min', h: 'Shortest travel time (min)', t: MB, fmt: '0.00' }, { k: 'median', csv: 'median_travel_time_min', h: 'Middle travel time (min)', t: D, fmt: '0.00' },
      { k: 'max', csv: 'max_travel_time_min', h: 'Longest travel time (min)', t: MB, fmt: '0.00' }, { k: 'distM', csv: 'mean_distance_m', h: 'Average route length (m)', t: D, fmt: '0' },
      { k: 'refLengthM', csv: 'reference_length_m', h: 'Your reference length (m)', t: S, fmt: '0' }, { k: 'deviation', csv: 'mean_distance_deviation_pct', h: 'Route length against your reference (%)', t: D, fmt: '0.0' },
      { k: 'slowShare', csv: 'slower_readings_pct', h: m => `Readings at least ${m.slowPct == null ? 25 : m.slowPct}% slower than typical`, t: D, fmt: '0.0%' },
      { k: 'congShare', csv: 'congested_length_pct', h: 'Congested share of the known length', t: D, fmt: '0.0%' },
    ],
  },
};
function pct(s, k) { return s && s[k] != null ? `${Math.round(s[k] * 100)}%` : '–'; }
function weights(s) { const w = (s && s.weights) || {}; return `free ${w[1] ?? 0}, slow ${w[2] ?? 0.4}, heavy ${w[3] ?? 0.75}, severe ${w[4] ?? 1}`; }

// Spatial context as one long table: section, item, value, unit.
function contextRows(d) {
  const c = d.composition;
  const rows = [];
  if (c) {
    for (const x of c.landuse) rows.push({ section: 'Land use (OSM)', item: x.label, value: x.pct / 100, unit: 'share of area', area: x.areaKm2, t: D });
    for (const x of c.landcover) rows.push({ section: 'Land cover (ESA WorldCover 2021)', item: x.label, value: x.pct / 100, unit: 'share of area', area: x.areaKm2, t: D });
    for (const x of c.roads) rows.push({ section: 'Road length by class (OSM)', item: x.classLabel, value: x.km, unit: 'km', area: null, t: D });
    for (const x of c.pois) rows.push({ section: 'Places by category (OSM)', item: x.label, value: x.count, unit: `count (${x.perKm2} per km²)`, area: null, t: O });
    if (c.junctions) for (const [k, v] of Object.entries(c.junctions.byControl)) rows.push({ section: 'Junctions by control', item: k, value: v, unit: 'count', area: null, t: D });
  }
  return rows;
}
const CONTEXT_COLS = [
  { k: 'section', csv: 'section', h: 'Section', t: '', w: 32 }, { k: 'item', csv: 'item', h: 'Class / category', t: '', w: 30 },
  { k: 'value', csv: 'value', h: 'Value', t: D, fmt: '0.000' }, { k: 'unit', csv: 'unit', h: 'Unit', t: '', w: 24 },
  { k: 'area', csv: 'area_km2', h: 'Area (km²)', t: D, fmt: '0.000' }, { k: 't', csv: 'data_type', h: 'Data type', t: '' },
];

function header(col, meta) { return typeof col.h === 'function' ? col.h(meta) : col.h; }
function value(col, row, meta) { return col.v ? col.v(row, meta) : row[col.k]; }

module.exports = { TABLES, CONTEXT_COLS, contextRows, header, value, TYPES: { O, D, E, S, MB } };
