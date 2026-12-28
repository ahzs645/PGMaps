"""Extract published numeric Tables S2-S7; does not fit or validate any model."""
from pathlib import Path
import re
import csv
import json
import hashlib

root = Path(__file__).parent
evidence_root = Path(__file__).resolve().parents[2] / 'work' / 'bc-extension-evidence'
s = (root / 'coastal-hybrid-supplement.txt').read_text()
number = re.compile(r'(?<!\S)[+-]?\d+\.\d+(?!\S)')
tables = {}
for t in range(2, 8):
    body = s.split(f'Table S{t}:', 1)[1].split(f'Table S{t+1}:', 1)[0]
    vals, ids = {}, None
    for line in body.splitlines():
        matches = list(number.finditer(line))
        if not matches:
            continue
        label = line[:matches[0].start()].strip()
        nums = [m.group(0) for m in matches]
        if label == 'Parameter':
            ids = nums
            continue
        if ids is not None and len(nums) == len(ids):
            if label in ['ha–1)', '(m3 ha–1)']:
                label = 'target'
            vals[label] = list(map(float, nums))
    assert ids is not None, (t, 'no header')
    assert len(vals) == (17 if t < 5 else 11), (t, list(vals))
    tables[t] = (ids, vals)

metrics = {
    'ITC z95': 'itc_z95_m', 'zL1': 'z_l1_m', 'z Quad Mean': 'z_quad_mean_m',
    'above mode': 'pct_first_above_mode', 'ITC_bluespec': 'itc_blue_dn',
    'zAAD': 'z_aad_m', 'zLcv': 'z_lcv', 'zpcum2': 'zpcum2_pct',
    'zpcum3': 'zpcum3_pct', 'perc1st_abv_2': 'pct_first_above_2m',
}
metrics.update({f'zq{p}': f'zq{p}_m' for p in [10, 20, 25, 30, 40, 50, 60, 70, 75, 80, 90, 95]})
rows = []
for i, site in enumerate(['OR', 'SWS', 'SWN']):
    t = i + 2
    ids, mvals = tables[t]
    nids, nvals = tables[t + 3]
    assert ids == nids
    for j, pid in enumerate(ids):
        block = pid.split('.')[0].zfill(2) if site != 'OR' else ''
        rec = {
            'id': f'kelley2022_{site}_{pid}', 'site': site,
            'site_family': 'Oyster_River' if site == 'OR' else 'Sooke_Watershed',
            'source_plot_id': pid, 'block_id': block,
            'plot_area_ha': .04 if site == 'OR' or (site == 'SWS' and block == '09') else .03,
            'field_year': 2009 if site == 'OR' else 2014,
            'lidar_year': 2008 if site == 'OR' else 2012,
            'field_minus_lidar_years': 1 if site == 'OR' else 2,
            'minimum_dbh_cm': 17.5 if (site == 'SWS' and block == '09') or (site == 'SWN' and block == '15') else 12.5,
            'merchantable_m3_ha': mvals['target'][j],
            'nonmerchantable_m3_ha': nvals['target'][j],
            'merchantable_table': f'S{t}', 'nonmerchantable_table': f'S{t+3}',
        }
        for vals in [mvals, nvals]:
            for label, arr in vals.items():
                if label == 'target':
                    continue
                key, value = metrics[label], arr[j]
                if key in rec:
                    assert rec[key] == value, (site, pid, key, rec[key], value)
                rec[key] = value
        rows.append(rec)
assert len(rows) == 38 and len({x['id'] for x in rows}) == 38
fields = list(rows[0])
assert all(set(x) == set(fields) for x in rows)
with (root / 'coastal-hybrid-38plots.csv').open('w', newline='') as f:
    writer = csv.DictWriter(f, fieldnames=fields)
    writer.writeheader()
    writer.writerows(rows)
(root / 'coastal-hybrid-38plots.json').write_text(json.dumps(rows, indent=2))
metadata = {
    'status': 'extracted published numeric benchmark; not new field observations',
    'article_url': 'https://www.mdpi.com/2072-4292/14/9/2204',
    'article_doi': '10.3390/rs14092204',
    'supplement_url': 'https://www.mdpi.com/article/10.3390/rs14092204/s1',
    'zip_sha256': hashlib.sha256((evidence_root.parent / 'coastal-hybrid-supplement.bin').read_bytes()).hexdigest(),
    'pdf_sha256': hashlib.sha256((evidence_root / 'coastal-hybrid-supplement.pdf').read_bytes()).hexdigest(),
    'extraction': 'pdftotext -layout; parse Tables S2-S7 row labels and decimal values; transpose; join site+source_plot_id; assert repeated predictor entries agree',
    'source_precision': 'Tables publish one decimal. z_lcv rounded to .1 loses substantial precision.',
    'counts': {site: sum(r['site'] == site for r in rows) for site in ['OR', 'SWS', 'SWN']},
    'plot_area_counts': {str(a): sum(r['plot_area_ha'] == a for r in rows) for a in [.03, .04]},
    'target_units': 'm3/ha',
    'target_definition': {
        'stump_height_m': .3, 'top_diameter_cm': 10, 'minimum_log_length_m': 10,
        'dbh_threshold': '12.5cm except SWS09/SWN15 17.5cm; see minimum_dbh_cm',
        'merchantable': 'Kozak regional taper-based live merchantable portion after custom 6% conifer/9% deciduous deduction; dead standing transferred to nonmerchantable',
        'nonmerchantable': 'Undersized stems and short logs excluding stumps/tops, plus dead standing and merchantable netdown; not just all non-live volume',
        'compatibility': 'Not identical to FAIB net125, VRI live125, gross whole-stem or recovered scale volume. Do not pool their labels.',
    },
    'predictor_units': {
        'itc_z95_m': 'mean of crown-segment 95th point-height percentiles in plot, metres; not plotwide zq95',
        'z_l1_m': 'first L moment of point heights, metres',
        'zqNN_m': 'point-height percentile, metres',
        'z_quad_mean_m': 'quadratic mean of point heights, metres; NOT diameter QMD',
        'pct_first_above_mode': 'percentage first returns above point-height mode',
        'itc_blue_dn': 'mean bright crown pixels blue-channel image digital numbers; site-specific radiometry',
        'z_aad_m': 'average absolute deviation of height, metres',
        'z_lcv': 'L-moment coefficient of variation, dimensionless rounded to .1',
        'zpcum2_pct': 'cumulative percentage returns in second height decile',
        'zpcum3_pct': 'cumulative percentage returns in third height decile',
        'pct_first_above_2m': 'percentage first returns above2m',
    },
    'covariate_preprocessing': 'Pointcloud randomly thinned to maximum3points/m2 in25m2 windows before normalized metric extraction. Do not relabel as FAIB CSM/CHM metrics without equivalence work.',
    'evaluation_recommendation': [
        'Use only as external methodology benchmark; do not append to existing BC147 test.',
        'Geographic holdout: site_family (OR14 versus Sooke24); optional3-way leave-subsite-out OR14/SWS12/SWN12.',
        'Random plot CV is an optimistic within-study baseline, not geographic transfer validation.',
        'Keep plots within a known Sooke block together. OR numeric prefix may be a plot cluster; no verified harvest-block mapping is supplied.',
        'Plot support differs .03/.04ha. Targets are already perha; do not multiply by plot area to train density models.',
        'Mixed DBH thresholds and old-growth/high-volume points need separate reporting; no species tree-lists here to harmonize targets.',
        'Supplement contains selected published predictor sets, not all40 candidates. Cannot independently repeat feature selection or exactly reproduce original RF.',
        'Do not use opposite volume target as a predictor unless explicitly studying an oracle scenario.',
    ],
    'checks': {
        'n_records': 38, 'all_ids_unique': True, 'repeated_shared_metrics_identical': True,
        'missing_values': 0,
        'merchantable_min_m3_ha': min(r['merchantable_m3_ha'] for r in rows),
        'merchantable_max_m3_ha': max(r['merchantable_m3_ha'] for r in rows),
        'nonmerchantable_min_m3_ha': min(r['nonmerchantable_m3_ha'] for r in rows),
        'nonmerchantable_max_m3_ha': max(r['nonmerchantable_m3_ha'] for r in rows),
    },
    'limitations': 'No coordinates or complete rawtree/pointcloud records in supplied tables. Numeric extraction checked structurally; sensor/value validation not performed.',
}
(root / 'coastal-hybrid-38plots-metadata.json').write_text(json.dumps(metadata, indent=2))
print(json.dumps({'outputs': [str(root / x) for x in ['coastal-hybrid-38plots.csv', 'coastal-hybrid-38plots.json', 'coastal-hybrid-38plots-metadata.json']], 'checks': metadata['checks'], 'counts': metadata['counts'], 'columns': fields}, indent=2))
