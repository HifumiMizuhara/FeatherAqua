# FeatherAqua HRT PK Simulator

A pharmacokinetic (PK) simulator for estradiol and cyproterone acetate (CPA) in feminizing hormone therapy. Log your doses, see the estimated blood concentration curve, and correct that curve with your own lab results.

It runs entirely in your browser. There is no server and no account.

The UI is available in **Japanese** and **Chinese**. The language is picked from your browser locale and can be switched in the header.

---

## Principles

### 1. The prediction model is not a copy of another tracker

The route-by-route PK models (sublingual, oral, patch, gel, injection, CPA) in `pk_model.py` / `src/pk/pk_model.ts` were not copied or ported from any existing tracker or simulator site. They are built from the published literature (for example Doll et al. 2022, Cirrincione et al. 2021, Kuhnz et al. 1993, Järvinen 1997, Oriowo 1980, Schiavon 1988) and parameterised by this project.

The one exception is **lab-result calibration**. All three calibration models (EKF, OU-Kalman and Hybrid-MIPD) are ported from [Transmtf-HRT-Tracker](https://github.com/TransmtfTeam/Transmtf-HRT-Tracker) (`calibration.ts`, `personalModel.ts`, `mipd.ts`). They are re-implemented in `src/pk/calibration.ts`, `src/pk/ekf.ts` and `src/pk/mipd.ts` on top of this project's own simulator. Credit goes to that project for the methods. The CPA-specific parts of the upstream personal model (E2-inferred adherence applied to CPA, CPA → E2 clearance inhibition) are not ported.

### 2. Tuned by real use, guided by the literature

The model was not written once and left alone. The author has used it for their own therapy, compared the output against their own experience and measurements, and adjusted the algorithms and parameters against recent papers.

This is one person's iteration, not a clinical validation. See the disclaimer below.

### 3. Pure front end: your data never leaves your browser

- The app is static HTML, JS and CSS. There is no backend, no database, no analytics, and the code makes no network requests (no `fetch`, no XHR, no beacons).
- Doses, lab results, settings and the language/theme preferences are stored only in your browser's `localStorage`.
- Import and export are local file operations. Nothing is uploaded.
- `npm run build:fat` produces a single self-contained HTML file with every dependency inlined. You can open it from disk (`file://`) with the network off.

Clearing your browser's site data deletes your records, so export a JSON backup from time to time.

- On startup and import, the app normalizes legacy field names, numeric IDs, route and unit spelling, and old patch labels. Legacy EV labels on rate-based patches and removals are retained in `legacyEster` when converted to E2. The app lists changed fields and leaves browser storage untouched until the next save. Records with ambiguous doses, dates, weights or conflicting IDs still require correction. No rows are skipped.
- Selecting a file opens a preview. For pasted JSON, click the preview button. Check the current and incoming counts before confirming replacement. The importer reports invalid fields with zero-based array indices and rejects the entire import if validation fails.
- Demo mode keeps a separate, temporary copy of the sample records. Leaving the demo or reloading discards demo edits. Imports and exports in demo mode apply only to the demo.
- If saving fails, retry or export before leaving. If existing records cannot be read, automatic saving pauses to protect the original. Download the original data if available and export any new changes separately.
- Window statistics use a separate sampling grid with extra points near doses and time-weighted averages. Peaks and troughs are numerical estimates.

---

## Features

- **Dose entry**: reuse recent entries, copy a history row, or save one or more medications as a favorite in `settings.doseFavorites`. Favorites are stored immediately, including when the entry dialog is subsequently closed. They exclude timestamps, weight and patch IDs. New entries use the current local time and the last recorded weight. The dialog starts with the most recent non-removal dose, or the first preset when history is empty.
- **Batch entry**: all rows share one timestamp and weight. A patch exchange creates separate removal and application records. Reusing a removal template requires selecting a patch. The same dose in the same minute triggers a confirmation. Undo is available for ten seconds after saving and rolls back the whole batch.

- **Routes**: sublingual, oral, transdermal patch (multiple overlapping patches, targeted removal), transdermal gel (application-area scaling, scrotal-skin option), intramuscular/subcutaneous injection (EV, EC, EN, EU), and oral CPA.
- **Chart**: E2 (pg/mL) on the left axis and CPA (ng/mL) on the right; 1d/7d/15d/30d/all views; per-route breakdown; dC/dt curve; target range band; "now" line; future projection for dose planning; PNG export.
- **Lab calibration**: enter measured E2 (pg/mL or pmol/L) and the curve is corrected to match. There are two independent choices.
  - **Model** (algorithm):
    - *EKF* (default): an extended Kalman filter learns two personal parameters, amplitude and clearance, one lab at a time.
    - *OU-Kalman*: the log ratio ln(measured / predicted) is treated as an Ornstein–Uhlenbeck process (a Kalman filter, plus an RTS smoother in retrospective mode). The correction is multiplicative and relaxes back toward 1.0 with a half-life of about 7 days.
    - *Hybrid-MIPD*: a robust MAP Bayesian fit with the population PK model as the prior and only your own labs as the likelihood. It fits amplitude, clearance and absorption with a Student-t likelihood and a Laplace covariance. With 3 or more labs a bounded Gaussian-process residual correction is added.
  - **Time semantics**:
    - *Causal mode*: each point uses only the labs available up to that time, so adding new data never rewrites the past.
    - *Retrospective mode*: later labs also refine earlier estimates.
  - Labs taken before the first dose are averaged into an endogenous baseline E2. Only the drug-derived part (measured − baseline) is learned, and the baseline is added back once.
  - Calibration turns on only once there is at least one post-dose lab. The calibrated curve comes with a 95% confidence band on the chart. A single lab is deliberately shrunk toward the prior rather than trusted outright. Calibration can be turned off at any time, and measured points are drawn on the chart.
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

Run `npm test` to check imports, storage, demo isolation, statistics, PK, calibration and translations. The PK checks invoke `python` on Windows and `python3` elsewhere. Set `PYTHON` to override the interpreter path.

`pk_model.py` is the reference implementation and `src/pk/pk_model.ts` is its TypeScript port. This test checks that the two agree numerically (to about 1e-14) on single-dose cases for every route and on a real 90-event dataset:

```bash
npm run test:pk
```

The calibration behaviour (every model × mode) has a smaller sanity check:

```bash
npm run test:calibration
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
  "settings": {
    "calibration": { "enabled": true, "model": "ekf", "mode": "causal" },
    "calibrationModel": "ekf",
    "calibrationMode": "causal"
  }
}
```

- `timeH` is hours since the Unix epoch (Unix seconds / 3600).
- `unit` is `"pg/ml"` or `"pmol/l"`.
- On import, fields other than `events` (`labResults`, `settings`, `gelProducts`, ...) are kept as they are.
- `model` is `"ekf"`, `"ou-kalman"` or `"hybrid-mipd"`. The upstream keys `settings.calibrationModel` / `settings.calibrationMode` are read when `settings.calibration` is absent, and are written alongside it. An older `settings.calibration` without `model` is read as `"ou-kalman"`, which was the only model before.

---

## Project layout

```
pk_model.py            Python reference model
scripts/               verification and analysis scripts
src/
  pk/
    pk_model.ts        TypeScript PK engine
    calibration.ts     lab-result calibration: shared types, baseline, OU-Kalman
    ekf.ts             calibration model: extended Kalman filter
    mipd.ts            calibration model: Hybrid-MIPD (robust MAP + GP residual)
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
