from statistics import mean


def analyze_segment_observations(observations: list[dict]) -> dict:
    """Transparent first-pass congestion scoring for normalized provider readings."""
    scored = []
    for item in observations:
        try:
            current = float(item["current_speed_kph"])
            free_flow = float(item["free_flow_speed_kph"])
        except (KeyError, TypeError, ValueError):
            continue
        if current < 0 or free_flow <= 0:
            continue

        speed_ratio = min(current / free_flow, 1.0)
        index = round((1.0 - speed_ratio) * 100, 1)
        if speed_ratio >= 0.8:
            level = "free"
        elif speed_ratio >= 0.6:
            level = "moderate"
        elif speed_ratio >= 0.4:
            level = "heavy"
        else:
            level = "severe"
        scored.append({
            "segment_id": item.get("segment_id"),
            "current_speed_kph": current,
            "free_flow_speed_kph": free_flow,
            "speed_ratio": round(speed_ratio, 3),
            "congestion_index": index,
            "level": level,
        })

    if not scored:
        return {"status": "insufficient_data", "segments_scored": 0, "segments": []}

    return {
        "status": "analyzed",
        "segments_scored": len(scored),
        "mean_congestion_index": round(mean(segment["congestion_index"] for segment in scored), 1),
        "hotspot_count": sum(segment["level"] in {"heavy", "severe"} for segment in scored),
        "segments": scored,
        "method": "speed_ratio_baseline_v1",
    }
