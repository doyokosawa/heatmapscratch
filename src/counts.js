// Page 1: files × filters, from countFilters × countMeasures ([color, size]).
import { startHeatmap } from './heatmap.js';
import defaultReturn from '../heatmap_return.json';
import defaultLookup from '../heatmap_lookup.json';

startHeatmap({
  defaultReturn,
  defaultLookup,
  returnName: 'heatmap_return.json',
  layouts: [
    { value: 'files', rows: 'file', cols: 'filter', label: 'Files as rows, filters as columns' },
    { value: 'filters', rows: 'filter', cols: 'file', label: 'Filters as rows, files as columns' },
  ],
  sliceByFile: false,
  scaleBy: 'filter',
  defaultMode: 'two',
});
