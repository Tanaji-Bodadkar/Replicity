import os
import argparse
import math
import json
import sys
from getpass import getpass
import csv
import time
import threading
import datetime as dt
from concurrent.futures import ThreadPoolExecutor

import requests
from openpyxl import load_workbook


# ==================== CONFIG ====================

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))

INPUT_XLSX = os.path.join(SCRIPT_DIR, "Phase1_Subpaths_Start_End_LatLong.xlsx")
OUT_DIR = os.path.join(SCRIPT_DIR, "Day 5 Dec 21 (6:30 - 7:30)")

NUM_KEYS = 1
PER_KEY_LIMIT = 90_000       # Local request cap per key, across all snapshots
PER_KEY_RATE = 280          # Configure to match your permitted API rate
WORKERS = 25
PROFILE = "driving-traffic"
MAX_RETRIES = 3             # Maximum attempts per link
REQUEST_TIMEOUT = 30

IST = dt.timezone(dt.timedelta(hours=5, minutes=30))

# None = today's date in India.
# Alternatively: COLLECTION_DATE = "2026-11-27"
COLLECTION_DATE = None

# "HH:MM" in IST (e.g. "18:40"), or None to start at the next 10-minute mark.
START_TIME = "18:30"
INTERVAL_MINUTES = 10
DURATION_MINUTES = 60

# Permit a small scheduling delay; skip substantially missed slots.
START_GRACE_SECONDS = 5

# =================================================

MAPBOX_URL = (
    "https://api.mapbox.com/directions/v5/mapbox/{profile}/{coords}"
)


def now_ist():
    return dt.datetime.now(IST)


# ---------- Rate limiter: one per key ----------

class RateLimiter:
    def __init__(self, per_min):
        if per_min <= 0:
            raise ValueError("PER_KEY_RATE must be greater than zero.")

        self.gap = 60.0 / per_min
        self.next_allowed = time.monotonic()
        self.lock = threading.Lock()

    def wait(self):
        # Holding the lock while waiting prevents delayed workers
        # from sending several reserved requests together.
        with self.lock:
            delay = self.next_allowed - time.monotonic()
            if delay > 0:
                time.sleep(delay)

            self.next_allowed = time.monotonic() + self.gap


# ---------- Key manager: shared across all snapshots ----------

class KeyManager:
    def __init__(self, keys, per_key_limit, per_key_rate):
        self.keys = list(dict.fromkeys(keys))
        self.limit = per_key_limit
        self.used = {key: 0 for key in self.keys}
        self.limiters = {
            key: RateLimiter(per_key_rate)
            for key in self.keys
        }
        self.rr = 0
        self.lock = threading.Lock()

    def acquire(self):
        """Reserve one request attempt from a key with capacity."""
        with self.lock:
            for _ in range(len(self.keys)):
                key = self.keys[self.rr % len(self.keys)]
                self.rr += 1

                if self.used[key] < self.limit:
                    self.used[key] += 1
                    return key, self.limiters[key]

        return None, None

    def remaining(self):
        with self.lock:
            return {
                f"Key #{i + 1}": self.limit - self.used[key]
                for i, key in enumerate(self.keys)
            }

    def exhausted(self):
        with self.lock:
            return all(
                self.used[key] >= self.limit
                for key in self.keys
            )


# ---------- Read subpaths from Excel ----------

def straight_line_distance(lat1, lon1, lat2, lon2):
    """Approximate great-circle distance in metres; input sanity check only."""
    a, b = math.radians(lat1), math.radians(lat2)
    dlat = b - a
    dlon = math.radians(lon2 - lon1)
    h = math.sin(dlat / 2)**2 + math.cos(a) * math.cos(b) * math.sin(dlon / 2)**2
    return 6371000 * 2 * math.asin(math.sqrt(min(1.0, max(0.0, h))))


def load_links(path):
    """Read Phase 1 workbook by column names; length in km -> metres."""
    if not os.path.isfile(path):
        raise FileNotFoundError(f"Input workbook not found: {path}")

    required = ("Route", "Subpath", "Direction", "From", "To", "Start Lat",
                "Start Long", "End Lat", "End Long", "Length (km)")
    def norm(value):
        return " ".join(str(value or "").split()).casefold()

    wb = load_workbook(path, read_only=True, data_only=True)
    links, errors, seen = [], [], set()
    try:
        ws = wb["Subpath start-end"]
        rows = iter(ws.iter_rows(values_only=True))
        for header_row, row in enumerate(rows, start=1):
            names = [norm(value) for value in row]
            if all(norm(key) in names for key in required):
                indexes = {key: names.index(norm(key)) for key in required}
                break
        else:
            raise ValueError("Expected Phase 1 headers not found.")

        route = ""
        for row_num, row in enumerate(rows, start=header_row + 1):
            if not any(value is not None for value in row):
                continue
            def get(key):
                return row[indexes[key]]
            try:
                # Excel stores merged route labels only on the first direction.
                route = str(get("Route") or "").strip() or route
                if not route:
                    raise ValueError("missing route")
                raw_id = get("Subpath")
                if raw_id is None or not str(raw_id).strip():
                    raise ValueError("missing subpath ID")
                name = str(raw_id).strip()
                if isinstance(raw_id, float) and raw_id.is_integer():
                    name = str(int(raw_id))
                if name in seen:
                    raise ValueError(f"duplicate subpath ID {name}")
                lat1, lon1, lat2, lon2 = map(float, (get("Start Lat"),
                    get("Start Long"), get("End Lat"), get("End Long")))
                if not (-90 <= lat1 <= 90 and -90 <= lat2 <= 90
                        and -180 <= lon1 <= 180 and -180 <= lon2 <= 180):
                    raise ValueError("invalid latitude/longitude")
                distance = float(get("Length (km)")) * 1000
                if not math.isfinite(distance) or distance <= 0:
                    raise ValueError("invalid reference length")
                direct = straight_line_distance(lat1, lon1, lat2, lon2)
                if distance + max(5, direct * 0.01) < direct:
                    raise ValueError(f"reference length {distance:.2f} m shorter than "
                                     f"straight-line distance {direct:.2f} m")
                seen.add(name)
                links.append({"name": name, "route": route, "direction": str(get("Direction") or ""),
                              "from": str(get("From") or ""), "to": str(get("To") or ""),
                              "lat1": lat1, "lon1": lon1, "lat2": lat2, "lon2": lon2,
                              "distance": distance})
            except (ValueError, TypeError) as exc:
                errors.append(f"Row {row_num}: {exc}")
    finally:
        wb.close()
    if errors:
        raise ValueError("Input validation failed (no requests made):\n" + "\n".join(errors))
    if not links:
        raise ValueError("No subpaths found in workbook.")
    return links


def validate_distance(reference, api_distance):
    """Distance QC only: passing does not prove the route geometry matches."""
    if api_distance is None or not math.isfinite(api_distance) or api_distance <= 0:
        return None, "NO_VALID_API_DISTANCE"
    deviation = 100 * (api_distance - reference) / reference
    magnitude = abs(deviation)
    status = ("WITHIN_5_PERCENT" if magnitude <= 5 else
              "REVIEW" if magnitude <= 10 else "MISMATCH")
    return deviation, status


# ---------- One link request ----------

def fetch_link(link, km):
    """Return durations, distance, request timestamps and status."""
    coords = (
        f"{link['lon1']:.6f},{link['lat1']:.6f};"
        f"{link['lon2']:.6f},{link['lat2']:.6f}"
    )
    url = MAPBOX_URL.format(profile=PROFILE, coords=coords)

    result = {
        "travel_time": None,
        "historic": None,
        "api_distance": None,
        "request_started_ist": "",
        "response_received_ist": "",
        "status": "Failed",
        "geometry": None,
        "snap_start_m": None,
        "snap_end_m": None,
    }

    for attempt in range(MAX_RETRIES):
        key, limiter = km.acquire()

        if key is None:
            result["status"] = "Request cap exhausted"
            return result

        limiter.wait()
        result["request_started_ist"] = now_ist().isoformat(
            timespec="seconds"
        )

        retry_delay = 1.5 * (attempt + 1)

        try:
            response = requests.get(
                url,
                params={
                    "access_token": key,
                    "overview": "full",
                    "geometries": "geojson",
                    "alternatives": "false",
                },
                timeout=REQUEST_TIMEOUT,
            )

            result["response_received_ist"] = now_ist().isoformat(
                timespec="seconds"
            )

            if response.status_code == 429:
                result["status"] = "HTTP 429"
                retry_delay = 2 * (attempt + 1)

                retry_after = response.headers.get("Retry-After")
                if retry_after:
                    try:
                        retry_delay = max(
                            retry_delay, float(retry_after)
                        )
                    except ValueError:
                        pass

            elif response.status_code >= 500:
                result["status"] = f"HTTP {response.status_code}"

            elif response.status_code != 200:
                result["status"] = f"HTTP {response.status_code}"
                return result

            else:
                payload = response.json()
                routes = payload.get("routes", [])

                if not routes:
                    result["status"] = str(payload.get("code") or "No route")
                    return result

                route = routes[0]
                duration = route.get("duration")
                typical = route.get("duration_typical")

                def positive_number(value):
                    return (isinstance(value, (int, float)) and not isinstance(value, bool)
                            and math.isfinite(value) and value > 0)
                distance = route.get("distance")
                if not positive_number(duration) or not positive_number(distance):
                    result["status"] = "Invalid or missing route duration/distance"
                    return result
                if not positive_number(typical):
                    typical = None
                waypoints = payload.get("waypoints") or []
                for field, index, lat, lon in (("snap_start_m", 0, link["lat1"], link["lon1"]),
                                                ("snap_end_m", -1, link["lat2"], link["lon2"])):
                    if len(waypoints) >= 2:
                        location = waypoints[index].get("location")
                        if isinstance(location, list) and len(location) == 2:
                            try:
                                result[field] = straight_line_distance(lat, lon, float(location[1]), float(location[0]))
                            except (ValueError, TypeError):
                                pass
                geometry = route.get("geometry")
                if isinstance(geometry, dict) and geometry.get("type") == "LineString":
                    result["geometry"] = geometry

                result.update({
                    "travel_time": duration / 60.0,
                    # Leave missing typical duration blank.
                    "historic": (
                        typical / 60.0 if typical is not None else None
                    ),
                    "api_distance": distance,
                    "status": "OK",
                })
                return result

        except requests.RequestException as error:
            # Do not print exception URLs: they may contain API keys.
            result["response_received_ist"] = now_ist().isoformat(
                timespec="seconds"
            )
            result["status"] = type(error).__name__

        except (ValueError, TypeError, KeyError, AttributeError, IndexError):
            result["status"] = "Invalid response"

        if attempt < MAX_RETRIES - 1:
            time.sleep(retry_delay)

    return result


# ---------- Combined file across all snapshots ----------

def append_to_combined(snapshot_path):
    """Append a finished snapshot CSV to one combined CSV."""
    combined = os.path.join(OUT_DIR, "LinkTT_combined.csv")
    write_header = not os.path.exists(combined) or os.path.getsize(combined) == 0
    if not write_header:
        with open(combined, newline="", encoding="utf-8") as existing, \
             open(snapshot_path, newline="", encoding="utf-8") as fresh:
            if next(csv.reader(existing), None) != next(csv.reader(fresh), None):
                # Do not mix schemas or stop scheduled collection over an old CSV.
                combined = os.path.join(OUT_DIR, "LinkTT_combined_v2.csv")
                suffix = 2
                while os.path.exists(combined) and os.path.getsize(combined):
                    with open(combined, newline="", encoding="utf-8") as alternate, \
                         open(snapshot_path, newline="", encoding="utf-8") as fresh_header:
                        if next(csv.reader(alternate), None) == next(csv.reader(fresh_header), None):
                            break
                    suffix += 1
                    combined = os.path.join(OUT_DIR, f"LinkTT_combined_v{suffix}.csv")
                write_header = not os.path.exists(combined) or os.path.getsize(combined) == 0
                print(f"  Existing combined CSV has different columns; using {combined}")

    with open(snapshot_path, newline="", encoding="utf-8") as src_f, \
         open(combined, "a", newline="", encoding="utf-8") as dst_f:
        lines = src_f.readlines()
        dst_f.writelines(lines if write_header else lines[1:])


# ---------- One full pass over all links ----------

def run_snapshot(links, km, scheduled_time):
    start_clock = time.monotonic()
    actual_start = now_ist()

    filename = f"LinkTT_{scheduled_time:%Y-%m-%d_%H-%M-%S}.csv"
    out_path = os.path.join(OUT_DIR, filename)

    # Avoid overwriting an existing collection.
    if os.path.exists(out_path):
        out_path = os.path.join(
            OUT_DIR,
            f"LinkTT_{scheduled_time:%Y-%m-%d_%H-%M-%S}"
            f"_run_{actual_start:%H-%M-%S-%f}.csv"
        )

    partial_path = out_path + ".partial"

    columns = [
        "subpath_id", "route",
        "subpath",
        "start_lat",
        "start_lon",
        "end_lat",
        "end_lon",
        "demand",
        "travel_time",
        "travel_time_without_traffic",
        "historic",
        "distance",
        "api_distance",
        "type",
        "observed_id",
        "scheduled_time_ist",
        "snapshot_started_ist",
        "request_started_ist",
        "response_received_ist",
        "status",
        "direction",
        "from",
        "to",
        "distance_deviation_pct",
        "distance_validation",
        "average_speed_kmh",
        "snap_start_m",
        "snap_end_m",
        "route_geometry_status",
        "delay_vs_typical_min",
        "current_to_typical_ratio",
        "delay_vs_typical_pct",
    ]
    features = []

    done = 0
    successful = 0
    executor = ThreadPoolExecutor(max_workers=WORKERS)
    finished = False

    try:
        with open(
            partial_path, "w", newline="", encoding="utf-8"
        ) as csv_file:
            writer = csv.DictWriter(csv_file, fieldnames=columns)
            writer.writeheader()
            csv_file.flush()

            results = executor.map(
                lambda link: fetch_link(link, km), links
            )

            for link, result in zip(links, results):
                tt = result["travel_time"]
                historic = result["historic"]
                api_distance = result["api_distance"]
                deviation, validation = validate_distance(link["distance"], api_distance)
                speed = (api_distance / 1000 / (tt / 60)
                         if api_distance is not None and api_distance > 0 and tt is not None and tt > 0
                         else None)
                ratio = tt / historic if tt is not None and historic is not None and historic > 0 else None
                if validation != "WITHIN_5_PERCENT":
                    print(f"  {link['name']}: {validation}")

                if result.get("geometry"):
                    features.append({"type": "Feature", "geometry": result["geometry"],
                                     "properties": {"subpath_id": link["name"], "route": link["route"], "subpath": link["name"], "direction": link["direction"],
                                                    "reference_distance_m": link["distance"],
                                                    "api_distance_m": api_distance, "travel_time_min": tt,
                                                    "distance_validation": validation}})
                writer.writerow({
                    "subpath_id": link["name"], "route": link["route"], "subpath": link["name"],
                    "start_lat": link["lat1"],
                    "start_lon": link["lon1"],
                    "end_lat": link["lat2"],
                    "end_lon": link["lon2"],
                    "demand": "",
                    "travel_time": (
                        "" if tt is None else round(tt, 2)
                    ),
                    # Retained for compatibility; this collector
                    # does not independently measure free-flow time.
                    "travel_time_without_traffic": "",
                    "historic": (
                        "" if historic is None else round(historic, 2)
                    ),
                    "distance": (
                        ""
                        if link["distance"] is None
                        else round(float(link["distance"]), 2)
                    ),
                    "api_distance": (
                        ""
                        if api_distance is None
                        else round(api_distance, 2)
                    ),
                    "type": (
                        "Real Time" if tt is not None else "Failed"
                    ),
                    "observed_id": "",
                    "scheduled_time_ist": scheduled_time.isoformat(
                        timespec="seconds"
                    ),
                    "snapshot_started_ist": actual_start.isoformat(
                        timespec="seconds"
                    ),
                    "request_started_ist": result["request_started_ist"],
                    "response_received_ist": result["response_received_ist"],
                    "status": result["status"],
                    "direction": link["direction"],
                    "from": link["from"],
                    "to": link["to"],
                    "distance_deviation_pct": "" if deviation is None else round(deviation, 2),
                    "distance_validation": validation,
                    "average_speed_kmh": "" if speed is None else round(speed, 2),
                    "snap_start_m": "" if result.get("snap_start_m") is None else round(result["snap_start_m"], 2),
                    "snap_end_m": "" if result.get("snap_end_m") is None else round(result["snap_end_m"], 2),
                    "route_geometry_status": "SAVED_UNVERIFIED" if result.get("geometry") else "NOT_AVAILABLE",
                    "delay_vs_typical_min": "" if ratio is None else round(tt - historic, 2),
                    "current_to_typical_ratio": "" if ratio is None else round(ratio, 3),
                    "delay_vs_typical_pct": "" if ratio is None else round((ratio - 1) * 100, 2),
                })

                done += 1
                if tt is not None:
                    successful += 1

                if done % 100 == 0:
                    csv_file.flush()

                if done % 500 == 0 or done == len(links):
                    elapsed = time.monotonic() - start_clock
                    print(
                        f"    {done:,}/{len(links):,} links written "
                        f"({elapsed / 60:.1f} minutes elapsed)"
                    )

        os.replace(partial_path, out_path)
        finished = True
        geo_path = os.path.splitext(out_path)[0] + ".geojson"
        with open(geo_path + ".partial", "w", encoding="utf-8") as geo_file:
            json.dump({"type": "FeatureCollection", "features": features}, geo_file, allow_nan=False)
        os.replace(geo_path + ".partial", geo_path)
        print(f"  Route geometries: {len(features)}/{len(links)} saved to {geo_path}")
        append_to_combined(out_path)

    finally:
        # Python 3.9+: cancel work that has not started on interruption.
        executor.shutdown(wait=True, cancel_futures=True)

        if not finished and os.path.exists(partial_path):
            print(f"  Partial results retained: {partial_path}")

    elapsed = time.monotonic() - start_clock

    print(
        f"  Saved: {out_path}\n"
        f"  Successful links: {successful:,}/{len(links):,}\n"
        f"  Collection duration: {elapsed / 60:.2f} minutes"
    )

    if elapsed > INTERVAL_MINUTES * 60:
        print(
            "  This pass exceeded the collection interval; "
            "missed slots will be skipped."
        )


# ---------- Scheduled collection ----------

def main():
    global INPUT_XLSX, OUT_DIR
    parser = argparse.ArgumentParser(description="Mapbox travel-time collector for Phase 1 subpaths.")
    parser.add_argument("--input", default=INPUT_XLSX, help="Path to input Excel workbook")
    parser.add_argument("--output", default=OUT_DIR, help="Output directory")
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--check-input", action="store_true", help="Validate Excel without API requests")
    mode.add_argument("--once", action="store_true", help="Collect one snapshot immediately")
    parser.add_argument("--start", default=START_TIME, help="Start time HH:MM IST; default next interval mark")
    parser.add_argument("--date", default=COLLECTION_DATE, help="Collection date YYYY-MM-DD IST")
    args = parser.parse_args()
    INPUT_XLSX = os.path.abspath(args.input)
    OUT_DIR = os.path.abspath(args.output)
    if INTERVAL_MINUTES <= 0 or DURATION_MINUTES < 0 or WORKERS < 1:
        parser.error("Invalid interval, duration or worker configuration")
    if args.start:
        try:
            dt.datetime.strptime(args.start, "%H:%M")
        except ValueError:
            parser.error("--start must be HH:MM (24-hour IST)")
    if args.date:
        try:
            dt.date.fromisoformat(args.date)
        except ValueError:
            parser.error("--date must be YYYY-MM-DD")
    links = load_links(INPUT_XLSX)
    print(f"Loaded {len(links)} links from {INPUT_XLSX}")
    for link in links:
        print(f"  {link['name']} ({link['direction']}): {link['lat1']:.6f}, {link['lon1']:.6f} -> "
              f"{link['lat2']:.6f}, {link['lon2']:.6f}; distance={link['distance']:.2f} m")
    if args.check_input:
        print("Input check complete. No API requests made.")
        return
    keys = []
    env_key = os.environ.get("MAPBOX_ACCESS_TOKEN", "").strip()
    if env_key:
        keys.append(env_key)
    for number in range(len(keys)+1, NUM_KEYS+1):
        key = getpass(f"Enter Mapbox API key #{number} (input hidden): ").strip()
        if key and key not in keys:
            keys.append(key)
    if not keys:
        print("No keys provided. Exiting.")
        return
    km = KeyManager(keys, PER_KEY_LIMIT, PER_KEY_RATE)
    os.makedirs(OUT_DIR, exist_ok=True)
    # Calculate the next start AFTER input and key entry, not before.
    now = now_ist()
    if args.once:
        print(f"Collecting {len(links)} subpaths immediately (IST).")
        run_snapshot(links, km, now)
        return
    collection_date = args.date or now.date().isoformat()
    if args.start:
        start = dt.datetime.strptime(f"{collection_date} {args.start}", "%Y-%m-%d %H:%M").replace(tzinfo=IST)
    else:
        if args.date and args.date != now.date().isoformat():
            parser.error("Specify --start when using a collection date other than today.")
        midnight = now.replace(hour=0, minute=0, second=0, microsecond=0)
        elapsed_minutes = (now - midnight).total_seconds() / 60
        start = midnight + dt.timedelta(minutes=(math.floor(elapsed_minutes / INTERVAL_MINUTES)+1)*INTERVAL_MINUTES)
    schedule = [start + dt.timedelta(minutes=offset)
                for offset in range(0, DURATION_MINUTES + 1, INTERVAL_MINUTES)]
    if now > schedule[-1] + dt.timedelta(seconds=START_GRACE_SECONDS):
        print("All scheduled times have passed. Use --start HH:MM or --once.")
        return
    print(f"Output folder: {OUT_DIR}")
    print("Scheduled starts (IST):")
    for scheduled_time in schedule:
        print(f"  {scheduled_time:%Y-%m-%d %H:%M:%S}")
    print(f"Baseline requests for {len(schedule)} complete snapshots: {len(links)*len(schedule)}, excluding retries.")

    completed = 0
    skipped = 0

    try:
        for index, scheduled_time in enumerate(schedule, start=1):
            latest_start = scheduled_time + dt.timedelta(
                seconds=START_GRACE_SECONDS
            )

            if now_ist() > latest_start:
                skipped += 1
                print(
                    f"\nSkipping missed slot "
                    f"{scheduled_time:%I:%M %p} IST."
                )
                continue

            if km.exhausted():
                print("\nAll configured request caps reached. Stopping.")
                break

            print(
                f"\nWaiting for snapshot {index}/{len(schedule)} "
                f"at {scheduled_time:%I:%M %p} IST..."
            )

            while True:
                remaining = (
                    scheduled_time - now_ist()
                ).total_seconds()

                if remaining <= 0:
                    break

                time.sleep(min(remaining, 1.0))

            # Recheck in case the computer slept during the wait.
            if now_ist() > latest_start:
                skipped += 1
                print("  Slot missed while waiting; skipping.")
                continue

            print(
                f"\n── Snapshot {index}/{len(schedule)} ──\n"
                f"  Scheduled: {scheduled_time:%Y-%m-%d %H:%M:%S} IST\n"
                f"  Started:   {now_ist():%Y-%m-%d %H:%M:%S} IST"
            )

            run_snapshot(links, km, scheduled_time)
            completed += 1

    except KeyboardInterrupt:
        print(
            "\nCollection stopped by user. "
            "Previously saved files remain available."
        )

    finally:
        print("\n" + "=" * 70)
        print(f"Completed passes: {completed}/{len(schedule)}")
        print(f"Skipped slots: {skipped}")
        print("Requests remaining under local caps:")

        for name, remaining in km.remaining().items():
            print(f"  {name}: {remaining:,}")

        print("=" * 70)


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, KeyError) as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        sys.exit(1)
    except KeyboardInterrupt:
        print("\nCollection interrupted.")
        sys.exit(130)
