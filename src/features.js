// Page 2: filters × features, from featureFilters × features × featureMeasures (median), one file
// at a time. With one measure the default is funkyheatmap's own one-measure mode: the median sets
// both size and color, and scaleColumn scales each feature (column) to its own range.
import { startHeatmap } from './heatmap.js';
import defaultReturn from '../heatmap_features_return.json';
import defaultLookup from '../heatmap_lookup.json';

startHeatmap({
  defaultReturn,
  defaultLookup,
  returnName: 'heatmap_features_return.json',
  layouts: [
    { value: 'filters', rows: 'filter', cols: 'feature', label: 'Filters as rows, features as columns' },
    { value: 'features', rows: 'feature', cols: 'filter', label: 'Features as rows, filters as columns' },
  ],
  sliceByFile: true,
  scaleBy: 'feature',
  defaultMode: 'one',
});
