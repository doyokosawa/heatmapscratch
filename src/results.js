// Backend stats response: { results: [{ fileId, filter, feature?, type, result }] }, as the platform
// returns it. Results without `feature` are population statistics (count, % of parent, …); results
// with a `feature` are channel statistics (median, mean, …). One response can hold both, and
// several responses can be combined.

const TYPE_LABELS = {
  count: 'count',
  percent_parent: '% of parent',
  percent_gp: '% of grandparent',
  percent_total: '% of total',
  mean: 'mean',
  median: 'median',
  geomean: 'geometric mean',
  cv: 'CV',
  sd: 'SD',
};
export const typeLabel = (t) => TYPE_LABELS[t] ?? t;

/** Percent types come as fractions (0.25); the page shows them as % (25). */
export const isPercent = (t) => t.startsWith('percent');

/**
 * @param {Object[]} jsons - one or more responses
 * @returns {{
 *   value: (file, filter, feature, type) => number,   // NaN if missing or null
 *   files: string[], countFilters: string[], featureFilters: string[], features: string[],
 *   countTypes: string[], featureTypes: string[], nResults: number, nNull: number,
 * }} IDs keep the order in which they first appear.
 */
export function readResults(jsons) {
  const values = new Map();
  const seen = { files: new Set(), countFilters: new Set(), featureFilters: new Set(), features: new Set(), countTypes: new Set(), featureTypes: new Set() };
  let nResults = 0, nNull = 0;
  for (const json of jsons) {
    if (!Array.isArray(json?.results)) throw new Error('expected { results: [...] }');
    for (const r of json.results) {
      const file = String(r.fileId);
      const feature = r.feature ?? '';
      seen.files.add(file);
      if (feature) {
        seen.featureFilters.add(r.filter);
        seen.features.add(feature);
        seen.featureTypes.add(r.type);
      } else {
        seen.countFilters.add(r.filter);
        seen.countTypes.add(r.type);
      }
      const missing = r.result === null || r.result === undefined;
      let v = missing ? NaN : Number(r.result);
      if (isPercent(r.type)) v *= 100;
      values.set(`${file}|${r.filter}|${feature}|${r.type}`, v);
      nResults++;
      if (missing) nNull++;
    }
  }
  const list = Object.fromEntries(Object.entries(seen).map(([k, s]) => [k, [...s]]));
  return {
    ...list,
    nResults,
    nNull,
    value: (file, filter, feature, type) => values.get(`${file}|${filter}|${feature ?? ''}|${type}`) ?? NaN,
  };
}
