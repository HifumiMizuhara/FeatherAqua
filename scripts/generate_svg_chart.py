import os
import sys
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), '..')))
import json
from pk_model import PkSimulator

sim = PkSimulator.from_json_file("sample_converted.json")
first_gel_t = next(e.time_h for e in sim.events if e.route == "gel")

start_t = 497988.0
end_t = 498115.0

points = []
step = 0.25
t = start_t
while t <= end_t + 1e-5:
    bd = sim.breakdown_at(t)
    points.append({
        "t": round(t, 2),
        "rel_t": round(t - first_gel_t, 2),
        "total": round(bd["total_pg_ml"], 2),
        "gel": round(bd["gel_pg_ml"], 2),
        "patch": round(bd["patch_pg_ml"], 2),
        "oral": round(bd["oral_pg_ml"], 2),
        "cpa": round(bd["cpa_ng_ml"], 2)
    })
    t += step

# Filter events in window
events = []
for e in sim.events:
    if start_t <= e.time_h <= end_t:
        events.append({
            "id": e.id,
            "route": e.route,
            "ester": e.ester,
            "time_h": round(e.time_h, 2),
            "rel_t": round(e.time_h - first_gel_t, 2),
            "dose_mg": e.dose_mg,
            "extras": e.extras
        })

w = 1000
h = 520
pad_l = 70
pad_r = 70
pad_t = 50
pad_b = 60

plot_w = w - pad_l - pad_r
plot_h = h - pad_t - pad_b

min_t = points[0]["rel_t"]
max_t = points[-1]["rel_t"]
max_e2 = 320.0
max_cpa = 25.0

def get_x(rel_t):
    return pad_l + ((rel_t - min_t) / (max_t - min_t)) * plot_w

def get_y_e2(val):
    return h - pad_b - (val / max_e2) * plot_h

def get_y_cpa(val):
    return h - pad_b - (val / max_cpa) * plot_h

svg_parts = []
svg_parts.append(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {h}" width="100%" height="100%" style="background:#0f172a; font-family:-apple-system, BlinkMacSystemFont, Segoe UI, Roboto, sans-serif;">')

# Definitions & Gradients
svg_parts.append('''
<defs>
  <linearGradient id="totalGrad" x1="0%" y1="0%" x2="0%" y2="100%">
    <stop offset="0%" stop-color="#38bdf8" stop-opacity="0.3"/>
    <stop offset="100%" stop-color="#38bdf8" stop-opacity="0.0"/>
  </linearGradient>
  <linearGradient id="gelGrad" x1="0%" y1="0%" x2="0%" y2="100%">
    <stop offset="0%" stop-color="#f59e0b" stop-opacity="0.25"/>
    <stop offset="100%" stop-color="#f59e0b" stop-opacity="0.0"/>
  </linearGradient>
</defs>
''')

# Target Zone (100 - 200 pg/mL)
y_100 = get_y_e2(100)
y_200 = get_y_e2(200)
svg_parts.append(f'<rect x="{pad_l}" y="{y_200}" width="{plot_w}" height="{y_100 - y_200}" fill="#10b981" fill-opacity="0.1" />')
svg_parts.append(f'<line x1="{pad_l}" y1="{y_100}" x2="{pad_l + plot_w}" y2="{y_100}" stroke="#10b981" stroke-dasharray="4,4" stroke-opacity="0.4" stroke-width="1.5" />')
svg_parts.append(f'<line x1="{pad_l}" y1="{y_200}" x2="{pad_l + plot_w}" y2="{y_200}" stroke="#10b981" stroke-dasharray="4,4" stroke-opacity="0.4" stroke-width="1.5" />')
svg_parts.append(f'<text x="{pad_l + 10}" y="{y_200 + 16}" fill="#10b981" font-size="11" font-weight="600" opacity="0.8">临床治疗靶向区间 (100 - 200 pg/mL)</text>')

# Horizontal grid lines (E2)
for v in range(0, int(max_e2) + 1, 50):
    y = get_y_e2(v)
    svg_parts.append(f'<line x1="{pad_l}" y1="{y}" x2="{pad_l + plot_w}" y2="{y}" stroke="#334155" stroke-width="1" />')
    svg_parts.append(f'<text x="{pad_l - 12}" y="{y + 4}" fill="#94a3b8" font-size="11" text-anchor="end">{v}</text>')

# Right Y-axis for CPA
for c in range(0, int(max_cpa) + 1, 5):
    y = get_y_cpa(c)
    svg_parts.append(f'<text x="{pad_l + plot_w + 12}" y="{y + 4}" fill="#34d399" font-size="11" text-anchor="start">{c}</text>')

# Vertical time lines
time_ticks = [-12, 0, 12, 24, 36, 48, 60, 72, 84, 96, 108]
for tt in time_ticks:
    if min_t <= tt <= max_t:
        x = get_x(tt)
        is_zero = (tt == 0)
        stroke_color = "#f43f5e" if is_zero else "#1e293b"
        stroke_w = "2" if is_zero else "1"
        stroke_dash = 'stroke-dasharray="3,3"' if not is_zero else ""
        svg_parts.append(f'<line x1="{x}" y1="{pad_t}" x2="{x}" y2="{h - pad_b}" stroke="{stroke_color}" stroke-width="{stroke_w}" {stroke_dash}/>')
        label = ("+" if tt > 0 else "") + f"{tt}h"
        svg_parts.append(f'<text x="{x}" y="{h - pad_b + 18}" fill="{"#f43f5e" if is_zero else "#94a3b8"}" font-size="11" font-weight="{"bold" if is_zero else "normal"}" text-anchor="middle">{label}</text>')

# Draw Gel fill area
gel_pts = [f"{get_x(p['rel_t'])},{get_y_e2(p['gel'])}" for p in points]
gel_fill_d = f"M {get_x(points[0]['rel_t'])},{h - pad_b} L " + " L ".join(gel_pts) + f" L {get_x(points[-1]['rel_t'])},{h - pad_b} Z"
svg_parts.append(f'<path d="{gel_fill_d}" fill="url(#gelGrad)"/>')

# Draw Curves
def make_path_d(key, is_cpa=False):
    pts = []
    for p in points:
        x = get_x(p['rel_t'])
        y = get_y_cpa(p[key]) if is_cpa else get_y_e2(p[key])
        pts.append(f"{x:.1f},{y:.1f}")
    return "M " + " L ".join(pts)

# Patch curve
svg_parts.append(f'<path d="{make_path_d("patch")}" fill="none" stroke="#c084fc" stroke-width="1.8" stroke-dasharray="5,3"/>')

# Gel curve
svg_parts.append(f'<path d="{make_path_d("gel")}" fill="none" stroke="#f59e0b" stroke-width="2.2"/>')

# Total E2 curve
svg_parts.append(f'<path d="{make_path_d("total")}" fill="none" stroke="#38bdf8" stroke-width="3"/>')

# CPA curve
svg_parts.append(f'<path d="{make_path_d("cpa", is_cpa=True)}" fill="none" stroke="#34d399" stroke-width="2" stroke-dasharray="4,4"/>')

# Event Markers
for ev in events:
    x = get_x(ev["rel_t"])
    is_gel = (ev["route"] == "gel")
    dot_color = "#f59e0b" if is_gel else ("#c084fc" if "patch" in ev["route"] else "#38bdf8")
    svg_parts.append(f'<line x1="{x}" y1="{pad_t}" x2="{x}" y2="{h - pad_b}" stroke="{dot_color}" stroke-opacity="0.25" stroke-dasharray="2,2"/>')
    svg_parts.append(f'<circle cx="{x}" cy="{pad_t + 10}" r="3.5" fill="{dot_color}" stroke="#0f172a" stroke-width="1"/>')

# Warning bubble at peak
peak_p = max(points, key=lambda x: x["total"])
peak_x = get_x(peak_p["rel_t"])
peak_y = get_y_e2(peak_p["total"])
svg_parts.append(f'''
<g transform="translate({peak_x - 70}, {peak_y - 42})">
  <rect width="140" height="34" rx="6" fill="#1e293b" stroke="#f43f5e" stroke-width="1.5"/>
  <text x="70" y="15" fill="#f43f5e" font-size="11" font-weight="bold" text-anchor="middle">峰值 289.5 pg/mL</text>
  <text x="70" y="27" fill="#cbd5e1" font-size="9" text-anchor="middle">首日暴增 6 次凝胶 (6.5mg)</text>
</g>
<circle cx="{peak_x}" cy="{peak_y}" r="5" fill="#f43f5e" stroke="#ffffff" stroke-width="2"/>
''')

# Titles and Axis Legends
svg_parts.append(f'<text x="{pad_l}" y="28" fill="#ffffff" font-size="16" font-weight="bold">受试者使用 E2 凝胶期间血药动力学模拟曲线</text>')
svg_parts.append(f'<text x="{pad_l}" y="42" fill="#94a3b8" font-size="11">左轴: 雌二醇 E2 (pg/mL) | 右轴: 色普龙 CPA (ng/mL) | 相对时间 0h = 首次凝胶涂抹时刻 (t=498007.4h)</text>')

# Legend at bottom right
leg_x = pad_l + plot_w - 440
leg_y = 28
svg_parts.append(f'''
<g transform="translate({leg_x}, {leg_y})">
  <line x1="0" y1="0" x2="16" y2="0" stroke="#38bdf8" stroke-width="3"/>
  <text x="22" y="4" fill="#38bdf8" font-size="11" font-weight="600">总 E2</text>
  
  <line x1="75" y1="0" x2="91" y2="0" stroke="#f59e0b" stroke-width="2.2"/>
  <text x="97" y="4" fill="#f59e0b" font-size="11">凝胶</text>

  <line x1="140" y1="0" x2="156" y2="0" stroke="#c084fc" stroke-width="1.8" stroke-dasharray="4,2"/>
  <text x="162" y="4" fill="#c084fc" font-size="11">贴片</text>

  <line x1="205" y1="0" x2="221" y2="0" stroke="#34d399" stroke-width="2" stroke-dasharray="3,3"/>
  <text x="227" y="4" fill="#34d399" font-size="11">CPA</text>
  
  <rect x="270" y="-6" width="12" height="12" fill="#10b981" fill-opacity="0.3"/>
  <text x="288" y="4" fill="#10b981" font-size="11">靶向区(100-200)</text>
</g>
''')

svg_parts.append('</svg>')

svg_path = "/home/hifumi-mizuhara/.gemini/antigravity/brain/26908294-3991-45ab-953a-886763987cbc/pk_chart.svg"
with open(svg_path, "w", encoding="utf-8") as f:
    f.write("\n".join(svg_parts))

print(f"SVG chart generated successfully at: {svg_path}")
