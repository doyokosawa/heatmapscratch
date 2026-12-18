"""Build the heatmap mock files from boxplot_request.json.

Writes, next to the boxplot examples:
  heatmap_request.json  same shape as boxplot_request.json: 24 files, 15 filters,
                        countMeasures = [color measure, size measure]
  heatmap_return.json   same shape as boxplot_return.json: one result per file x filter x measure
  heatmap_lookup.json   mock of what the frontend already knows: file names and metadata
                        (from the dataset) and filter names (from the gating tree)

IDs, gate names and the CD3 count of each file are real (taken from the request's instructions);
every other value is invented. Run from the project folder:  python3 scripts/make_heatmap_mock.py
"""
import json
import random
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
random.seed(7)

base = json.loads((ROOT / 'boxplot_request.json').read_text())
tasks = {t['id']: t for t in base['instructions']['config']['tasks']}

# ---------------------------------------------------------------------------
# Filters: names and parents from the gating trees in the request
# ---------------------------------------------------------------------------
def gate_index(task_id, root_name=None):
    tree = tasks[task_id]['gatingTree']
    nodes, containers = tree['nodes'], tree['filterContainers']
    name = lambda n: containers[nodes[n]['filterContainerId']]['name']
    out = {}
    for n in nodes:
        path, p = [], n
        while p:
            path.append(name(p))
            p = nodes[p]['parentId']
        path.reverse()
        if root_name:
            path.insert(0, root_name)
        out[n] = {'id': n, 'name': name(n), 'parentName': path[-2] if len(path) > 1 else '',
                  'path': ' / '.join(path)}
    return out

gates = {**gate_index(3), **gate_index(18, 'FlowSOM metaclusters')}

COLOR_MEASURE, SIZE_MEASURE = 'percent_parent', 'count'

# percent of parent, Media vs Drug A (Drug A activates T cells and costs some viability)
FILTERS = [
    ('dHwa', 0.88, 0.80),  # Live
    ('UIhI', 0.55, 0.52),  # CD3
    ('VmtM', 0.62, 0.60),  # CD4
    ('fMF1', 0.30, 0.31),  # CD8
    ('FD5T', 0.06, 0.22),  # CD4 / Ki67
    ('OEvh', 0.18, 0.10),  # CD4 / PD1
    ('M9WO', 0.03, 0.12),  # CD4 / IFNg
    ('KxgG', 0.85, 0.80),  # Treg (of CD25+CD127-)
    ('GXhY', 0.08, 0.28),  # CD8 / Ki67
    ('ZV5a', 0.25, 0.14),  # CD8 / PD1
    ('9CLD', 0.35, 0.55),  # CD8 / GzB
    ('uDRY', 0.05, 0.20),  # CD8 / IFNg
    ('6LKo', 0.15, 0.12),  # Cluster01 (of CD3, FlowSOM)
    ('BuZR', 0.08, 0.18),  # Cluster02
    ('0yBL', 0.03, 0.02),  # Cluster03
]
filter_ids = [f for f, *_ in FILTERS]

# ---------------------------------------------------------------------------
# Files: the 24 files of the diffcyt task; 12 donors x {Media, Drug A}
# ---------------------------------------------------------------------------
file_ids = tasks[29]['fileIds']
cd3_counts = tasks[15]['samplesPerFile']  # subsampling with method=max keeps every CD3 event
files = []
for i, fid in enumerate(file_ids):
    donor = f'D{i // 2 + 1:02d}'
    treatment = 'Media' if i % 2 == 0 else 'Drug A'
    files.append({'fileId': fid, 'name': f'WNT_{donor}_{treatment.replace(" ", "")}.fcs',
                  'metadata': {'Donor': donor, 'Treatment': treatment}})

def jitter(p, sd=0.18):
    return min(max(p * random.gauss(1, sd), 0.0005), 0.995)

results = []
for f in files:
    fid, drug = f['fileId'], f['metadata']['Treatment'] == 'Drug A'
    pct = {fl: jitter(drug_p if drug else media_p) for fl, media_p, drug_p in FILTERS}
    # counts follow the hierarchy, anchored on the real CD3 count of the file
    cd3 = cd3_counts[str(fid)]
    count = {'UIhI': cd3}
    count['dHwa'] = round(cd3 / pct['UIhI'])
    count['VmtM'] = round(cd3 * pct['VmtM'])
    count['fMF1'] = round(cd3 * pct['fMF1'])
    for fl in ('FD5T', 'OEvh', 'M9WO'):
        count[fl] = round(count['VmtM'] * pct[fl])
    cd25_127 = count['VmtM'] * jitter(0.08) * jitter(0.6)  # CD4 > CD25 > CD25+CD127-
    count['KxgG'] = round(cd25_127 * pct['KxgG'])
    for fl in ('GXhY', 'ZV5a', '9CLD', 'uDRY'):
        count[fl] = round(count['fMF1'] * pct[fl])
    for fl in ('6LKo', 'BuZR', '0yBL'):
        count[fl] = round(cd3 * pct[fl])
    values = {fl: {COLOR_MEASURE: round(pct[fl], 3), SIZE_MEASURE: count[fl]} for fl in filter_ids}

    # edge cases worth seeing in a heatmap
    if f['name'] == 'WNT_D03_Media.fcs':      # gate with no events: 0, as in boxplot_return
        values['M9WO'] = {COLOR_MEASURE: 0, SIZE_MEASURE: 0}
    if f['name'] == 'WNT_D05_DrugA.fcs':      # statistic not computable: null, as in the features return
        values['9CLD'] = {COLOR_MEASURE: None, SIZE_MEASURE: None}
    if f['name'] == 'WNT_D07_DrugA.fcs':      # one strong responder: outlier
        values['GXhY'][COLOR_MEASURE] = 0.71
        values['GXhY'][SIZE_MEASURE] = round(count['fMF1'] * 0.71)
    if f['name'] == 'WNT_D10_Media.fcs':      # cluster absent in this file
        values['0yBL'] = {COLOR_MEASURE: 0, SIZE_MEASURE: 0}

    for fl in filter_ids:
        for m in (COLOR_MEASURE, SIZE_MEASURE):
            results.append({'fileId': fid, 'filter': fl, 'type': m, 'result': values[fl][m]})

# ---------------------------------------------------------------------------
# Write
# ---------------------------------------------------------------------------
request = dict(base)
request['fileIds'] = file_ids
request['countFilters'] = filter_ids
request['countMeasures'] = [COLOR_MEASURE, SIZE_MEASURE]  # fixed order: [color, size]
request['instructions'] = {**base['instructions'], 'filters': filter_ids}

# ---------------------------------------------------------------------------
# Features: filters x features (channels), measure = median, one result per file
# ---------------------------------------------------------------------------
# channel, marker (from the gate drawn on that channel; None when it can't be told), laser
FEATURES = [
    ('BUV805-A', 'CD3', 'UV'),
    ('APC-Fire 810-A', None, 'Red'),     # CD4 and CD8 gates are both drawn on 810 vs BV570
    ('BV570-A', None, 'Violet'),
    ('BUV661-A', 'CD127', 'UV'),         # y axis of the CD25+CD127- gate
    ('PE-Fire 700-A', 'CD25', 'Yellow-green'),
    ('BV421-A', None, 'Violet'),         # y axis of the Treg gate
    ('PE-Cy7-A', 'CTLA4', 'Yellow-green'),
    ('BV480-A', 'Ki67', 'Violet'),
    ('BV711-A', 'PD1', 'Violet'),
    ('BB515-A', 'TIM3', 'Blue'),
    ('Alexa Fluor 700-A', 'GzB', 'Red'),
    ('BUV395-A', 'IFNg', 'UV'),
    ('Alexa Fluor 647-A', None, 'Red'),  # the feature of boxplot_features_request.json
]
feature_ids = [c for c, *_ in FEATURES]
feature_filters = ['dHwa', 'UIhI', 'VmtM', 'fMF1', 'FD5T', 'OEvh', 'KxgG', 'GXhY', 'ZV5a', '9CLD',
                   '6LKo', 'BuZR', '0yBL']
FEATURE_MEASURE = 'median'

# median asinh intensity (cofactor 6000) per filter; columns follow FEATURES
#            CD3  810  570  127  CD25 421  CTLA4 Ki67 PD1  TIM3 GzB  IFNg 647
PHENO = {
    'dHwa': [2.2, 1.0, 0.6, 1.4, 0.3, 0.2, 0.2, 0.3, 0.5, 0.2, 0.4, 0.1, 0.5],  # Live
    'UIhI': [3.6, 1.8, 1.1, 1.6, 0.3, 0.2, 0.2, 0.3, 0.6, 0.2, 0.6, 0.1, 0.4],  # CD3
    'VmtM': [3.5, 3.2, 0.05, 1.7, 0.4, 0.3, 0.3, 0.3, 0.6, 0.2, 0.2, 0.1, 0.4],  # CD4
    'fMF1': [3.7, 0.1, 3.4, 1.4, 0.2, 0.1, 0.1, 0.3, 0.7, 0.3, 1.5, 0.2, None],  # CD8 (null, as in the example)
    'FD5T': [3.4, 3.1, 0.05, 1.5, 0.6, 0.3, 0.4, 2.6, 0.8, 0.2, 0.3, 0.2, 0.5],  # CD4 / Ki67
    'OEvh': [3.6, 3.2, 0.05, 1.5, 0.5, 0.3, 0.5, 0.5, 2.4, 0.4, 0.3, 0.2, 0.4],  # CD4 / PD1
    'KxgG': [3.3, 3.0, 0.0, 0.2, 2.9, 2.7, 1.6, 0.6, 0.9, 0.3, 0.2, 0.0, 0.4],  # Treg
    'GXhY': [3.6, 0.1, 3.3, 1.3, 0.3, 0.1, 0.2, 2.7, 0.9, 0.4, 1.9, 0.4, 0.5],  # CD8 / Ki67
    'ZV5a': [3.8, 0.1, 3.5, 1.2, 0.2, 0.1, 0.2, 0.5, 2.5, 0.9, 1.7, 0.3, 0.4],  # CD8 / PD1
    '9CLD': [3.7, 0.1, 3.4, 1.1, 0.2, 0.1, 0.1, 0.6, 0.9, 0.4, 3.0, 0.5, 0.4],  # CD8 / GzB
    '6LKo': [3.5, 3.2, 0.05, 1.8, 0.4, 0.3, 0.3, 0.3, 0.5, 0.2, 0.2, 0.1, 0.4],  # Cluster01 (CD4-like)
    'BuZR': [3.7, 0.15, 3.4, 1.2, 0.2, 0.1, 0.1, 0.8, 1.0, 0.5, 2.5, 0.6, 0.5],  # Cluster02 (cytotoxic)
    '0yBL': [3.2, 3.0, 0.0, 0.3, 2.6, 2.4, 1.4, 0.5, 0.8, 0.3, 0.2, 0.0, 0.4],  # Cluster03 (Treg-like)
}
DRUG_EFFECT = {'BV480-A': 0.5, 'BUV395-A': 0.4, 'Alexa Fluor 700-A': 0.3, 'BV711-A': -0.3}

example = json.loads((ROOT / 'boxplot_features_return.json').read_text())['results']
example_values = {(r['fileId'], r['filter'], r['feature']): r['result'] for r in example}

feature_results = []
for f in files:
    fid, drug = f['fileId'], f['metadata']['Treatment'] == 'Drug A'
    for fl in feature_filters:
        for k, ch in enumerate(feature_ids):
            level = PHENO[fl][k]
            if level is None:
                v = None
            else:
                v = level + random.gauss(0, 0.12) + (DRUG_EFFECT.get(ch, 0) if drug else 0)
                v = round(v, 3)  # can go slightly negative, as compensated medians do
            if (fid, fl, ch) in example_values:  # keep the two example files' real numbers
                v = example_values[(fid, fl, ch)]
            if f['name'] == 'WNT_D04_Media.fcs' and fl == '0yBL' and ch == 'BB515-A':
                v = None  # one more statistic that could not be computed
            feature_results.append({'fileId': fid, 'filter': fl, 'feature': ch,
                                    'type': FEATURE_MEASURE, 'result': v})

features_request = dict(base)
features_request['fileIds'] = file_ids
features_request['countFilters'] = []
features_request['countMeasures'] = []
features_request['featureFilters'] = feature_filters
features_request['featureMeasures'] = [FEATURE_MEASURE]  # one measure: it sets color and size
features_request['features'] = feature_ids
features_request['instructions'] = {**base['instructions'], 'filters': feature_filters}

lookup = {
    'files': files,
    'filters': [gates[f] for f in dict.fromkeys(filter_ids + feature_filters)],
    'features': [{'id': ch, 'marker': marker, 'laser': laser} for ch, marker, laser in FEATURES],
}
(ROOT / 'heatmap_features_request.json').write_text(json.dumps(features_request, indent=4) + '\n')
(ROOT / 'heatmap_features_return.json').write_text(json.dumps({'results': feature_results}, indent=4) + '\n')
print(f'{len(file_ids)} files x {len(feature_filters)} filters x {len(feature_ids)} features = '
      f'{len(feature_results)} feature results')

(ROOT / 'heatmap_request.json').write_text(json.dumps(request, indent=4) + '\n')
(ROOT / 'heatmap_return.json').write_text(json.dumps({'results': results}, indent=4) + '\n')
(ROOT / 'heatmap_lookup.json').write_text(json.dumps(lookup, indent=4) + '\n')
print(f'{len(file_ids)} files x {len(filter_ids)} filters x 2 measures = {len(results)} results')
