// Simulated cross-track sweeps across a 64 × 16 m flat plot. Every ray goes
// through the known origin [32, y, 60]. Only the returns enter the estimator.
export function example() {
  const rows = []
  let state = 19
  const random = () => {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0
    return state / 4294967296
  }
  const trees = [
    [5, 7, 14, 3.5],
    [10, 10, 21, 4],
    [16, 7, 11, 3],
    [21, 8, 24, 5],
    [25, 10, 16, 3],
    [29, 7, 12, 3],
    [36, 9, 20, 4],
    [43, 7, 25, 5],
    [49, 10, 14, 3],
    [54, 8, 19, 4],
    [60, 9, 10, 3],
    [14, 2, 18, 4],
    [32, 13, 23, 5],
    [50, 2, 16, 4],
    [58, 14, 24, 5],
  ]
  for (let line = 0; line < 64; line++) {
    const y = (line + 0.5) / 4
    const nearby = trees.filter(([, cy, , r]) => Math.abs(y - cy) < r)
    for (let i = 0; i < 360; i++) {
      const time = 1000 + line * 0.06 + i * 0.00001
      const x = (i + random()) * (64 / 360)
      const at = (z) => x + ((32 - x) * z) / 60
      const hits = []
      const candidates = nearby.filter(([cx, , h, r]) => cx + r >= Math.min(x, at(h)) && cx - r <= Math.max(x, at(h)))
      for (let z = 26 - random() * 0.25; z > 2; z -= 0.25) {
        if (
          !candidates.some(([cx, cy, h, r]) => {
            if (Math.abs(at(z) - cx) > r) return false
            const f = (h - z) / (h - 2)
            if (f < 0) return false
            const radius = r * Math.min(f ** 0.75, (1 - f) * 3) * (0.9 + Math.sin(z * 3) * 0.1)
            return (at(z) - cx) ** 2 + (y - cy) ** 2 < radius ** 2
          })
        )
          continue
        if (random() < 0.19) {
          hits.push(z)
          if (hits.length === 3 || random() < 0.45) break
        }
      }
      if (!hits.length || random() < 0.18) hits.push(0)
      hits.forEach((z, n) => rows.push(at(z), y, z, time, 1, 0, n + 1, hits.length, Number(z === 0)))
    }
  }
  return new Float64Array(rows)
}
