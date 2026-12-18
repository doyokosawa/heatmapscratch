
```sh
npm install
npm run dev
```

| Page | URL | Rows × columns |
|---|---|---|
| [index.html](index.html) | http://localhost:5173/ | files × filters (count measures) |
| [features.html](features.html) | http://localhost:5173/features.html | filters × features (median), one file at a time |

Both pages run the same code, [src/heatmap.js](src/heatmap.js); [src/counts.js](src/counts.js)
and [src/features.js](src/features.js) only set each page's data and defaults. Rows and columns
can be swapped on both. Node is installed through nvm: open a new terminal, or run
`source ~/.nvm/nvm.sh` first.

## Data files

| File | What it is |
|---|---|
| [heatmap_request.json](heatmap_request.json) | Same structure as `boxplot_request.json`. `fileIds`: the 24 files of the diffcyt task. `countFilters`: 15 populations. `countMeasures`: fixed order **[color, size]**, here `["percent_parent", "count"]`. `instructions.filters` matches `countFilters`; the rest of `instructions` is unchanged. |
| [heatmap_return.json](heatmap_return.json) | Same structure as `boxplot_return.json`: one `{ fileId, filter, type, result }` per file × filter × measure (720 results). |
| [heatmap_features_request.json](heatmap_features_request.json) | Same structure as `boxplot_features_request.json`. `featureFilters`: 13 populations. `features`: 13 channels. `featureMeasures`: `["median"]`, one measure, so it sets both color and size. |
| [heatmap_features_return.json](heatmap_features_return.json) | Same structure as `boxplot_features_return.json`: one `{ fileId, filter, feature, type, result }` per file × filter × feature (4,056 results). |
| [heatmap_lookup.json](heatmap_lookup.json) | Mock of what the frontend already knows: file names and metadata (Donor, Treatment) from the dataset; filter names and gate paths from the gating tree; per channel the marker and laser. |
| [scripts/make_heatmap_mock.py](scripts/make_heatmap_mock.py) | Regenerates all five files from the boxplot examples. |

IDs, gate names, channel names and each file's CD3 count are real (from the requests'
`instructions`); all other values are invented.

- **Counts mock:** Media vs Drug A differences, a `0` (WNT_D03_Media, CD4 / IFNg; WNT_D10_Media,
  Cluster03), a `null` (WNT_D05_DrugA, CD8 / GzB) and an outlier (WNT_D07_DrugA, CD8 / Ki67 = 71%).
- **Features mock:** medians on the asinh scale of the Scaling task (cofactor 6000), from about
  −0.4 to 4, with a phenotype per population (e.g. Treg and Cluster03 high on CD25 and BV421, low on
  CD127). Drug A raises Ki67, IFNg and GzB and lowers PD1. The four values of
  `boxplot_features_return.json` are kept for its two files, including its `null` (CD8 ×
  Alexa Fluor 647-A, null in every file). One more `null`: WNT_D04_Media, Cluster03 × BB515-A.
- **Channel markers** come from the gate drawn on each channel (e.g. Ki67 gate → BV480-A). The
  CD4 and CD8 gates share one plot (APC-Fire 810-A vs BV570-A), and BV421-A and Alexa Fluor 647-A
  have no named gate, so those four channels have no marker name. Lasers follow the usual
  fluorochrome families (BUV = UV, BV = violet, BB515 = blue, PE-* = yellow-green, APC-* and
  Alexa Fluor 647/700 = red) and are part of the mock.

## What the pages show

- **Two measures**: color = first measure of the request, dot size = second.
- **One measure**: funkyheatmap's own scaling (`scaleColumn`) and coloring, without preparation.
  The features page starts here, because it has one measure (median).
- Row groups and column groups: Treatment for files, parent gate for filters, laser for features.
- Geoms circle, funkyrect and rect; `colorByRank`; built-in and custom palettes; legends;
  tooltips; sorting by clicking a column name.

## What funkyheatmapjs 0.3.1 does and doesn't do

- **Size and color share one scale.** `id_size` and `id_color` use the main column's scale, so
  two different measures (a fraction and a count) can't both be scaled by funkyheatmap. The
  page scales both to 0–1 itself and passes `scaleColumn = false`.
- **`scaleColumn` is always per column, min–max.** With features as columns that is per feature,
  which suits intensities; with files as columns it is per file, not per population. Min–max
  also sends each column's lowest value to the smallest dot, even when it is clearly positive
  (CD3 on Live).
- **Tooltips are one number.** For numeric columns the hover text is converted to a number, so
  text such as "CD4 / Ki67: 6.1% · 1,234 events" shows `NaN`. The page shows the raw color value.
- **Missing values:** a `null` in the first row makes the whole column text. The page turns
  `null` into `NaN`, which funkyheatmap leaves blank. A `0` is drawn as a tiny dot.
- **Built-in palettes run dark → light,** so the highest values look white (empty). Custom
  palettes (an array of colors) can reverse that.
- **Dot radius**, not area, follows the value. funkyrect turns into a rounded square above 80 %
  of the scale (`funkyMidpoint`).
- **Column-group headers** over one- or two-column groups overlap or get cut off.
- **Rows must be pre-sorted by group;** funkyheatmap draws groups in the order rows arrive.
- `src/legends.js` uses `d3` without importing it, so [src/heatmap.js](src/heatmap.js) sets
  `globalThis.d3`. d3 and lodash are required peer dependencies of funkyheatmapjs and are not
  used for anything else.
- funkyheatmap adds a legend for every palette a column uses, including `none` on the text label
  column; the page passes that legend as disabled to avoid console warnings.
