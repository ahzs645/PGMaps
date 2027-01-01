"""Place the separate Floor 5 plan sheets in the visitor drawing axes.

Run after fifth_plans.py. Coefficients are in local display metres. Each
row operates on x, z, 1, with the Y flip already applied by building_plans.
Source CAD, survey points and source model placements stay private.
"""
import json

from floor_tiles import PAGE

DISPLAY = PAGE / 'fifth-alignment.json'

# Fit to the Floor 5 native sections and stair runs using the same visitor
# projection as floor_details.drawing_xy. The west wing has no upper Revit
# run, so use the S501 door jambs and the direction of the long 5000 wall.
PLACEMENTS = {
    '04': [-.27917927, .95911589, -38.63073519, -.95908820, -.27915894, -51.32753292],
    '08': [.27917759, -.95911938, -3.36540930, .95909877, .27916666, -87.39997077],
    '10W': [-.27150646, -.96130828, -24.52859377, .96131649, -.27149850, -156.92885717],
    '10E': [.27917272, -.95912778, 44.56795919, .95911718, .27919065, -169.75326910],
}


def wing(code, x, z):
    # The 5000 and 5500 wings share a sheet with a jog between them.
    # Cutting at z=0 alone tears the west outline near its stairwell.
    if code == '10':
        return '10E' if z > 3.2 or (x > 6.7 and z > 0) else '10W'
    return code


def campus_xz(code, x, z):
    a, b, c, d, e, f = PLACEMENTS[wing(code, x, z)]
    return a*x + b*z + c, d*x + e*z + f


if __name__ == '__main__':
    entries = [f'  "{key}": {json.dumps(row)}' for key, row in PLACEMENTS.items()]
    DISPLAY.write_text('{\n' + ',\n'.join(entries) + '\n}\n')
