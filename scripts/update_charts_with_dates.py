import os
import sys
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), '..')))
import json
from datetime import datetime
from pk_model import PkSimulator

sim = PkSimulator.from_json_file("sample_converted.json")

# Define time window: 2026-10-23 20:00 to 2026-10-28 22:00
start_t = 497988.0
end_t = 498115.0

points = []
step = 0.25 # every 15 minutes
t = start_t
while t <= end_t + 1e-5:
    bd = sim.breakdown_at(t)
    dt = datetime.fromtimestamp(t * 3600)
    points.append({
        "t": round(t, 2),
        "iso": dt.strftime("%Y-%m-%d %H:%M"),
        "date_short": dt.strftime("%m-%d %H:%M"),
        "day_str": dt.strftime("%m-%d"),
        "hour_str": dt.strftime("%H:%M"),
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
        dt = datetime.fromtimestamp(e.time_h * 3600)
        ext = dict(e.extras)
        events.append({
            "id": e.id,
            "route": e.route,
            "ester": e.ester,
            "time_h": round(e.time_h, 2),
            "iso": dt.strftime("%Y-%m-%d %H:%M"),
            "date_short": dt.strftime("%m-%d %H:%M"),
            "dose_mg": e.dose_mg,
            "extras": ext
        })

artifact_dir = "/home/hifumi-mizuhara/.gemini/antigravity/brain/26908294-3991-45ab-953a-886763987cbc"
os.makedirs(artifact_dir, exist_ok=True)

# Generate SVG
w = 1000
h = 540
pad_l = 65
pad_r = 65
pad_t = 65
pad_b = 65

plot_w = w - pad_l - pad_r
plot_h = h - pad_t - pad_b

min_t = start_t
max_t = end_t
max_e2 = 320.0
max_cpa = 25.0

def get_x(t_val):
    return pad_l + ((t_val - min_t) / (max_t - min_t)) * plot_w

def get_y_e2(val):
    return h - pad_b - (val / max_e2) * plot_h

def get_y_cpa(val):
    return h - pad_b - (val / max_cpa) * plot_h

svg_parts = []
svg_parts.append(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {h}" width="100%" height="100%" style="background:#0f172a; font-family:-apple-system, BlinkMacSystemFont, Segoe UI, Roboto, sans-serif;">')

svg_parts.append('''
<defs>
  <linearGradient id="totalGrad" x1="0%" y1="0%" x2="0%" y2="100%">
    <stop offset="0%" stop-color="#38bdf8" stop-opacity="0.25"/>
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
svg_parts.append(f'<rect x="{pad_l}" y="{y_200}" width="{plot_w}" height="{y_100 - y_200}" fill="#10b981" fill-opacity="0.09" />')
svg_parts.append(f'<line x1="{pad_l}" y1="{y_100}" x2="{pad_l + plot_w}" y2="{y_100}" stroke="#10b981" stroke-dasharray="4,4" stroke-opacity="0.4" stroke-width="1.5" />')
svg_parts.append(f'<line x1="{pad_l}" y1="{y_200}" x2="{pad_l + plot_w}" y2="{y_200}" stroke="#10b981" stroke-dasharray="4,4" stroke-opacity="0.4" stroke-width="1.5" />')
svg_parts.append(f'<text x="{pad_l + 10}" y="{y_200 + 16}" fill="#10b981" font-size="11" font-weight="600" opacity="0.85">临床安全目标区间 (100 - 200 pg/mL)</text>')

# Horizontal grid lines (E2)
for v in range(0, int(max_e2) + 1, 50):
    y = get_y_e2(v)
    svg_parts.append(f'<line x1="{pad_l}" y1="{y}" x2="{pad_l + plot_w}" y2="{y}" stroke="#334155" stroke-width="1" />')
    svg_parts.append(f'<text x="{pad_l - 12}" y="{y + 4}" fill="#94a3b8" font-size="11" text-anchor="end">{v}</text>')

# Right Y-axis for CPA
for c in range(0, int(max_cpa) + 1, 5):
    y = get_y_cpa(c)
    svg_parts.append(f'<text x="{pad_l + plot_w + 12}" y="{y + 4}" fill="#34d399" font-size="11" text-anchor="start">{c}</text>')

# Vertical Calendar Day Grid lines (Every 12h: 00:00 & 12:00)
# Start around 2026-10-24 00:00 (tH = 497991.0)
curr_day = datetime(2026, 10, 24, 0, 0)
while True:
    t_val = curr_day.timestamp() / 3600.0
    if t_val > end_t:
        break
    if t_val >= start_t:
        x = get_x(t_val)
        is_midnight = (curr_day.hour == 0)
        stroke_color = "#334155" if is_midnight else "#1e293b"
        stroke_w = "1.5" if is_midnight else "1"
        stroke_dash = "" if is_midnight else 'stroke-dasharray="2,2"'
        svg_parts.append(f'<line x1="{x}" y1="{pad_t}" x2="{x}" y2="{h - pad_b}" stroke="{stroke_color}" stroke-width="{stroke_w}" {stroke_dash}/>')
        
        if is_midnight:
            date_label = curr_day.strftime("%m月%d日")
            svg_parts.append(f'<text x="{x}" y="{h - pad_b + 18}" fill="#f1f5f9" font-size="11" font-weight="bold" text-anchor="middle">{date_label}</text>')
        else:
            svg_parts.append(f'<text x="{x}" y="{h - pad_b + 16}" fill="#64748b" font-size="10" text-anchor="middle">12:00</text>')

    # add 12 hours
    curr_day = datetime.fromtimestamp(curr_day.timestamp() + 12 * 3600)

# Draw Gel fill area
gel_pts = [f"{get_x(p['t']):.1f},{get_y_e2(p['gel']):.1f}" for p in points]
gel_fill_d = f"M {get_x(points[0]['t']):.1f},{h - pad_b} L " + " L ".join(gel_pts) + f" L {get_x(points[-1]['t']):.1f},{h - pad_b} Z"
svg_parts.append(f'<path d="{gel_fill_d}" fill="url(#gelGrad)"/>')

# Draw Curves
def make_path_d(key, is_cpa=False):
    pts = []
    for p in points:
        x = get_x(p['t'])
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
    x = get_x(ev["time_h"])
    is_gel = (ev["route"] == "gel")
    dot_color = "#f59e0b" if is_gel else ("#c084fc" if "patch" in ev["route"] else "#38bdf8")
    svg_parts.append(f'<line x1="{x}" y1="{pad_t}" x2="{x}" y2="{h - pad_b}" stroke="{dot_color}" stroke-opacity="0.25" stroke-dasharray="2,2"/>')
    svg_parts.append(f'<circle cx="{x}" cy="{pad_t + 10}" r="3.5" fill="{dot_color}" stroke="#0f172a" stroke-width="1"/>')

# Transition Callouts
svg_parts.append(f'''
<g transform="translate({get_x(498007.4) - 60}, {pad_t + 25})">
  <rect width="130" height="42" rx="6" fill="#1e293b" fill-opacity="0.95" stroke="#f59e0b" stroke-width="1.2"/>
  <text x="65" y="16" fill="#f59e0b" font-size="10" font-weight="bold" text-anchor="middle">10-24 16:24 首次转凝胶</text>
  <text x="65" y="30" fill="#94a3b8" font-size="9" text-anchor="middle">试用 5x 凝胶 (现已弃用)</text>
</g>
''')

# Steady state target callout at end
svg_parts.append(f'''
<g transform="translate({get_x(498099.0) - 130}, {get_y_e2(105) - 35})">
  <rect width="135" height="38" rx="6" fill="#1e293b" fill-opacity="0.95" stroke="#38bdf8" stroke-width="1.2"/>
  <text x="67" y="16" fill="#38bdf8" font-size="10" font-weight="bold" text-anchor="middle">现行稳态: ~105 pg/mL</text>
  <text x="67" y="29" fill="#10b981" font-size="9" text-anchor="middle">1 贴片 (50μg) + 常规凝胶</text>
</g>
''')

# Titles and Axis Legends
svg_parts.append(f'<text x="{pad_l}" y="26" fill="#ffffff" font-size="16" font-weight="bold">受试者“3贴片 $\\rightarrow$ 1贴片+凝胶”过渡期血药动力学曲线</text>')
svg_parts.append(f'<text x="{pad_l}" y="42" fill="#94a3b8" font-size="11">横轴: 实际日历日期 (2026年10月23日～28日) | 左轴: 雌二醇 E2 (pg/mL) | 右轴: 色普龙 CPA (ng/mL, 处方 12.5mg q2d 稳定谷值 ~12 ng/mL)</text>')

# Legend at bottom right
leg_x = pad_l + plot_w - 470
leg_y = 26
svg_parts.append(f'''
<g transform="translate({leg_x}, {leg_y})">
  <line x1="0" y1="0" x2="16" y2="0" stroke="#38bdf8" stroke-width="3"/>
  <text x="22" y="4" fill="#38bdf8" font-size="11" font-weight="600">总 E2</text>
  
  <line x1="75" y1="0" x2="91" y2="0" stroke="#f59e0b" stroke-width="2.2"/>
  <text x="97" y="4" fill="#f59e0b" font-size="11">凝胶</text>

  <line x1="140" y1="0" x2="156" y2="0" stroke="#c084fc" stroke-width="1.8" stroke-dasharray="4,2"/>
  <text x="162" y="4" fill="#c084fc" font-size="11">贴片</text>

  <line x1="205" y1="0" x2="221" y2="0" stroke="#34d399" stroke-width="2" stroke-dasharray="3,3"/>
  <text x="227" y="4" fill="#34d399" font-size="11">CPA (q2d)</text>
  
  <rect x="290" y="-6" width="12" height="12" fill="#10b981" fill-opacity="0.3"/>
  <text x="308" y="4" fill="#10b981" font-size="11">靶向区(100-200)</text>
</g>
''')

svg_parts.append('</svg>')

svg_path = os.path.join(artifact_dir, "pk_chart.svg")
with open(svg_path, "w", encoding="utf-8") as f:
    f.write("\n".join(svg_parts))

print("Updated SVG with calendar dates.")

# Generate updated interactive HTML with calendar dates
html_content = f"""<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8">
  <title>“3贴片转1贴片+凝胶”过渡期血药动力学曲线</title>
  <script src="https://www.gstatic.com/antigravity/web/dev/tailwindcss.min.js"></script>
  <style>
    body {{
      background: transparent;
      color: #f8fafc;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    }}
    .tooltip {{
      position: absolute;
      pointer-events: none;
      background: rgba(15, 23, 42, 0.96);
      border: 1px solid #475569;
      border-radius: 8px;
      padding: 10px 14px;
      font-size: 12px;
      box-shadow: 0 10px 25px -5px rgba(0, 0, 0, 0.5);
      transition: opacity 0.1s ease;
      z-index: 50;
      display: none;
    }}
  </style>
</head>
<body class="p-4 antialiased">
  <div class="max-w-5xl mx-auto bg-slate-900 border border-slate-750 rounded-2xl shadow-2xl p-6 text-slate-100 border-slate-700">
    <!-- Header -->
    <div class="flex flex-col sm:flex-row sm:items-center justify-between pb-5 border-b border-slate-800 gap-4">
      <div>
        <div class="flex items-center gap-2">
          <span class="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-sky-500/10 text-sky-400 border border-sky-500/20">
            方案过渡期 (3贴片 $\\rightarrow$ 1贴片+凝胶)
          </span>
          <span class="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
            CPA 12.5mg q2d (处方正常)
          </span>
          <span class="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-500/10 text-amber-400 border border-amber-500/20">
            5x 凝胶已停用
          </span>
        </div>
        <h2 class="text-xl font-bold text-white mt-2">受试者血药动力学日历演变图 (2026年10月23日～28日)</h2>
        <p class="text-xs text-slate-400 mt-0.5">横坐标标定为实际就诊与服药日期，已对齐 CPA 隔日给药方案及贴片向凝胶梯次过渡的生理稳态</p>
      </div>

      <!-- Quick Metrics -->
      <div class="grid grid-cols-3 gap-3 text-center sm:text-right">
        <div class="bg-slate-800/60 border border-slate-700/50 rounded-xl px-3 py-2">
          <div class="text-[11px] text-slate-400 font-medium">当前稳态总 E2</div>
          <div class="text-base font-bold text-sky-400">105.1 <span class="text-[10px] text-slate-400">pg/mL</span></div>
        </div>
        <div class="bg-slate-800/60 border border-slate-700/50 rounded-xl px-3 py-2">
          <div class="text-[11px] text-slate-400 font-medium">现行 1贴片贡献</div>
          <div class="text-base font-bold text-purple-400">42.3 <span class="text-[10px] text-slate-400">pg/mL</span></div>
        </div>
        <div class="bg-slate-800/60 border border-slate-700/50 rounded-xl px-3 py-2">
          <div class="text-[11px] text-slate-400 font-medium">CPA q2d 稳定谷浓度</div>
          <div class="text-base font-bold text-emerald-400">12.5 <span class="text-[10px] text-slate-400">ng/mL</span></div>
        </div>
      </div>
    </div>

    <!-- Chart Legends -->
    <div class="flex flex-wrap items-center justify-between gap-3 my-4 text-xs">
      <div class="flex flex-wrap items-center gap-4">
        <div class="flex items-center gap-1.5 cursor-pointer" onclick="toggleSeries('total')">
          <span class="w-3.5 h-1 bg-sky-400 rounded-full inline-block"></span>
          <span class="font-semibold text-slate-200">总雌二醇 (Total E2)</span>
        </div>
        <div class="flex items-center gap-1.5 cursor-pointer" onclick="toggleSeries('gel')">
          <span class="w-3.5 h-1 bg-amber-400 rounded-full inline-block"></span>
          <span class="text-slate-300">凝胶贡献 (Gel E2)</span>
        </div>
        <div class="flex items-center gap-1.5 cursor-pointer" onclick="toggleSeries('patch')">
          <span class="w-3.5 h-1 bg-purple-400 rounded-full inline-block"></span>
          <span class="text-slate-300">贴片贡献 (Patch E2)</span>
        </div>
        <div class="flex items-center gap-1.5 cursor-pointer" onclick="toggleSeries('cpa')">
          <span class="w-3.5 h-1 bg-emerald-400 rounded-full inline-block stroke-dash"></span>
          <span class="text-slate-300">色普龙 (CPA, ng/mL)</span>
        </div>
      </div>

      <div class="flex items-center gap-3 text-slate-400">
        <div class="flex items-center gap-1">
          <span class="w-2.5 h-2.5 rounded-full bg-emerald-500/20 border border-emerald-500/40 inline-block"></span>
          <span>目标靶向区 (100-200 pg/mL)</span>
        </div>
      </div>
    </div>

    <!-- Main Canvas Chart Container -->
    <div class="relative w-full aspect-[2/1] min-h-[360px] max-h-[460px] bg-slate-950/60 border border-slate-800 rounded-xl overflow-hidden p-2">
      <canvas id="pkCanvas" class="w-full h-full block"></canvas>
      <div id="tooltip" class="tooltip"></div>
    </div>

    <!-- Detailed Clinical Phase Summary -->
    <div class="grid grid-cols-1 md:grid-cols-4 gap-3 mt-4 text-xs">
      <div class="bg-slate-800/40 border border-purple-500/30 rounded-xl p-3">
        <div class="font-bold text-purple-400 mb-1">10月23日: 原 3贴片基线</div>
        <p class="text-slate-300 leading-relaxed">
          基线采用 3 张 50μg 贴片，血药浓度稳定维持在 <b>~135 pg/mL</b>，处于理想治疗区间。
        </p>
      </div>

      <div class="bg-slate-800/40 border border-amber-500/30 rounded-xl p-3">
        <div class="font-bold text-amber-400 mb-1">10月24日: 试验性 5x 凝胶</div>
        <p class="text-slate-300 leading-relaxed">
          揭除 2 张贴片并试用 5x 浓缩凝胶。由于短时间内试用与涂抹叠加，E2 暂时冲至 <b>289 pg/mL</b>（现已弃用该试制品）。
        </p>
      </div>

      <div class="bg-slate-800/40 border border-slate-800 rounded-xl p-3">
        <div class="font-bold text-slate-300 mb-1">10月25日~27日: 换用常规凝胶</div>
        <p class="text-slate-300 leading-relaxed">
          全面切换至常规商业凝胶，并保留 1 张 50μg 贴片。血药浓度平稳下降并向新稳态靠拢。
        </p>
      </div>

      <div class="bg-slate-800/40 border border-emerald-500/30 rounded-xl p-3 bg-emerald-950/10">
        <div class="font-bold text-emerald-400 mb-1">10月28日: 达成当前目标稳态</div>
        <p class="text-slate-300 leading-relaxed">
          目前 <b>1贴片+常规凝胶</b> 方案成功维持在 <b>~105 pg/mL</b>；CPA q2d 保持稳定抗雄，方案顺利过渡。
        </p>
      </div>
    </div>
  </div>

  <script>
    const points = {json.dumps(points)};
    const events = {json.dumps(events)};

    const canvas = document.getElementById('pkCanvas');
    const ctx = canvas.getContext('2d');
    const tooltip = document.getElementById('tooltip');

    let isVisible = {{
      total: true,
      gel: true,
      patch: true,
      oral: true,
      cpa: true
    }};

    function toggleSeries(key) {{
      isVisible[key] = !isVisible[key];
      draw();
    }}

    let rect = canvas.getBoundingClientRect();
    let dpr = window.devicePixelRatio || 1;

    function resize() {{
      rect = canvas.getBoundingClientRect();
      dpr = window.devicePixelRatio || 1;
      canvas.width = rect.width * dpr;
      canvas.height = rect.height * dpr;
      draw();
    }}
    window.addEventListener('resize', resize);

    const padding = {{ left: 60, right: 60, top: 25, bottom: 45 }};
    const minT = points[0].t;
    const maxT = points[points.length - 1].t;
    const maxE2 = 320;
    const maxCPA = 25;

    function getX(tVal) {{
      const plotW = canvas.width - (padding.left + padding.right) * dpr;
      return padding.left * dpr + ((tVal - minT) / (maxT - minT)) * plotW;
    }}

    function getY_E2(val) {{
      const plotH = canvas.height - (padding.top + padding.bottom) * dpr;
      return canvas.height - padding.bottom * dpr - (val / maxE2) * plotH;
    }}

    function getY_CPA(val) {{
      const plotH = canvas.height - (padding.top + padding.bottom) * dpr;
      return canvas.height - padding.bottom * dpr - (val / maxCPA) * plotH;
    }}

    function draw() {{
      ctx.clearRect(0, 0, canvas.width, canvas.height);

      const plotW = canvas.width - (padding.left + padding.right) * dpr;
      const plotH = canvas.height - (padding.top + padding.bottom) * dpr;

      // 1. Target Therapeutic Zone (100 - 200 pg/mL)
      const yTargetLow = getY_E2(100);
      const yTargetHigh = getY_E2(200);
      ctx.fillStyle = 'rgba(16, 185, 129, 0.08)';
      ctx.fillRect(padding.left * dpr, yTargetHigh, plotW, yTargetLow - yTargetHigh);

      ctx.strokeStyle = 'rgba(16, 185, 129, 0.25)';
      ctx.setLineDash([4 * dpr, 4 * dpr]);
      ctx.beginPath();
      ctx.moveTo(padding.left * dpr, yTargetLow);
      ctx.lineTo(padding.left * dpr + plotW, yTargetLow);
      ctx.moveTo(padding.left * dpr, yTargetHigh);
      ctx.lineTo(padding.left * dpr + plotW, yTargetHigh);
      ctx.stroke();
      ctx.setLineDash([]);

      // 2. Horizontal Grid lines
      ctx.strokeStyle = '#1e293b';
      ctx.lineWidth = 1 * dpr;
      ctx.fillStyle = '#64748b';
      ctx.font = `${{10 * dpr}}px sans-serif`;
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';

      for (let v = 0; v <= maxE2; v += 50) {{
        const y = getY_E2(v);
        ctx.beginPath();
        ctx.moveTo(padding.left * dpr, y);
        ctx.lineTo(padding.left * dpr + plotW, y);
        ctx.stroke();
        ctx.fillText(v, (padding.left - 8) * dpr, y);
      }}

      // CPA right axis labels
      ctx.textAlign = 'left';
      ctx.fillStyle = '#10b981';
      for (let c = 0; c <= maxCPA; c += 5) {{
        const y = getY_CPA(c);
        ctx.fillText(c, canvas.width - (padding.right - 8) * dpr, y);
      }}

      // 3. Calendar Date Grid lines (Every 12 hours)
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';

      let currTimeMs = new Date('2026-10-24T00:00:00+09:00').getTime();
      const endTimeMs = new Date('2026-10-29T00:00:00+09:00').getTime();

      while (currTimeMs <= endTimeMs) {{
        const tVal = currTimeMs / (3600 * 1000);
        if (tVal >= minT && tVal <= maxT) {{
          const x = getX(tVal);
          const dObj = new Date(currTimeMs);
          const isMidnight = (dObj.getHours() === 0);

          ctx.beginPath();
          ctx.strokeStyle = isMidnight ? '#334155' : '#1e293b';
          ctx.lineWidth = (isMidnight ? 1.5 : 1) * dpr;
          if (!isMidnight) ctx.setLineDash([2 * dpr, 2 * dpr]);
          else ctx.setLineDash([]);

          ctx.moveTo(x, padding.top * dpr);
          ctx.lineTo(x, canvas.height - padding.bottom * dpr);
          ctx.stroke();
          ctx.setLineDash([]);

          if (isMidnight) {{
            ctx.fillStyle = '#f1f5f9';
            ctx.font = `bold ${{11 * dpr}}px sans-serif`;
            const m = dObj.getMonth() + 1;
            const d = dObj.getDate();
            ctx.fillText(`${{m}}月${{d}}日`, x, canvas.height - (padding.bottom - 8) * dpr);
          }} else {{
            ctx.fillStyle = '#64748b';
            ctx.font = `${{9.5 * dpr}}px sans-serif`;
            ctx.fillText('12:00', x, canvas.height - (padding.bottom - 7) * dpr);
          }}
        }}
        currTimeMs += 12 * 3600 * 1000;
      }}

      // 4. Draw Curves
      function drawPath(key, color, isCPA = false, isDash = false) {{
        if (!isVisible[key]) return;
        ctx.beginPath();
        ctx.strokeStyle = color;
        ctx.lineWidth = (key === 'total' ? 2.5 : 1.5) * dpr;
        if (isDash) ctx.setLineDash([4 * dpr, 3 * dpr]);
        else ctx.setLineDash([]);

        for (let i = 0; i < points.length; i++) {{
          const p = points[i];
          const x = getX(p.t);
          const y = isCPA ? getY_CPA(p[key]) : getY_E2(p[key]);
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }}
        ctx.stroke();
        ctx.setLineDash([]);
      }}

      drawPath('patch', '#c084fc');
      drawPath('gel', '#fbbf24');
      drawPath('total', '#38bdf8');
      drawPath('cpa', '#34d399', true, true);

      // 5. Draw Event Markers
      events.forEach(ev => {{
        const x = getX(ev.time_h);
        const yTop = padding.top * dpr;
        const yBottom = canvas.height - padding.bottom * dpr;

        ctx.strokeStyle = ev.route === 'gel' ? 'rgba(251, 191, 36, 0.3)' : 'rgba(148, 163, 184, 0.2)';
        ctx.lineWidth = 1 * dpr;
        ctx.setLineDash([2 * dpr, 2 * dpr]);
        ctx.beginPath();
        ctx.moveTo(x, yTop);
        ctx.lineTo(x, yBottom);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.fillStyle = ev.route === 'gel' ? '#f59e0b' : (ev.route === 'patchApply' ? '#a855f7' : (ev.route === 'oral' ? '#38bdf8' : '#64748b'));
        ctx.beginPath();
        ctx.arc(x, yTop + 8 * dpr, 3.5 * dpr, 0, Math.PI * 2);
        ctx.fill();
      }});
    }}

    // Hover Interaction
    canvas.addEventListener('mousemove', (e) => {{
      const mouseX = (e.clientX - rect.left) * dpr;
      const plotW = canvas.width - (padding.left + padding.right) * dpr;
      const tVal = minT + ((mouseX - padding.left * dpr) / plotW) * (maxT - minT);

      if (tVal < minT || tVal > maxT) {{
        tooltip.style.display = 'none';
        return;
      }}

      let closest = points[0];
      let minDiff = Infinity;
      points.forEach(p => {{
        const diff = Math.abs(p.t - tVal);
        if (diff < minDiff) {{
          minDiff = diff;
          closest = p;
        }}
      }});

      const nearEvent = events.find(ev => Math.abs(ev.time_h - closest.t) < 0.6);

      let content = `
        <div class="font-bold text-slate-200 border-b border-slate-750 pb-1 mb-1.5 flex justify-between gap-4">
          <span class="text-sky-300">📅 ${{closest.iso}}</span>
        </div>
        <div class="space-y-1">
          <div class="flex items-center justify-between gap-4">
            <span class="text-sky-400 font-semibold">总雌二醇 (E2):</span>
            <span class="font-bold text-white">${{closest.total.toFixed(1)}} pg/mL</span>
          </div>
          <div class="flex items-center justify-between gap-4 text-[11px] text-amber-300">
            <span>↳ 凝胶 (Gel):</span>
            <span>${{closest.gel.toFixed(1)}} pg/mL</span>
          </div>
          <div class="flex items-center justify-between gap-4 text-[11px] text-purple-300">
            <span>↳ 贴片 (Patch):</span>
            <span>${{closest.patch.toFixed(1)}} pg/mL</span>
          </div>
          <div class="flex items-center justify-between gap-4 text-emerald-400 border-t border-slate-750 pt-1 mt-1">
            <span>色普龙 (CPA q2d):</span>
            <span class="font-bold">${{closest.cpa.toFixed(2)}} ng/mL</span>
          </div>
        </div>
      `;

      if (nearEvent) {{
        content += `
          <div class="mt-2 pt-1.5 border-t border-slate-700 text-amber-300 text-[11px]">
            ⚡ <b>给药事件:</b> ${{nearEvent.route}} (${{nearEvent.dose_mg}}mg ${{nearEvent.ester}})
            ${{nearEvent.extras.areaCm2 ? `<br>面积: ${{nearEvent.extras.areaCm2}} cm²` : ''}}
            ${{nearEvent.extras.gelSite !== undefined ? `<br>部位代码: Site ${{nearEvent.extras.gelSite}}` : ''}}
          </div>
        `;
      }}

      tooltip.innerHTML = content;
      tooltip.style.display = 'block';

      const left = e.clientX - rect.left + 15;
      const top = e.clientY - rect.top - 20;
      tooltip.style.left = `${{Math.min(left, rect.width - 220)}}px`;
      tooltip.style.top = `${{Math.max(10, top)}}px`;
    }});

    canvas.addEventListener('mouseleave', () => {{
      tooltip.style.display = 'none';
    }});

    resize();
  </script>
</body>
</html>
"""

html_path = os.path.join(artifact_dir, "pk_chart.html")
with open(html_path, "w", encoding="utf-8") as f:
    f.write(html_content)

print("Updated HTML with calendar dates.")
