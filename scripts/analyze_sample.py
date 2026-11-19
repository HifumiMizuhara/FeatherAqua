import sys
import os
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), '..')))
import json
from pk_model import PkSimulator, DoseEvent

with open("sample.json") as f:
    d = json.load(f)

events_data = d["data"]["events"]
events = []
for e in events_data:
    ext = dict(e.get("extras", {}))
    if "areaCM2" in ext and "areaCm2" not in ext:
        ext["areaCm2"] = ext["areaCM2"]
    events.append(DoseEvent(
        id=e["id"],
        route=e["route"],
        ester=e.get("ester", "E2"),
        time_h=float(e["timeH"]),
        dose_mg=float(e.get("doseMG", 0.0)),
        weight_kg=float(e.get("weightKG", 60.0)),
        extras=ext
    ))

sim = PkSimulator(events)

first_t = 498007.4
last_t = events[-1].time_h
print(f"Simulating from {first_t} to {last_t}...")

t = first_t
while t <= last_t + 1e-4:
    bd = sim.breakdown_at(t)
    dt = t - first_t
    tot = bd["total_pg_ml"]
    gel = bd["gel_pg_ml"]
    patch = bd["patch_pg_ml"]
    sl = bd["sublingual_pg_ml"]
    oral = bd["oral_pg_ml"]
    cpa = bd["cpa_ng_ml"]
    print(f"t={dt:5.1f}h | total E2: {tot:6.1f} pg/mL (gel: {gel:5.1f}, patch: {patch:5.1f}, sl: {sl:5.1f}, oral: {oral:5.1f}) | CPA: {cpa:5.2f} ng/mL")
    t += 4.0
