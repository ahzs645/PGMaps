import type { Mix } from './grid'
import type { Peak } from './crowns'

type Stem = [height: number, dbh: number, species: string, merchantable: number]
interface Donor {
  ha: number
  features: number[]
  totals: number[]
  stems: Stem[]
}
export interface Forest {
  donors: Donor[]
  trees: number[][][]
  sd: number[]
  min: number[]
  max: number[]
  diameter: number[]
  limits: number[]
}
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0)
const mean = (xs: number[]) => sum(xs) / Math.max(1, xs.length)
function sd(xs: number[], m: number) {
  return Math.sqrt(mean(xs.map((v) => (v - m) ** 2)))
}
export function features(z: number[], peaks: Peak[]) {
  const m = mean(z),
    h = peaks.map((p) => p.h),
    hm = mean(h)
  z.sort((a, b) => a - b)
  const i = 0.95 * (z.length - 1),
    f = i % 1
  return [
    z.filter((v) => v > 3).length / z.length,
    z.filter((v) => v > 10).length / z.length,
    z[Math.floor(i)] * (1 - f) + z[Math.ceil(i)] * f,
    m,
    sd(z, m),
    peaks.length / 0.04,
    hm,
    mean(peaks.map((p) => p.area)),
    sd(h, hm),
  ]
}
export function diameter(model: Pick<Forest, 'diameter' | 'limits'>, p: Pick<Peak, 'h' | 'area'>) {
  const [a, b, c, smear] = model.diameter,
    [lo, hi, small, big] = model.limits
  return {
    dbh: Math.exp(a + b * Math.log(p.h) + c * Math.log(Math.sqrt((4 * p.area) / Math.PI))) * smear,
    extrapolated: p.h < lo || p.h > hi || p.area < small || p.area > big,
  }
}
export function predict(f: Forest, x: number[]) {
  const weights = new Float64Array(f.donors.length)
  for (const tree of f.trees) {
    let n = 0
    while (tree[n][0] >= 0) {
      const [j, t, right] = tree[n]
      n = Math.fround(x[j]) <= t ? n + 1 : right
    }
    const leaf = tree[n]
    for (let k = 1; k < leaf.length; k++) weights[leaf[k]] += 1 / (f.trees.length * (leaf.length - 1))
  }
  const nearest = f.donors
    .map((d) => {
      const dist = Math.sqrt(
        sum([1, 2, 1.5, 1, 1].map((v, i) => ((v * (d.features[i] - x[i])) / Math.max(f.sd[i], 1e-6)) ** 2)),
      )
      return { d, w: 1 / (dist + 0.05) ** 2 }
    })
    .sort((a, b) => b.w - a.w)
    .slice(0, 4)
  const aba = (k: number) => sum(nearest.map(({ d, w }) => d.totals[k] * w)) / sum(nearest.map(({ w }) => w))
  return { weights, abaSph: aba(0), abaNet: aba(4), outside: x.some((v, i) => v < f.min[i] || v > f.max[i]) }
}
export function speciesLabel(mix: Mix) {
  return Object.entries(mix)
    .filter(([, p]) => p > 0)
    .sort((a, b) => b[1] - a[1])
    .map(([k, v]) => k + ' ' + v.toFixed(1) + '%')
    .join(' · ')
}
export function leader(mix: Mix) {
  return Object.keys(mix).sort((a, b) => mix[b] - mix[a])[0] ?? ''
}
export const ratio = (x: number, y: number) => (y > 0 ? x / y : null)
export interface Weighted {
  weights: Float64Array
  ha: number
}
export function combine(f: Forest, cells: Weighted[]) {
  const weights = new Float64Array(f.donors.length)
  const ha = sum(cells.map((c) => c.ha))
  for (const c of cells)
    c.weights.forEach((w, j) => {
      weights[j] += (w * c.ha) / ha
    })
  return { weights, ha }
}
export function summary(f: Forest, { weights, ha }: Weighted) {
  const totals = new Float64Array(8)
  const classes = Array.from({ length: 20 }, (_, i) => ({ lo: 10 + i * 2, count: 0, diameter: 0, height: 0 }))
  const list: { h: number; d: number; sp: string; w: number; m: number }[] = []
  let d1 = 0,
    d2 = 0,
    bh = 0,
    max = 0
  weights.forEach((weight, i) => {
    if (!weight) return
    const donor = f.donors[i],
      w = weight / donor.ha
    donor.totals.forEach((v, j) => {
      totals[j] += v * weight
    })
    for (const [h, d, sp, m] of donor.stems) {
      list.push({ h, d, sp, w, m })
      d1 += w * d
      d2 += w * d * d
      bh += w * d * d * h
      max = Math.max(h, max)
      if (!m) continue
      const c = classes[Math.min(19, Math.floor((h - 10) / 2))]
      c.count += w * ha
      c.diameter += w * d * ha
      c.height += w * h * ha
    }
  })
  const [sph, merch, basal, gross, net, suppressed, unlinked, hidden] = totals
  let height = 0,
    top = 0
  for (const { h, w } of list.sort((a, b) => b.d - a.d)) {
    const n = Math.min(w, 100 - top)
    height += h * n
    top += n
    if (top >= 100) break
  }
  const cohorts = [0, 0.2, 0.5].map((lo, i) => ({ lo, hi: [0.2, 0.5, 1][i], mix: {} as Mix, count: 0 }))
  list.sort((a, b) => b.h - a.h)
  // Height ties share class boundaries fractionally to avoid systematic species bias.
  let before = 0
  for (let i = 0; i < list.length; ) {
    let j = i,
      n = 0
    while (j < list.length && list[j].h === list[i].h) {
      n += list[j].w * list[j].m
      j++
    }
    if (n > 0)
      for (const c of cohorts) {
        const part = Math.max(0, Math.min(before + n, c.hi * merch) - Math.max(before, c.lo * merch))
        if (part <= 1e-10) continue
        c.count += part * ha
        for (let k = i; k < j; k++) {
          const { sp, w, m } = list[k]
          if (m) c.mix[sp] = (c.mix[sp] ?? 0) + (100 * w * part) / n / ((c.hi - c.lo) * merch)
        }
      }
    before += n
    i = j
  }
  return {
    classes: classes.map((c) => ({
      lo: c.lo,
      height: ratio(c.height, c.count),
      count: c.count,
      sph: c.count / ha,
      dbh: ratio(c.diameter, c.count),
    })),
    cohorts,
    values: {
      sph,
      stems: sph * ha,
      merch,
      merchantable: merch * ha,
      basal,
      gross,
      net,
      volume: net * ha,
      retained: ratio(net, gross),
      piece: ratio(net, merch),
      suppressed,
      unlinked,
      hidden,
      dbh: ratio(d1, sph),
      qmd: sph ? Math.sqrt(d2 / sph) : null,
      lorey: ratio(bh, d2),
      top: ratio(height, top),
      max: max || null,
    },
  }
}
export type Summary = ReturnType<typeof summary>
