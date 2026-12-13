import { type FormEvent, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import "./style.css";

declare global { interface Window { L?: any } }

const navItems = ["Dashboard", "Snapshots", "Congestion", "Ask AI", "Data source"];
const baseMapTiles: Record<string, { url: string; attribution: string }> = {
  osm: { url: "https://tile.openstreetmap.org/{z}/{x}/{y}.png", attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>' },
  carto_light: { url: "https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png", attribution: '&copy; OpenStreetMap contributors &copy; <a href="https://carto.com/attributions">CARTO</a>' },
  carto_dark: { url: "https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png", attribution: '&copy; OpenStreetMap contributors &copy; <a href="https://carto.com/attributions">CARTO</a>' },
};
let leafletPromise: Promise<any> | null = null;

function loadLeaflet() {
  if (window.L) return Promise.resolve(window.L);
  if (leafletPromise) return leafletPromise;
  leafletPromise = new Promise((resolve, reject) => {
    if (!document.querySelector("link[data-leaflet]")) {
      const css = document.createElement("link");
      css.rel = "stylesheet";
      css.href = "https://unpkg.com/leaflet@1.9.4/dist/leaflet.css";
      css.dataset.leaflet = "true";
      document.head.appendChild(css);
    }
    const script = document.createElement("script");
    script.src = "https://unpkg.com/leaflet@1.9.4/dist/leaflet.js";
    script.onload = () => window.L ? resolve(window.L) : reject(new Error("Leaflet did not load"));
    script.onerror = () => reject(new Error("Could not load the map library"));
    document.head.appendChild(script);
  });
  return leafletPromise;
}

function App() {
  const mapElement = useRef<HTMLDivElement>(null);
  const map = useRef<any>(null);
  const baseMapLayer = useRef<any>(null);
  const baseMapProviderRef = useRef("osm");
  const marker = useRef<any>(null);
  const routeLayer = useRef<any>(null);
  const trafficRoadLayer = useRef<any>(null);
  const fittedTrafficRoads = useRef(false);
  const liveFlowLayer = useRef<any>(null);
  const autoLocationName = useRef(false);
  const locationNameEdited = useRef(false);
  const geocodeSequence = useRef(0);
  const [active, setActive] = useState("Dashboard");
  const [baseMapProvider, setBaseMapProvider] = useState("osm");
  baseMapProviderRef.current = baseMapProvider;
  const [question, setQuestion] = useState("");
  const [chatMessages, setChatMessages] = useState<Array<{ role: "user" | "assistant"; text: string; source?: string; evidence?: string[] }>>([]);
  const [assistantBusy, setAssistantBusy] = useState(false);
  const [placeQuery, setPlaceQuery] = useState("");
  const [searchStatus, setSearchStatus] = useState("");
  const [locationName, setLocationName] = useState("");
  const [coordinates, setCoordinates] = useState<[number, number] | null>(null);
  const [mapMessage, setMapMessage] = useState("Loading map and checking TomTom traffic…");
  const [trafficReady, setTrafficReady] = useState(false);
  const [saveMessage, setSaveMessage] = useState("");
  const [routeOrigin, setRouteOrigin] = useState("");
  const [routeDestination, setRouteDestination] = useState("");
  const [routeStatus, setRouteStatus] = useState("");
  const [routeOptions, setRouteOptions] = useState<Array<{ route_id: number; distance_km: number; segment_count: number }>>([]);
  const [liveFlow, setLiveFlow] = useState<any>(null);
  const [liveFlowMessage, setLiveFlowMessage] = useState("Choose a point on the map to inspect its nearest road segment.");
  const [liveRefreshSignal, setLiveRefreshSignal] = useState(0);
  const [trafficFeatures, setTrafficFeatures] = useState<any>({ type: "FeatureCollection", features: [] });
  const [snapshots, setSnapshots] = useState<any[]>([]);
  const [snapshotIndex, setSnapshotIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [playbackSpeed, setPlaybackSpeed] = useState(1);
  const [predictions, setPredictions] = useState<any[]>([]);
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [uploadMessage, setUploadMessage] = useState("");
  const [viewportBounds, setViewportBounds] = useState("");
  const [imageRoi, setImageRoi] = useState("");
  const [snapshotDate, setSnapshotDate] = useState(new Date().toISOString().slice(0, 10));
  const [snapshotFrom, setSnapshotFrom] = useState("00:00");
  const [snapshotTo, setSnapshotTo] = useState("23:59");
  const snapshotList = snapshots.filter((item) => {
    const local = new Date(item.captured_at);
    return local.toLocaleDateString("en-CA") === snapshotDate && local.toTimeString().slice(0, 5) >= snapshotFrom && local.toTimeString().slice(0, 5) <= snapshotTo;
  });
  const selectedSnapshot = snapshotList[snapshotIndex] || null;
  const currentRoadFeatures = trafficFeatures.features || [];
  const latestRoadFeatures = currentRoadFeatures.filter((feature: any) => feature.properties?.congestion_level);
  const congestedRoadCount = latestRoadFeatures.filter((feature: any) => (feature.properties?.congestion_index || 0) >= 40).length;
  const averageObservedSpeed = latestRoadFeatures.length
    ? (latestRoadFeatures.reduce((total: number, feature: any) => total + (feature.properties?.traffic_speed_kmh || 0), 0) / latestRoadFeatures.length).toFixed(1)
    : "—";

  async function refreshTrafficAI() {
    try {
      const [roadsResponse, snapshotsResponse, predictionsResponse] = await Promise.all([
        fetch("http://127.0.0.1:8000/api/roads"),
        fetch("http://127.0.0.1:8000/api/snapshots?limit=1000"),
        fetch("http://127.0.0.1:8000/api/predictions"),
      ]);
      if (!roadsResponse.ok || !snapshotsResponse.ok || !predictionsResponse.ok) throw new Error("TrafficAI database endpoints are unavailable");
      const [roads, snapshotResult, predictionResult] = await Promise.all([roadsResponse.json(), snapshotsResponse.json(), predictionsResponse.json()]);
      setTrafficFeatures(roads);
      setSnapshots(snapshotResult.snapshots || []);
      setPredictions(predictionResult.predictions || []);
    } catch (error) {
      setMapMessage(error instanceof Error ? error.message : "Could not load sample traffic data");
    }
  }

  async function resolveLocationName(point: [number, number], fallback: string) {
    const sequence = ++geocodeSequence.current;
    try {
      const params = new URLSearchParams({ lat: String(point[0]), lon: String(point[1]) });
      const response = await fetch(`http://127.0.0.1:8000/locations/reverse-geocode?${params}`);
      if (!response.ok) throw new Error("Reverse geocoding failed");
      const result = await response.json();
      if (sequence === geocodeSequence.current && autoLocationName.current) setLocationName(result.name);
    } catch {
      if (sequence === geocodeSequence.current && autoLocationName.current) setLocationName(fallback);
    }
  }

  useEffect(() => {
    let cancelled = false;
    loadLeaflet().then((L) => {
      if (cancelled || !mapElement.current) return;
      map.current = L.map(mapElement.current).setView([19.9975, 73.7898], 12);
      const initialTiles = baseMapTiles[baseMapProviderRef.current];
      baseMapLayer.current = L.tileLayer(initialTiles.url, { maxZoom: 19, attribution: initialTiles.attribution }).addTo(map.current);
      fetch("http://127.0.0.1:8000/traffic/provider-status")
        .then((response) => response.ok ? response.json() : Promise.reject(new Error("Traffic API unavailable")))
        .then((status) => {
          if (cancelled || !map.current) return;
          if (status.configured) {
            L.tileLayer("http://127.0.0.1:8000/traffic/tiles/flow/{z}/{x}/{y}", {
              maxZoom: 19,
              opacity: 0.82,
              attribution: 'Traffic &copy; <a href="https://www.tomtom.com/">TomTom</a>',
            }).addTo(map.current);
            setTrafficReady(true);
            setMapMessage("TomTom live traffic overlay ready · click the map to select a monitoring location");
          } else {
            setMapMessage("Add a TomTom API key to enable live traffic · click the map to select a location");
          }
        })
        .catch(() => setMapMessage("Start the API and configure TomTom to show live traffic"));
      map.current.on("click", (event: any) => {
        const point: [number, number] = [event.latlng.lat, event.latlng.lng];
        setCoordinates(point);
        if (marker.current) marker.current.setLatLng(point);
        else marker.current = L.marker(point).addTo(map.current);
        if (autoLocationName.current || !locationNameEdited.current) {
          autoLocationName.current = true;
          setLocationName("Finding place name…");
          void resolveLocationName(point, `Selected location (${point[0].toFixed(4)}, ${point[1].toFixed(4)})`);
        }
      });
      void refreshTrafficAI();
      setMapMessage("Loading road geometry and synthetic sample observations…");
    }).catch((error: Error) => setMapMessage(error.message));
    return () => { cancelled = true; map.current?.remove(); map.current = null; marker.current = null; routeLayer.current = null; liveFlowLayer.current = null; trafficRoadLayer.current = null; baseMapLayer.current = null; };
  }, []);

  useEffect(() => {
    if (!window.L || !map.current) return;
    baseMapLayer.current?.remove();
    const provider = baseMapTiles[baseMapProvider];
    baseMapLayer.current = window.L.tileLayer(provider.url, { maxZoom: 19, attribution: provider.attribution }).addTo(map.current);
  }, [baseMapProvider]);

  useEffect(() => {
    if (!window.L || !map.current || !trafficFeatures.features?.length) return;
    const snapshotRows = selectedSnapshot?.observations || [];
    const snapshotByRoad = new Map(snapshotRows.map((row: any) => [row.road_id, row]));
    const collection = {
      ...trafficFeatures,
      features: trafficFeatures.features.map((feature: any) => {
        const sample = snapshotByRoad.get(feature.properties.road_id) as any;
        return sample ? { ...feature, properties: { ...feature.properties, ...sample } } : feature;
      }),
    };
    trafficRoadLayer.current?.remove();
    trafficRoadLayer.current = window.L.geoJSON(collection, {
      style: (feature: any) => {
        const level = feature?.properties?.congestion_level;
        const color = level === "SEVERE" || level === "HIGH" ? "#e84652" : level === "MODERATE" ? "#ef9d40" : level === "LOW" ? "#21bfae" : "#4d8da0";
        return { color, weight: 5, opacity: 0.9 };
      },
      onEachFeature: (feature: any, layer: any) => {
        const p = feature.properties || {};
        const speed = p.traffic_speed_kmh == null ? "speed unavailable" : `${p.traffic_speed_kmh} km/h`;
        const popup = document.createElement("div");
        const title = document.createElement("b");
        title.textContent = String(p.road_name || "Unnamed road");
        const detail = document.createElement("div");
        detail.textContent = `${p.road_type || "Road"} · ${p.congestion_level || "No reading"} · ${speed}`;
        const provenance = document.createElement("small");
        provenance.textContent = p.simulated ? "SIMULATED SAMPLE" : String(p.source || p.geometry_source || "OSM geometry");
        popup.append(title, detail, provenance);
        layer.bindPopup(popup);
      },
    }).addTo(map.current);
    if (!fittedTrafficRoads.current && !coordinates && trafficRoadLayer.current.getBounds().isValid()) {
      map.current.fitBounds(trafficRoadLayer.current.getBounds(), { padding: [20, 20], maxZoom: 14 });
      fittedTrafficRoads.current = true;
    }
  }, [trafficFeatures, selectedSnapshot, coordinates]);

  useEffect(() => {
    setSnapshotIndex(0);
  }, [snapshotDate, snapshotFrom, snapshotTo]);

  useEffect(() => {
    if (!playing || snapshotList.length < 2) return;
    const timer = window.setInterval(() => setSnapshotIndex(index => (index + 1) % snapshotList.length), 1_000 / playbackSpeed);
    return () => window.clearInterval(timer);
  }, [playing, snapshotList.length, playbackSpeed]);

  useEffect(() => {
    liveFlowLayer.current?.remove();
    if (!coordinates) {
      setLiveFlow(null);
      setLiveFlowMessage("Choose a point on the map to inspect its nearest road segment.");
      return;
    }
    const selectedCoordinates = coordinates;
    if (!trafficReady) {
      setLiveFlow(null);
      setLiveFlowMessage("Configure TOMTOM_API_KEY in apps/api/.env to fetch live road speeds.");
      return;
    }
    let cancelled = false;
    let timer: number | undefined;
    async function refreshFlow() {
      setLiveFlow(null);
      setLiveFlowMessage("Fetching current traffic for the nearest road segment…");
      try {
        const params = new URLSearchParams({ lat: String(selectedCoordinates[0]), lon: String(selectedCoordinates[1]) });
        const response = await fetch(`http://127.0.0.1:8000/traffic/flow-segment?${params}`, { cache: "no-store" });
        const result = await response.json();
        if (!response.ok) throw new Error(result.detail || "Could not read traffic for this point.");
        if (cancelled) return;
        setLiveFlow(result);
        setLiveFlowMessage("Latest reading only · refreshes every 10 minutes while this page is open.");
        if (window.L && map.current) {
          liveFlowLayer.current?.remove();
          liveFlowLayer.current = window.L.geoJSON(result.segment, {
            style: () => ({ color: "#f5a143", weight: 7, opacity: 0.92 }),
          }).addTo(map.current);
        }
      } catch (error) {
        if (!cancelled) setLiveFlowMessage(error instanceof Error ? error.message : "Could not read live traffic.");
      }
      if (!cancelled) timer = window.setTimeout(refreshFlow, 10 * 60 * 1000);
    }
    void refreshFlow();
    return () => { cancelled = true; if (timer !== undefined) window.clearTimeout(timer); };
  }, [coordinates, trafficReady, liveRefreshSignal]);

  function useCurrentLocation() {
    if (!navigator.geolocation) { setSaveMessage("This browser does not support location access."); return; }
    navigator.geolocation.getCurrentPosition((position) => {
      const point: [number, number] = [position.coords.latitude, position.coords.longitude];
      setCoordinates(point);
      locationNameEdited.current = false;
      autoLocationName.current = true;
      setLocationName("Finding your current location…");
      void resolveLocationName(point, `Current location (${point[0].toFixed(4)}, ${point[1].toFixed(4)})`);
      map.current?.setView(point, 14);
      if (window.L && map.current) {
        if (marker.current) marker.current.setLatLng(point);
        else marker.current = window.L.marker(point).addTo(map.current);
      }
      setSaveMessage("Current location selected. Click Save location to keep it in this workspace.");
    }, () => setSaveMessage("Location permission was not granted."), { enableHighAccuracy: true, timeout: 10000 });
  }

  async function searchPlace(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!placeQuery.trim()) { setSearchStatus("Enter a city, address, or landmark."); return; }
    setSearchStatus("Searching OpenStreetMap…");
    try {
      const params = new URLSearchParams({ q: placeQuery.trim() });
      const response = await fetch(`http://127.0.0.1:8000/locations/search?${params}`);
      const result = await response.json();
      if (!response.ok) throw new Error(result.detail || "Could not search for that place.");
      const point: [number, number] = [result.latitude, result.longitude];
      setCoordinates(point);
      locationNameEdited.current = false;
      autoLocationName.current = true;
      geocodeSequence.current += 1;
      setLocationName(result.name);
      map.current?.setView(point, 14);
      if (window.L && map.current) {
        if (marker.current) marker.current.setLatLng(point);
        else marker.current = window.L.marker(point).addTo(map.current);
      }
      setSearchStatus(`Showing ${result.name}`);
    } catch (error) {
      setSearchStatus(error instanceof Error ? error.message : "Could not search for that place.");
    }
  }

  async function saveLocation() {
    if (!coordinates || !locationName.trim()) { setSaveMessage("Enter a location name and select a point on the map."); return; }
    try {
      const response = await fetch("http://127.0.0.1:8000/locations", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: locationName.trim(), latitude: coordinates[0], longitude: coordinates[1], selection_method: "map", timezone_name: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC" }),
      });
      if (!response.ok) throw new Error("API unavailable. Start the local API, then retry.");
      const saved = await response.json();
      setSaveMessage(`Saved ${saved.name} (${coordinates[0].toFixed(4)}, ${coordinates[1].toFixed(4)}).`);
    } catch (error) { setSaveMessage(error instanceof Error ? error.message : "Could not save location."); }
  }

  function useSelectedPointAsRouteOrigin() {
    if (!coordinates) { setRouteStatus("Choose a map point or use your current location first."); return; }
    setRouteOrigin(`${coordinates[0]}, ${coordinates[1]}`);
    setRouteStatus("Selected map point set as the route origin.");
  }

  async function lookupRoutePoint(query: string): Promise<[number, number]> {
    const coordinateMatch = query.trim().match(/^(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)$/);
    if (coordinateMatch) return [Number(coordinateMatch[1]), Number(coordinateMatch[2])];
    const params = new URLSearchParams({ q: query.trim() });
    const response = await fetch(`http://127.0.0.1:8000/locations/search?${params}`);
    const result = await response.json();
    if (!response.ok) throw new Error(result.detail || `Could not find ${query}.`);
    return [result.latitude, result.longitude];
  }

  async function findRoutes(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!routeOrigin.trim() || !routeDestination.trim()) { setRouteStatus("Enter both an origin and a destination."); return; }
    setRouteStatus("Finding routes on the OpenStreetMap road network…");
    setRouteOptions([]);
    try {
      const [origin, destination] = await Promise.all([
        lookupRoutePoint(routeOrigin), lookupRoutePoint(routeDestination),
      ]);
      const params = new URLSearchParams({
        origin_lat: String(origin[0]), origin_lon: String(origin[1]),
        destination_lat: String(destination[0]), destination_lon: String(destination[1]),
        alternatives: "3",
      });
      const response = await fetch(`http://127.0.0.1:8000/network/route-candidates?${params}`);
      const result = await response.json();
      if (!response.ok) throw new Error(result.detail || "Could not calculate route options.");
      const L = window.L;
      if (!L || !map.current) throw new Error("The map is not ready yet.");
      routeLayer.current?.remove();
      routeLayer.current = L.geoJSON(result, {
        style: (feature: any) => ({
          color: ["#21c6b7", "#f5a143", "#55a6f2"][(Number(feature?.properties?.route_id || 1) - 1) % 3],
          weight: 5,
          opacity: 0.86,
        }),
      }).addTo(map.current);
      if (routeLayer.current.getBounds().isValid()) map.current.fitBounds(routeLayer.current.getBounds(), { padding: [24, 24] });
      setRouteOptions(result.routes || []);
      setRouteStatus(result.routes?.length ? "Routes use OSM road distance; traffic prediction is not connected yet." : "No route found for these points.");
    } catch (error) {
      setRouteStatus(error instanceof Error ? error.message : "Could not calculate route options.");
    }
  }

  async function askDashboard(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const prompt = question.trim();
    if (!prompt || assistantBusy) return;
    setChatMessages(messages => [...messages, { role: "user", text: prompt }]);
    setQuestion("");
    setAssistantBusy(true);
    try {
      const response = await fetch("http://127.0.0.1:8000/api/assistant/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: prompt }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.detail || "The dashboard assistant is unavailable.");
      const source = result.mode === "database_grounded_llm" ? `Database-grounded LLM · ${result.model}` : "Database query · deterministic summary";
      const facts = [
        result.evidence?.tool ? `Tool: ${result.evidence.tool}` : "",
        ...(result.evidence?.records || []).slice(0, 3).map((row: any) => `${row.road_name || "Road"}: ${row.congestion_level || row.predicted_congestion || "no classification"}${row.traffic_speed_kmh != null ? ` · ${row.traffic_speed_kmh} km/h` : row.predicted_speed_kmh != null ? ` · ${row.predicted_speed_kmh} km/h predicted` : ""}${row.simulated ? " · simulated" : ""}`),
      ].filter(Boolean);
      setChatMessages(messages => [...messages, { role: "assistant", text: result.answer, source, evidence: facts }]);
    } catch (error) {
      setChatMessages(messages => [...messages, { role: "assistant", text: error instanceof Error ? error.message : "Could not answer right now.", source: "Assistant unavailable" }]);
    } finally {
      setAssistantBusy(false);
    }
  }

  async function uploadAndAnalyze(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!uploadFile) { setUploadMessage("Choose a PNG, JPG, or WEBP traffic image first."); return; }
    if (!coordinates) { setUploadMessage("Select a map point or use your location so this image has a location record."); return; }
    setUploadMessage("Uploading image and running the OpenCV color-component analysis…");
    try {
      const form = new FormData();
      form.append("file", uploadFile);
      form.append("latitude", String(coordinates[0]));
      form.append("longitude", String(coordinates[1]));
      form.append("location_name", locationName || "Uploaded image location");
      const uploadedResponse = await fetch("http://127.0.0.1:8000/api/upload/image", { method: "POST", body: form });
      const uploaded = await uploadedResponse.json();
      if (!uploadedResponse.ok) throw new Error(uploaded.detail || "Image upload failed.");
      const bounds = viewportBounds.trim() ? viewportBounds.split(",").map(Number) : null;
      if (bounds && (bounds.length !== 4 || bounds.some(value => !Number.isFinite(value)))) throw new Error("Enter map bounds as north,south,east,west.");
      const roi = imageRoi.trim() ? imageRoi.split(",").map(Number) : null;
      if (roi && (roi.length !== 4 || roi.some(value => !Number.isInteger(value)))) throw new Error("Enter image crop as x,y,width,height in pixels.");
      const analysisResponse = await fetch("http://127.0.0.1:8000/api/traffic/analyze", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ snapshot_id: uploaded.snapshot_id, map_bounds_north_south_east_west: bounds, roi_xywh: roi }),
      });
      const analysis = await analysisResponse.json();
      if (!analysisResponse.ok) throw new Error(analysis.detail || "Image analysis failed.");
      const matched = analysis.analysis.matched_candidate_count;
      setUploadMessage(`Analyzed ${analysis.analysis.component_count} colored components; ${matched} candidate road associations. No confidence or speed was inferred.`);
      setUploadFile(null);
      await refreshTrafficAI();
    } catch (error) {
      setUploadMessage(error instanceof Error ? error.message : "Could not analyze this image.");
    }
  }

  return <div className="app-shell">
    <aside className="sidebar">
      <div className="brand"><span className="brand-mark">↗</span><span>TRANSPORTATION<br />NETWORK INTELLIGENCE</span></div>
      <nav aria-label="Main navigation">{navItems.map((item, i) => <button key={item} className={`nav-item ${active === item ? "active" : ""}`} onClick={() => setActive(item)}><span className="nav-icon">{["▦", "▣", "◉", "✧", "⌁"][i]}</span>{item}</button>)}</nav>
      <div className="status-box"><b>Capture status</b><span className="status-dot">● SOURCE NEEDED</span><small>The map is ready. Connect traffic observations to start ten-minute analysis.</small></div>
    </aside>
    <div className="main-shell">
      <header className="topbar"><div className="crumb">Workspace <span>›</span> <b>TrafficAI</b></div><div className="top-meta"><span>Database: <b>SQLite · local</b></span></div><div className="user-badge"><span>◉</span><b>Local workspace</b></div></header>
      <main className="dashboard">
        <div className="page-heading"><div><p className="eyebrow">TRAFFIC INTELLIGENCE</p><h1>TrafficAI Dashboard</h1><p>Explore mapped roads, inspect stored observations, and replay traffic history.</p></div><div className="demo-pill"><span /> SYNTHETIC SAMPLE DATA</div></div>
        <section className="timebar snapshot-controls">
          <label>Location name<input value={locationName} onChange={e => { locationNameEdited.current = true; autoLocationName.current = false; setLocationName(e.target.value); }} placeholder="Search on map or use my location" /></label>
          <label>Date<input type="date" value={snapshotDate} onChange={e => setSnapshotDate(e.target.value)} /></label>
          <label>From<input type="time" value={snapshotFrom} onChange={e => setSnapshotFrom(e.target.value)} /></label>
          <label>To<input type="time" value={snapshotTo} onChange={e => setSnapshotTo(e.target.value)} /></label>
          <div className="cadence"><span>OBSERVATIONS STORED</span><b>◷ &nbsp;{latestRoadFeatures.length} roads · {snapshots.length} snapshots</b></div>
        </section>
        <section className="snapshot-grid">
          <div className="panel snapshot-viewer">
            <div className="panel-heading"><div><h2>Road network and traffic observations</h2><small>OpenStreetMap geometry · synthetic sample observations are visibly labeled</small></div><span className="state-chip">{trafficFeatures.features?.length || 0} MAPPED ROADS</span></div>
            <div className="map-toolbar-row"><span>{mapMessage}</span><div><label className="map-provider">Base map<select aria-label="Base map provider" value={baseMapProvider} onChange={event => setBaseMapProvider(event.target.value)}><option value="osm">OpenStreetMap</option><option value="carto_light">CARTO Light</option><option value="carto_dark">CARTO Dark</option></select></label><button className="outline-button" onClick={useCurrentLocation}>Use my location</button><button className="outline-button" onClick={saveLocation}>Save location</button></div></div>
            <form className="place-search" onSubmit={searchPlace}>
              <input aria-label="Search for a place" value={placeQuery} onChange={e => setPlaceQuery(e.target.value)} placeholder="Search a city, address, or landmark" />
              <button className="outline-button" type="submit">Search</button>
              {searchStatus && <span role="status">{searchStatus}</span>}
            </form>
            <section className="route-planner" aria-label="Route planner">
              <div className="route-planner-heading"><b>Route candidates</b><button className="outline-button" type="button" onClick={useSelectedPointAsRouteOrigin}>Use selected point as origin</button></div>
              <form className="route-form" onSubmit={findRoutes}>
                <input aria-label="Route origin" value={routeOrigin} onChange={e => setRouteOrigin(e.target.value)} placeholder="Origin: place or latitude, longitude" />
                <input aria-label="Route destination" value={routeDestination} onChange={e => setRouteDestination(e.target.value)} placeholder="Destination: place or latitude, longitude" />
                <button className="outline-button" type="submit">Find routes</button>
              </form>
              {routeStatus && <div className="route-status" role="status">{routeStatus}</div>}
              {routeOptions.length > 0 && <div className="route-results">{routeOptions.map(option => <span key={option.route_id} style={{ borderLeftColor: ["#21c6b7", "#f5a143", "#55a6f2"][(option.route_id - 1) % 3] }}>Route {option.route_id}: {option.distance_km} km · {option.segment_count} road links</span>)}</div>}
            </section>
            <div className="map-stage"><div ref={mapElement} className="osm-map" role="application" aria-label="Map location picker with traffic road overlays"/><div className="map-overlay-note">OSM road geometry · selected snapshot overlay</div></div>
            <section className="live-flow-panel" aria-label="Current road traffic">
              <div className="route-planner-heading"><b>Current road flow</b><button className="outline-button" type="button" onClick={() => setLiveRefreshSignal(value => value + 1)} disabled={!coordinates || !trafficReady}>Refresh now</button></div>
              <div className="live-flow-message" role="status">{liveFlowMessage}</div>
              {liveFlow && <div className="live-flow-values">
                <span><b>{liveFlow.segment.properties.current_speed_kph}</b> km/h current</span>
                <span><b>{liveFlow.segment.properties.free_flow_speed_kph}</b> km/h free flow</span>
                <span><b>{liveFlow.segment.properties.congestion_index}</b> congestion index · {liveFlow.segment.properties.congestion_level}</span>
                <span><b>{liveFlow.segment.properties.confidence == null ? "n/a" : `${Math.round(liveFlow.segment.properties.confidence * 100)}%`}</b> confidence</span>
                {liveFlow.segment.properties.road_closure && <span><b>Reported closed</b></span>}
                <small>Fetched {new Date(liveFlow.fetched_at).toLocaleTimeString()} · segment-level reading near the selected point</small>
              </div>}
            </section>
            <div className="snapshot-timeline">
              <div className="timeline-head"><b>Historical snapshot playback</b><span>{snapshotList.length} in selected window</span></div>
              {selectedSnapshot ? <div className="snapshot-selected"><b>{new Date(selectedSnapshot.captured_at).toLocaleString()}</b><span>{selectedSnapshot.simulated ? "SIMULATED SAMPLE" : selectedSnapshot.status}</span>{selectedSnapshot.has_image && <img src={`http://127.0.0.1:8000${selectedSnapshot.image_url}`} alt="Uploaded traffic snapshot"/>}</div> : <div className="timeline-empty">No snapshots match this date and time window. Sample history is labeled simulated.</div>}
              <div className="playback-controls"><button className="outline-button" type="button" disabled={!snapshotList.length} onClick={() => setSnapshotIndex(index => Math.max(0, index - 1))}>◀</button><button className="outline-button" type="button" disabled={snapshotList.length < 2} onClick={() => setPlaying(value => !value)}>{playing ? "Pause" : "Play"}</button><button className="outline-button" type="button" disabled={!snapshotList.length} onClick={() => setSnapshotIndex(index => Math.min(snapshotList.length - 1, index + 1))}>▶</button><label>Speed<select value={playbackSpeed} onChange={e => setPlaybackSpeed(Number(e.target.value))}><option value={0.5}>0.5×</option><option value={1}>1×</option><option value={2}>2×</option><option value={4}>4×</option></select></label></div>
              <input aria-label="Snapshot playback timeline" type="range" min="0" max={Math.max(0, snapshotList.length - 1)} value={Math.min(snapshotIndex, Math.max(0, snapshotList.length - 1))} disabled={!snapshotList.length} onChange={e => setSnapshotIndex(Number(e.target.value))}/>
              <div className="timeline-times"><span>{snapshotList[0] ? new Date(snapshotList[0].captured_at).toLocaleTimeString() : "—"}</span><span>{selectedSnapshot ? `${snapshotIndex + 1} / ${snapshotList.length}` : "No snapshot"}</span><span>{snapshotList[snapshotList.length - 1] ? new Date(snapshotList[snapshotList.length - 1].captured_at).toLocaleTimeString() : "—"}</span></div>
            </div>
            <section className="image-analysis-panel">
              <div className="route-planner-heading"><b>Analyze an authorized traffic image</b><span>OpenCV heuristic · no confidence inferred</span></div>
              <form className="image-upload-form" onSubmit={uploadAndAnalyze}>
                <input type="file" accept="image/png,image/jpeg,image/webp" onChange={e => setUploadFile(e.target.files?.[0] || null)} />
                <input aria-label="Image ROI" value={imageRoi} onChange={e => setImageRoi(e.target.value)} placeholder="Optional crop x,y,width,height" />
                <input aria-label="Map viewport bounds" value={viewportBounds} onChange={e => setViewportBounds(e.target.value)} placeholder="Optional map bounds north,south,east,west" />
                <button className="outline-button" type="submit" disabled={!uploadFile}>Upload and analyze</button>
              </form>
              <small>Without accurate viewport bounds, detections remain unmatched image components. Images are stored locally.</small>
              {uploadMessage && <div className="route-status" role="status">{uploadMessage}</div>}
            </section>
            {saveMessage && <div className="save-message" role="status">{saveMessage}</div>}
          </div>
          <aside className="panel analyst-panel">
            <div className="analyst-title"><span>✧</span><div><b>TrafficAI Assistant</b><small>Database retrieval · optional LLM</small></div></div>
            {chatMessages.length === 0 ? <div className="analyst-empty"><div className="spark">✧</div><b>Ask about stored traffic</b><p>Answers are retrieved from the local database. Synthetic sample records are labeled; missing history is reported.</p></div> : <div className="chat-transcript" role="log" aria-live="polite">{chatMessages.map((message, index) => <div className={`chat-message ${message.role}`} key={`${index}-${message.role}`}><span>{message.text}</span>{message.evidence?.map((fact, factIndex) => <small className="chat-evidence" key={factIndex}>Evidence: {fact}</small>)}{message.source && <small>{message.source}</small>}</div>)}{assistantBusy && <div className="chat-message assistant"><span>Querying traffic history…</span></div>}</div>}
            <div className="evidence-note"><b>Example questions</b><span>“Which roads are congested?”<br/>“What was traffic yesterday at 6:30 pm?”<br/>“Compare Monday and Tuesday”<br/>“Predict traffic in 30 minutes”</span></div>
            <form className="ask-form" onSubmit={askDashboard}><input aria-label="Ask about traffic" value={question} onChange={e => setQuestion(e.target.value)} placeholder="Ask about current traffic or routes…"/><button aria-label="Send question" disabled={assistantBusy || !question.trim()}>➤</button></form>
          </aside>
        </section>
        <section className="summary-grid">
          <div className="panel summary-panel"><div className="panel-heading"><div><h2>Current congestion summary</h2><small>Most recent stored observation by road</small></div><span className="state-chip muted">{latestRoadFeatures.every((feature: any) => feature.properties?.simulated) ? "SAMPLE" : "OBSERVATIONS"}</span></div><div className="health-stats"><div><b>{latestRoadFeatures.length}</b><span>Road readings</span></div><div><b>{congestedRoadCount}</b><span>Congested ≥40</span></div><div><b>{averageObservedSpeed}</b><span>Mean km/h</span></div></div><p className="health-note">Severity is derived from stored speed/free-flow ratios. Image detections have no speed value.</p></div>
          <div className="panel summary-panel"><div className="panel-heading"><div><h2>Historical baseline forecasts</h2><small>15, 30, 45 and 60 minutes</small></div><span className="state-chip muted">{predictions.filter((row: any) => row.status === "ready").length} READY</span></div><div className="prediction-list">{predictions.slice(0, 4).map((row: any, index: number) => <span key={`${row.road_id}-${row.horizon_minutes}-${index}`}>{row.road_name} · {row.horizon_minutes}m: {row.status === "ready" ? `${row.predicted_congestion} · ${row.predicted_speed_kmh} km/h${row.simulated ? " · demo" : ""}` : "insufficient history"}</span>)}</div><p className="health-note">Historical averages only. Confidence is not calibrated; simulated estimates are not real forecasts.</p></div>
        </section>
        <footer className="data-footer"><span>ⓘ &nbsp;Roads: OpenStreetMap · sample traffic: synthetic and labeled · uploaded images are stored locally. Provider retention rules apply before storing live feeds.</span><span>Predictions use the historical-average baseline and may report insufficient history.</span></footer>
      </main>
    </div>
  </div>;
}

createRoot(document.getElementById("root")!).render(<App />);
