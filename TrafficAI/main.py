"""TrafficAI v1: capture an authorized traffic map and summarize visible colors.

This is an image heuristic, not a road-level traffic measurement model.
"""

from __future__ import annotations

import argparse
import json
import math
import re
import sys
from datetime import datetime
from pathlib import Path
from typing import Any
from urllib.parse import urlsplit

import cv2
import numpy as np
from playwright.sync_api import TimeoutError as PlaywrightTimeoutError
from playwright.sync_api import sync_playwright

from vision.road_detector import RoadSegmentDetector
from vision.road_mapper import map_components_to_osm


ROOT = Path(__file__).resolve().parent
SCREENSHOT_DIR = ROOT / "screenshots"
RESULT_DIR = ROOT / "results"
VIEWPORT = {"width": 1920, "height": 1080}


def timestamp_tag() -> str:
    return datetime.now().astimezone().strftime("%Y%m%d_%H%M%S_%f")


def validate_url(url: str) -> str:
    parsed = urlsplit(url)
    if parsed.scheme not in {"http", "https"} or not parsed.netloc:
        raise ValueError("Enter a valid http:// or https:// map URL.")
    return url


class MapBrowser:
    def __init__(self, url: str) -> None:
        self.url = validate_url(url)

    def capture(self, screenshot_path: Path) -> None:
        print("[INFO] Launching Chromium…")
        with sync_playwright() as playwright:
            browser = playwright.chromium.launch(headless=False)
            try:
                page = browser.new_page(viewport=VIEWPORT, device_scale_factor=1)
                print("[INFO] Opening the authorized map URL…")
                try:
                    page.goto(self.url, wait_until="domcontentloaded", timeout=60_000)
                except PlaywrightTimeoutError:
                    # Some map sites keep network activity open; capture the visible page
                    # after the navigation timeout instead of failing without an image.
                    print("[WARN] Page load timed out; capturing the current visible page.")
                print("[INFO] Waiting for map tiles to render (8 seconds)…")
                page.wait_for_timeout(8_000)
                input("[INFO] Sign in or adjust the map if needed, then press Enter here to capture… ")
                page.screenshot(path=str(screenshot_path), full_page=False, animations="disabled")
                print(f"[SUCCESS] Screenshot saved: {screenshot_path}")
            finally:
                browser.close()


class TrafficDetector:
    def __init__(
        self,
        image_path: Path,
        source_url: str,
        roi: tuple[int, int, int, int] | None = None,
    ) -> None:
        self.image_path = image_path
        self.source_url = source_url
        raw = np.fromfile(str(image_path), dtype=np.uint8)
        self.image = cv2.imdecode(raw, cv2.IMREAD_COLOR)
        if self.image is None:
            raise ValueError(f"Could not read screenshot: {image_path}")

        height, width = self.image.shape[:2]
        self.roi = roi or (0, 0, width, height)
        x, y, roi_width, roi_height = self.roi
        if x < 0 or y < 0 or roi_width <= 0 or roi_height <= 0:
            raise ValueError("ROI must be X,Y,W,H with nonnegative origin and positive size.")
        if x + roi_width > width or y + roi_height > height:
            raise ValueError(f"ROI {self.roi} exceeds screenshot dimensions {width}x{height}.")

        cropped = self.image[y : y + roi_height, x : x + roi_width]
        self.hsv = cv2.cvtColor(cropped, cv2.COLOR_BGR2HSV)

    def detect_colors(self) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
        # HSV hue values in OpenCV range from 0 to 179. These broad thresholds are
        # starting points and may need tuning for the selected provider's map style.
        red_low = cv2.inRange(self.hsv, np.array([0, 100, 100]), np.array([10, 255, 255]))
        red_high = cv2.inRange(self.hsv, np.array([170, 100, 100]), np.array([179, 255, 255]))
        red = cv2.bitwise_or(red_low, red_high)
        orange = cv2.inRange(self.hsv, np.array([11, 100, 100]), np.array([25, 255, 255]))
        green = cv2.inRange(self.hsv, np.array([35, 50, 50]), np.array([85, 255, 255]))
        return red, orange, green

    def analyze(self) -> tuple[dict[str, Any], tuple[np.ndarray, np.ndarray, np.ndarray]]:
        red, orange, green = self.detect_colors()
        roi_pixels = int(self.hsv.shape[0] * self.hsv.shape[1])
        red_pixels = int(cv2.countNonZero(red))
        orange_pixels = int(cv2.countNonZero(orange))
        green_pixels = int(cv2.countNonZero(green))
        recognized_pixels = red_pixels + orange_pixels + green_pixels

        def pct(count: int, total: int) -> float:
            return round(100.0 * count / total, 2) if total else 0.0

        color_coverage = pct(recognized_pixels, roi_pixels)
        congested_share = pct(red_pixels + orange_pixels, recognized_pixels)
        red_share = pct(red_pixels, recognized_pixels)

        if recognized_pixels == 0:
            congestion = "INSUFFICIENT_TRAFFIC_COLORS"
        elif red_share >= 70:
            congestion = "SEVERE"
        elif red_share >= 40:
            congestion = "HIGH"
        elif congested_share >= 60:
            congestion = "MODERATE"
        else:
            congestion = "LOW"

        width, height = self.image.shape[1], self.image.shape[0]
        result = {
            "captured_at": datetime.now().astimezone().isoformat(timespec="seconds"),
            "source_host": urlsplit(self.source_url).hostname,
            "analysis_method": "HSV traffic-color pixel heuristic",
            "congestion_classification": congestion,
            "classification_confidence": "not calibrated",
            "roi_xywh": list(self.roi),
            "screenshot_width": width,
            "screenshot_height": height,
            "roi_pixel_count": roi_pixels,
            "red_pixel_percentage_of_roi": pct(red_pixels, roi_pixels),
            "orange_pixel_percentage_of_roi": pct(orange_pixels, roi_pixels),
            "green_pixel_percentage_of_roi": pct(green_pixels, roi_pixels),
            "recognized_traffic_color_coverage_percentage": color_coverage,
            "congested_colors_share_of_recognized_pixels": congested_share,
            "recognized_color_pixel_count": recognized_pixels,
            "warning": (
                "Illustrative image heuristic only. It counts matching colors in the selected screenshot region; "
                "it does not identify roads, vehicle speeds, traffic volume, or actual congestion. Map labels, "
                "controls, theme, zoom, and other colored features can affect the result."
            ),
        }
        return result, (red, orange, green)

    def save_annotated_image(self, result: dict[str, Any], output_path: Path) -> None:
        output = self.image.copy()
        x, y, width, height = self.roi
        if self.roi != (0, 0, self.image.shape[1], self.image.shape[0]):
            cv2.rectangle(output, (x, y), (x + width - 1, y + height - 1), (255, 255, 0), 2)
        overlay = output.copy()
        cv2.rectangle(overlay, (14, 14), (900, 128), (16, 28, 39), -1)
        cv2.addWeighted(overlay, 0.82, output, 0.18, 0, output)
        lines = [
            f"Image heuristic: {result['congestion_classification']}",
            f"Red {result['red_pixel_percentage_of_roi']}% | Orange {result['orange_pixel_percentage_of_roi']}% | Green {result['green_pixel_percentage_of_roi']}% of ROI",
            f"Recognized color coverage {result['recognized_traffic_color_coverage_percentage']}% | NOT a road-level measurement",
        ]
        for index, line in enumerate(lines):
            cv2.putText(output, line, (28, 48 + index * 34), cv2.FONT_HERSHEY_SIMPLEX, 0.7, (245, 250, 252), 2, cv2.LINE_AA)
        if not cv2.imwrite(str(output_path), output):
            raise OSError(f"Could not write annotated image: {output_path}")


def parse_roi(value: str | None) -> tuple[int, int, int, int] | None:
    if value is None:
        return None
    parts = re.fullmatch(r"\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*", value)
    if not parts:
        raise argparse.ArgumentTypeError("ROI must use X,Y,W,H, for example 120,80,1400,850")
    return tuple(int(part) for part in parts.groups())


def parse_bounds(value: str | None) -> tuple[float, float, float, float] | None:
    if value is None:
        return None
    try:
        bounds = tuple(float(part.strip()) for part in value.split(","))
    except ValueError as error:
        raise argparse.ArgumentTypeError("Bounds must use NORTH,SOUTH,EAST,WEST in decimal degrees.") from error
    if len(bounds) != 4:
        raise argparse.ArgumentTypeError("Bounds must use NORTH,SOUTH,EAST,WEST in decimal degrees.")
    north, south, east, west = bounds
    if north <= south or east <= west:
        raise argparse.ArgumentTypeError("Bounds require north > south and east > west.")
    if not (-85.05112878 < south < north < 85.05112878 and -180 <= west < east <= 180):
        raise argparse.ArgumentTypeError("Bounds must be valid Web Mercator longitude/latitude values.")
    return bounds


def save_report(result: dict[str, Any], report_path: Path) -> None:
    report_path.write_text(json.dumps(result, indent=2), encoding="utf-8")


def main() -> int:
    parser = argparse.ArgumentParser(description="Capture an authorized map URL and analyze visible traffic colors.")
    parser.add_argument("--url", help="Authorized HTTP(S) traffic map URL; prompted if omitted.")
    parser.add_argument("--roi", help="Optional map-only crop as X,Y,W,H (pixels).")
    parser.add_argument(
        "--bounds",
        help="Optional map-only ROI bounds: NORTH,SOUTH,EAST,WEST in decimal degrees; enables OSM matching.",
    )
    parser.add_argument("--max-snap-distance", type=float, default=40.0, help="Maximum OSM match distance in meters (default: 40).")
    args = parser.parse_args()

    try:
        roi = parse_roi(args.roi)
        bounds = parse_bounds(args.bounds)
        if args.max_snap_distance <= 0:
            raise ValueError("--max-snap-distance must be positive.")
        if not math.isfinite(args.max_snap_distance):
            raise ValueError("--max-snap-distance must be finite.")
        url = validate_url(args.url or input("Enter authorized map URL: ").strip())
        SCREENSHOT_DIR.mkdir(parents=True, exist_ok=True)
        RESULT_DIR.mkdir(parents=True, exist_ok=True)
        tag = timestamp_tag()
        screenshot_path = SCREENSHOT_DIR / f"traffic_{tag}.png"
        annotated_path = RESULT_DIR / f"analysis_{tag}.png"
        report_path = RESULT_DIR / f"report_{tag}.json"

        MapBrowser(url).capture(screenshot_path)
        detector = TrafficDetector(screenshot_path, url, roi)
        result, _ = detector.analyze()
        detector.save_annotated_image(result, annotated_path)

        print("\n[INFO] Starting candidate colored-component detection…")
        road_detector = RoadSegmentDetector(screenshot_path, roi)
        segments = road_detector.detect()
        if bounds:
            print("[INFO] Matching candidate components to nearby OpenStreetMap roads…")
            segments = map_components_to_osm(segments, road_detector.roi, bounds, args.max_snap_distance)
        components_path = RESULT_DIR / f"road_segments_{tag}.png"
        road_detector.visualize(segments, components_path)
        result["colored_component_count"] = len(segments)
        result["colored_components_by_class"] = {
            label: sum(segment["class"] == label for segment in segments)
            for label in ("HIGH", "MODERATE", "LOW")
        }
        result["colored_components"] = segments
        result["component_visualization"] = str(components_path.relative_to(ROOT))
        result["osm_matching"] = {
            "status": "matched_candidates" if bounds else "not_requested",
            "map_bounds_north_south_east_west": list(bounds) if bounds else None,
            "maximum_snap_distance_m": args.max_snap_distance if bounds else None,
            "candidate_matches_within_threshold": (
                sum((segment.get("osm_match") or {}).get("status") == "matched" for segment in segments)
                if bounds
                else 0
            ),
            "attribution": "© OpenStreetMap contributors (ODbL)" if bounds else None,
            "notice": (
                "A nearest-road match is a spatial hint only. The colored component has not been confirmed as traffic on that road."
                if bounds
                else "Supply --bounds for the map-only ROI to convert image pixels to coordinates and query OSM."
            ),
        }

        result["screenshot"] = str(screenshot_path.relative_to(ROOT))
        result["annotated_image"] = str(annotated_path.relative_to(ROOT))
        save_report(result, report_path)

        print("\nTRAFFICAI V1 IMAGE ANALYSIS")
        print(f"Classification: {result['congestion_classification']}")
        print(f"Traffic-color coverage in selected region: {result['recognized_traffic_color_coverage_percentage']}%")
        print(f"Candidate colored components (not verified roads): {len(segments)}")
        for segment in segments:
            print(
                f"Component {segment['id']} | Class: {segment['class']} | "
                f"Area: {segment['area']} pixels"
            )
        if bounds:
            matched = result["osm_matching"]["candidate_matches_within_threshold"]
            print(f"Nearest OSM road associations within threshold: {matched}/{len(segments)}")
        print(f"Component boxes: {components_path}")
        print(f"Annotated image: {annotated_path}")
        print(f"JSON report: {report_path}")
        print("Reminder: this is not a measured road-level congestion result.")
        return 0
    except Exception as error:
        print(f"[ERROR] {error}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
