"""Match both caps of each visitor sill to the measured opening width."""
import numpy as np
import shapely as sh

from corridor_finishes import threshold_faces
from door_display import panel_corners
from room_master import projector


BASE = {'B': -2200, '1': -1000, '2': 4400, '3': 7400, '4': 10400}


def deep_thresholds(level, master, faces, drawing_xy):
    """Record only the exceptions to the visitor's longer-side width rule.

    At 08-247 the jambs are 950 mm apart in a 1000 mm reveal. The tile's
    winding and starting corner vary. Match the same physical storey and
    centre before applying the same door normal used by the raised panel.
    """
    groups = threshold_faces(faces)
    heights = faces[groups[:, 2], 0, 1] + BASE[level] - 25
    project = projector(master['alignment'])
    offsets = []
    for height in np.unique(heights):
        lids = {s['id'] for s in master['nativeLevels'] if round(s['elevationFeet'] * 304.8) == height}
        source = [d for d in master['doors'] if d['levelId'] in lids and d.get('footprintFeet')]
        centres = [project({'ringsFeet': [d['footprintFeet']]}).centroid.coords[0] for d in source]
        tree = sh.STRtree(sh.points(drawing_xy(np.array(centres), master['alignment'])))
        for ids in groups[heights == height]:
            top = faces[ids[2:4]][:, :, [0, 2]]
            corners = np.vstack([top[0], top[1, 1]])
            hits = tree.query(sh.Point(corners.mean(0)), predicate='dwithin', distance=4)
            if len(hits) != 1 or not source[hits[0]].get('normalFeet'):
                raise ValueError(f'Recheck the source of threshold {3 * ids[0]} on floor {level}.')
            a, b, c, _ = corners
            if np.linalg.norm(b - a) < np.linalg.norm(c - b):
                corners = np.roll(corners, -1, axis=0)
            if not np.array_equal(panel_corners(source[hits[0]], corners), corners):
                # trimThresholds visits the underside and top separately.
                offsets.extend((3 * ids[[0, 2]]).tolist())
    return sorted(offsets)
