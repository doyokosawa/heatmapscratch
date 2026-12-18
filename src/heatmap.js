// Heatmap of backend results drawn with funkyheatmapjs only. Shared by both pages:
//   index.html     files × filters    (countFilters × countMeasures)    -> src/counts.js
//   features.html  filters × features (featureFilters × featureMeasures × features, one file at a time)
//                                                                       -> src/features.js
//
// Inputs
//   *_return.json        { results: [{ fileId, filter, feature?, type, result }] }
//   heatmap_lookup.json  { files: [{ fileId, name, metadata }], filters: [{ id, name, parentName, path }],
//                          features: [{ id, marker, laser }] }
//
// This module only reshapes those inputs into what funkyheatmap expects:
//   data          one object per heatmap row
//   columnInfo    one entry per heatmap column (geom, palette, which fields set size / color / tooltip)
//   rowInfo       group of each row          + rowGroups     titles of the row groups
//   columnGroups  headers over column blocks
//   palettes, legends, positionArgs, options, scaleColumn
// Everything drawn on screen (geoms, headers, legends, tooltips, sorting) is funkyheatmap's.
import * as d3 from 'd3';
import funkyheatmap from 'funkyheatmapjs/src/main.js';

// funkyheatmapjs 0.3.1: src/legends.js uses `d3` without importing it, so it must be a global.
// d3 is a required peer dependency of funkyheatmapjs; it is not used for anything else here.
globalThis.d3 ??= d3;

const $ = (id) => document.getElementById(id);

const MEASURE_LABELS = {
  count: 'Count',
  percent_total: '% of total',
  percent_parent: '% of parent',
  percent_gp: '% of grandparent',
  mean: 'Mean',
  median: 'Median',
};
const measureLabel = (t) => MEASURE_LABELS[t] ?? t;
const isPercent = (t) => t.startsWith('percent');

// funkyheatmap's built-in numerical palettes, plus one custom palette (an array of colors)
const PALETTES = {
  Blues: 'Blues',
  Greens: 'Greens',
  Greys: 'Greys',
  Reds: 'Reds',
  YlOrBr: 'YlOrBr',
  'Custom: light → dark blue': ['#F7FBFF', '#DEEBF7', '#C6DBEF', '#9ECAE1', '#6BAED6', '#4292C6', '#2171B5', '#08519C', '#08306B'],
};
const GEOMS = {
  two: { circle: 'circle (size + color)', funkyrect: 'funkyrect (size + color)', rect: 'rect (color only)' },
  one: { funkyrect: 'funkyrect', circle: 'circle', rect: 'rect' },
};
const STEPS = [0, 0.25, 0.5, 0.75, 1];

// What can be a row or a column, how it is labelled and grouped
const KINDS = {
  file: {
    one: 'file', many: 'files', groupedBy: 'Treatment',
    group: (f) => f.metadata.Treatment ?? 'No treatment',
    label: (f) => f.name,
  },
  filter: {
    one: 'population', many: 'filters', groupedBy: 'parent gate',
    group: (fl) => fl.parentName || 'Root',
    label: (fl, grouped) => (grouped ? fl.name : `${fl.parentName ? fl.parentName + ' / ' : ''}${fl.name}`),
  },
  feature: {
    one: 'feature', many: 'features', groupedBy: 'laser',
    group: (ft) => (ft.laser ? `${ft.laser} laser` : 'Other'),
    label: (ft) => (ft.marker ? `${ft.marker} (${ft.id})` : ft.id),
  },
};

/**
 * @param {Object} page
 * @param {Object} page.defaultReturn, page.defaultLookup - bundled mock data
 * @param {string} page.returnName - file name shown for the bundled return
 * @param {{value: string, rows: string, cols: string, label: string}[]} page.layouts - first is default
 * @param {boolean} page.sliceByFile - one file at a time (filters × features)
 * @param {string} page.scaleBy - kind scaled separately in two-measure mode ('filter' or 'feature')
 * @param {string} page.defaultMode - 'two' or 'one'
 */
export function startHeatmap(page) {
  let ds = null;

  // -------------------------------------------------------------------------
  // Inputs
  // -------------------------------------------------------------------------
  function load(ret, lookup, label) {
    if (!Array.isArray(ret?.results)) throw new Error('the return file has no "results" list');
    const known = {
      file: new Map((lookup?.files ?? []).map((f) => [String(f.fileId), f])),
      filter: new Map((lookup?.filters ?? []).map((f) => [f.id, f])),
      feature: new Map((lookup?.features ?? []).map((f) => [f.id, f])),
    };
    const seen = { file: [], filter: [], feature: [] };
    const types = [];
    const values = new Map();
    for (const r of ret.results) {
      const fid = String(r.fileId);
      const feat = r.feature ?? '';
      if (!seen.file.includes(fid)) seen.file.push(fid);
      if (!seen.filter.includes(r.filter)) seen.filter.push(r.filter);
      if (feat && !seen.feature.includes(feat)) seen.feature.push(feat);
      if (!types.includes(r.type)) types.push(r.type);
      // null (not computable) becomes NaN: funkyheatmap skips NaN cells, but a null in the first
      // row would make it treat the whole column as text
      values.set(`${fid}|${r.filter}|${feat}|${r.type}`, r.result === null || r.result === undefined ? NaN : +r.result);
    }
    // files keep the lookup's order (it follows the dataset); unknown files go last
    const fileOrder = [...known.file.keys()].filter((id) => seen.file.includes(id));
    ds = {
      types,
      values,
      file: [...fileOrder, ...seen.file.filter((id) => !known.file.has(id))].map((id) => {
        const f = known.file.get(id);
        return { id, name: (f?.name ?? id).replace(/\.fcs$/i, ''), metadata: f?.metadata ?? {} };
      }),
      filter: seen.filter.map((id) => {
        const f = known.filter.get(id);
        return { id, name: f?.name ?? id, parentName: f?.parentName ?? '', path: f?.path ?? id };
      }),
      feature: seen.feature.map((id) => {
        const f = known.feature.get(id);
        return { id, marker: f?.marker ?? null, laser: f?.laser ?? '' };
      }),
    };
    const missing = [...values.values()].filter(Number.isNaN).length;
    $('summary').textContent = `${label}: ${ds.file.length} files × ${ds.filter.length} filters` +
      (ds.feature.length ? ` × ${ds.feature.length} features` : '') +
      ` × ${types.length} measure${types.length > 1 ? 's' : ''} (${types.join(', ')})` +
      (missing ? `. ${missing} results are null.` : '.');
    for (const id of ['color-measure', 'size-measure']) {
      $(id).replaceChildren(...types.map((t) => new Option(measureLabel(t), t)));
    }
    // the measures list is [color, size]; the results come back in that order
    $('color-measure').value = types[0];
    $('size-measure').value = types[1] ?? types[0];
    if (page.sliceByFile) {
      $('slice').replaceChildren(...ds.file.map((f) => new Option(
        `${f.name}${f.metadata.Treatment ? ` (${f.metadata.Treatment})` : ''}`, f.id)));
    }
    render();
  }

  const value = (ctx, type) =>
    ds.values.get(`${ctx.file.id}|${ctx.filter.id}|${ctx.feature?.id ?? ''}|${type}`) ?? NaN;

  // -------------------------------------------------------------------------
  // Scaling done before funkyheatmap (two-measure mode): value ÷ max, per item or overall
  // -------------------------------------------------------------------------
  function scaler(type, how, cells) {
    const max = (vals) => Math.max(0, ...vals.filter(Number.isFinite));
    const clamp = (v) => Math.min(Math.max(v, 0), 1); // negative medians would give a negative radius
    if (how === 'all') {
      const m = max(cells.map((ctx) => value(ctx, type)));
      return { scale: (v) => (m > 0 ? clamp(v / m) : 0), labels: STEPS.map((s, i) => (i % 4 ? '' : fmt(type, s * m))) };
    }
    const perItem = new Map();
    for (const ctx of cells) {
      const key = ctx[page.scaleBy].id;
      perItem.set(key, Math.max(perItem.get(key) ?? 0, max([value(ctx, type)])));
    }
    return {
      scale: (v, ctx) => (perItem.get(ctx[page.scaleBy].id) > 0 ? clamp(v / perItem.get(ctx[page.scaleBy].id)) : 0),
      labels: ['0', '', '', '', 'max'],
    };
  }

  function fmt(type, v) {
    if (!Number.isFinite(v)) return 'null';
    if (isPercent(type)) return `${+(v * 100).toPrecision(3)}%`;
    return Math.abs(v) >= 1000 ? Math.round(v).toLocaleString('en') : String(+v.toPrecision(3));
  }

  // -------------------------------------------------------------------------
  // Heatmap
  // -------------------------------------------------------------------------
  function render() {
    const layout = page.layouts.find((l) => l.value === $('orientation').value);
    const rowKind = KINDS[layout.rows];
    const colKind = KINDS[layout.cols];
    const mode = $('mode').value;
    const groupRows = $('group-rows').checked;
    const groupCols = $('group-cols').checked;
    const colorType = $('color-measure').value;
    const sizeType = $('size-measure').value;
    const geom = $('geom').value;
    const rank = $('rank').checked;
    const nativeScale = $('native-scale').checked;
    const rowHeight = +$('row-height').value;
    $('row-height-val').textContent = `${rowHeight}px`;
    const sliceFile = page.sliceByFile ? ds.file.find((f) => f.id === $('slice').value) ?? ds.file[0] : null;

    // rows and columns; funkyheatmap needs the members of a group next to each other
    const byGroup = (items, kind, on) => {
      if (!on) return items;
      const order = [...new Set(items.map(kind.group))];
      return items.toSorted((a, b) => order.indexOf(kind.group(a)) - order.indexOf(kind.group(b)));
    };
    const rowItems = byGroup(ds[layout.rows], rowKind, groupRows);
    const colItems = byGroup(ds[layout.cols], colKind, groupCols);
    const cellOf = (row, col) => ({ file: sliceFile, [layout.rows]: row, [layout.cols]: col });
    const cells = rowItems.flatMap((row) => colItems.map((col) => cellOf(row, col)));

    const color = scaler(colorType, $('scaling').value, cells);
    const size = scaler(sizeType, $('scaling').value, cells);

    // data: one object per row; per column jN = color/main value, jN_s = size, jN_h = tooltip
    const data = rowItems.map((row) => {
      const o = { label: rowKind.label(row, groupRows) };
      colItems.forEach((col, j) => {
        const ctx = cellOf(row, col);
        const c = value(ctx, colorType);
        if (mode === 'two') {
          o[`j${j}`] = color.scale(c, ctx);
          o[`j${j}_s`] = size.scale(value(ctx, sizeType), ctx);
        } else {
          o[`j${j}`] = c;
        }
        // funkyheatmapjs 0.3.1 turns hover text of a numeric column into a number (+value), so a
        // text tooltip such as "CD4 / Ki67: 6.1%" shows "NaN". The tooltip can only be one number:
        // the raw color value (rather than the 0–1 value drawn in two-measure mode).
        o[`j${j}_h`] = c;
      });
      return o;
    });

    const colGroupNames = [...new Set(colItems.map(colKind.group))];
    const columnInfo = [
      { id: 'label', name: '', geom: 'text', options: { align: 'left' }, group: groupCols ? '_label' : undefined },
      ...colItems.map((col, j) => ({
        id: `j${j}`,
        name: colKind.label(col, groupCols),
        group: groupCols ? `g${colGroupNames.indexOf(colKind.group(col))}` : undefined,
        geom,
        palette: 'heat',
        ...(mode === 'two' && geom !== 'rect' ? { id_size: `j${j}_s` } : {}),
        id_hover_text: `j${j}_h`,
      })),
    ];
    const columnGroups = groupCols
      ? [{ group: '_label', level1: '', palette: 'none' },
        ...colGroupNames.map((g, i) => ({ group: `g${i}`, level1: g, palette: 'header' }))]
      : [];
    const rowInfo = groupRows ? rowItems.map((r) => ({ group: rowKind.group(r) })) : [];
    const rowGroups = groupRows ? [...new Set(rowItems.map(rowKind.group))].map((g) => ({ group: g, Group: g })) : [];

    const palettes = { heat: PALETTES[$('palette').value], header: ['#4c6a92', '#4c6a92'], size: ['#9aa3ad', '#9aa3ad'] };
    const colorLabels = rank ? ['low', '', '', '', 'high']
      : mode === 'two' ? color.labels
        : nativeScale ? ['min', '', '', '', 'max'] : STEPS.map((s, i) => (i % 2 ? '' : fmt(colorType, s)));
    const legends = [
      { title: `Color: ${measureLabel(colorType)}${rank ? ', ranked per column' : ''}`, palette: 'heat',
        geom: 'rect', labels: colorLabels, size: 1, values: STEPS },
      ...(mode === 'two' && geom !== 'rect'
        ? [{ title: `Size: ${measureLabel(sizeType)}`, palette: 'size', geom, labels: size.labels, size: STEPS, values: STEPS.map(() => 1) }]
        : []),
      // the text label column uses palette 'none'; without this funkyheatmap adds (and then disables,
      // with console warnings) a legend for it
      { palette: 'none', geom: 'text', enabled: false, labels: [], label_align: 'left' },
    ];

    // two-measure mode: values are already 0–1, so funkyheatmap must not rescale them
    const scaleColumn = mode === 'one' ? nativeScale : false;
    let svg;
    try {
      svg = funkyheatmap(
        data, columnInfo, rowInfo, columnGroups, rowGroups, palettes, legends,
        { rowHeight },
        { colorByRank: rank, tooltipPrecision: 3, legendFontSize: 12, labelGroupsAbc: false },
        scaleColumn,
      );
    } catch (e) {
      $('heatmap').replaceChildren();
      return status(`funkyheatmap error: ${e.message ?? e}`, 'error');
    }
    $('heatmap').replaceChildren(svg);

    const overflow = mode === 'one' && !nativeScale && cells.some((ctx) => value(ctx, colorType) > 1);
    status((sliceFile ? `File ${sliceFile.name}. ` : '') +
      `${rowItems.length} rows × ${colItems.length} columns. Hover a geom for its value; click a column name to sort.` +
      (overflow ? ` scaleColumn is off and ${measureLabel(colorType)} has values above 1, which funkyheatmap draws past the cell.` : ''),
    overflow ? 'error' : '');
  }

  function status(msg, kind = '') {
    $('status').textContent = msg;
    $('status').className = kind;
  }

  // -------------------------------------------------------------------------
  // Controls
  // -------------------------------------------------------------------------
  function syncControls() {
    const mode = $('mode').value;
    const keep = $('geom').value;
    $('geom').replaceChildren(...Object.entries(GEOMS[mode]).map(([k, v]) => new Option(v, k)));
    $('geom').value = GEOMS[mode][keep] ? keep : Object.keys(GEOMS[mode])[0];
    $('size-wrap').hidden = mode === 'one';
    $('scale-wrap').hidden = mode === 'one';
    $('native-scale-wrap').hidden = mode === 'two';
    const layout = page.layouts.find((l) => l.value === $('orientation').value);
    const rowKind = KINDS[layout.rows];
    const colKind = KINDS[layout.cols];
    $('group-rows-label').textContent = `Group rows by ${rowKind.groupedBy}`;
    $('group-cols-label').textContent = `Group columns by ${colKind.groupedBy}`;
    const scaleKind = KINDS[page.scaleBy].one;
    $('mode-note').innerHTML = mode === 'two'
      ? '<p><b>What the page prepares:</b> funkyheatmap scales a cell’s size and color with the same column scale, so it cannot scale two different measures. ' +
        `The page scales both to 0–1 (value ÷ max, per ${scaleKind} or overall) and turns <i>scaleColumn</i> off.</p>` +
        '<p><b>What funkyheatmap does:</b> draws the geoms, headers, groups, legends and tooltips. Dot <i>radius</i> follows the size value. <i>colorByRank</i> ranks the color measure within each column, and clicking a column name sorts rows by the color measure.</p>' +
        '<p><b>Tooltip:</b> shows only the raw color value. funkyheatmapjs 0.3.1 turns text tooltips on numeric columns into “NaN”, so other values, names and gates can’t be added.</p>'
      : '<p><b>Everything is funkyheatmap’s:</b> one value per cell sets both size and color.</p>' +
        `<p><i>scaleColumn</i> rescales each <b>column</b> to its own min–max, so here it scales per ${colKind.one}. ` +
        'Turn it off to see values outside 0–1 drawn as they are.</p>' +
        '<p><b>Tooltip:</b> the raw value.</p>';
  }

  // page-specific options
  $('orientation').replaceChildren(...page.layouts.map((l) => new Option(l.label, l.value)));
  $('scaling').replaceChildren(
    new Option(`Each ${KINDS[page.scaleBy].one} separately (value ÷ max)`, 'item'),
    new Option('One scale for the whole heatmap (value ÷ max)', 'all'));
  $('mode').value = page.defaultMode;
  $('slice-wrap').hidden = !page.sliceByFile;
  $('palette').replaceChildren(...Object.keys(PALETTES).map((k) => new Option(k, k)));

  for (const id of ['orientation', 'mode', 'group-rows', 'group-cols', 'color-measure', 'size-measure', 'geom', 'scaling', 'native-scale', 'rank', 'palette', 'slice']) {
    $(id).addEventListener('change', () => { syncControls(); render(); });
  }
  $('row-height').addEventListener('input', render);

  let currentReturn = page.defaultReturn;
  let currentLookup = page.defaultLookup;
  let returnName = page.returnName;
  async function readJson(input) {
    const file = input.files[0];
    input.value = '';
    return file ? { name: file.name, json: JSON.parse(await file.text()) } : null;
  }
  $('return-file').addEventListener('change', async (e) => {
    try {
      const r = await readJson(e.target);
      if (!r) return;
      load(r.json, currentLookup, r.name);
      [currentReturn, returnName] = [r.json, r.name];
    } catch (err) { status(`Could not read the return file: ${err.message ?? err}`, 'error'); }
  });
  $('lookup-file').addEventListener('change', async (e) => {
    try {
      const r = await readJson(e.target);
      if (!r) return;
      load(currentReturn, r.json, returnName);
      currentLookup = r.json;
    } catch (err) { status(`Could not read the lookup file: ${err.message ?? err}`, 'error'); }
  });

  syncControls();
  load(page.defaultReturn, page.defaultLookup, page.returnName);
}
