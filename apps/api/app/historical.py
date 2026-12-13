from collections import defaultdict
from datetime import datetime
from statistics import mean
from zoneinfo import ZoneInfo


def estimate_historical_profile(snapshots, target_at: datetime, timezone_name: str, minimum_days: int = 3) -> dict:
    """Estimate typical congestion from observations at the same local weekday and 15-minute slot."""
    zone = ZoneInfo(timezone_name)
    target_local = target_at.astimezone(zone)
    target_slot = (target_local.hour * 60 + target_local.minute) // 15
    by_segment_and_day: dict[tuple[str, object], list[float]] = defaultdict(list)
    matching_days: set[object] = set()

    for snapshot in snapshots:
        captured_at = snapshot.captured_at
        if captured_at.tzinfo is None:
            continue
        captured_local = captured_at.astimezone(zone)
        slot = (captured_local.hour * 60 + captured_local.minute) // 15
        if captured_local.weekday() != target_local.weekday() or slot != target_slot:
            continue

        for item in snapshot.observations or []:
            segment_id = item.get("segment_id")
            try:
                current_speed = float(item["current_speed_kph"])
                free_flow_speed = float(item["free_flow_speed_kph"])
            except (KeyError, TypeError, ValueError):
                continue
            if not segment_id or current_speed < 0 or free_flow_speed <= 0:
                continue
            index = round((1 - min(current_speed / free_flow_speed, 1.0)) * 100, 1)
            day = captured_local.date()
            by_segment_and_day[(str(segment_id), day)].append(index)
            matching_days.add(day)

    segment_days: dict[str, list[tuple[object, float]]] = defaultdict(list)
    for (segment_id, day), values in by_segment_and_day.items():
        segment_days[segment_id].append((day, mean(values)))

    predictions = []
    for segment_id, day_values in segment_days.items():
        if len(day_values) < minimum_days:
            continue
        index = round(mean(value for _, value in day_values), 1)
        if index < 20:
            level = "free"
        elif index < 40:
            level = "moderate"
        elif index < 60:
            level = "heavy"
        else:
            level = "severe"
        predictions.append({
            "segment_id": segment_id,
            "typical_congestion_index": index,
            "typical_level": level,
            "matched_days": len(day_values),
        })

    predictions.sort(key=lambda item: item["typical_congestion_index"], reverse=True)
    return {
        "status": "ready" if predictions else "insufficient_history",
        "estimate_type": "historical_typical_pattern",
        "target_time_local": target_local.isoformat(),
        "matched_weekday": target_local.strftime("%A"),
        "matched_time_slot_local": f"{target_slot // 4:02d}:{(target_slot % 4) * 15:02d}",
        "matching_dates": len(matching_days),
        "minimum_matching_days": minimum_days,
        "segments_predicted": len(predictions),
        "segments": predictions,
        "notice": "This is a historical typical-pattern estimate, not a live traffic reading.",
    }
