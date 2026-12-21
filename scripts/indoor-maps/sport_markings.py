"""Schematic paint from the July 2024 NSC floor plans, in local metres.

The active plan and the view through the two double-height openings
share the same markings. No line is a divider or a route.
"""
from math import pi, sin, cos


def sport_markings(level, use):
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

    if level == '14-1' and use == 'field':
        # The field house divides into two pitches.
        box(-66, -19, -12, 33)
        line(-66, 7, -12, 7)
        line(-39, -19, -39, 33)
        for z in [-6, 20]:
            arc(-39, z, 3.2, 0, 2 * pi, 24)
            for end, x in [(-66, -58.5), (-12, -19.5)]:
                box(end, z - 4.5, x, z + 4.5)
                arc(x, z, 2.8, -pi / 2 if x < -39 else pi / 2, pi, 12)
    elif level == '14-1' and use == 'gym':
        for z in [-10.5, 7, 24.5]:
            box(13, z - 7.5, 41, z + 7.5)
            line(27, z - 7.5, 27, z + 7.5)
            arc(27, z, 1.8, 0, 2 * pi, 20)
            for end, x in [(13, 18.8), (41, 35.2)]:
                box(end, z - 2.45, x, z + 2.45)
                arc(x, z, 1.8, -pi / 2 if end == 13 else pi / 2, pi, 10)
    elif level == '14-3' and use == 'track':
        # Three lanes follow the oval opening. Two more run on the long straight.
        for r in [25.2, 26.4]:
            arc(-40.4, 8.25, r, pi / 2, pi, 40)
            arc(15.4, 8.25, r, -pi / 2, pi, 40)
            line(-40.4, 8.25 + r, 15.4, 8.25 + r)
            line(-40.4, 8.25 - r, 15.4, 8.25 - r)
        for z in [-19.6, -20.9]:
            line(-52.4, z, 27.4, z)
    return segments
