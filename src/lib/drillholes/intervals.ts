/**
 * Arithmetic on depth intervals. Free of DOM access.
 *
 * Provenance: the features here and in `checks.ts` and `geometry.ts` were chosen from a
 * plain-language review of Baselode (GPL-3.0). They are written from the rules in
 * docs/drillhole-explorer.md, without its code.
 */
export interface Span {
  from: number
  to: number
}
export interface Sample extends Span {
  /** Parts per million; 0 is not detected. */
  value: number
}
export interface GradeInterval extends Span {
  /** Length-weighted average, parts per million. */
  grade: number
  highest: number
  /** The depth of the highest sample's middle. */
  peak: number
}

/** Depths are stored to the centimetre, many converted from feet: closer than this is touching. */
export const TOUCHING_M = 0.05
/** Low-grade rock an interval may cross to join two good stretches. */
export const BRIDGE_M = 3

const byDepth = (a: Span, b: Span) => a.from - b.from || a.to - b.to

/** The stretches of 0 to `length` that no interval covers. */
export function uncovered(spans: readonly Span[], length: number, tolerance = TOUCHING_M): Span[] {
  const gaps: Span[] = []
  let covered = 0
  for (const { from, to } of [...spans].sort(byDepth)) {
    if (from - covered > tolerance) gaps.push({ from: covered, to: Math.min(from, length) })
    covered = Math.max(covered, to)
  }
  if (length - covered > tolerance) gaps.push({ from: covered, to: length })
  return gaps
}

/** The stretches that more than one interval covers, joined where they touch. */
export function overlaps(spans: readonly Span[], tolerance = TOUCHING_M): Span[] {
  const found: Span[] = []
  let covered = -Infinity
  for (const { from, to } of [...spans].sort(byDepth)) {
    const end = Math.min(covered, to)
    if (end - from > tolerance) {
      const last = found.at(-1)
      if (last && from <= last.to) last.to = Math.max(last.to, end)
      else found.push({ from, to: end })
    }
    covered = Math.max(covered, to)
  }
  return found
}

/**
 * Samples with no depth counted twice. Where samples overlap, the shortest speaks for the depth, as
 * the closer look; equally short ones are averaged.
 */
export function withoutOverlaps(samples: readonly Sample[]): Sample[] {
  const sorted = samples.filter(({ from, to }) => to > from).sort(byDepth)
  if (sorted.every(({ from }, index) => index === 0 || from >= sorted[index - 1].to)) return sorted
  const depths = [...new Set(sorted.flatMap(({ from, to }) => [from, to]))].sort((a, b) => a - b)
  const flat: Sample[] = []
  let next = 0
  let open: Sample[] = []
  for (let index = 0; index + 1 < depths.length; index++) {
    const from = depths[index]
    const to = depths[index + 1]
    while (next < sorted.length && sorted[next].from <= from) open.push(sorted[next++])
    open = open.filter((sample) => sample.to > from)
    if (!open.length) continue
    const shortest = Math.min(...open.map((sample) => sample.to - sample.from))
    const closest = open.filter((sample) => sample.to - sample.from <= shortest + TOUCHING_M)
    flat.push({ from, to, value: closest.reduce((sum, { value }) => sum + value, 0) / closest.length })
  }
  return flat
}

interface Stretch extends Span {
  length: number
  /** Grade times length. */
  metal: number
  highest: number
  peak: number
}
const join = (a: Stretch, b: Stretch): Stretch => ({
  from: a.from,
  to: b.to,
  length: a.length + b.length,
  metal: a.metal + b.metal,
  highest: Math.max(a.highest, b.highest),
  peak: a.highest >= b.highest ? a.peak : b.peak,
})

/**
 * Stretches averaging at least `cutoff`, the most metal (grade times length) first. Two stretches at
 * or above the cut-off join across up to `BRIDGE_M` of lower samples while the whole still averages
 * the cut-off. Nothing joins across a depth that was not assayed.
 */
export function bestIntervals(samples: readonly Sample[], cutoff: number): GradeInterval[] {
  const found: Stretch[] = []
  /** The last good stretch and the lower samples since, while a join is still possible. */
  let good: Stretch | null = null
  let low: Stretch | null = null
  let end = -Infinity
  for (const { from, to, value } of withoutOverlaps(samples)) {
    const length = to - from
    const sample = { from, to, length, metal: value * length, highest: value, peak: (from + to) / 2 }
    if (from - end > TOUCHING_M) {
      if (good) found.push(good)
      good = low = null
    }
    end = to
    if (value < cutoff) {
      if (good) low = low ? join(low, sample) : sample
      continue
    }
    if (good) {
      const whole: Stretch = join(low ? join(good, low) : good, sample)
      if ((low?.length ?? 0) <= BRIDGE_M && whole.metal >= cutoff * whole.length) good = whole
      else {
        found.push(good)
        good = sample
      }
    } else good = sample
    low = null
  }
  if (good) found.push(good)
  return found
    .sort((a, b) => b.metal - a.metal)
    .map(({ from, to, length, metal, highest, peak }) => ({ from, to, grade: metal / length, highest, peak }))
}

/**
 * The cut-offs worth offering for a hole: each reached by a sample, and each giving intervals of its
 * own. Empty when no sample reaches the lowest.
 */
export function usefulCutoffs(samples: readonly Sample[], cutoffs: readonly number[]): number[] {
  const seen = new Set<string>()
  return cutoffs.filter((cutoff) => {
    const found = bestIntervals(samples, cutoff)
    const same = JSON.stringify(found)
    if (!found.length || seen.has(same)) return false
    seen.add(same)
    return true
  })
}

/**
 * Two logs of one hole as one: each stretch of `spans` cut where the samples change, with the grade
 * there, or null where nothing was assayed. Assayed depths no span covers come with a null span.
 */
export function withGrades<T extends Span>(
  spans: readonly T[],
  samples: readonly Sample[],
): { from: number; to: number; span: T | null; value: number | null }[] {
  const flat = withoutOverlaps(samples)
  const parts: { from: number; to: number; span: T | null; value: number | null }[] = []
  const cut = (span: Span, owner: T | null) => {
    let at = span.from
    for (const { from, to, value } of flat) {
      if (to <= at) continue
      if (from >= span.to) break
      if (from > at) parts.push({ from: at, to: from, span: owner, value: null })
      const start = Math.max(at, from)
      at = Math.min(to, span.to)
      parts.push({ from: start, to: at, span: owner, value })
    }
    if (at < span.to) parts.push({ from: at, to: span.to, span: owner, value: null })
  }
  for (const span of spans) cut(span, span)
  const end = flat.at(-1)?.to ?? 0
  for (const gap of uncovered(spans, end)) cut(gap, null)
  return parts.filter(({ span, value }) => span || value !== null)
}
