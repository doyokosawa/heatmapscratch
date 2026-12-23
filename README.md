# Heatmap

A web page that shows flow-cytometry statistics as a dot heatmap: dot color shows one statistic and
dot size another (for example color = % of parent, size = count). It reads the platform's stats
response (JSON) and a metadata file with file names, file metadata and population/channel names.
Drawn with [funkyheatmapjs](https://funkyheatmap.github.io/funkyheatmapjs/); scaling, colors and
grouping are prepared with [d3](https://d3js.org/).

## Run it

Requires [Node.js](https://nodejs.org/) 20.19+ or 22.12+.

```sh
npm install
npm run dev        # then open the address it prints, e.g. http://localhost:5173/
```

`npm run build` writes a static version of the page to `dist/`, which can be opened from any web
server.

The page opens with the example data in [example/](example/). To use your own data, choose your
files under **Data** in the sidebar.

## Views

| View | Rows × columns | Statistics |
|---|---|---|
| Files × filters | one row per file, one column per population | population statistics (count, % of parent, …) |
| Files × features, one filter | one row per file, one column per channel, for the chosen population | channel statistics (median, …) |
| Filters × features, one file | one row per population, one column per channel, for the chosen file | channel statistics |

Rows and columns can be swapped. Views appear when the results contain their statistics.

## Inputs

### Stats results (required)

The platform's stats response: one entry per file × filter (× feature) × statistic.

```json
{
  "results": [
    { "fileId": 266183493392208, "filter": "dHwa", "type": "percent_parent", "result": 0.839 },
    { "fileId": 266183493392208, "filter": "dHwa", "type": "count", "result": 65136 },
    { "fileId": 266183493392208, "filter": "dHwa", "feature": "BUV805-A", "type": "median", "result": 2.182 }
  ]
}
```

- Results without `feature` are population statistics; results with a `feature` are channel
  statistics. One file can hold both, and several files can be opened together.
- Percent types (`percent_parent`, `percent_gp`, `percent_total`, …) are fractions (0.839) and are
  shown as % (83.9%).
- `null` means the value couldn't be computed; the cell is left blank.

### Metadata (optional)

**The real format isn't known yet; this is a mock.**

```json
{
  "files": [{ "fileId": 266183493392208, "name": "WNT_D01_Media.fcs", "metadata": { "Donor": "D01", "Treatment": "Media" } }],
  "filters": [{ "id": "dHwa", "name": "Live", "parentName": "AF Lo", "path": "Cells / Single Cells / AF Lo / Live" }],
  "features": [{ "id": "BUV805-A", "marker": "CD3", "laser": "UV" }]
}
```

- Every file metadata field (Donor, Treatment, …) can group the files.
- Populations can be grouped by parent gate, and channels by laser.
- Without this file the page still works: files, filters and features are shown by their IDs.

**When the real metadata format is known, only [src/metadata.js](src/metadata.js) needs to
change.** Either change `METADATA_CONFIG` at the top of the file (field names, how a channel is
labelled, how channels can be grouped), or rewrite `readMetadata()` for a different structure,
keeping what it returns. The rest of the page only uses that result.

## Using the page

- **Color / Size:** pick the statistic for each. Size can be "None" for a color-only heatmap.
- **Scaled over:** each statistic is scaled to its palette or dot size over the whole heatmap, or
  separately for each file, population or channel (e.g. each channel to its own range, the usual
  choice for marker expression). Color can run from 0 or from the minimum; both can use
  log10(x + 1).
- **Dot area** follows the value. A value of 0 still gets a small dot, so it differs from a blank
  (missing) cell.
- **Hover** a cell for the file, population, channel and every statistic of that cell; hover a row
  name for its metadata. **Click a column name** to sort the rows by it (within their group).
- **Export SVG** saves the heatmap as an image.

## Example data

[example/](example/) holds a mock dataset of 24 files (12 donors × Media / Drug A):

- **[example/heatmap_return.json](example/heatmap_return.json):** % of parent and count for 15
  populations, plus the median of 13 channels for 13 populations.
- **[example/heatmap_metadata.json](example/heatmap_metadata.json):** file names, donor and
  treatment, gate names and paths, channel markers and lasers.

The values, file names, donors and treatments are invented. The file IDs, filter IDs, gate names
and channel names come from an example workflow. A few cases are built in:

| Case | Where |
|---|---|
| Strong responder | WNT_D07_DrugA, CD8 / Ki67 |
| Gate with no events (0) | WNT_D03_Media, CD4 / IFNg; WNT_D10_Media, Cluster03 |
| Value that couldn't be computed (null) | WNT_D05_DrugA, CD8 / GzB; some channel medians |
| Negative channel medians (compensation) | about 4% of the channel medians, mostly channels with no signal |

## Code

| File | What it does |
|---|---|
| [index.html](index.html) | Page and sidebar |
| [src/main.js](src/main.js) | Views, controls, file loading, tooltip, export |
| [src/results.js](src/results.js) | Reads the stats results |
| [src/metadata.js](src/metadata.js) | Reads the metadata: the one file to adapt to the real format |
| [src/heatmap.js](src/heatmap.js) | Scales the values with d3 and draws the heatmap with funkyheatmap |

### funkyheatmapjs 0.3.1 notes

[src/heatmap.js](src/heatmap.js) works around these limits of the library:

- It scales dot size and color with one min–max per column, so it can't show two statistics at
  once. The page scales both to 0–1 with d3 and turns the library's scaling off.
- It reads the columns, and whether they hold numbers, from the first row only. Every cell gets a
  value, `NaN` when missing; `null` or a missing key would break the whole heatmap.
- It draws a missing color value as black, so a cell missing either value is left blank.
- Dot radius, not area, follows the value; the page passes √value so the area does.
- Its tooltip shows one number only; the page shows its own instead.
- It doesn't shorten group headers that are wider than their group; the page shortens them.
- `src/legends.js` uses `d3` without importing it, so the page sets `globalThis.d3`.
