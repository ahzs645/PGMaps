"""Display-only passage panels. Match the visitor sill to its source level and wall sections."""
import re

import numpy as np
import shapely as sh

from room_master import projector
from room_recesses import material_index
from room_walls import polygons


# A few shared spaces (notably staff circulation) lack the circulation flag.
PASSAGE = re.compile(r'\b(circulation|corridor|utilidor|entrance|lobby|vest?ibule|rotunda|bridge)\b', re.I)


def room_opening(door, records):
    """Require an indoor connection and at least one destination. Keep stair doors."""
    sides = [records[k] for k in door['roomKeys']]
    if door['state'] != 'connected' or len(sides) != 2 or any(r['stair'] for r in sides):
        return False
    return any(not (r['circulation'] or PASSAGE.search(r.get('name') or '')) for r in sides)


def panel_corners(door, corners):
    """A deep recess can be longer than the leaf is wide, as at 04-245."""
    normal = door.get('normalFeet')
    if normal:
        # The clear width is perpendicular to the native direction of travel.
        # Keep the tile's own vertices and only rotate a matching rectangle.
        x, y = normal
        span = np.ptp(np.asarray(door['footprintFeet']) @ [-y, x]) * 304.8
        width, depth = np.linalg.norm(np.diff(corners[:3], axis=0), axis=1)
        if abs(span - depth) <= 4 and width > depth + 4:
            return np.roll(corners, -1, axis=0)
    return corners


class DoorDisplay:
    def __init__(self, master, drawing_xy):
        self.master = master
        self.drawing_xy = drawing_xy
        self.records = {r['key']: r for r in master['records']}
        alignment = master['alignment']
        project = projector(alignment)

        def footprint(rings):
            return sh.transform(project({'ringsFeet': rings}), lambda p: drawing_xy(p, alignment))

        self.project = footprint
        self.variants = []
        self.offsets = []

    def level(self, elevation, ids, corners, plates, fallback, slab, stops, raised, bare):
        """Resolve the optional room markers and build one set of panels for this split level."""
        levels = {v['id']: v['elevationFeet'] for v in self.master['nativeLevels']
                  if round(v['elevationFeet'] * 304.8) == elevation}
        source = [d for d in self.master['doors'] if d['levelId'] in levels and d.get('footprintFeet')]
        footprints = [self.project([d['footprintFeet']]) for d in source]
        centres = sh.STRtree([p.centroid for p in footprints])
        shifts = np.zeros((len(plates), 2))
        corners = corners.copy()
        optional = fallback.copy()
        for i, plate in enumerate(plates):
            # Same floor, same centre within tile rounding. Do not choose a nearest room.
            hits = centres.query(plate.centroid, predicate='dwithin', distance=4)
            if not len(hits):
                # Some visitor sills span a deep reveal (10-1300). Require the
                # full source footprint and both jamb positions within 4 mm.
                a, b, c, d = corners[i]
                axis = (b-a) / np.linalg.norm(b-a)
                hits = [j for j in centres.query(plate)
                        if plate.buffer(4).covers(footprints[j])
                        and abs(np.ptp(sh.get_coordinates(footprints[j]) @ axis) - np.linalg.norm(b-a)) <= 4]
            if len(hits) != 1:
                continue
            door = source[hits[0]]
            optional[i] = room_opening(door, self.records)
            if not optional[i]:
                corners[i] = panel_corners(door, corners[i])
                shifts[i] = np.subtract(footprints[hits[0]].centroid.coords[0], plate.centroid.coords[0])

        # Each jamb can belong to a different wall (09-235-1). Check all
        # low sections at this elevation, including the return opposite
        # the opening's host. Never extend through another opening.
        _, walls, _ = material_index(self.master, elevation, self.drawing_xy)
        pieces = []
        blocked = sh.union_all([stops, raised], grid_size=1)
        panels = []
        reveals = sh.STRtree(sh.get_parts(bare))
        for i in np.flatnonzero(~optional):
            # The panel and both posts share one axis. In a deep reveal put
            # this axis on the source door, preserving the full clear span.
            a, b, c, d = corners[i] + shifts[i]
            left, right = (a+d)/2, (b+c)/2
            axis = (right-left) / np.linalg.norm(right-left)
            radius = np.clip(np.linalg.norm(d-a)/2, 60, 80)
            panel = sh.LineString([left, right]).buffer(radius, cap_style='flat')
            visible = polygons(sh.difference(panel, blocked, grid_size=1))
            if visible.area < .8 * panel.area:
                continue  # Retain the original sill if the cut crosses a stair or solid.
            panels.append(visible)
            self.offsets.extend((3 * ids[i]).tolist())
            band = sh.LineString([left-axis*1400, right+axis*1400]).buffer(radius, cap_style='flat')
            for j in walls.query(plates[i], predicate='dwithin', distance=45):
                section = sh.intersection(walls.geometries[j], band, grid_size=1)
                for patch in sh.get_parts(section):
                    if patch.area and patch.distance(plates[i]) <= 45:
                        pieces.append(patch)
            # A perpendicular return can project past a jamb, as at 07-750.
            # Include only short exposed plate islands backed by a wall.
            for j in reveals.query(panel, predicate='dwithin', distance=220):
                patch = reveals.geometries[j]
                if not 1200 < patch.area < 220000 or sh.length(patch) > 2400:
                    continue
                for k in walls.query(patch, predicate='intersects'):
                    if walls.geometries[k].buffer(2).covers(patch):
                        pieces.append(patch)
                        break
            # Glazing and curtain walls can have no solid low section. Show
            # short jambs there. Join to a facing room within one deep reveal.
            for start, direction in [(left, -axis), (right, axis)]:
                probe = sh.LineString([start, start + direction * 700])
                contact = sh.intersection(probe, raised)
                length = 110 if contact.is_empty else max(110, sh.Point(start).distance(contact))
                pieces.append(sh.LineString([start, start+direction*length]).buffer(radius, cap_style='flat'))

        returns = polygons(sh.intersection(sh.union_all(pieces, grid_size=1), slab, grid_size=1))
        exclude = sh.union_all([blocked, *plates, *panels], grid_size=1)
        returns = sh.difference(returns, exclude, grid_size=1)
        returns = sh.union_all([p for p in sh.get_parts(returns) if p.area > 1200], grid_size=1)
        if not returns.is_empty:
            self.variants.append((returns.simplify(2), elevation, 0xdeded9, 0xa3a3a0))
        if panels:
            self.variants.append((sh.union_all(panels, grid_size=1), elevation, 0x9ecbf1, 0x84abcb))
        return optional
