import sys
import os
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), '..')))
from datetime import datetime
from pk_model import PkSimulator, bateman, to_active_factor, CorePK, DoseEvent

with open("sample_converted.json") as f:
    import json
    data = json.load(f)

events_data = data["events"]

# Let us simulate with custom scrotal multiplier
def calc_custom_amount(event: DoseEvent, tau: float, scrotal_mult=4.0):
    if tau < 0.0 or event.dose_mg <= 0.0:
        return 0.0
    r = event.route
    if r == "gel":
        site = event.extras.get("gelSite", 0)
        ka = 0.04
        f_max = 0.060
        ke = CorePK.k_clear_e2
        
        # Scrotal site
        if site == 2:
            ka = 0.08 # faster absorption
            f = f_max * scrotal_mult
        else:
            area_cm2 = float(event.extras.get("areaCm2", event.extras.get("areaCM2", 750.0)))
            if area_cm2 > 0 and abs(area_cm2 - 750.0) > 1e-4:
                f = f_max * max(0.1, 1.0 - 0.31 * math.log(area_cm2 / 750.0))
            else:
                f = f_max
        active_factor = to_active_factor(event.ester, "ESTRADIOL")
        return bateman(event.dose_mg * active_factor, f, ka, ke, tau)
    return 0.0

import math

# Compare concentrations today at 12:35 (trough) and 14:38 (now)
t_trough = 498099.59
t_now = datetime(2026, 10, 28, 14, 38, 53).timestamp() / 3600.0

sim_std = PkSimulator.from_json_file("sample_converted.json")
std_trough = sim_std.breakdown_at(t_trough)
std_now = sim_std.breakdown_at(t_now)

print("Standard Model (No Scrotal Boost):")
print(f"  Trough (12:35): Total={std_trough['total_pg_ml']:.2f} pg/mL (Gel={std_trough['gel_pg_ml']:.2f}, Patch={std_trough['patch_pg_ml']:.2f})")
print(f"  Now    (14:38): Total={std_now['total_pg_ml']:.2f} pg/mL (Gel={std_now['gel_pg_ml']:.2f}, Patch={std_now['patch_pg_ml']:.2f}, Oral={std_now['oral_pg_ml']:.2f})")

# Calculate scrotal enhanced
for mult in [3.0, 4.0, 5.0]:
    total_gel_trough = 0.0
    total_gel_now = 0.0
    for e in sim_std.events:
        if e.route == "gel":
            total_gel_trough += calc_custom_amount(e, t_trough - e.time_h, scrotal_mult=mult)
            total_gel_now += calc_custom_amount(e, t_now - e.time_h, scrotal_mult=mult)
    
    scale = 1e9 / (CorePK.vd_per_kg_e2 * 60.0 * 1000.0)
    gel_pg_trough = total_gel_trough * scale
    gel_pg_now = total_gel_now * scale
    
    tot_trough = gel_pg_trough + std_trough['patch_pg_ml'] + std_trough['oral_pg_ml']
    tot_now = gel_pg_now + std_now['patch_pg_ml'] + std_now['oral_pg_ml']
    
    print(f"\nScrotal Multiplier = {mult:.1f}x:")
    print(f"  Trough (12:35): Total={tot_trough:.2f} pg/mL (Gel={gel_pg_trough:.2f}, Δ={tot_trough - std_trough['total_pg_ml']:+.2f})")
    print(f"  Now    (14:38): Total={tot_now:.2f} pg/mL (Gel={gel_pg_now:.2f}, Δ={tot_now - std_now['total_pg_ml']:+.2f})")
