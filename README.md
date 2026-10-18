# FeatherAqua HRT PK Simulator (跨性别女性 HRT 血药浓度动力学模拟器)

> 基于现代高精度 LC-MS/MS 质谱校准的跨性别女性女性化性别肯定激素治疗 (GAHT) 药代动力学 (PK) WebApp 模拟器。
> 原生集成完整的 **Vue 3 Web 交互应用** 与 **Python 纯算法模型**。

---

## 🌟 核心特性

- **多途径全覆盖临床校准**：
  - **舌下含服 (Sublingual)**：基于 Doll et al. (2022) 与 Cirrincione et al. (2021) 现代 LC-MS/MS 标定的双通道 Bateman 房室模型，精确捕捉急速粘膜吸收尖峰与肝肠循环拖尾。
  - **口服吞服 (Oral)**：集成肝脏首过代谢与硫酸雌酮 (Estrone Sulfate) 迟滞释放储库模型（Kuhnz et al. 1993）。
  - **透皮贴剂 (Transdermal Patch)**：支持零级恒定释放模型（如 50µg/d 贴片）及 Estrana 胶带总含量模型，支持多贴片重叠佩戴与定向撕除关联。
  - **经皮凝胶 (Transdermal Gel)**：皮下皮肤池吸收模型，支持 Järvinen (1997) 涂抹表面积对数缩放效应。
  - **肌注/皮下注射 (Injections)**：支持 EV (戊酸雌二醇)、EC (环戊丙酸雌二醇)、EN (庚酸雌二醇)、EU (十一酸雌二醇) 及睾酮酯类的两相迟滞水解动力学（Oriowo 1980, Schiavon 1988）。
  - **抗雄药物 CPA**：醋酸环丙孕酮口服动力学，具备约 38 小时终末消除半衰期模型。
- **现代化 WebApp 界面 (Vue 3 + Tailwind CSS + ECharts)**：
  - **用药记录 UI 输入**：支持口服、舌下、贴片贴上/撕除、凝胶、注射等全部途径的精细化参数录入，提供 9 种常用临床方案一键预设。
  - **JSON 记录导入与导出**：完整支持形如 `example.json`（Transmtf / Featherline 标准）的用药数据导入（覆盖元数据）与导出下载。
  - **高精度时间跨度曲线绘图**：
    - 一键切换 **1d (1天)**、**7d (7天)**、**15d (15天)**、**30d (30天)** 及 **全部历史**。
    - 双 Y 轴联动：左轴显示雌二醇 (E2, pg/mL)，右轴显示抗雄 (CPA, ng/mL)。
    - 支持一键开关【给药途径分项拆解曲线】（舌下/口服/贴片/凝胶/注射对当前浓度的独立贡献）。
    - 支持 WPATH / 内分泌学会推荐目标血药浓度参考区间（谷浓度 100 - 200 pg/mL）。
    - 用药时刻事件打点标注 (MarkPoint) 与平滑漫游缩放 (DataZoom)。
  - **100% 纯前端离线运行**：数据完全在本地浏览器内存与 LocalStorage 中计算与保存，保护用药隐私，无需后端服务器。
  - **深色/浅色模式切换**：优雅的半透明渐变与响应式移动端/桌面端适配。

---

## 📐 算法精确度验证

本项目将 `pk_model.py` 的解析解数学模型无损移植到了 TypeScript (`src/pk/pk_model.ts`)。
运行对比测试验证二者数值绝对一致（双精度浮点误差 $\le 10^{-14}$）：

```bash
npm run test:pk
```

输出示例：
```
===========================================================
  Pharmacokinetic (PK) Numerical Consistency Verification  
===========================================================
[PASS] Oral 2mg E2 at 6h (peak)       | Py: 41.7911 | TS: 41.7911 | diff: 0.00e+0
[PASS] Sublingual 1mg at 49h (peak)   | Py: 156.7491 | TS: 156.7491 | diff: 5.68e-14
[PASS] Estrana 0.72mg at 120h         | Py: 41.7937 | TS: 41.7937 | diff: 0.00e+0
[PASS] Patch 50ug/d at 168h           | Py: 82.6405 | TS: 82.6405 | diff: 0.00e+0
[PASS] Gel 1.5mg at 197h              | Py: 115.3771 | TS: 115.3771 | diff: 0.00e+0
[PASS] EV Inj 5mg at 288h             | Py: 482.5101 | TS: 482.5101 | diff: 0.00e+0
[PASS] EC Inj 5mg at 451.2h           | Py: 260.0247 | TS: 260.0247 | diff: 5.68e-14
[PASS] EU Inj 100mg at 836h           | Py: 434.0194 | TS: 434.0194 | diff: 0.00e+0
[PASS] CPA 12.5mg at 4h (peak)        | Py: 12.2032 | TS: 12.2032 | diff: 0.00e+0
[PASS] CPA 12.5mg at 48h (trough)     | Py: 5.2039 | TS: 5.2039 | diff: 0.00e+0

--- Real Dataset (example.json with 90 events) ---
[PASS] total_e2       | Py: 77.9591 pg/mL | TS: 77.9591 pg/mL | diff: 0.00e+0
[PASS] cpa            | Py: 20.4287 ng/mL | TS: 20.4287 ng/mL | diff: 3.55e-15
[PASS] sublingual     | Py: 37.1031 pg/mL | TS: 37.1031 pg/mL | diff: 0.00e+0
[PASS] patch          | Py: 40.8561 pg/mL | TS: 40.8561 pg/mL | diff: 0.00e+0
===========================================================
🎉 ALL NUMERICAL VERIFICATIONS PASSED! TypeScript model is 100% identical to Python.
```

---

## 🚀 快速上手与运行

### 1. 启动 WebApp 开发服务器

```bash
# 进入目录
cd models

# 安装依赖
npm install

# 启动本地热重载开发服务器
npm run dev
```

打开浏览器访问输出的本地地址（默认 `http://localhost:5173`）即可立即体验！

### 2. 构建单文件离线 HTML (Fat HTML)

```bash
npm run build
# 或构建并生成命名文件：
npm run build:fat
```

构建后将在 `dist/` 目录下生成完全内联的单文件 HTML：
- [`dist/index.html`](file:///home/hifumi-mizuhara/%E3%83%89%E3%82%AD%E3%83%A5%E3%83%A1%E3%83%B3%E3%83%88/Projects/Featherline/models/dist/index.html) 或 [`dist/featheraqua-app.html`](file:///home/hifumi-mizuhara/%E3%83%89%E3%82%AD%E3%83%A5%E3%83%A1%E3%83%B3%E3%83%88/Projects/Featherline/models/dist/featheraqua-app.html) (约 1.2MB)
- **零外部资源依赖**：所有的 Vue 运行时、ECharts 图表引擎、Tailwind 样式表及图标均已内联嵌入该 HTML。
- **即点即用**：无需任何网络或本地静态服务器，直接在电脑或手机上双击 `file://` 打开即可使用，亦可直接通过社交软件分享发送单文件。

### 3. 运行 Python 模型自测

```bash
python3 pk_model.py
```

---

## 📁 目录结构

```
models/
├── .git/                      # 本地 Git 仓库
├── .gitignore                 # Git 忽略配置
├── package.json               # Node 依赖与脚本
├── vite.config.ts             # Vite 配置
├── tsconfig.json              # TypeScript 配置
├── tailwind.config.js         # Tailwind CSS 配置
├── index.html                 # 页面入口
├── pk_model.py                # 原始 Python 动力学校准算法库
├── example.json               # 跨性别女性标准 HRT 历史记录示例
├── scripts/
│   └── verify_pk.ts           # Python 与 TypeScript 双向高精度对比校验脚本
└── src/
    ├── main.ts                # Vue 入口
    ├── style.css              # 全局样式与 Tailwind 指令
    ├── App.vue                # 主页面装配与状态管理
    ├── types/                 # 数据类型定义 (DoseEvent, FullHRTJson 等)
    ├── data/
    │   └── defaultData.ts     # 内置默认 example.json 种子数据
    ├── pk/
    │   └── pk_model.ts        # 高性能 TypeScript 药代动力学校准模型引擎
    ├── utils/
    │   └── formatters.ts      # 时间与途径格式化工具
    └── components/
        ├── Header.vue             # 顶部导航、录入与主题开关
        ├── MetricsCards.vue       # 状态指标卡片 (当前 E2/CPA 估值、体重、贴片数)
        ├── PkChart.vue            # 核心图表 (1d/7d/15d/30d、双Y轴、分项拆解、导出)
        ├── EventModal.vue         # 用药录入与编辑对话框 (含预设模板)
        ├── EventTable.vue         # 用药历史表格列表与筛选管理
        └── ImportExportModal.vue  # JSON 文件导入 (覆盖元数据) 与导出
```

---

## 📖 导入导出格式说明 (Schema)

与 Featherline / Transmtf 统一规范兼容：

```json
{
  "format": "transmtf-hrt-tracker",
  "schemaVersion": 1,
  "events": [
    {
      "id": "dose_example_1",
      "route": "sublingual",
      "timeH": 497860.0,
      "doseMG": 1.0,
      "ester": "EV",
      "weightKG": 60,
      "extras": {
        "sublingualTier": 2
      }
    },
    {
      "id": "dose_example_2",
      "route": "patchApply",
      "timeH": 496896.0,
      "doseMG": 0,
      "ester": "E2",
      "weightKG": 60,
      "extras": {
        "releaseRateUGPerDay": 50
      }
    }
  ]
}
```

- `timeH`：Unix 时间戳（秒）除以 3600（即自 1970-01-01 00:00:00 UTC 起算的小时数）。
- 导入时会自动保留并覆盖非 events 字段（如 `settings`, `labResults`, `gelProducts` 等），防止用户元数据丢失。

---

## 📜 许可证与免责声明

本项目遵循 MIT 协议开源。
**免责声明**：本模拟器仅用于药代动力学学术研究与参考推演，不可作为替代注册执业医师的处方诊断依据。请在专业内分泌专科医师指导下进行性别肯定激素治疗并定期监测静脉血清化验结果。
