import { FORMAT, type Acquisition, type TimedPosition, type VisibilityCell, type XYZ } from './acquisition'

// An explicitly drawn teaching scene. Counts, locations and times are invented.
export function acquisitionExample(): Acquisition {
  const cells: VisibilityCell[] = []
  const add = (index: XYZ, hits: number, misses: number, blocked: number) => {
    const total = hits + misses + blocked
    cells.push({
      index,
      state: hits ? 'hit' : misses ? 'empty' : blocked ? 'occluded' : 'unobserved',
      hits,
      misses,
      blocked,
      fraction: total ? Math.round((blocked / total) * 1000) / 1000 : null,
    })
  }
  for (const [x, y, height] of [
    [-14, 1, 15],
    [0, 4, 20],
    [14, -1, 16],
  ]) {
    // Three stepped crowns, seen-through bands and a blocked swath behind each stem.
    for (let z = 0; z < height; z++) {
      const d = height - z - 1
      const radius = z < 4 ? 0 : Math.min(4, d * 0.42 + 0.3) * (1 - 0.1 * ((z - 4) % 4))
      for (let i = -4; i <= 4; i++) {
        for (let j = -4; j <= 4; j++) {
          if (Math.hypot(i, j) <= radius) add([x + i, y + j, z], 5 + (z % 5), 2, Math.abs(j))
        }
      }
    }
    for (let j = -10; j < 0; j++) {
      for (let i = -1; i <= 1; i++) add([x + i, y + j, 1], 0, 12 - Math.abs(i), 0)
    }
    for (let j = 1; j < 12; j++) {
      const width = j < 5 ? 0 : j < 9 ? 1 : 2
      for (let i = -width; i <= width; i++) {
        for (let z = 0; z < 3; z++) add([x + i, y + j, z], 0, 0, 7 + z)
      }
    }
    for (let j = 12; j < 15; j++) {
      for (let i = -3; i <= 3; i++) add([x + i, y + j, 0], 0, 0, 0)
    }
  }
  const samples = Array.from({ length: 81 }, (_, i): TimedPosition => {
    const u = i / 80
    return [20 * u - 10, -6.5 - 1.7 * Math.sin(u * Math.PI), 1.8 + 0.35 * Math.cos(4 * Math.PI * u), i * 0.4].map(
      (v) => +v.toFixed(3),
    ) as TimedPosition
  })
  const returnPass = Array.from({ length: 41 }, (_, i): TimedPosition => [10 - i * 0.5, 7, 1.6, 48 + i * 0.5])
  return {
    format: FORMAT,
    source: 'synthetic',
    title: 'Three trees · Teaching plot',
    frame: 'Illustrative local XYZ · east, north, up',
    timeBase: 'Seconds from start of example',
    paths: [
      { id: 'Mobile pass', quality: 'estimated', note: 'Illustrative path only.', samples },
      { id: 'Return pass', quality: 'estimated', note: 'Second illustrative path.', samples: returnPass },
    ],
    stations: [-7, 0, 7].map((x, i) => ({
      id: 'Station ' + (i + 1),
      quality: 'measured',
      note: 'Illustrates a registered fixed position.',
      xyz: [x, -5.75, 1.75],
      time: i * 12 + 4,
    })),
    occlusion: { origin: [-0.25, -0.25, 0], size: 0.5, cells },
  }
}
