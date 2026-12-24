"""Build the Enhanced Forestry Laboratory from the two visitor plans.

Run from PGMaps with numpy and shapely >= 2.1. The City's height is for the
offices. The slopes of the greenhouse and the lab roof are from the public LiDAR
surface. Glazing and intermediate heights are schematic.
"""
from hashlib import sha256
import json

import numpy as np
import shapely as sh

from facility_mesh import Shell, envelope, page, placement

city = (page / 'unbc-187629.geojson').read_bytes()
if sha256(city).hexdigest() != 'b763eb947f3494410c8e10830287f0c8959bb866cd3a995532553fe82612f9d4':
    raise ValueError('Check the Forestry Laboratory height and placement.')
properties = json.loads(city)['properties']
levels = placement['facilities']['11']['elevations']
upper = levels['11-2'] - levels['11-1']
top = properties['BuildingHeight'] + properties['GroundElevation'] - levels['11-1']

# Square off decimetre drafting seams along the three rectangular wings.
first, second = envelope('11-1'), envelope('11-2')
left, _, right, end = first.bounds
west, front, east, back = second.bounds
start = first.intersection(sh.LineString([(left + 1, -20), (left + 1, 25)])).bounds[1]
office = sh.box(west, front, east, back)
glass = sh.box(left, start, west, end)
lab = sh.box(west, back, right, end)
footprint = sh.union_all([office, glass, lab])
assert footprint.symmetric_difference(first).area < 10 and office.symmetric_difference(second).area < 4

mesh = Shell(footprint)
eave = upper - 0.12
mesh.band(footprint, 0, eave, office.union(glass), 0xb6cfd9)
mesh.band(office, eave, top, sh.Polygon(), 0xc6dbe1)
# A low plate shows the lower rooms through the upper stair opening.
mesh.horizontal(office, -0.12, 0xaac3ce)
# With the pitched glazing clipped at Level 2, keep its eave plane visible.
mesh.horizontal(glass, eave, 0xb5d7de)

# The greenhouse climbs from its outer wall to a solid strip along the lab, and the lab roof falls away
# from there. Heights over the lower floor, the same along the whole building in the LidarBC surface of 2024.
step, strip = west - 3, 8.45
low, high = 4.05, 7.45
crest, fall = 7.1, 4.7
# Run the glazing frames along the column lines, with a darker frame at each partition.
bays = [start, -5.1, 2.7, 10.5, end]


def slope(x0, h0, x1, h1, z0, z1, colour):
    v = [mesh.point((x, z), h, colour) for x, h in ((x0, h0), (x1, h1)) for z in (z0, z1)]
    mesh.surfaces.extend(v[j] for j in (0, 1, 2, 1, 2, 3))


for z0, z1 in zip(bays, bays[1:]):
    for i, z in enumerate(np.linspace(z0, z1, 6)[:-1]):
        edge = z + (0.09 if i == 0 else 0.042)
        for a, b, tint in [(z, edge, 0x617e91), (edge, z + (z1 - z0) / 5, 0x9ccbd2)]:
            slope(left, low, step, high, a, b, tint)
slope(step, strip, west, strip, start, end, 0xc6dbe1)
slope(west, crest, right, fall, back, end, 0xb6cfd9)
mesh.wall((left, start), (left, end), eave, low, 0x83b4bf, mesh.surfaces)
mesh.wall((step, start), (step, end), high, strip, 0x83b4bf, mesh.surfaces)
mesh.wall((west, start), (west, end), eave, strip, 0x92abb8, mesh.surfaces)
for z in (start, end):
    mesh.wall((left, z), (step, z), eave, low, 0x83b4bf, mesh.surfaces, high)
    mesh.wall((step, z), (west, z), eave, strip, 0x92abb8, mesh.surfaces)
for z in (back, end):
    mesh.wall((west, z), (right, z), eave, crest, 0x8a9da9, mesh.surfaces, fall)
mesh.wall((right, back), (right, end), eave, fall, 0x92abb8, mesh.surfaces)

# Glazing on the outboard wall, the office window bays and the entry.
for a, b in zip(bays, bays[1:]):
    for z in np.linspace(a, b, 6)[:-1]:
        mesh.wall((left - .02, z + .07), (left - .02, z + (b - a) / 5 - .04),
                  .48, eave - .09, 0x83b4bf, mesh.surfaces)
for z in (-15.9, -12.6, -9.3):
    for y in (0, upper):
        mesh.wall((east + .02, z), (east + .02, z + 1.7), y + .9, y + 2.35, 0x617e91, mesh.surfaces)
for x in (.1, .57):
    mesh.wall((x, front - .02), (x + .43, front - .02), .03, 2.25, 0x4e8794, mesh.surfaces)
mesh.write('lab-exterior.bin')
