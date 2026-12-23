// File, filter and feature metadata: the ONLY place that knows its format.
//
// We don't know yet how the platform will send file names, file metadata (donor, treatment, …),
// filter names and channel markers. Everything else in the page uses the normalized shape returned
// by readMetadata(), so when the real format is known, only this file changes:
//   1. adjust METADATA_CONFIG below (field names), or
//   2. rewrite readMetadata() for a different structure, keeping its return value.
//
// Mock format (example/heatmap_metadata.json):
//   { files:    [{ fileId, name, metadata: { Donor: 'D01', Treatment: 'Media', … } }],
//     filters:  [{ id, name, parentName, path }],
//     features: [{ id, marker, laser }] }
// All three lists, and every field but the IDs, are optional. Without metadata the page still
// works: files, filters and features are shown by their IDs.

export const METADATA_CONFIG = {
  file: {
    id: 'fileId',
    name: 'name',
    fields: 'metadata', // object of metadata fields; each one can group the files
    stripFromName: /\.fcs$/i, // removed from file names for display
  },
  filter: { id: 'id', name: 'name', parent: 'parentName', path: 'path' },
  feature: {
    id: 'id',
    label: (f) => (f.marker ? `${f.marker} (${f.id})` : f.id),
    groups: { Laser: (f) => f.laser || null }, // ways to group features
  },
};

/**
 * @returns {{
 *   files:    Map<string, { id, name, fields: Object }>,
 *   filters:  Map<string, { id, name, parent: string, path: string }>,
 *   features: Map<string, { id, label, groups: Object<string, string|null> }>,
 *   fileOrder: string[],     // file IDs in the order of the metadata
 * }}
 */
export function readMetadata(json) {
  const C = METADATA_CONFIG;
  const files = new Map();
  for (const f of json?.files ?? []) {
    const id = String(f[C.file.id]);
    const name = String(f[C.file.name] ?? id).replace(C.file.stripFromName, '');
    files.set(id, { id, name, fields: f[C.file.fields] ?? {} });
  }
  const filters = new Map((json?.filters ?? []).map((f) => {
    const id = f[C.filter.id];
    return [id, { id, name: f[C.filter.name] ?? id, parent: f[C.filter.parent] ?? '', path: f[C.filter.path] ?? '' }];
  }));
  const features = new Map((json?.features ?? []).map((f) => {
    const id = f[C.feature.id];
    const groups = Object.fromEntries(Object.entries(C.feature.groups).map(([k, fn]) => [k, fn(f)]));
    return [id, { id, label: C.feature.label(f), groups }];
  }));
  return { files, filters, features, fileOrder: [...files.keys()] };
}

/** Names for items the metadata doesn't know: their IDs. */
export function describe(meta, kind, id) {
  if (kind === 'file') return meta.files.get(id) ?? { id, name: id, fields: {} };
  if (kind === 'filter') return meta.filters.get(id) ?? { id, name: id, parent: '', path: '' };
  return meta.features.get(id) ?? { id, label: id, groups: {} };
}
