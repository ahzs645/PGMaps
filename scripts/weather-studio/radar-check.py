"""Independent spot check for the El Reno Level II replay.

Run with Python, NumPy, MetPy and PyProj installed:
    python scripts/weather-studio/radar-check.py [folder-of-original-files]

Without a folder this downloads only the 23:32:59 UTC source file (~11 MB).
This tests the projection, gridding and quantization of interior voxels for
one scan. It does not test radar accuracy, missing edges or gap handling.
"""

import gzip
import json
import sys
from io import BytesIO
from pathlib import Path
from urllib.request import urlopen

import numpy as np
from metpy.io import Level2File
from pyproj import Geod

REPLAYS = Path(__file__).resolve().parents[2] / 'vendor/bcdatamapper/datascrapers/weather-replays/output'
ASSETS = Path(__file__).resolve().parents[2] / 'src/pages/dev-weather-studio/radar-volume'
FRAME = 4
RADIUS = 6371 * 4 / 3  # effective Earth radius, km


def original(info):
    filename = info['frames'][FRAME]['filename']
    if len(sys.argv) > 1:
        return Level2File(str(Path(sys.argv[1]) / filename))
    with urlopen(info['source'] + filename, timeout=60) as response:
        return Level2File(BytesIO(response.read()))


def project(ray, distance, moment=b'REF'):
    # Forward-project every gate to ground range. The JS gridder instead
    # solves for the slant range at a requested ground location.
    header, values = ray.moments[moment]
    angle = np.deg2rad(ray.header.el_angle)
    gates = header.first_gate + np.arange(header.num_gates) * header.gate_width
    heights = np.sqrt(gates**2 + RADIUS**2 + 2 * gates * RADIUS * np.sin(angle)) - RADIUS
    ground = RADIUS * np.arctan2(gates * np.cos(angle), RADIUS + gates * np.sin(angle))
    height = np.interp(distance, ground, heights, left=np.nan, right=np.nan)
    return height, values[np.argmin(np.abs(ground - distance))]


def main():
    info = json.loads((ASSETS / 'el-reno.json').read_text())
    grid = info['grid']
    west, south, east, north = grid['bounds']
    width, height, depth = grid['width'], grid['height'], grid['depth']
    data = gzip.decompress((REPLAYS / 'el-reno.bin').read_bytes())
    frames = len(info['frames'])
    stop = frames * depth * height * width
    deltas = np.frombuffer(data[:stop], np.uint8).reshape(frames, depth, height, width)
    speeds = np.frombuffer(data[stop:], '<i2').reshape(frames, height, width)[FRAME]
    archive = np.cumsum(deltas[FRAME], axis=0, dtype=np.uint8).astype(float) / 2 - 33
    scan = original(info)
    # KTLX VCP 212 repeats the three lowest angles with Doppler cuts.
    tilts = [sweep for i, sweep in enumerate(scan.sweeps) if i not in (1, 3, 5)]
    radar = tilts[0][0].vol_consts
    bearings = [np.array([ray.header.az_angle for ray in tilt]) for tilt in tilts]
    earth = Geod(a=6371000, f=0)
    points = np.random.default_rng(1289).integers([width, height], size=(260, 2))
    points[0] = [45, 52]  # include the strongest gridded return
    errors = []
    # The second cut is the split Doppler pass for the first tilt.
    low = scan.sweeps[1]
    velocity_azimuths = np.array([ray.header.az_angle for ray in low])
    velocity_count = 0
    for x, y in points:
        lon = west + (x + 0.5) / width * (east - west)
        lat = south + (y + 0.5) / height * (north - south)
        bearing, _, metres = earth.inv(radar.lon, radar.lat, lon, lat)
        nearest = np.argmin(np.abs((velocity_azimuths - bearing + 180) % 360 - 180))
        _, velocity = project(low[nearest], metres / 1000, b'VEL')
        if np.isfinite(velocity):
            if speeds[y, x] != round(float(velocity) * 100):
                raise SystemExit(f'Incorrect Doppler sample at ({x}, {y}).')
            velocity_count += 1
        elif speeds[y, x] > -32766:
            raise SystemExit(f'Unexpected velocity at ({x}, {y}).')
        heights, observations = [], []
        for tilt, azimuths in zip(tilts, bearings):
            ray = tilt[np.argmin(np.abs((azimuths - bearing + 180) % 360 - 180))]
            km, value = project(ray, metres / 1000)
            if np.isfinite(km):
                heights.append(km)
                observations.append(value)
        for z in range(depth):
            level = grid['bottomKm'] + (z + 0.5) * (grid['topKm'] - grid['bottomKm']) / depth
            upper = np.searchsorted(heights, level)
            if not 0 < upper < len(heights) or heights[upper] - heights[upper - 1] > 4:
                continue
            value = np.interp(level, heights, observations)
            if np.isfinite(value):
                errors.append(abs(archive[z, y, x] - value))
    print(f'{velocity_count} measured Doppler gates and {len(points) - velocity_count} masked gates agree.')
    print(f'{len(errors):,} voxels, mean error {np.mean(errors):.3f} dBZ, maximum {max(errors):.5f} dBZ')
    if len(errors) != 6331 or max(errors) > 0.250001:
        raise SystemExit('El Reno sample count or rounding tolerance changed.')


if __name__ == '__main__':
    main()
