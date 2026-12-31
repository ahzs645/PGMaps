"""Build the web exterior from the local UNBC Revit reference and public visitor.

See docs/indoor-maps.md for the offline inputs. Keep the RVT outside the site.
Requires Node 24, a local Reviter checkout, numpy, pyproj and shapely >= 2.1.
"""
import argparse
import csv
import gzip
import json
from pathlib import Path
import struct
import subprocess
from tempfile import TemporaryDirectory

import numpy as np
from pyproj import Transformer
import shapely as sh

from floor_details import write_details
from lidar_roofs import set_roofs
from open_halls import build as open_halls
from walk_panes import build as walk_panes
from wall_posts import build as plain_walls
from floor_patches import DEFAULT, apply_changes, changed_floors, compare, read_patches
from floor_tiles import HERE, PAGE, build_tiles, public_tiles
from photo_edges import photo_edges, pin_shell, shell_edges, slope_edges, spans
from plan_windows import set_windows
from photo_roofs import HALL, UPPER_WALL, DiningHall, raised_roofs, roof_rise, storeys
from room_master import FLOORS, read_master
from surface_depth import resolve_shell_overlaps


GRID = 0.001  # visitor coordinates are integer millimetres
# Millimetres above the Revit Floor 1 datum.
DECK = 4400
LANDING = 3000
# Level guards also present in the Floor 2 drawing. Keep the original
# groups separate from the stair guards used to cut the Agora below.
TERRACE_GUARDS = ('rail-1856525', 'rail-2487911', 'rail-2487297', 'rail-1896481')

# First occupied floor that shows each structure whole. A cut through the
# active floor should still expose the rooms below these roofs on lower levels.
VISIBLE_FROM = {
    '04-glazed-walk': '2',
    'agora-west-skylight': '2',
    'agora-east-skylight': '2',
    '06-conference-centre-roof': '4',
}


def arguments():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('rvt', type=Path, help='UNBC final RVT from the local authoring master')
    parser.add_argument('--master', type=Path, help='Registered Reviter master ZIP for wall sections')
    parser.add_argument('--wall-report', type=Path, help='Local CSV of flat room areas checked')
    parser.add_argument('--reader', type=Path, default=HERE.parents[2] / 'reviter/lib/reviter/convert.ts')
    parser.add_argument('--floors', type=Path, help='Revit scene from prepare-floors.py. Omit to reuse shipped tiles')
    parser.add_argument('--patches', type=Path, default=DEFAULT, help='Candidate display corrections')
    parser.add_argument('--output-dir', type=Path, help='New directory for a local preview and comparison')
    parser.add_argument('--apply', action='store_true', help='Apply a checked patch, keeping a backup in the preview')
    args = parser.parse_args()
    if args.apply and (not args.output_dir or args.patches.resolve() == DEFAULT):
        parser.error('--apply needs --output-dir and a separate candidate --patches file.')
    if args.output_dir and args.output_dir.exists():
        parser.error('Use a new output directory to keep previous comparisons intact.')
    return args


def read_reference(args):
    data = subprocess.check_output([
        'node', '--max-old-space-size=6144', HERE / 'revit-reference.mjs', args.rvt, args.reader, *TERRACE_GUARDS,
    ])
    groups = json.loads(data)
    native = groups.pop('photo')
    model = {key: np.array(faces, dtype=np.int64) for key, faces in groups.items()}
    _, master = read_master(args.master or Path(str(args.rvt.parent.parent) + '.zip'))
    return model, master, native


def plan(faces):
    """Project the occupied floor, merging thin gaps at wall and door seams."""
    triangles = sh.polygons(faces[:, :, [0, 2]] * GRID)
    whole = sh.union_all(triangles[sh.area(triangles) > 0], grid_size=GRID)
    # Close gaps across door seams, then open up the outlines again to remove
    # thin drafting strokes (including a line outside 04's west wall).
    closed = whole.buffer(0.3, join_style='mitre').buffer(-0.3, join_style='mitre')
    solid = closed.buffer(-0.35, join_style='mitre').buffer(0.35, join_style='mitre')
    # Leave isolated drafting lines out of the facade. A stair or lift shaft
    # inside a building doesn't punch a hole through its roof.
    rooms = sh.union_all([
        sh.Polygon(p.exterior, [h for h in p.interiors if sh.Polygon(h).area >= 20])
        for p in sh.get_parts(solid) if p.area >= 2
    ], grid_size=GRID).simplify(0.05)
    # After snapping, narrow strips of mullions can detach from the plan.
    # Extruding them would build walls around the two glazed ridges.
    return sh.union_all([p for p in sh.get_parts(rooms) if p.area >= 2 and not p.buffer(-0.2).is_empty],
                        grid_size=GRID)


def section(faces, height):
    """Dissolve the horizontal faces at a particular model elevation."""
    tops = faces[(faces[:, :, 1] == height).all(axis=1)]
    return sh.union_all(sh.polygons(tops[:, :, [0, 2]] * GRID), grid_size=GRID)


def flight(faces, start, end, risers, minimum=1):
    # Revit includes the underside of each tread and the nosing. Select the
    # actual tops at the run's equal riser intervals, including the Agora disc.
    heights = np.unique(faces[np.ptp(faces[:, :, 1], axis=1) == 0, 0, 1])
    steps = []
    for i in range(1, risers):
        # The Library's 137.5 mm risers round either way when the reader
        # converts Revit feet to whole millimetres. Require one matching top.
        expected = start + i * (end - start) / risers
        height, = heights[np.abs(heights - expected) < 1]
        tread = section(faces, height)
        if tread.geom_type != 'Polygon' or tread.area < minimum:
            raise ValueError(f'Missing or disconnected Revit tread at {height} mm.')
        steps.append(tread)
    return steps


def agora_steps(model):
    straight = flight(model['straight'], 0, LANDING, 14)
    turn = flight(model['turn'], LANDING, DECK, 8)
    landing = section(model['landing'], LANDING)
    circular = flight(model['circular'], 0, DECK, 35)
    library = flight(model['library'], 0, DECK, 32)
    if (abs(landing.area - 47.08) > 0.02 or abs(circular[19].area - 13.84) > 0.02
            or abs(library[16].area - 9.43) > 0.02):
        raise ValueError('Check the 04, Library and Agora landings against the authoring model.')
    return straight, landing, turn, circular, library


def skylights(panels):
    """Fit the two frames and their ridge heights to the glazing above the stairs."""
    xz = panels[:, :, [0, 2]] * GRID
    centres = xz.mean(axis=1)
    frames = []
    for centre in [(18.7, 92.2), (27.3, 94.6)]:
        near = np.all(np.abs(centres - centre) < 2.5, axis=1)
        frame = sh.oriented_envelope(sh.multipoints(xz[near].reshape(-1, 2)))
        ridge = round(int(panels[near, :, 1].max()), -2)
        if not 10 < frame.area < 14 or ridge != 7200:
            raise ValueError('Check the two glazed ridges above the Bookstore.')
        frames.append((frame, ridge))
    return frames


def glazing(frame, ridge, point, surfaces):
    """A pair of sloping glass faces and two triangular ends above the walk."""
    # The long ridges run away from the stairs along the local z axis.
    corners = np.array(frame.exterior.coords)
    edges = np.diff(corners[:3], axis=0)
    across, along = sorted(edges, key=lambda e: abs(e[0]), reverse=True)
    centre = np.array(frame.centroid.coords[0])
    metal = 0xc3dcdf

    def pane(x, z, rgb, height=DECK):
        return point(centre + (across * x + along * z) / 2, height, rgb)

    for side, tint in [(-1, 0x60959e), (1, 0x89b6bb)]:
        # Three bays on each slope. Draw the framing as strips in the same
        # surface, so it doesn't flicker against the glass when zooming.
        cuts = [-1, -0.95, -0.36, -0.31, 0.31, 0.36, 0.95, 1]
        for i, (start, end) in enumerate(zip(cuts, cuts[1:])):
            rgb = metal if i % 2 == 0 else tint
            a, b = pane(side, start, rgb), pane(side, end, rgb)
            c, d = pane(0, start, rgb, ridge), pane(0, end, rgb, ridge)
            surfaces.extend([a, b, c, c, b, d])
        for left, right, rgb in [(-1, -0.94, metal), (-0.94, 0.94, 0x527f8d), (0.94, 1, metal)]:
            surfaces.extend([pane(left, side, rgb), pane(right, side, rgb), pane(0, side, rgb, ridge)])


def stair_band(parts):
    # The curved treads meet along tessellated arcs. Close sub-centimetre
    # cracks at those seams so no slivers of roof remain across the steps.
    band = sh.union_all(parts, grid_size=GRID)
    return sh.union_all([
        sh.Polygon(p.exterior, [h for h in p.interiors if sh.Polygon(h).area > 0.01])
        for p in sh.get_parts(band) if p.area > 0.001
    ], grid_size=GRID)


# The six-point similarity of alignment.ts to the City's outline as drawn, without
# its `TO_SURVEY`: the City canopy and the building move to the survey together.
FIT = np.array([
    [0.33919074438927316, 0.005736962441702585, -13671766.823822519],
    [0.005736962441702585, -0.33919074438927316, 7150257.085958667],
])


def visitor_metres(web):
    pixels = (web - FIT[:, 2]) @ np.linalg.inv(FIT[:, :2]).T
    return (pixels - [500, 1040]) / 5


def glazed_walk(model, point, surfaces):
    """Draw Revit roof 1848155 and the four curtain walls at their native positions."""
    for name, colour in [('walkRoof', 0xb6cfd9), ('walkGlass', 0x83b4bf), ('walkFrames', 0x355968)]:
        for x, y, z in model[name].reshape(-1, 3):
            surfaces.append(point((x * GRID, z * GRID), y, colour))
    # The visitor includes strokes for both sides of the glazing. Remove
    # just those from the extruded walls, leaving the occupied floor below.
    posts = model['walkFrames'][:, :, [0, 2]].reshape(-1, 2) * GRID
    return sh.multipoints(posts).convex_hull.buffer(0.35)


def close_roof_gaps(band, cover):
    """Close shafts inside the shell and the voids beneath modelled roof faces."""
    patches = []
    for part in sh.get_parts(band):
        for ring in part.interiors:
            hole = sh.Polygon(ring)
            if hole.area < 40 or hole.intersection(cover).area >= 0.8 * hole.area:
                patches.append(hole)
    return sh.union_all([band, *patches], grid_size=GRID)


def complete_deck(lower, deck, guards):
    """Recover small slab sections omitted by the rooms below the walk."""
    # An open notch at the end of a guard (08) is not a hole in the
    # footprint. Follow connected pieces of *native* paving to the edge,
    # including the narrow strips beneath the courtyard posts. Do not
    # grow a railing buffer into open air or include the lawn and apron.
    missing = sh.difference(deck, lower, grid_size=GRID)
    returns = [p for p in sh.get_parts(missing) if 0 < p.area < 20 and p.intersects(guards)]
    holes = [sh.Polygon(r) for p in sh.get_parts(lower) if p.area > 0 for r in p.interiors
             if sh.Polygon(r).area < 20]
    patches = sh.get_parts(sh.intersection(deck, sh.union_all(holes), grid_size=GRID))
    return sh.union_all([lower, *returns, *(p for p in patches if p.area > 0)], grid_size=GRID)


def roof_surfaces(model):
    """Keep the sloping roofs and roof glazing, excluding vertical curtain walls."""
    for key, colour in [('roofs', 0xb6cfd9), ('glass', 0x8fb8c0)]:
        faces = model[key]
        if key == 'glass':
            faces = faces[faces[:, :, 1].min(axis=1) >= 13000]
        a, b, c = faces.transpose(1, 0, 2)
        normal = np.cross(b - a, c - a).astype(float)
        keep = np.abs(normal[:, 1]) > np.maximum(50, np.linalg.norm(normal, axis=1) * 0.12)
        faces = faces[keep]
        projected = sh.polygons(faces[:, :, [0, 2]] * GRID)
        tree = sh.STRtree(projected)
        for part in sh.get_parts(sh.union_all(projected, grid_size=0.01)):
            if part.area < 1:
                continue
            subset = faces[tree.query(part, predicate='intersects')]
            # The perimeter matters for the solid support, including the small
            # curbs at 04. The actual facets provide the roof above that base.
            base = int(subset[:, :, 1].min())
            yield sh.Polygon(part.exterior).simplify(0.04), base, subset, colour


def parking_canopy(model):
    """The City outline includes the projection beyond the Revit lintel of 03."""
    lintel = model['lintel']
    rectangle = section(lintel, lintel[:, :, 1].min())
    along = max(np.diff(np.array(rectangle.exterior.coords), axis=0), key=np.linalg.norm)
    along *= np.sign(along[1]) / np.linalg.norm(along)
    across = np.array([along[1], -along[0]])
    axes = np.column_stack([across, along])
    # The projecting edge is the closest City segment across the opening
    # parallel to the lintel. Bring its ends back to the lintel at Floor 2.
    city = json.loads((PAGE / 'unbc-187676.geojson').read_text())
    ring = np.array(city['geometry']['coordinates'][0])
    web = Transformer.from_crs(4326, 3857, always_xy=True).transform(*ring.T)
    boundary = visitor_metres(np.column_stack(web)) @ axes
    inner, mid = np.array(rectangle.centroid.coords[0]) @ axes
    candidates = []
    for (x, y), (u, v) in zip(boundary, boundary[1:]):
        if min(y, v) < mid < max(y, v) and abs(x - u) < 0.1 and min(x, u) > inner:
            candidates.append(((x + u) / 2, min(y, v), max(y, v)))
    outer, start, end = min(candidates)
    if not 6 < outer - inner < 7 or not 9 < end - start < 11:
        raise ValueError('Check the canopy at the parking-side opening of 03.')
    outline = sh.box(inner, start, outer, end)
    return sh.Polygon(np.array(outline.exterior.coords[:-1]) @ axes.T)


def opening_spans(model, kind):
    if kind == 'bridgeGlass':
        for faces in bridge_panels(model):
            points = faces.reshape(-1, 3)
            corners = np.unique(points[:, [0, 2]], axis=0)
            if len(corners) == 4:
                outline = sh.multipoints(corners * GRID).convex_hull
                yield np.array(outline.exterior.coords[:-1]), points[:, 1].min(), points[:, 1].max()
    elif kind == 'lintel':
        # This opening is bounded by a native wall above the service bay.
        head = model[kind][:, :, 1].min()
        span = section(model[kind], head)
        yield np.array(span.exterior.coords[:-1]), 0, head
    else:
        for box in model[kind]:
            yield box[:4, [0, 2]] * GRID, box[:, 1].min(), box[:, 1].max()


def bridge_panels(model):
    """Glazing in the two projecting bays on the 10 atrium links."""
    for key, faces in model.items():
        if key.startswith('panel-'):
            x, _, z = faces.mean(axis=(0, 1)) * GRID
            if -3 < x < 24 and (-159 < z < -148 or -179 < z < -174):
                yield faces


def facade_openings(model, footprint, bottom, top, draw):
    """Set the project door and window spans onto the exposed slab edges."""
    # A curtain panel is recessed from the edge of its slab. Project onto
    # a parallel wall only, clipping at corners and skipping interior leaves.
    edges = []
    for ring in sh.get_rings(sh.get_parts(sh.orient_polygons(footprint))):
        coords = np.array(ring.coords)
        for a, b in zip(coords, coords[1:]):
            x, z = (a + b) / 2
            court = bottom == 0 and 2 < x < 52 and 28 < z < 86
            parking = 37 < x < 84 and 98 < z < 192
            bridge = -5 < x < 26 and -180 < z < -147
            if (court or parking or bridge) and np.linalg.norm(b - a) > 0.1:
                edges.append([a, b])
    if not edges:
        return
    start, end = np.array(edges).transpose(1, 0, 2)
    delta = end - start
    length = np.linalg.norm(delta, axis=1)
    axis = delta / length[:, None]
    normal = axis[:, [1, 0]] * [1, -1]
    kinds = ('windows', 'doors', 'parkingDoor', 'lintel') if bottom == 0 else ('parkingGlass',)
    for kind in (*kinds, 'bridgeGlass'):
        count = 0
        for corners, sill, head in opening_spans(model, kind):
            # Door swing symbols are nearly horizontal. The small windows
            # under the stair and the landing are inside the stair mass.
            if head > top or sill < bottom or head - sill < 200:
                continue
            centre = corners.mean(axis=0)
            if sh.contains_xy(sh.box(18, 80, 33, 86), *centre):
                continue
            along = max(corners[1] - corners[0], corners[3] - corners[0], key=np.linalg.norm)
            width = np.linalg.norm(along)
            if width < 0.18:
                continue
            u = np.sum((centre - start) * axis, axis=1)
            gap = np.sum((centre - start) * normal, axis=1)
            left = np.maximum(0, u - width / 2)
            right = np.minimum(length, u + width / 2)
            # The low curved bay fronts a series of flat panes.
            curved = 13 < centre[0] < 17 and 58 < centre[1] < 70
            mask = (np.abs(axis @ along) > width * (0.94 if curved else 0.995))
            mask &= (np.abs(gap) < (0.9 if curved else 0.4)) & (right - left > 0.07)
            if not mask.any():
                continue
            count += 1
            for i in np.flatnonzero(mask):
                offset = start[i] + normal[i] * 0.045
                a = offset + axis[i] * left[i]
                b = offset + axis[i] * right[i]
                draw(a, b, normal[i], max(1, sill), head, kind)
        if not count:
            raise ValueError(f'No {kind} matched exterior walls between {bottom} and {top} mm')
        print(count, kind, 'on the facades below', top, 'mm')


def remaining_openings(native, walls, solids, drawn, draw):
    """The windows and doors on every other outside wall, one plain pane each."""
    placed = np.array(drawn)
    count = 0
    for kind, _, a, b, sill, head in spans(walls, native['openings']):
        a, b = a / 1000, b / 1000
        centre = (a + b) / 2
        near = np.linalg.norm(placed[:, :2] - centre, axis=1) < 0.45
        if (near & (placed[:, 2] < head) & (placed[:, 3] > sill)).any():
            continue
        along = (b - a) / np.linalg.norm(b - a)
        normal = np.array([along[1], -along[0]])
        level = (sill + head) / 2
        inside = [any(low <= level < high and sh.contains_xy(area, *(centre + side * normal * 0.3))
                      for area, low, high in solids) for side in (1, -1)]
        if all(inside):
            continue
        if inside[0]:
            normal, a, b = -normal, b, a
        # The photo outline is simplified by up to 40 mm. Stay clear of the wall.
        # The renderer carries a vertex at exactly 0 down to the ground.
        draw(a + normal * 0.085, b + normal * 0.085, normal, max(1, sill), head,
             'doors' if kind == 'door' else 'windows')
        count += 1
    print(count, 'other openings on the outside walls')


def retained(vertices, indices, common, spans, conference):
    """Carry named parts of the shell into the floor pass at their real height."""
    points = np.array(list(vertices), dtype=np.int64)

    def faces(span):
        return points[np.asarray(indices[common + span.start:common + span.stop]).reshape(-1, 3)]

    structures = {name: faces(span) for name, span in spans.items()}
    # The Conference Centre has its own 12.3 m slab and curved roof.
    # Exclude the lower floors and the other wings sharing the slab height.
    shell = points[np.asarray(indices).reshape(-1, 3)]
    bounds = np.rint(np.array(conference.bounds) / GRID).astype(int)
    centre = shell[:, :, [0, 2]].mean(axis=1)
    above = (shell[:, :, 1].max(axis=1) > 10400)
    building = shell[above & (centre >= bounds[:2]).all(axis=1) & (centre <= bounds[2:]).all(axis=1)]
    if not len(building) or building[:, :, 1].max() != 13848:
        raise ValueError('Recheck the Conference Centre roof against the Floor 4 cut.')
    # The lower part of the theatre support is already in the shell.
    building[:, :, 1] = np.maximum(building[:, :, 1], 10400)
    structures['06-conference-centre-roof'] = building
    if structures.keys() != VISIBLE_FROM.keys() or any(not len(group) for group in structures.values()):
        raise ValueError('Check the named exterior structures and their first visible floors.')
    floors = {level: [] for level in FLOORS}
    for name, start in VISIBLE_FROM.items():
        for level in FLOORS[FLOORS.index(start):]:
            floors[level].append(structures[name])
    return {level: np.concatenate(groups) for level, groups in floors.items() if groups}


def exterior(faces, plans, model, native):
    low = faces[:, :, 1].min(axis=1)
    high = faces[:, :, 1].max(axis=1)
    straight, landing, turn, circular, library = agora_steps(model)
    balcony = [flight(model[name], LANDING, DECK, 6, 0.5) for name in ('balconyNorth', 'balconySouth')]
    # A free-standing stair against 09, with both landings and open air
    # under the flights. The visitor includes it in the occupied plan.
    escape = ('returnLower', 'returnUpper', 'returnLanding', 'returnTop')
    return_steps = np.concatenate([model[name] for name in escape])
    return_outline = sh.union_all(sh.polygons(return_steps[:, :, [0, 2]] * GRID), grid_size=GRID)
    frames = skylights(model['glass'])
    stairs = stair_band([*straight, landing, *turn, *circular, *library])
    vertices = {}
    indices = []
    # Faces that resolve the built edge more precisely than a terrain cell.
    # Never include the skirt below the measured courtyard grade.
    surfaces = []
    # The wall under the walk faces the lower courtyard.
    bay = landing.union(stair_band(straight)).buffer(1, join_style='mitre')
    frontage = sh.union_all([
        sh.box(2, 28, 50, 42), sh.box(3, 45, 18, 71),
        sh.box(10, 70, 20, 82), sh.box(32, 65, 52, 86),
    ])
    exposed_wall = frontage.union(bay)

    def point(xz, height, rgb):
        x, z = xz
        key = (round(x / GRID), height, round(z / GRID), rgb)
        return vertices.setdefault(key, len(vertices))

    def wall(a, b, bottom, height, colour, target):
        i, j = (point(p, bottom, colour) for p in (a, b))
        k, m = (point(p, height, colour) for p in (a, b))
        target.extend([i, k, j, j, k, m])

    def horizontal(area, height, colour):
        for face in sh.get_parts(sh.constrained_delaunay_triangles(area)):
            surfaces.extend(point(p, height, colour) for p in face.exterior.coords[:-1])

    def touches(area, a, b):
        return area.distance(sh.Point((a[0] + b[0]) / 2, (a[1] + b[1]) / 2)) < 2 * GRID

    def lift(part, above, height, measured, colour):
        """Set a flat roof at its photographed height and carry its walls up to it."""
        horizontal(part, measured, colour)
        for ring in sh.get_rings(sh.get_parts(sh.orient_polygons(part))):
            for a, b in zip(ring.coords, ring.coords[1:]):
                if above.is_empty or not touches(above, a, b):
                    wall(a, b, height, measured, UPPER_WALL, surfaces)

    def emit(band, above, height, bottom, top_colour, side_colour, lifted=sh.Polygon()):
        covered = sh.union_all([above, lifted], grid_size=GRID)
        horizontal(sh.difference(band, covered, grid_size=GRID), height, top_colour)
        for ring in sh.get_rings(sh.get_parts(sh.orient_polygons(band))):
            for a, b in zip(ring.coords, ring.coords[1:]):
                if height in (DECK, HALL) and touches(dining.area, a, b):
                    # The facets bring their own walls.
                    continue
                if not bottom and height in (DECK, LANDING) and sh.contains_xy(
                        exposed_wall, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2):
                    # Extend the exposed wall 60 cm below the Floor 1 datum.
                    wall(a, b, 0, -600, side_colour, indices)
                    wall(a, b, -600, height, side_colour, surfaces)
                else:
                    wall(a, b, bottom, height, side_colour, surfaces if bottom else indices)

    # Revit supplies the top of each slab. Where a roof is absent, use
    # the occupied plan directly below it to complete the enclosure. A
    # walked-on slab can extend well beyond the enclosed rooms below.
    slabs = model['slabs']
    pitches = list(roof_surfaces(model))
    # Around the 04 stair the visitor includes the stair stringers as floor.
    # The slab in the model terminates precisely at the intermediate landing.
    deck = section(slabs, DECK)
    # Clear the projecting edge at the foot of the stairs. Stop at the
    # Revit slab so both returns supporting the guards remain intact.
    apron = sh.union_all(circular[:2]).buffer(0.9).difference(deck)
    # The clearance around 09's free-standing flights must stop where
    # the top landing meets the deck. Keep the flight footprints clear.
    clearance = return_outline.buffer(0.06).difference(deck)
    opening = sh.union_all([stairs, apron, return_outline, clearance], grid_size=GRID)
    # The walk follows the Revit slab all around the court. The glass bay
    # facing the west side of the circle roofs over at the landing elevation.
    low_bay = section(model['bay'], LANDING)
    # Follow just the perimeter. Extending this cut to the whole walk
    # would remove part of the bridge behind the 04 stair.
    rail = section(model['guards'], 5500)
    # Floor 1 includes the space under the Library stair. Follow the
    # actual slab around its tapered landing instead of capping the run.
    court = sh.union_all([bay, low_bay, stair_band(library).buffer(0.3),
                          return_outline.convex_hull.buffer(0.45),
                          rail.buffer(1.3, join_style='mitre').simplify(0.04),
                          sh.box(43, 65, 52, 82)]).difference(sh.union_all(circular).convex_hull)
    # The same Revit floor also covers outdoor paving and the lawn west
    # of 08. Keep the deck over rooms and the native returns around Agora.
    lower = sh.union_all([plans[1].difference(court), deck.intersection(court)], grid_size=GRID)
    guards = sh.union_all([section(model[k], DECK + 1100) for k in TERRACE_GUARDS], grid_size=GRID)
    lower = complete_deck(lower, deck, guards)
    start = len(surfaces)
    walk = glazed_walk(model, point, surfaces)
    structures = {'04-glazed-walk': slice(start, len(surfaces))}
    cover = sh.union_all([part for part, _, _, _ in pitches]).buffer(0.1)
    bands = {
        17000: [section(slabs, 17000)],
        13400: [section(slabs, 13400), plans[4]],
        12300: [section(slabs, 12300)],
        10400: [section(slabs, 10400), plans[3]],
        7400: [section(slabs, 7400), plans[2].difference(court).difference(walk)],
        DECK: [lower],
    }
    lifts = list(raised_roofs(bands))
    move = storeys(bands)
    drawn = []
    dining = DiningHall(sh.union_all(bands[7400], grid_size=GRID).simplify(0.04),
                        sh.multipolygons([part for part, _, _, _ in pitches]))
    # The visitor's generic storey heights supply colours only.
    palette = {}
    for height in np.unique(high):
        top_colour, = np.unique(faces[(low == height) & (high == height), :, 3])
        side_colour, = np.unique(faces[(low < height) & (high == height), :, 3])
        palette[height] = (top_colour, side_colour)
    # Add the roof supports separately to avoid subdividing all the walls
    # at every different eave height.
    for part, base, _, _ in pitches:
        emit(part, sh.Polygon(), base + roof_rise(bands, part), 0, 0xb6cfd9, 0x91aab6)

    # Stack the roof sections from the top down. Every exposed wall runs
    # continuously from a terrace to the next roof below or to the skirt.
    above = sh.Polygon()
    # The 12.3 m slab belongs to 06. Building 03 has one uninterrupted
    # storey between the 10.4 m and 13.4 m slabs.
    parking_storeys = {7400: DECK, 10400: 7400, 13400: 10400}
    facades, wall_bands = [], []
    heights = sorted(bands, reverse=True)
    for height, bottom in zip(heights, heights[1:] + [0]):
        roof = sh.union_all(bands[height], grid_size=GRID)
        if height != DECK:
            roof = roof.simplify(0.04)
        roof = sh.difference(roof, opening, grid_size=GRID)
        if height in (DECK, HALL):
            roof = dining.clear(roof)
        top_colour, side_colour = palette[min(palette, key=lambda h: abs(h - height))]
        if height == DECK:
            top_colour = 0xd5dedf
        # Millimetre snapping can leave a line along a coincident edge.
        band = sh.union_all([above, *(p for p in sh.get_parts(roof) if p.area > 0)], grid_size=GRID)
        if height > DECK:
            band = close_roof_gaps(band, cover)
        raised = []
        for part in sh.get_parts(sh.difference(band, above, grid_size=GRID)):
            for _, outline, storey, measured in lifts:
                if storey == height and part.intersection(outline).area > 0.5 * part.area:
                    raised.append((part, measured))
            if height == 17000 and (up := roof_rise(bands, part, True)):
                raised.append((part, height + up))
        lifted = sh.union_all([part for part, _ in raised], grid_size=GRID)
        emit(band, above, height, bottom, top_colour, side_colour, lifted)
        for part, measured in raised:
            lift(part, above, height, measured, top_colour)
            wall_bands.append((part, above, height, measured))
        # The old roofline of a raised or sloped part is no longer an edge.
        hidden = [above, lifted, dining.area] if height in (DECK, HALL) else [above, lifted]
        wall_bands.append((band, sh.union_all(hidden, grid_size=GRID), bottom, height))
        # A cutaway also exposes slabs inside the shell. Preserve the native
        # atrium voids and clip out open ground and stair runs with the same
        # footprint as the exterior. No lower room drawings are needed.
        if height in (DECK, 7400, 10400):
            plate = deck if height == DECK else bands[height][0]
            inside = sh.intersection(plate, above, grid_size=GRID)
            horizontal(inside.simplify(0.025), height, 0xaac3ce)
        if height in parking_storeys:
            facades.append((band, parking_storeys[height], height))
        above = band
    print(f'{above.area + stairs.area:.0f} m² of building and exterior steps')

    slopes = list(dining.walls())
    top_colour, side_colour = palette[min(palette, key=lambda h: abs(h - HALL))]
    for a, b, lows, tops, outside in slopes:
        i, j = (point(p, h, side_colour if outside else UPPER_WALL) for p, h in zip((a, b), lows))
        k, m = (point(p, h, side_colour if outside else UPPER_WALL) for p, h in zip((a, b), tops))
        (indices if outside else surfaces).extend([i, k, j, j, k, m])
    for face in dining.tops():
        surfaces.extend(point(p, height, top_colour) for p, height in face)

    footprint = sh.union_all([above, low_bay, dining.area], grid_size=GRID)
    wall_bands.append((low_bay, above, 0, LANDING))
    emit(low_bay, above, LANDING, 0, 0xd5dedf, 0x7895a5)
    canopy = parking_canopy(model)
    wall_bands.append((canopy, footprint, DECK - 200, DECK))
    emit(canopy, footprint, DECK, DECK - 200, 0xd5dedf, 0x7895a5)

    for _, base, tiles, colour in pitches:
        # Give the 06 theatre the map colour of its surrounding slab.
        # Preserve a subtle change in light across the pitched faces.
        theatre = base == 12000
        up = roof_rise(bands, sh.union_all(sh.polygons(tiles[:, :, [0, 2]] * GRID), grid_size=GRID))
        if theatre:
            colour = palette[14000][0]
        for face in tiles:
            a, b, c = face
            nx, ny, nz = np.cross(b - a, c - a)
            light = (0.6 * nx + 0.8 * nz) * np.sign(ny) / np.linalg.norm([nx, ny, nz])
            tint = colour + round((17 if theatre else 35) * light) * 0x010101
            surfaces.extend(point((x * GRID, z * GRID), h + up, tint) for x, h, z in face)

    for name, (frame, ridge) in zip(('agora-west-skylight', 'agora-east-skylight'), frames, strict=True):
        start = len(surfaces)
        glazing(frame, ridge, point, surfaces)
        structures[name] = slice(start, len(surfaces))

    emit(landing, sh.Polygon(), LANDING, 0, 0xd5dedf, 0x617e91)
    for start, end, steps in [(0, LANDING, straight), (LANDING, DECK, turn), (0, DECK, circular),
                              (0, DECK, library), *((LANDING, DECK, run) for run in balcony)]:
        above = sh.Polygon()
        rise = (end - start) / (len(steps) + 1)
        for i, step in reversed(list(enumerate(steps, 1))):
            band = stair_band([above, step])
            emit(band, above, round(start + i * rise), round(start + (i - 1) * rise),
                 0x92abb8 if i % 2 else 0xd2e0e3, 0x617e91)
            above = band

    for face in return_steps:
        colour = 0x617e91
        if np.ptp(face[:, 1]) == 0:
            colour = 0xd2e0e3 if round((face[0, 1] + 1000) / 270) % 2 else 0x92abb8
        surfaces.extend(point((x * GRID, z * GRID), y, colour) for x, y, z in face)

    def opening_face(a, b, normal, sill, head, kind):
        drawn.append((*(a + b) / 2, sill, head))
        sill, head = move((a + b) / 2, sill, head)
        # The frame, glass tint and door hardware are display details. Keep
        # them within the measured opening and off the wall's depth plane.
        frame = 0x305465
        # The model's upper panes stand above the low eaves of the Dining Hall.
        eaves = [h for h in map(dining.eave, (a, b)) if h is not None]
        head = min([head, *(h - 150 for h in eaves)])
        if head - sill < 200:
            return
        door = kind in ('doors', 'parkingDoor')
        upper_light = head - sill < 1800 if kind == 'parkingGlass' else sill >= 2000
        glass = 0x4e8794 if door else (0x9ccbd2 if upper_light else 0x83b4bf)
        if kind == 'lintel':
            glass = 0x526c79
        wall(a, b, sill, head, frame, surfaces)
        width = np.linalg.norm(b - a)
        split = 2 if door and width > 1.3 else 1
        direction = (b - a) / width
        for i in range(split):
            left = a + (b - a) * i / split + direction * 0.032 + normal * 0.018
            right = a + (b - a) * (i + 1) / split - direction * 0.032 + normal * 0.018
            wall(left, right, sill + (175 if door else 40), head - 40, glass, surfaces)
            if door and width > 0.3 and head - sill > 1320:
                handle = (right - direction * 0.11 if i == 0 else left + direction * 0.11) + normal * 0.04
                wall(handle, handle + direction * 0.055, sill + 790, sill + 1320, 0xdeeae8, surfaces)

    for walls, bottom, top in [*facades, (footprint, 0, DECK)]:
        facade_openings(model, walls, bottom, top, opening_face)
    for key in ('guards', *TERRACE_GUARDS):
        for face in model[key]:
            colour = 0x274654 if np.ptp(face[:, 1]) < 280 else 0x406576
            surfaces.extend(point((x * GRID, z * GRID), y, colour) for x, y, z in face)

    # Same indexed format as decodeOpenIndoorDrawing. Rooms, labels and
    # picking still use the original visitor drawings.
    # Record named spans before splitting faces. Each occupied floor also
    # resolves the retained faces against its own walls and stair geometry.
    roofs = retained(vertices, indices + surfaces, len(indices), structures, bands[12300][0])
    # Added after the retained parts, so no floor cutaway carries these panes.
    # The Dining Hall glazing runs up to its eaves. Cut each pane there.
    eaves = [(a, b, 0, HALL) for a, b, _, _ in slope_edges(slopes)[0]]
    solids = [*((band, bottom, top) for band, _, bottom, top in wall_bands), (dining.area, 0, HALL)]
    remaining_openings(native, shell_edges(wall_bands)[0] + eaves, solids, drawn, opening_face)
    resolve_shell_overlaps(vertices, indices, surfaces)
    common = len(indices)
    indices.extend(surfaces)
    n = len(indices)
    header = struct.pack('<5I', 1, len(vertices), n, common, n)
    points = np.array(list(vertices), dtype='<i4').T.tobytes()
    deltas = np.diff(indices, prepend=0).astype('<i4').tobytes()
    print(f'{len(vertices)} vertices, {n // 3} faces')
    return gzip.compress(header + points + deltas + b'[]', mtime=0), (wall_bands, slopes, move), roofs


def build(args, output):
    pin = json.loads((PAGE / 'visitor.json').read_bytes())
    tiles = public_tiles(pin)
    previous = DEFAULT.read_bytes()
    proposed = args.patches.read_bytes()
    reference, master, native = read_reference(args)
    baseline = read_patches(DEFAULT, pin['sha256'], master)
    patches = read_patches(args.patches, pin['sha256'], master)
    drawings = build_tiles(args.floors, tiles)
    plans = {level: plan(drawings[str(level)][0]) for level in range(1, 5)}
    mesh, walls, roofs = exterior(drawings['campus'][0], plans, reference, native)
    (output / 'campusPhotoEdges.bin').write_bytes(photo_edges(mesh, walls[0], native, *walls[1:]))
    rows = write_details(PAGE, output, drawings, reference, list(bridge_panels(reference)), master, patches['walls'], roofs)
    (output / 'campus-exterior.bin').write_bytes(mesh)
    walk_panes(output)
    open_halls(output)
    set_roofs(output)
    set_windows(output)
    pin_shell(output)
    plain_walls(output)
    changes = changed_floors(baseline, patches)
    details = compare(PAGE, output, changes, drawings)
    if DEFAULT.read_bytes() != previous or args.patches.read_bytes() != proposed:
        raise ValueError('Patch file changed while building. Run the comparison again.')
    (output / DEFAULT.name).write_bytes(proposed)
    summary = dict(source='revit' if args.floors else 'shipped', visitor=pin['sha256'],
                   patches=[p['id'] for p in patches['walls'] if p['enabled']], details=details)
    (output / 'comparison.json').write_text(json.dumps(summary, indent=2) + '\n')
    if args.wall_report:
        with args.wall_report.open('w', newline='') as csv_file:
            writer = csv.writer(csv_file)
            writer.writerow(['Floor', 'Room number', 'Revit elevation (mm)', 'Nearby added wall footprint (m²)'])
            writer.writerows(rows)
    changed = [level for level, row in details.items() if row['changed']]
    print('Changed cutaways:', ', '.join(changed) or 'none')
    if args.apply:
        if not changed:
            raise ValueError('No visible wall changes to apply.')
        apply_changes(PAGE, output, details)


if __name__ == '__main__':
    args = arguments()
    if args.output_dir:
        args.output_dir.mkdir(parents=True, mode=0o700)
        build(args, args.output_dir)
    else:
        with TemporaryDirectory() as folder:
            build(args, Path(folder))
