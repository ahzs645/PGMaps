"""Local review only. Read the 3 Reviter sheet arrays in cwd. Never write plans inside PGMaps."""
import json
import math
from pathlib import Path

target = Path(__file__).resolve().parents[3] / 'UNBC-private'
target.mkdir(mode=0o700, exist_ok=True)
plans = []
for n, name, count in [(50, 'Lower', 47), (51, 'Main', 55), (52, 'Upper', 13)]:
    entities = json.loads(Path(f'plan{n}.json').read_text())
    uses = {e['insert']: e['text'].strip('" ').replace(' ,', ',') for e in entities if e.get('tag') == 'ROOMUSE'}
    # Convert model millimetres to SVG centimetres. Flip northing only once.
    def pt(p):
        return [round(p[0]/10), -round(p[1]/10)]
    labels = []
    lines = []
    coords = []
    for e in entities:
        if e.get('tag') == 'ROOMNUM':
            labels.append(dict(number=e['text'], name=uses.get(e['insert'], ''), at=pt(e['anchor'])))
        if e['layer'] not in ('1_Wall_Exist', '0'):
            continue
        pts = e.get('points', [])
        if e['type'] in ('CIRCLE', 'ARC'):
            x, y = e['centre']
            r = e['radius']
            if r < 30:
                continue
            a = e.get('startAngle', 0)
            arc = (e.get('endAngle', math.tau)-a) % math.tau or math.tau
            segments = math.ceil(arc/0.13)
            pts = [(x + r*math.cos(t), y + r*math.sin(t))
                   for t in (a + arc*i/segments for i in range(segments+1))]
        if len(pts) < 2:
            continue
        path = [pt(p) for p in pts]
        coords.extend(path)
        lines.append('M' + ' '.join(f'{x},{y}' for x,y in path) + ('Z' if e.get('closed') else ''))
    assert len(labels) == len(set(l['number'] for l in labels)) == count
    xs, ys = zip(*coords)
    bounds = [min(xs)-250, min(ys)-250, max(xs)-min(xs)+500, max(ys)-min(ys)+500]
    print(name, len(labels), bounds)
    plans.append(dict(name=name, bounds=bounds, labels=sorted(labels,key=lambda l:l['number']), walls=''.join(lines)))
(target/'sport-plans.json').write_text(json.dumps(plans, separators=(',',':')))
