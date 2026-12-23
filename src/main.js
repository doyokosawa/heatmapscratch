// Heatmap page. Inputs:
//   - one or more stats responses (src/results.js reads them), and
//   - the file / filter / feature metadata (src/metadata.js reads it; that is the only file to change
//     when the real metadata format is known).
// Views (rows and columns can be swapped):
//   files × filters                 population statistics (count, % of parent, …)
//   files × features, one filter    channel statistics (median, …) of one population
//   filters × features, one file    channel statistics of one file
import * as d3 from 'd3';
import { readResults, typeLabel } from './results.js';
import { readMetadata, describe } from './metadata.js';
import { drawHeatmap, formatValue, PALETTES } from './heatmap.js';
// the example shown on startup; other files can be opened from the sidebar
import exampleResults from '../example/heatmap_return.json';
import exampleMetadata from '../example/heatmap_metadata.json';

const $ = (id) => document.getElementById(id);
const option = (value, label) => new Option(label, value);

let results = null; // from readResults
let meta = null; // from readMetadata
let names = { results: 'heatmap_return.json', metadata: 'heatmap_metadata.json' };
let drawn = null; // last drawHeatmap() result

// ---------------------------------------------------------------------------
// What each kind of item is called, how it's labelled and how it can be grouped
// ---------------------------------------------------------------------------
const NOUNS = { file: 'file', filter: 'population', feature: 'feature' };

function kindInfo(kind) {
  if (kind === 'file') {
    const fields = [...new Set([...meta.files.values()].flatMap((f) => Object.keys(f.fields)))];
    return {
      label: (f) => f.name,
      groups: Object.fromEntries(fields.map((k) => [k, (f) => String(f.fields[k] ?? `No ${k}`)])),
    };
  }
  if (kind === 'filter') {
    return {
      label: (f) => f.name,
      labelUngrouped: (f) => (f.parent ? `${f.parent} / ${f.name}` : f.name),
      groups: { 'Parent gate': (f) => f.parent || 'Top level' },
    };
  }
  const groupNames = [...new Set([...meta.features.values()].flatMap((f) => Object.keys(f.groups)))];
  return {
    label: (f) => f.label,
    groups: Object.fromEntries(groupNames.map((k) => [k, (f) => f.groups[k] ?? `No ${k.toLowerCase()}`])),
  };
}

// ---------------------------------------------------------------------------
// Views
// ---------------------------------------------------------------------------
const VIEWS = {
  'file-filter': {
    label: 'Files × filters (population statistics)', rows: 'file', cols: 'filter',
    available: () => results.countFilters.length > 0,
    items: { file: () => results.files, filter: () => results.countFilters },
    types: () => results.countTypes,
    slice: null,
    defaults: {
      color: { type: ['percent_parent', 'percent_gp', 'percent_total'], scope: 'all', range: 'max' },
      size: { type: ['count'], scope: 'filter' },
      geom: 'circle',
      // populations as columns read better as "Parent / name" than under one header per parent
      groups: { file: ['Treatment', 'Condition', 'Group'], filter: [] },
    },
  },
  'file-feature': {
    label: 'Files × features, one filter', rows: 'file', cols: 'feature',
    available: () => results.features.length > 0,
    items: { file: () => results.files, feature: () => results.features },
    types: () => results.featureTypes,
    slice: { kind: 'filter', label: 'Filter', items: () => results.featureFilters },
    defaults: {
      color: { type: ['median'], scope: 'feature', range: 'minmax' }, size: null, geom: 'rect',
      groups: { file: ['Treatment', 'Condition', 'Group'], feature: ['Laser'] },
    },
  },
  'filter-feature': {
    label: 'Filters × features, one file', rows: 'filter', cols: 'feature',
    available: () => results.features.length > 0,
    items: { filter: () => results.featureFilters, feature: () => results.features },
    types: () => results.featureTypes,
    slice: { kind: 'file', label: 'File', items: () => results.files },
    defaults: {
      color: { type: ['median'], scope: 'feature', range: 'minmax' }, size: null, geom: 'rect',
      groups: { filter: ['Parent gate'], feature: ['Laser'] },
    },
  },
};

function load() {
  // files in the metadata's order, then any file only the results know
  const known = meta.fileOrder.filter((id) => results.files.includes(id));
  results.files = [...known, ...results.files.filter((id) => !meta.files.has(id))];

  const available = Object.entries(VIEWS).filter(([, v]) => v.available());
  if (!available.length) throw new Error('no results to show');
  const keep = $('view').value;
  $('view').replaceChildren(...available.map(([k, v]) => option(k, v.label)));
  $('view').value = VIEWS[keep]?.available() ? keep : available[0][0];

  const missingMeta = results.files.filter((id) => !meta.files.has(id)).length;
  $('summary').textContent = `${names.results}: ${results.nResults.toLocaleString('en')} results, ` +
    `${results.files.length} files` +
    (results.countFilters.length ? `, ${results.countFilters.length} filters (${results.countTypes.join(', ')})` : '') +
    (results.features.length ? `, ${results.features.length} features × ${results.featureFilters.length} filters (${results.featureTypes.join(', ')})` : '') +
    (results.nNull ? `, ${results.nNull} null` : '') + `. ${names.metadata}: ` +
    (missingMeta ? `${missingMeta} file(s) have no metadata.` : 'every file has metadata.');
  setupView();
}

/** Fill the controls that depend on the view, with that view's defaults. */
function setupView() {
  const view = VIEWS[$('view').value];
  const kinds = [view.rows, view.cols];

  $('slice-wrap').hidden = !view.slice;
  if (view.slice) {
    $('slice-label').textContent = view.slice.label;
    $('slice').replaceChildren(...view.slice.items().map((id) => {
      const it = describe(meta, view.slice.kind, id);
      return option(id, it.name ? (it.path || it.name) : it.label);
    }));
  }

  const types = view.types();
  const pick = (wanted) => wanted.find((t) => types.includes(t)) ?? types[0];
  const scopes = [option('all', 'Whole heatmap'), ...kinds.map((k) => option(k, `Each ${NOUNS[k]}`))];
  for (const enc of ['color', 'size']) {
    $(`${enc}-type`).replaceChildren(...(enc === 'size' ? [option('', 'None (color only)')] : []),
      ...types.map((t) => option(t, typeLabel(t))));
    $(`${enc}-scope`).replaceChildren(...scopes.map((o) => o.cloneNode(true)));
  }
  const d = view.defaults;
  $('color-type').value = pick(d.color.type);
  $('color-scope').value = d.color.scope;
  $('color-range').value = d.color.range;
  $('color-log').checked = false;
  $('size-type').value = d.size ? pick(d.size.type) : '';
  if (d.size && $('size-type').value === $('color-type').value) $('size-type').value = '';
  $('size-scope').value = d.size?.scope ?? 'all';
  $('size-log').checked = false;
  $('geom').value = d.geom;

  // grouping: one select per kind in the view
  $('groups').replaceChildren(...kinds.map((k) => {
    const info = kindInfo(k);
    const sel = document.createElement('select');
    sel.id = `group-${k}`;
    sel.append(option('', 'No grouping'), ...Object.keys(info.groups).map((g) => option(g, g)));
    sel.value = d.groups[k].find((g) => g in info.groups) ?? '';
    sel.addEventListener('change', render);
    const label = document.createElement('label');
    label.append(`Group ${NOUNS[k]}s by`, sel);
    return label;
  }));
  render();
}

function render() {
  const view = VIEWS[$('view').value];
  const swap = $('swap').checked;
  const [rowKind, colKind] = swap ? [view.cols, view.rows] : [view.rows, view.cols];
  const axis = (kind) => {
    const info = kindInfo(kind);
    const groupBy = $(`group-${kind}`)?.value;
    const group = groupBy ? info.groups[groupBy] : null;
    return {
      kind,
      items: view.items[kind]().map((id) => describe(meta, kind, id)),
      label: !group && info.labelUngrouped ? info.labelUngrouped : info.label,
      group,
    };
  };
  const fixed = view.slice ? { [view.slice.kind]: $('slice').value } : {};
  const sizeType = $('size-type').value;
  const geom = $('geom').value;
  $('size-options').hidden = !sizeType;
  $('row-height-value').textContent = `${$('row-height').value}px`;

  try {
    drawn = drawHeatmap($('heatmap'), {
      rows: axis(rowKind),
      cols: axis(colKind),
      fixed,
      get: (c, type) => results.value(c.file, c.filter, c.feature, type),
      color: { type: $('color-type').value, scope: $('color-scope').value, range: $('color-range').value, log: $('color-log').checked },
      size: sizeType ? { type: sizeType, scope: $('size-scope').value, log: $('size-log').checked } : null,
      geom,
      palette: PALETTES[$('palette').value],
      scopeNames: NOUNS,
      rowHeight: +$('row-height').value,
    });
  } catch (e) {
    $('heatmap').replaceChildren();
    drawn = null;
    return status(`Couldn't draw the heatmap: ${e.message ?? e}`, 'error');
  }
  const sliceItem = view.slice ? describe(meta, view.slice.kind, $('slice').value) : null;
  status((sliceItem ? `${view.slice.label}: ${sliceItem.path || sliceItem.name || sliceItem.label}. ` : '') +
    `${drawn.rowItems.length} rows × ${drawn.cells.length / drawn.rowItems.length} columns. ` +
    'Hover a cell for its values; click a column name to sort the rows.' +
    (drawn.missing ? ` ${drawn.missing} cell(s) have no value and are left blank.` : '') +
    (sizeType && geom === 'rect' ? ' The rect geom has no size: choose circle or funkyrect to see the size measure.' : ''));
}

function status(text, kind = '') {
  $('status').textContent = text;
  $('status').className = kind;
}

// ---------------------------------------------------------------------------
// Tooltip: funkyheatmap's tooltip can only show one number, so the page shows its own. Each geom's
// hover text is a cell index (or 'r' + row index for row labels); funkyheatmap's own tooltip is
// kept from showing by stopping mouse moves before they reach its SVG.
// ---------------------------------------------------------------------------
const tip = $('tooltip');
function tooltipFor(key) {
  if (key.startsWith('r')) {
    const item = drawn.rowItems[+key.slice(1)];
    return describeItem(item);
  }
  const cell = drawn.cells[+key];
  const view = VIEWS[$('view').value];
  const lines = [];
  for (const kind of ['file', 'filter', 'feature']) {
    if (cell[kind] !== undefined) lines.push(itemLine(kind, describe(meta, kind, cell[kind])));
  }
  const get = (type) => results.value(cell.file, cell.filter, cell.feature, type);
  const types = new Set([$('color-type').value, $('size-type').value, ...view.types()].filter(Boolean));
  const values = [...types].map((t) => {
    const role = t === $('color-type').value ? ' (color)' : t === $('size-type').value ? ' (size)' : '';
    return [`${typeLabel(t)}${role}`, formatValue(get(t), t)];
  });
  return { title: lines[0], lines: lines.slice(1), values };
}
function itemLine(kind, it) {
  if (kind === 'file') return it.name;
  if (kind === 'filter') return it.path || it.name;
  return it.label;
}
function describeItem(it) {
  if (it.fields) return { title: it.name, lines: [], values: Object.entries(it.fields).map(([k, v]) => [k, String(v)]) };
  if (it.path !== undefined) return { title: it.name, lines: it.path ? [it.path] : [], values: [] };
  return { title: it.label, lines: [], values: Object.entries(it.groups).filter(([, v]) => v).map(([k, v]) => [k, v]) };
}
function showTip(content, e) {
  const t = d3.select(tip).html('');
  t.append('div').attr('class', 'tip-title').text(content.title);
  content.lines.forEach((l) => t.append('div').attr('class', 'tip-line').text(l));
  if (content.values.length) {
    const table = t.append('table');
    content.values.forEach(([k, v]) => { const tr = table.append('tr'); tr.append('td').text(k); tr.append('td').text(v); });
  }
  tip.hidden = false;
  const pad = 14;
  const { width, height } = tip.getBoundingClientRect();
  tip.style.left = `${e.clientX + pad + width > innerWidth ? e.clientX - pad - width : e.clientX + pad}px`;
  tip.style.top = `${e.clientY + pad + height > innerHeight ? e.clientY - pad - height : e.clientY + pad}px`;
}
$('heatmap').addEventListener('mousemove', (e) => {
  e.stopPropagation(); // capture phase: funkyheatmap's own tooltip handler never runs
  const geom = e.target.closest?.('.fh-geom');
  const key = geom && d3.select(geom).datum()?.tooltip;
  if (drawn && key !== undefined && key !== null) showTip(tooltipFor(String(key)), e);
  else tip.hidden = true;
}, true);
$('heatmap').addEventListener('mouseleave', () => { tip.hidden = true; });

// ---------------------------------------------------------------------------
// Controls and files
// ---------------------------------------------------------------------------
$('palette').replaceChildren(...Object.keys(PALETTES).map((k) => option(k, k)));
$('view').addEventListener('change', setupView);
for (const id of ['swap', 'slice', 'color-type', 'color-scope', 'color-range', 'color-log', 'size-type', 'size-scope', 'size-log', 'geom', 'palette']) {
  $(id).addEventListener('change', render);
}
$('row-height').addEventListener('input', render);

$('export').addEventListener('click', () => {
  if (!drawn) return;
  const blob = new Blob([new XMLSerializer().serializeToString(drawn.svg)], { type: 'image/svg+xml' });
  const a = Object.assign(document.createElement('a'), {
    href: URL.createObjectURL(blob), download: names.results.replace(/\.json$/i, '') + '_heatmap.svg',
  });
  a.click();
  URL.revokeObjectURL(a.href);
});

async function readJsonFiles(input) {
  const files = [...input.files];
  input.value = '';
  return Promise.all(files.map(async (f) => ({ name: f.name, json: JSON.parse(await f.text()) })));
}
$('results-input').addEventListener('change', async (e) => {
  try {
    const read = await readJsonFiles(e.target);
    if (!read.length) return;
    results = readResults(read.map((r) => r.json));
    names.results = read.map((r) => r.name).join(' + ');
    load();
  } catch (err) { status(`Couldn't read the results: ${err.message}`, 'error'); }
});
$('metadata-input').addEventListener('change', async (e) => {
  try {
    const [read] = await readJsonFiles(e.target);
    if (!read) return;
    meta = readMetadata(read.json);
    names.metadata = read.name;
    load();
  } catch (err) { status(`Couldn't read the metadata: ${err.message}`, 'error'); }
});

results = readResults([exampleResults]);
meta = readMetadata(exampleMetadata);
load();
