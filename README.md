# FeatherAqua HRT PK Simulator

A pharmacokinetic (PK) simulator for estradiol and cyproterone acetate (CPA) in feminizing hormone therapy. Log your doses, see the estimated blood concentration curve, and correct that curve with your own lab results.

It runs entirely in your browser. There is no server and no account.

The UI is available in **Japanese** and **Chinese**. The language is picked from your browser locale and can be switched in the header.

---

## Principles

### 1. The prediction model is not a copy of another tracker

The route-by-route PK models (sublingual, oral, patch, gel, injection, CPA) in `pk_model.py` / `src/pk/pk_model.ts` were not copied or ported from any existing tracker or simulator site. They are built from the published literature (for example Doll et al. 2022, Cirrincione et al. 2021, Kuhnz et al. 1993, Järvinen 1997, Oriowo 1980, Schiavon 1988) and parameterised by this project.

The one exception is **lab-result calibration**. That algorithm (an Ornstein–Uhlenbeck Kalman filter with an optional RTS smoother) follows the approach used by [Transmtf-HRT-Tracker](https://github.com/TransmtfTeam/Transmtf-HRT-Tracker). It is re-implemented here in `src/pk/calibration.ts` and integrated into this project's own simulator. Credit goes to that project for the method.

### 2. Tuned by real use, guided by the literature

The model was not written once and left alone. The author has used it for their own therapy, compared the output against their own experience and measurements, and adjusted the algorithms and parameters against recent papers.

This is one person's iteration, not a clinical validation. See the disclaimer below.

### 3. Pure front end: your data never leaves your browser

- The app is static HTML, JS and CSS. There is no backend, no database, no analytics, and the code makes no network requests (no `fetch`, no XHR, no beacons).
- Doses, lab results, settings and the language/theme preferences are stored only in your browser's `localStorage`.
- Import and export are local file operations. Nothing is uploaded.
- `npm run build:fat` produces a single self-contained HTML file with every dependency inlined. You can open it from disk (`file://`) with the network off.

Clearing your browser's site data deletes your records, so export a JSON backup from time to time.

---

## Features

- **Routes**: sublingual, oral, transdermal patch (multiple overlapping patches, targeted removal), transdermal gel (application-area scaling, scrotal-skin option), intramuscular/subcutaneous injection (EV, EC, EN, EU), and oral CPA.
- **Chart**: E2 (pg/mL) on the left axis and CPA (ng/mL) on the right; 1d/7d/15d/30d/all views; per-route breakdown; dC/dt curve; target range band; "now" line; future projection for dose planning; PNG export.
- **Lab calibration**: enter measured E2 (pg/mL or pmol/L) and the curve is corrected to match.
  - *Causal mode*: each point uses only the labs available up to that time, so adding new data never rewrites the past.
  - *Retrospective mode*: later labs also refine earlier estimates.
  - The correction factor relaxes back toward 1.0 with a half-life of about 7 days. A single lab is deliberately shrunk toward the prior rather than trusted outright. Calibration can be turned off at any time, and measured points are drawn on the chart.
- **JSON import/export** compatible with the `transmtf-hrt-tracker` format. `labResults` and `settings` (including the calibration choice) are preserved.
- **UI**: Japanese / Chinese, dark/light theme, responsive layout for phones.

---

## Getting started

```bash
npm install
npm run dev          # dev server, http://localhost:5173
npm run build        # type-check and build
npm run build:fat    # also copies dist/index.html to dist/featheraqua-app.html
npm run deploy:pages # build:fat + wrangler pages deploy (Cloudflare Pages)
```

---

## Verification

`pk_model.py` is the reference implementation and `src/pk/pk_model.ts` is its TypeScript port. This test checks that the two agree numerically (to about 1e-14) on single-dose cases for every route and on a real 90-event dataset:

```bash
npm run test:pk
```

The calibration behaviour has a smaller sanity check:

```bash
npx tsx scripts/verify_calibration.ts
```

Agreement between the Python and TypeScript versions shows the port is faithful. It does not show that the model predicts your blood levels.

---

## Data format

```json
{
  "format": "transmtf-hrt-tracker",
  "schemaVersion": 1,
  "events": [
    {
      "id": "dose_1",
      "route": "sublingual",
      "timeH": 497860.0,
      "doseMG": 1.0,
      "ester": "EV",
      "weightKG": 60,
      "extras": { "sublingualTier": 2 }
    }
  ],
  "labResults": [
    { "id": "lab_1", "timeH": 498100.0, "concValue": 180, "unit": "pg/ml" }
  ],
  "settings": { "calibration": { "enabled": true, "mode": "causal" } }
}
```

- `timeH` is hours since the Unix epoch (Unix seconds / 3600).
- `unit` is `"pg/ml"` or `"pmol/l"`.
- On import, fields other than `events` (`labResults`, `settings`, `gelProducts`, ...) are kept as they are.

---

## Project layout

```
pk_model.py            Python reference model
scripts/               verification and analysis scripts
src/
  pk/
    pk_model.ts        TypeScript PK engine
    calibration.ts     lab-result calibration (OU-Kalman)
    factory.ts         builds a simulator with calibration applied
  i18n/                translation layer and ja dictionaries (the key is the zh source text)
  components/          Vue components (chart, metrics, event table/modal, lab panel, import/export)
  App.vue              state, persistence, wiring
```

---

## License

MIT. See [LICENSE](LICENSE). The calibration code is adapted from Transmtf-HRT-Tracker (MIT, Copyright (c) 2025 Transmtf Team), and its notice is included in the same file.

---

## Disclaimer

This is a tool for learning and rough planning. It estimates concentrations from population-style models and does not replace blood tests or advice from a qualified clinician. Individual absorption and clearance vary a lot. Do not change your dose based on this app alone.
