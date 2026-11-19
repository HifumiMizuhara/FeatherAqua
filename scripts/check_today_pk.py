import sys
import os
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), '..')))
from datetime import datetime
from pk_model import PkSimulator

sim = PkSimulator.from_json_file("sample_converted.json")

# Current time: 2026-10-28 14:38:53
dt_now = datetime(2026, 10, 28, 14, 38, 53)
t_now = dt_now.timestamp() / 3600.0

# Dose time: 2026-10-28 12:35:28
t_dose = 498099.591265
dt_dose = datetime.fromtimestamp(t_dose * 3600)

print(f"Dose time: {dt_dose.strftime('%Y-%m-%d %H:%M:%S')}, tH = {t_dose:.4f}")
print(f"Now time:  {dt_now.strftime('%Y-%m-%d %H:%M:%S')}, tH = {t_now:.4f} (elapsed: {t_now - t_dose:.2f}h = {(t_now - t_dose)*60:.1f} min)")

# Check concentrations at key times:
check_times = [
    ("08:00 (早晨)", datetime(2026, 10, 28, 8, 0, 0)),
    ("10:00 (上午)", datetime(2026, 10, 28, 10, 0, 0)),
    ("11:00 (上午)", datetime(2026, 10, 28, 11, 0, 0)),
    ("12:00 (中午用药前)", datetime(2026, 10, 28, 12, 0, 0)),
    ("12:35 (用药前一刻, Trough)", datetime.fromtimestamp((t_dose - 0.0001) * 3600)),
    ("13:00 (用药后 25 min)", datetime(2026, 10, 28, 13, 0, 0)),
    ("13:30 (用药后 55 min)", datetime(2026, 10, 28, 13, 30, 0)),
    ("14:00 (用药后 1.4 h)", datetime(2026, 10, 28, 14, 0, 0)),
    ("14:38:53 (当前时刻 现在)", dt_now),
]

print("\n--- Concentration timeline today ---")
for label, dt in check_times:
    t_val = dt.timestamp() / 3600.0
    bd = sim.breakdown_at(t_val)
    print(f"{dt.strftime('%H:%M:%S')} ({label:22}) | Total E2: {bd['total_pg_ml']:6.2f} pg/mL | Gel: {bd['gel_pg_ml']:5.2f} | Patch: {bd['patch_pg_ml']:5.2f} | Oral: {bd['oral_pg_ml']:5.2f} | CPA: {bd['cpa_ng_ml']:5.2f} ng/mL")

# Simulate upcoming hours to find peak
future_points = []
for m in range(0, 720, 10): # up to 12h later
    t_f = t_dose + m / 60.0
    bd = sim.breakdown_at(t_f)
    dt_f = datetime.fromtimestamp(t_f * 3600)
    future_points.append((dt_f, bd['total_pg_ml'], bd['gel_pg_ml'], bd['oral_pg_ml']))

peak_info = max(future_points, key=lambda x: x[1])
print(f"\nPeak today expected around: {peak_info[0].strftime('%H:%M')} at {peak_info[1]:.2f} pg/mL (Gel: {peak_info[2]:.2f}, Oral: {peak_info[3]:.2f})")
