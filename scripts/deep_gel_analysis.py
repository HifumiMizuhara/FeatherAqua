import sys
import os
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), '..')))
import json
from datetime import datetime, timedelta
from pk_model import PkSimulator, DoseEvent

with open("sample.json") as f:
    raw = json.load(f)

data = raw.get("data", raw)
events_data = data["events"]
events_data.sort(key=lambda x: x["timeH"])

# Find first gel event index
first_gel_idx = next(i for i, e in enumerate(events_data) if e["route"] == "gel")
gel_start_time = events_data[first_gel_idx]["timeH"]

print("="*70)
print(f"ANALYSIS OF GEL PERIOD: Starting at timeH = {gel_start_time}")
print("="*70)

# List all events from first gel event
gel_window_events = events_data[first_gel_idx:]
print(f"Total events in gel window: {len(gel_window_events)}")

# Prior status at gel_start_time:
# Check active patches right before first gel
active_patches = []
for e in events_data[:first_gel_idx]:
    if e["route"] == "patchApply":
        # check if removed
        pid = e["extras"].get("patchInstanceId", e["id"])
        removed = any(
            r["route"] == "patchRemove" and r["extras"].get("patchRemovalFor") == pid and r["timeH"] <= gel_start_time
            for r in events_data[:first_gel_idx]
        )
        if not removed:
            active_patches.append(e)

print(f"\nActive patches right before first gel dose (t={gel_start_time}):")
for p in active_patches:
    print(f"  - Patch ID: {p['id']}, rate: {p['extras'].get('releaseRateUGPerDay')} ug/d, applied at t={p['timeH']} ({gel_start_time - p['timeH']:.1f}h ago)")

print("\n--- Detailed timeline of all events during gel period ---")
for idx, e in enumerate(gel_window_events):
    dt = e["timeH"] - gel_start_time
    ext = e.get("extras", {})
    r = e["route"]
    d = e["doseMG"]
    es = e["ester"]
    t = e["timeH"]
    print(f"Event {idx+1:2d} | +{dt:6.2f}h (t={t:8.2f}) | {r:12} | {es:4} | {d:5.3f}mg | extras: {ext}")
