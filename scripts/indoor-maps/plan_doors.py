"""Reviewed exceptions to swing recognition in the pinned six CAD plans.

The references below select the source jambs, even where the drawn arc
centre misses the hinge. They describe display openings only. No inference
about a real entrance, its access or a connection between rooms follows.
"""
from math import dist

import shapely as sh


def reviewed_openings(floor):
    key = floor.get('id')
    items = {p['id']: p for p in floor['primitives']}

    def at(handle, index=0):
        return items[handle]['pointsMetres'][index]

    def opening(arcs, leaves, jambs, limits, *, method='reviewed-swing', stubs=(), trim=(), cut=False):
        # The threshold is midway through the measured frame. Use the two
        # actual wall faces for polygonization, including an offset frame.
        span = [[(x+y)/2 for x, y in zip(a, b)] for a, b in zip(limits[0], limits[-1])]
        arcs, leaves, jambs = arcs.split(), leaves.split(), jambs.split()
        if (not .7 <= dist(*span) <= 2.25 or any(items[a]['type'] != 'ARC' for a in arcs)
                or any(items[h]['type'] != 'LINE' for h in leaves + jambs + list(trim))):
            raise ValueError(f'Review changed door on {key}.')
        door = dict(method=method, arcs=arcs, leaves=leaves, jambs=jambs,
                    span=span, limits=limits, stubs=list(stubs))
        if trim:
            door['trimLines'] = list(trim)
        if cut:
            door['cutWall'] = True
        return door

    if key == 'cad-12-1':
        # Confirmed by the owner at 12-102. Two long wall outlines continue
        # through the opening. The radial leaf runs on to form the right jamb.
        hinge = items['A468D']['centreMetres']
        back = at('A46E1', 1)
        yield opening('A468D', 'A46E1', 'A46DF A46E0 A46DE',
                      [[at('A46DF'), hinge], [at('A46DF', 1), back]], method='confirmed-swing',
                      stubs=[[hinge, back]], trim=['A469B', 'A46D7'], cut=True)
    elif key == 'cad-02-0':
        # 02-009. The arc ends 14 mm short of the opposing drawn jamb.
        yield opening('D0602', 'D0601 D0603', 'D0572 D05EF',
                      [[at('D0572', i), at('D05EF', i)] for i in (0, 1)])
        # Both vestibule leaves are drawn partway open with outlined panels.
        yield opening('21D9BEC', '21D9B0F 21D9B0D 21D9B0C 21D9B0E', '21D9B0A 21D9B06 21D9AFE 21D9B02',
                      [[at('21D9B0A', 1), at('21D9AFE')], [at('21D9B06'), at('21D9B02', 1)]])
        yield opening('21D9BED', '21D98EC 21D98ED 21D98EE 21D98EF', '21D9231 21D9235 21D9239 21D923C',
                      [[at('21D9231', 1), at('21D9239')], [at('21D9235'), at('21D923C', 1)]])
        # Two sets of equal-length leaves meeting at a common closing point.
        # Their arcs were drafted with different radii. Use the actual hinges.
        yield opening('DD702 DD703', 'DD704 DD705 DD706 DD707 DD708 DD709 DD70A DD70B', 'CFFB5 D0241',
                      [[at('DD709'), at('DD705')]], method='reviewed-double')
        left, right = at('D8A46'), at('D8A42')
        inside = [[left[0], at('D8A48', 1)[1]], [right[0], at('D8A44', 1)[1]]]
        yield opening('D052B D052C', 'D8A42 D8A43 D8A44 D8A46 D8A47 D8A48', 'D8A3A D8A4A D8A41 D8A40',
                      [inside, [left, right]], method='reviewed-double', stubs=list(zip(inside, (left, right))))
    elif key == 'cad-02-1':
        # 02-150. The outer frame also contains parallel glazing strokes.
        yield opening('21DB4AC', '21DB4AD 21DB4AE 21DB4AF 21DB4B0', '21DB4A5 21DB4A0 21DB49C',
                      [[at('21DB4A5', 1), at('21DB4A0')], [at('21DB4A5'), at('21DB49C', 1)]])
        yield opening('21DB4BB', '21DB4BC 21DB4BD 21DB4BE 21DB4BF 21DB4C0 21DB4C1', '21DAC86 21DAC7C',
                      [[at('21DAC86', i), at('21DAC7C', 1-i)] for i in (0, 1)],
                      trim=['21DB4DD', '21DAB23', '21DAB24', '21DAC83', '21DABC2', '21DAC85', '21DAC87'])
    elif key == 'cad-19-1':
        # The 19-110 frame is much thinner than the standard jamb detector.
        yield opening('236EE66', '236EE65', '236EE64 236EE63',
                      [[at('236EE64', i), at('236EE63', i)] for i in (0, 1)],
                      trim=['236EE62', '236DDA2', '236DDA3'])


def aperture(door):
    return sh.Polygon([*door['limits'][0], *reversed(door['limits'][-1])])


def open_walls(walls, doors):
    """Only an explicitly reviewed cut may remove a strip of solid wall."""
    gaps = [aperture(d) for d in doors if d.get('cutWall') and d['method'] == 'confirmed-swing']
    if not gaps:
        return walls
    cuts = sh.union_all(gaps)
    if not sh.union_all(walls).buffer(.001).covers(cuts):
        raise ValueError('Check the wall against the confirmed opening.')
    return [part for w in walls for part in sh.get_parts(w.difference(cuts)) if part.area > 0]
