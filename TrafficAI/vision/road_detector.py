"""Find connected red, orange, and green image regions in a map screenshot.

The components are candidate traffic-overlay blobs, not verified road segments.
"""

from __future__ import annotations

from pathlib import Path
from typing import Any

import cv2
import numpy as np


class RoadSegmentDetector:
    """Detect colored components and draw candidate-region bounding boxes."""

    def __init__(self, image_path: str | Path, roi: tuple[int, int, int, int] | None = None) -> None:
        self.image_path = Path(image_path)
        encoded = np.fromfile(str(self.image_path), dtype=np.uint8)
        self.image = cv2.imdecode(encoded, cv2.IMREAD_COLOR)
        if self.image is None:
            raise ValueError(f"Image not found or unreadable: {self.image_path}")

        height, width = self.image.shape[:2]
        self.roi = roi or (0, 0, width, height)
        x, y, roi_width, roi_height = self.roi
        if x < 0 or y < 0 or roi_width <= 0 or roi_height <= 0:
            raise ValueError("ROI must be X,Y,W,H with nonnegative origin and positive size.")
        if x + roi_width > width or y + roi_height > height:
            raise ValueError(f"ROI {self.roi} exceeds screenshot dimensions {width}x{height}.")

        cropped = self.image[y : y + roi_height, x : x + roi_width]
        self.hsv = cv2.cvtColor(cropped, cv2.COLOR_BGR2HSV)
        self.kernel = np.ones((3, 3), dtype=np.uint8)

    def get_traffic_masks(self) -> dict[str, np.ndarray]:
        red1 = cv2.inRange(self.hsv, np.array([0, 100, 100]), np.array([10, 255, 255]))
        red2 = cv2.inRange(self.hsv, np.array([170, 100, 100]), np.array([179, 255, 255]))
        red = cv2.bitwise_or(red1, red2)
        orange = cv2.inRange(self.hsv, np.array([11, 100, 100]), np.array([25, 255, 255]))
        green = cv2.inRange(self.hsv, np.array([35, 50, 50]), np.array([85, 255, 255]))
        return {"HIGH": red, "MODERATE": orange, "LOW": green}

    def extract_segments(self, mask: np.ndarray, label: str) -> list[dict[str, Any]]:
        cleaned = cv2.morphologyEx(mask, cv2.MORPH_OPEN, self.kernel)
        cleaned = cv2.morphologyEx(cleaned, cv2.MORPH_CLOSE, self.kernel, iterations=2)
        count, _, stats, centroids = cv2.connectedComponentsWithStats(cleaned, connectivity=8)

        x_offset, y_offset = self.roi[0], self.roi[1]
        segments: list[dict[str, Any]] = []
        for component_index in range(1, count):
            x = int(stats[component_index, cv2.CC_STAT_LEFT])
            y = int(stats[component_index, cv2.CC_STAT_TOP])
            width = int(stats[component_index, cv2.CC_STAT_WIDTH])
            height = int(stats[component_index, cv2.CC_STAT_HEIGHT])
            area = int(stats[component_index, cv2.CC_STAT_AREA])
            if area < 8 or max(width, height) < 10:
                continue

            segments.append(
                {
                    "id": len(segments) + 1,
                    "class": label,
                    "x": x + x_offset,
                    "y": y + y_offset,
                    "width": width,
                    "height": height,
                    "area": area,
                    "center": [
                        round(float(centroids[component_index][0]) + x_offset, 1),
                        round(float(centroids[component_index][1]) + y_offset, 1),
                    ],
                    "object_type": "candidate_colored_component_not_verified_road",
                }
            )
        return segments

    def detect(self) -> list[dict[str, Any]]:
        segments: list[dict[str, Any]] = []
        for label, mask in self.get_traffic_masks().items():
            segments.extend(self.extract_segments(mask, label))
        for segment_id, segment in enumerate(segments, start=1):
            segment["id"] = segment_id
        return segments

    def visualize(self, segments: list[dict[str, Any]], output_path: str | Path) -> Path:
        output = self.image.copy()
        colors = {"HIGH": (0, 0, 255), "MODERATE": (0, 165, 255), "LOW": (0, 255, 0)}
        for segment in segments:
            x, y = segment["x"], segment["y"]
            width, height = segment["width"], segment["height"]
            color = colors[segment["class"]]
            cv2.rectangle(output, (x, y), (x + width - 1, y + height - 1), color, 2)
            road_name = (segment.get("osm_match") or {}).get("road_name")
            road_label = f" · {road_name}" if road_name else ""
            cv2.putText(
                output,
                f"{segment['id']} {segment['class']}{road_label}"[:72],
                (x, max(y - 5, 16)),
                cv2.FONT_HERSHEY_SIMPLEX,
                0.45,
                color,
                1,
                cv2.LINE_AA,
            )

        output_path = Path(output_path)
        output_path.parent.mkdir(parents=True, exist_ok=True)
        if not cv2.imwrite(str(output_path), output):
            raise OSError(f"Could not write component visualization: {output_path}")
        return output_path
