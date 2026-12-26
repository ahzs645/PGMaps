"""Paint of the playing floors, in local metres.

The field house follows two campus photos (015 and 245), read to about
0.3 m. Their west end is out of view and mirrors the east one. The gym
is schematic, from the July 2024 NSC floor plans.

The active plan and the view through the two double-height openings
share the same markings. No line is a divider or a route.
"""
from math import pi, sin, cos


# The far side lines of the two pitches, and what lies either side of the middle.
NORTH, SOUTH = -22.1, 35
HALF = -39.5


def sport_markings(level, use, yellow=False):
    segments = []

    def line(x, z, u, v):
        segments.extend([round(x, 2), 0, round(z, 2), round(u, 2), 0, round(v, 2)])

    def arc(x, z, r, start, span, steps):
        a = start
        for i in range(1, steps + 1):
            b = start + i * span / steps
            line(x + r * cos(a), z + r * sin(a), x + r * cos(b), z + r * sin(b))
            a = b

    def box(x, z, u, v):
        line(x, z, u, z)
        line(u, z, u, v)
        line(u, v, x, v)
        line(x, v, x, z)

    def both(x, z, u, v):
        # The same at the west end.
        line(x, z, u, v)
        line(2 * HALF - x, z, 2 * HALF - u, v)

    if yellow:
        if level == '14-1' and use == 'field':
            # One wide pitch across both, with its boxes along the long sides.
            line(-67.8, 7.1, -11.2, 7.1)
            both(-11.2, NORTH, -11.2, SOUTH)
            for side, outer, inner in [(NORTH, -3.2, -15.5), (SOUTH, 17.5, 29.8)]:
                line(-62.4, outer, -16.6, outer)
                both(-16.6, outer, -16.6, side)
                line(-50.1, inner, -28.9, inner)
                both(-28.9, inner, -28.9, side)
    elif level == '14-1' and use == 'field':
        # Two pitches side by side, with a strip between them.
        for side, inner, box_from, box_to, centre, dashes in [
                (NORTH, 6.2, -15.5, .1, -7.4, [-9.8, -7.7, -5.6]),
                (SOUTH, 8.1, 14.3, 28.8, 21.6, [19.2, 21.1, 23])]:
            box(-66.8, side, -12.2, inner)
            line(HALF, side, HALF, inner)
            arc(HALF, centre, 4.6, 0, 2 * pi, 28)
            both(-12.2, box_from, -18.2, box_from)
            both(-18.2, box_from, -18.2, box_to)
            both(-18.2, box_to, -12.2, box_to)
            for z in dashes:
                both(-24.2, z, -24.2, z + 1)
            both(-21.4, centre, -21.2, centre)
            for z, turn in [(min(side, inner), 0), (max(side, inner), -pi / 2)]:
                arc(-66.8, z, 1.1, turn, pi / 2, 5)
                arc(-12.2, z, 1.1, pi / 2 - turn, pi / 2, 5)
    elif level == '14-1' and use == 'gym':
        for z in [-10.5, 7, 24.5]:
            box(13, z - 7.5, 41, z + 7.5)
            line(27, z - 7.5, 27, z + 7.5)
            arc(27, z, 1.8, 0, 2 * pi, 20)
            for end, x in [(13, 18.8), (41, 35.2)]:
                box(end, z - 2.45, x, z + 2.45)
                arc(x, z, 1.8, -pi / 2 if end == 13 else pi / 2, pi, 10)
    elif level == '14-3' and use == 'track':
        # Four lines make three lanes round the opening (campus photo 117; their
        # distance is judged by eye). Two more run on the long straight.
        for r in [24.65, 25.5, 26.35, 27.2]:
            arc(-40.4, 8.25, r, pi / 2, pi, 40)
            arc(15.4, 8.25, r, -pi / 2, pi, 40)
            line(-40.4, 8.25 + r, 15.4, 8.25 + r)
            line(-40.4, 8.25 - r, 15.4, 8.25 - r)
        for z in [-19.6, -20.9]:
            line(-52.4, z, 27.4, z)
    return segments
