"""Restore measured stair enclosures on the visitor cutaway, in drawing mm."""
import numpy as np
import shapely as sh

from circulation_surfaces import sections_at


# Low wall cuts around the flights, indexed by actual slab elevation. Only
# include reviewed returns. In particular the long walls through neighbouring
# rooms, open guards, stepped seating and the circular stair are not walls
# of these enclosures. Keep the split pieces at each door together.
ENCLOSURES = {
    -1000: {
        '09-S201': {1521239, 1522044, 1522045, 1522046, 1522061},
        '09-S202': {1521345, 1522131, 1522192, 1522201, 1522506, 1522507, 1981430},
    },
    0: {
        '03-S001': {291588, 291665, 291702, 291794, 691065, 698926},
        '04-S101': {390514, 390584, 390704, 966657, 966991, 1155537},
        '04-S102': {775090, 775094, 775098, 775102},
        '05-S101': {325939, 326134, 623964, 978546, 978605, 978609},
        '05-142': {751763, 751932, 751936, 751940, 751954, 751981, 893888, 1573971, 1872411,
                   1872669, 1872731, 1872792, 1873019, 1873366, 1873603},
        '05-S103': {335991, 336089, 336166, 336275, 336488, 631962},
        '07-S205': {770652, 1715396},
    },
    1000: {
        '08-S102': {1514702, 1514703, 1514704, 2041563, 2046618},
        '10-S101': {1500979, 1501410, 1501411, 1514908, 2077575},
        '10-S102': {1500869, 1500871, 1500872, 2218434, 2218446, 2218452, 2218663, 2218669},
        '10-S103': {1500875, 1500876, 1500877, 2220358, 2220437, 2220518},
        '10-S104': {1500972, 1500973, 1500974, 1502087, 1502114, 1502133},
    },
    4400: {
        '03-S101': {401855, 401857, 654284, 654288},
        '03-S103': {652903, 725279, 726699, 726703, 1425664},
        '03-S104': {736596},
        '04-S201': {435395, 435663},
        '04-S202': {427836, 491131, 1181466},
        '05-S201': {508561, 508648, 508749, 508898, 509212},
        '05-S202': {1136021, 1869635},
        '05-S203': {510461, 510522, 510741, 1218705, 1218789},
        '06-S206': {1328309, 1758757},
        '08-S202': {1513094, 1513095, 2041563},
        '09-S301': {1521699, 1521700, 1521895, 1521896},
        '09-S302': {1522451, 1522457},
        '10-S201': {1498823},
        '10-S203': {1499260, 1499261, 1499262, 2221051, 2221062, 2221068},
        '10-S204': {1498814, 1498815, 1498816, 2221517, 2221544, 2221563},
    },
    7400: {
        '04-S301': {439598, 1613496},
        '04-S302': {439554, 439555, 440227},
        '05-303': {512988, 513063, 513064, 513066, 2330289, 2330295},
        '10-S303': {1496735, 1496736, 1496737, 2221094, 2221105, 2221111},
        '10-S304': {1496717, 1496718, 1496719, 2221584, 2221611, 2221630},
    },
    9100: {
        '06-S203': {1778955, 1778956, 1779600},
    },
    10400: {
        '04-S401': {440397},
        '05-S403': {515607, 515679, 515680, 515682, 2330313, 2330319},
        '08-S402': {1514702, 1514703, 1514704, 2041563, 2468429},
        '10-S403': {1495619, 1495620, 1495621, 2221137, 2221148, 2221154},
    },
}


def plaza_return(sections):
    """Close the recess on the Plaza side of the landing, following both curves."""
    rim = [sections[k] for k in (751763, 751932, 751936, 751940, 751954, 751981,
                                1872411, 1872669, 1872731, 1872792, 1873019, 1873366, 1873603)]
    # Box the post at the foot of the curve. Bridge the two pairs of
    # narrow wall ends and the open foot of the recess, never the flight.
    rim.append(sh.transform(sections[1573971].minimum_rotated_rectangle, np.rint))
    for left, right, a, b in [
        (751940, 751954, (41368, 17037), (41511, 17082)),
        (1872411, 751981, (42858, 18456), (43100, 18460)),
        (751954, 1872411, (39610, 20895), (43700, 21145)),
    ]:
        if not sections[left].covers(sh.Point(a)) or not sections[right].covers(sh.Point(b)):
            raise ValueError('Recheck the ends of the Plaza stair returns.')
        rim.append(sh.LineString([a, b]).buffer(35, cap_style='flat'))
    shell, = (sh.Polygon(p.exterior) for p in sh.get_parts(sh.union_all(rim, grid_size=1))
              if sh.Polygon(p.exterior).contains(sh.Point(42200, 20000)))
    if not 14.8e6 < shell.area < 15.6e6:
        raise ValueError('Recheck the recess beside the Plaza stair.')
    return shell


def stair_walls(master, lid, height, paths, drawing_xy):
    """Physical sections only. A stair room outline also contains open approaches."""
    groups = ENCLOSURES.get(height, {})
    if not groups:
        return []
    cuts = sections_at(master, lid, height, set().union(*groups.values()), drawing_xy)
    walls = []
    for name, keys in groups.items():
        parts = [cuts[k] for k in sorted(keys)]
        if name == '05-142':
            parts.append(plaza_return(cuts))
        shape = sh.union_all(parts, grid_size=1)
        if len(paths.query(shape, predicate='intersects')):
            raise ValueError(f'Check the walking line through the enclosure at {name}.')
        walls.append(shape)
    return walls


def stair_enclosure(walls, height, tops, tree, openings, additions):
    """Remove existing masonry, doorways and both directions of stair travel."""
    outline = sh.union_all(walls, grid_size=1)
    near = tops[tree.query(outline, predicate='intersects')]
    y, tint = near[:, 0, 1], near[:, 0, 3]
    # Both flat sills and optional passage panels must remain visible. A
    # descending flight can meet the lower face of a wall at the slab lip.
    high = (y >= height + 595) & (y <= height + 630)
    sills = (y == height + 25) & (tint == 0x9ecbf1)
    steps = np.isin(tint, [0xbdd5c9, 0xc8ded2, 0xbcd7d0, 0x90b6ae])
    protected = near[high | sills | steps]
    spans = openings.geometries[openings.query(outline, predicate='dwithin', distance=4)]
    exclude = sh.union_all([*sh.polygons(protected[:, :, [0, 2]]), *spans, *additions], grid_size=1)
    cut = sh.difference(outline, exclude, grid_size=1)
    # Keep the actual jambs, dropping rounding slivers along existing walls.
    return sh.union_all([p for p in sh.get_parts(cut) if p.area > 1200 and not p.buffer(-8).is_empty],
                        grid_size=1)
