import os
import sys
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), '..')))
import json
from pk_model import PkSimulator

sim = PkSimulator.from_json_file("sample_converted.json")
first_gel_t = next(e.time_h for e in sim.events if e.route == "gel")

start_t = 497988.0  # slightly before 3 patches applied
end_t = 498115.0

points = []
step = 0.25  # every 15 min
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
        ext = e.extras
        events.append({
            "id": e.id,
            "route": e.route,
            "ester": e.ester,
            "time_h": round(e.time_h, 2),
            "rel_t": round(e.time_h - first_gel_t, 2),
            "dose_mg": e.dose_mg,
            "extras": ext
        })

artifact_dir = "/home/hifumi-mizuhara/.gemini/antigravity/brain/26908294-3991-45ab-953a-886763987cbc"
os.makedirs(artifact_dir, exist_ok=True)

html_content = f"""<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8">
  <title>受试者凝胶期间血药浓度变化图</title>
  <script src="https://www.gstatic.com/antigravity/web/dev/tailwindcss.min.js"></script>
  <style>
    :root {{
      --bg: #0f172a;
      --card-bg: #1e293b;
      --border-color: #334155;
      --text: #f8fafc;
      --text-muted: #94a3b8;
    }}
    body {{
      background: transparent;
      color: var(--text);
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    }}
    .tooltip {{
      position: absolute;
      pointer-events: none;
      background: rgba(15, 23, 42, 0.95);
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
          <span class="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-indigo-500/10 text-indigo-400 border border-indigo-500/20">
            E2 凝胶期动力学轨迹
          </span>
          <span class="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-rose-500/10 text-rose-400 border border-rose-500/20">
            首日过量预警 (6.5mg)
          </span>
        </div>
        <h2 class="text-xl font-bold text-white mt-1.5">血药浓度综合模拟曲线 (E2 & CPA)</h2>
        <p class="text-xs text-slate-400 mt-0.5">时间跨度：t = 497988.0h ～ 498115.0h（以首次凝胶涂抹 t = 498007.4h 为基准相对 0h）</p>
      </div>

      <!-- Quick Metrics -->
      <div class="grid grid-cols-3 gap-3 text-center sm:text-right">
        <div class="bg-slate-800/60 border border-slate-700/50 rounded-xl px-3 py-2">
          <div class="text-[11px] text-slate-400 font-medium">峰值 E2</div>
          <div class="text-base font-bold text-rose-400">289.5 <span class="text-[10px] text-slate-400">pg/mL</span></div>
        </div>
        <div class="bg-slate-800/60 border border-slate-700/50 rounded-xl px-3 py-2">
          <div class="text-[11px] text-slate-400 font-medium">首日凝胶总量</div>
          <div class="text-base font-bold text-amber-400">6.50 <span class="text-[10px] text-slate-400">mg</span></div>
        </div>
        <div class="bg-slate-800/60 border border-slate-700/50 rounded-xl px-3 py-2">
          <div class="text-[11px] text-slate-400 font-medium">目标靶向区间</div>
          <div class="text-base font-bold text-emerald-400">100-200 <span class="text-[10px] text-slate-400">pg/mL</span></div>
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
          <span>目标区间 (100-200 pg/mL)</span>
        </div>
        <div class="flex items-center gap-1">
          <span class="w-2 h-2 rounded-full bg-amber-400 inline-block"></span>
          <span>凝胶给药点</span>
        </div>
      </div>
    </div>

    <!-- Main Canvas Chart Container -->
    <div class="relative w-full aspect-[2/1] min-h-[360px] max-h-[460px] bg-slate-950/60 border border-slate-800 rounded-xl overflow-hidden p-2">
      <canvas id="pkCanvas" class="w-full h-full block"></canvas>
      <div id="tooltip" class="tooltip"></div>
    </div>

    <!-- Timeline Annotation Cards -->
    <div class="grid grid-cols-1 md:grid-cols-4 gap-3 mt-4 text-xs">
      <div class="bg-slate-800/40 border border-slate-800 rounded-xl p-3">
        <div class="flex items-center justify-between text-slate-400 mb-1">
          <span class="font-bold text-purple-400">阶段 1: 贴片基础 (-15h ~ 0h)</span>
        </div>
        <p class="text-slate-300 leading-relaxed">
          同时贴有 3 张 50μg 贴片，基线浓度已达 <span class="text-purple-300 font-semibold">~135 pg/mL</span>。尚未揭除贴片便急剧加用凝胶。
        </p>
      </div>

      <div class="bg-slate-800/40 border border-rose-500/30 rounded-xl p-3 bg-rose-950/10">
        <div class="flex items-center justify-between text-slate-400 mb-1">
          <span class="font-bold text-rose-400">阶段 2: 暴增给药 (0h ~ 24h)</span>
        </div>
        <p class="text-slate-300 leading-relaxed">
          24h 内涂抹 6 次凝胶（累计 6.5mg，含自配 5x 凝胶与阴囊涂抹），E2 急剧暴涨至 <span class="text-rose-400 font-bold">289.5 pg/mL</span>，远超临床安全窗。
        </p>
      </div>

      <div class="bg-slate-800/40 border border-slate-800 rounded-xl p-3">
        <div class="flex items-center justify-between text-slate-400 mb-1">
          <span class="font-bold text-amber-400">阶段 3: 频繁波动 (24h ~ 80h)</span>
        </div>
        <p class="text-slate-300 leading-relaxed">
          不规则交替使用 0.5mg、1.5mg 及 0.75mg 凝胶，伴随贴片撕贴。浓度在 120～200 pg/mL 宽幅振荡。
        </p>
      </div>

      <div class="bg-slate-800/40 border border-slate-800 rounded-xl p-3">
        <div class="flex items-center justify-between text-slate-400 mb-1">
          <span class="font-bold text-sky-400">阶段 4: 多途径混杂 (+92h)</span>
        </div>
        <p class="text-slate-300 leading-relaxed">
          在涂抹 1.5mg 凝胶的同时追加口服 1mg EV 片剂。CPA 间隔长达 45h，内分泌稳态紊乱。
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

    const padding = {{ left: 55, right: 55, top: 25, bottom: 40 }};

    const minT = points[0].rel_t;
    const maxT = points[points.length - 1].rel_t;
    const maxE2 = 320; // y-axis upper limit
    const maxCPA = 25; // secondary y-axis

    function getX(rel_t) {{
      const plotW = canvas.width - (padding.left + padding.right) * dpr;
      return padding.left * dpr + ((rel_t - minT) / (maxT - minT)) * plotW;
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

      // 1. Draw Target Therapeutic Zone (100 - 200 pg/mL)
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

      // 2. Draw Horizontal Grid lines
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

      // Right y-axis labels for CPA
      ctx.textAlign = 'left';
      ctx.fillStyle = '#10b981';
      for (let c = 0; c <= maxCPA; c += 5) {{
        const y = getY_CPA(c);
        ctx.fillText(c, canvas.width - (padding.right - 8) * dpr, y);
      }}

      // 3. Draw Vertical Time Grid lines
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillStyle = '#64748b';
      const timeTicks = [-12, 0, 12, 24, 36, 48, 60, 72, 84, 96, 108];
      timeTicks.forEach(t => {{
        if (t >= minT && t <= maxT) {{
          const x = getX(t);
          ctx.beginPath();
          ctx.strokeStyle = t === 0 ? 'rgba(244, 63, 94, 0.4)' : '#1e293b';
          ctx.lineWidth = (t === 0 ? 1.5 : 1) * dpr;
          ctx.moveTo(x, padding.top * dpr);
          ctx.lineTo(x, canvas.height - padding.bottom * dpr);
          ctx.stroke();

          ctx.fillText((t > 0 ? '+' : '') + t + 'h', x, canvas.height - (padding.bottom - 8) * dpr);
        }}
      }});

      // 4. Draw Curves
      function drawPath(key, color, isCPA = false, isDash = false) {{
        if (!isVisible[key]) return;
        ctx.beginPath();
        ctx.strokeStyle = color;
        ctx.lineWidth = (key === 'total' ? 2.5 : 1.5) * dpr;
        if (isDash) {{
          ctx.setLineDash([4 * dpr, 3 * dpr]);
        }} else {{
          ctx.setLineDash([]);
        }}

        for (let i = 0; i < points.length; i++) {{
          const p = points[i];
          const x = getX(p.rel_t);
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

      // 5. Draw Event Pins on the Top/Chart Area
      events.forEach(ev => {{
        const x = getX(ev.rel_t);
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

        // Pin marker dot at the curve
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
      const relT = minT + ((mouseX - padding.left * dpr) / plotW) * (maxT - minT);

      if (relT < minT || relT > maxT) {{
        tooltip.style.display = 'none';
        return;
      }}

      // Find closest point
      let closest = points[0];
      let minDiff = Infinity;
      points.forEach(p => {{
        const diff = Math.abs(p.rel_t - relT);
        if (diff < minDiff) {{
          minDiff = diff;
          closest = p;
        }}
      }});

      // Find nearest event within 1 hour
      const nearEvent = events.find(ev => Math.abs(ev.rel_t - closest.rel_t) < 0.6);

      let content = `
        <div class="font-bold text-slate-200 border-b border-slate-750 pb-1 mb-1.5 flex justify-between gap-4">
          <span>相对时间: ${{closest.rel_t > 0 ? '+' : ''}}${{closest.rel_t.toFixed(1)}}h</span>
          <span class="text-slate-400 font-normal">t = ${{closest.t}}h</span>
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
            <span>色普龙 (CPA):</span>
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
      tooltip.style.left = `${{Math.min(left, rect.width - 200)}}px`;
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

print(f"HTML artifact generated successfully at: {html_path}")
