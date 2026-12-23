// Builds funkyheatmap's inputs from a view and draws it.
//
// Division of work:
//   d3            scales every value to 0–1 (per file, filter, feature or over the whole heatmap,
//                 optional log), samples the color palettes, groups rows and columns
//   funkyheatmap  draws the geoms, row and column labels, group headers, legends; sorts the rows
//                 when a column name is clicked
//   main.js       the tooltip (funkyheatmap's can only show one number)
//
// funkyheatmap 0.3.1 limits this module works around:
//   - it scales size and color with one per-column min–max and can't scale two measures, so values
//     arrive here already scaled to 0–1 and its scaleColumn is off
//   - it reads the columns (and whether they are numeric) from the FIRST data row, so every cell
//     gets a value, NaN when missing (null or a missing key breaks the whole heatmap)
//   - a missing color value is drawn black, so a cell with either value missing is left out
//   - dot radius follows the value; sizes are passed as √value so dot AREA follows the value
import * as d3 from 'd3';
import funkyheatmap from 'funkyheatmapjs/src/main.js';
import { isPercent, typeLabel } from './results.js';

// funkyheatmapjs 0.3.1: src/legends.js uses `d3` without importing it, so it must be a global.
globalThis.d3 ??= d3;

const STEPS = [0, 0.25, 0.5, 0.75, 1];
const MIN_SIZE = 0.1; // smallest dot for a real value (0 included), so it differs from a blank cell

// Palettes: d3 color schemes sampled into the color lists funkyheatmap accepts. Low → high.
export const PALETTES = {
  Blues: d3.quantize(d3.interpolateBlues, 9),
  Viridis: d3.quantize(d3.interpolateViridis, 9),
  'Yellow–green–blue': d3.quantize(d3.interpolateYlGnBu, 9),
  Magma: d3.quantize((t) => d3.interpolateMagma(1 - t), 9),
  Reds: d3.quantize(d3.interpolateReds, 9),
  'Blue–white–red': d3.quantize((t) => d3.interpolateRdBu(1 - t), 9),
};

export function formatValue(v, type) {
  if (!Number.isFinite(v)) return 'no value';
  if (isPercent(type)) return `${d3.format('.3~r')(v)}%`;
  if (Math.abs(v) >= 1000) return d3.format(',.0f')(v);
  return d3.format('.3~r')(v);
}

/**
 * Scale one measure to 0–1 over groups of cells.
 * @param {Object[]} cells - { file, filter, feature } per cell
 * @param {(cell) => number} get - raw value
 * @param {{ scope: 'all'|'file'|'filter'|'feature', range: 'max'|'minmax', log: boolean }} how
 */
function makeScale(cells, get, how) {
  const tf = how.log ? (v) => Math.log10(Math.max(v, 0) + 1) : (v) => v;
  const inv = how.log ? (t) => 10 ** t - 1 : (t) => t;
  const keyOf = how.scope === 'all' ? () => 'all' : (c) => c[how.scope];
  const domains = d3.rollup(cells, (cs) => {
    const vs = cs.map((c) => tf(get(c))).filter(Number.isFinite);
    if (!vs.length) return [0, 0];
    // "0 to max": negative values (e.g. compensated medians) get the lowest color / smallest dot
    return [how.range === 'max' ? 0 : d3.min(vs), d3.max(vs)];
  }, keyOf);
  const scale = (c) => {
    const v = tf(get(c));
    if (!Number.isFinite(v)) return NaN;
    const [lo, hi] = domains.get(keyOf(c));
    if (hi > lo) return Math.min(Math.max((v - lo) / (hi - lo), 0), 1);
    return how.range === 'max' ? (hi > 0 ? 1 : 0) : 0.5; // all values equal
  };
  let labels;
  if (how.scope === 'all') {
    const [lo, hi] = domains.get('all') ?? [0, 0];
    labels = STEPS.map((s, i) => (i % 2 ? '' : formatValue(inv(lo + s * (hi - lo)), how.type)));
  } else {
    labels = how.range === 'max' ? ['0', '', '', '', 'max'] : ['min', '', '', '', 'max'];
  }
  return { scale, labels };
}

/**
 * @param {HTMLElement} target - element the heatmap is drawn into
 * @param {Object} view
 * @param {{ kind, items: Object[], label: (item) => string, group: ((item) => string)|null }} view.rows / view.cols
 *        items are metadata entries ({ id, … }); kind is 'file', 'filter' or 'feature'
 * @param {Object} view.fixed - { file?, filter? } for a heatmap of one file or one filter
 * @param {(cell) => number} view.get - (cell, type) => raw value
 * @param {{ type, scope, range, log }} view.color
 * @param {{ type, scope, log }|null} view.size - null: no size encoding
 * @param {'circle'|'funkyrect'|'rect'} view.geom
 * @param {string[]} view.palette - colors, low → high
 * @param {{ kind: string, name: string }} view.scopeNames - for legend titles
 * @param {number} view.rowHeight
 * @returns {{ svg: SVGElement, cells: Object[], rowItems: Object[], missing: number }}
 *   cells[i] is the cell whose geom has tooltip key i; rowItems[i] the row with key 'r' + i
 */
export function drawHeatmap(target, view) {
  const { rows, cols } = view;
  const byGroup = (axis) => {
    if (!axis.group) return axis.items;
    const order = [...new Set(axis.items.map(axis.group))];
    return d3.sort(axis.items, (it) => order.indexOf(axis.group(it))); // stable within a group
  };
  const rowItems = byGroup(rows);
  const colItems = byGroup(cols);

  const cells = [];
  const grid = rowItems.map((r) => colItems.map((c) => {
    const cell = { ...view.fixed, [rows.kind]: r.id, [cols.kind]: c.id, row: r, col: c, index: cells.length };
    cells.push(cell);
    return cell;
  }));
  const colorRaw = (c) => view.get(c, view.color.type);
  const sizeRaw = (c) => (view.size ? view.get(c, view.size.type) : 1);
  const color = makeScale(cells, colorRaw, { ...view.color });
  const size = view.size ? makeScale(cells, sizeRaw, { ...view.size, range: 'max' }) : null;

  // data: one object per row. Per column j: cj = color (0–1), cj_s = size (√ of 0–1, for area),
  // cj_h = the cell's index (funkyheatmap passes it to the tooltip as the hover text)
  let missing = 0;
  const data = rowItems.map((r, i) => {
    const o = { label: rows.label(r), label_h: `r${i}` };
    colItems.forEach((c, j) => {
      const cell = grid[i][j];
      let cv = color.scale(cell);
      let sv = size ? size.scale(cell) : 1;
      if (!Number.isFinite(cv) || !Number.isFinite(sv)) { cv = sv = NaN; missing++; }
      o[`c${j}`] = cv;
      o[`c${j}_s`] = Number.isFinite(sv) ? Math.max(Math.sqrt(sv), MIN_SIZE) : NaN;
      o[`c${j}_h`] = cell.index;
    });
    return o;
  });

  const colGroupNames = cols.group ? [...new Set(colItems.map(cols.group))] : [];
  // funkyheatmap writes a group's name across its header without shortening it, so names wider
  // than their group run into the next header: shorten those (≈7 px per character)
  const groupSize = d3.rollup(colItems, (v) => v.length, cols.group ?? (() => ''));
  const fit = (name) => {
    const max = Math.max(1, Math.floor((groupSize.get(name) * view.rowHeight - 8) / 7));
    return name.length > max ? `${name.slice(0, Math.max(1, max - 1))}…` : name;
  };
  const columnInfo = [
    { id: 'label', name: '', geom: 'text', options: { align: 'left' }, id_hover_text: 'label_h', group: cols.group ? '_label' : undefined },
    ...colItems.map((c, j) => ({
      id: `c${j}`,
      name: cols.label(c),
      group: cols.group ? `g${colGroupNames.indexOf(cols.group(c))}` : undefined,
      geom: view.geom,
      palette: 'heat',
      ...(view.geom === 'rect' ? {} : { id_size: `c${j}_s` }),
      id_hover_text: `c${j}_h`,
    })),
  ];
  const columnGroups = cols.group
    ? [{ group: '_label', level1: '', palette: 'none' },
      ...colGroupNames.map((g, i) => ({ group: `g${i}`, level1: fit(g), palette: 'header' }))]
    : [];
  const rowInfo = rows.group ? rowItems.map((r) => ({ group: rows.group(r) })) : [];
  const rowGroups = rows.group ? [...new Set(rowItems.map(rows.group))].map((g) => ({ group: g, Group: g })) : [];

  const scopeText = (s) => (s === 'all' ? '' : `, per ${view.scopeNames[s]}`);
  const legends = [
    {
      title: `Color: ${typeLabel(view.color.type)}${view.color.log ? ' (log)' : ''}${scopeText(view.color.scope)}`,
      palette: 'heat', geom: 'rect', labels: color.labels, size: 1, values: STEPS,
    },
    ...(size && view.geom !== 'rect' ? [{
      title: `Size: ${typeLabel(view.size.type)}${view.size.log ? ' (log)' : ''}${scopeText(view.size.scope)}`,
      palette: 'size', geom: view.geom, labels: size.labels,
      size: STEPS.map((s) => Math.max(Math.sqrt(s), MIN_SIZE)), values: STEPS.map(() => 1),
    }] : []),
    // the text label column uses palette 'none'; without this funkyheatmap adds a legend for it
    // and then disables it again, with console warnings
    { palette: 'none', geom: 'text', enabled: false, labels: [], label_align: 'left' },
  ];
  const palettes = { heat: view.palette, header: ['#4c6a92', '#4c6a92'], size: ['#9aa3ad', '#9aa3ad'] };

  const svg = funkyheatmap(
    data, columnInfo, rowInfo, columnGroups, rowGroups, palettes, legends,
    { rowHeight: view.rowHeight },
    // funkyheatmap merges options into shared defaults, so pass the same set every time
    { colorByRank: false, tooltipPrecision: 3, legendFontSize: 12, labelGroupsAbc: false },
    false, // values are already scaled to 0–1
  );
  target.replaceChildren(svg);
  return { svg, cells, rowItems, missing };
}
