/**
 * Field plots in the area: measured trees compiled to plot volume with BC taper equations, or plot
 * volumes given directly, and the area total they support. Two estimators, both design-based for a
 * probability sample of the area (simple random or systematic with a random start; other designs
 * need their own weights):
 *
 * - **Plot mean**: total = area × mean plot m³/ha, SE = area × s / √n.
 * - **Map corrected by plots** (model-assisted difference estimator): total = area × (map mean over
 *   the area + mean of plot − map at the plots), SE = area × s(differences) / √n. The map and the
 *   plots must measure the same quantity.
 *
 * Neither corrects for a sample that was not laid out at random. DOM and network free.
 */
import type { Shape } from '@/lib/geo/albersOverlay'
import { box, contains } from './compare'
import { treeVolume, treeVolumeProblem, taperSpecies, type TreeVolume } from './taper/treeVolume'
import type { VolumeEstimate, VolumeQuantity, VolumeUncertainty } from './types'
import type { VriPieceResult } from './vriArea'

export interface FieldTree {
  plot: string
  species: string
  dbhCm: number
  heightM: number | null
  /** False for a dead tree. */
  live: boolean
  /** BEC zone; the page's zone when blank. */
  bec?: string
  lonLat?: [number, number] | null
  /**
   * Trees per hectare this tree stands for, when the file gives it (FAIB's `PHF_TREE`): nested
   * subplots and plot weights then count as their design says. Else the plot design sets it.
   */
  perHa?: number | null
  /** True when the height came from the file's own height–diameter curve, not a measurement. */
  heightEstimated?: boolean
}

/** A Curtis height–diameter curve, ln(H − 1.3) = a + b / DBH, fitted to one group's measured trees. */
export interface HeightCurve {
  group: string
  a: number
  b: number
  n: number
}

/** The smallest number of measured trees a curve is fitted to. */
export const HEIGHT_CURVE_MIN_TREES = 5

function fitCurtis(trees: readonly FieldTree[], group: string): HeightCurve | null {
  const pts = trees.filter((t) => t.heightM !== null && t.heightM > 1.3 && t.dbhCm > 1)
  if (pts.length < HEIGHT_CURVE_MIN_TREES) return null
  const xs = pts.map((t) => 1 / t.dbhCm),
    ys = pts.map((t) => Math.log(t.heightM! - 1.3))
  const mx = xs.reduce((a, b) => a + b, 0) / xs.length,
    my = ys.reduce((a, b) => a + b, 0) / ys.length
  let sxy = 0,
    sxx = 0
  for (let i = 0; i < xs.length; i++) {
    sxy += (xs[i] - mx) * (ys[i] - my)
    sxx += (xs[i] - mx) ** 2
  }
  if (!(sxx > 0)) return null
  const b = sxy / sxx
  // Height must rise with diameter.
  if (!(b < 0)) return null
  return { group, a: my - b * mx, b, n: pts.length }
}

/**
 * Fills each missing height from a curve fitted to the file's own measured trees of the same species
 * group (or, where a group has too few, all measured trees), and marks it estimated. Trees with no
 * curve keep no height. Live and dead trees are fitted together; broken tops are not known here.
 */
export function fillHeights(trees: readonly FieldTree[]) {
  const groups = new Map<string, FieldTree[]>()
  for (const t of trees) {
    const g = taperSpecies(t.species) ?? t.species
    groups.set(g, [...(groups.get(g) ?? []), t])
  }
  const pooled = fitCurtis(trees, 'all species')
  const curves = new Map<string, HeightCurve>()
  for (const [g, list] of groups) {
    const c = fitCurtis(list, g) ?? pooled
    if (c) curves.set(g, c)
  }
  let filled = 0
  const out = trees.map((t) => {
    if (t.heightM !== null && Number.isFinite(t.heightM)) return t
    const c = curves.get(taperSpecies(t.species) ?? t.species)
    if (!c || !(t.dbhCm > 1)) return t
    filled++
    return { ...t, heightM: 1.3 + Math.exp(c.a + c.b / t.dbhCm), heightEstimated: true }
  })
  return { trees: out, filled, curves: [...new Set(curves.values())] }
}

export type PlotDesign = { kind: 'fixed'; areaHa: number } | { kind: 'prism'; baf: number }

export interface CompileOptions {
  design: PlotDesign
  /** BEC zone for trees that give none. */
  bec: string
  /** Utilization: the smallest DBH whose merchantable volume counts (cm). */
  minDbhCm: number
  topDibCm: number
  stumpM: number
}

export interface CompiledTree extends FieldTree {
  speciesGroup: string | null
  volume: TreeVolume | null
  problem: string | null
  /** Trees per hectare this tree stands for. */
  perHa: number
  merchM3ha: number
  wholeStemM3ha: number
}

export interface CompiledPlot {
  id: string
  lonLat: [number, number] | null
  trees: number
  /** Trees left without a volume (no height, no equation): the plot's volume is then too low. */
  missing: number
  merchM3ha: number
  wholeStemM3ha: number
  stemsHa: number
  basalAreaM2ha: number
}

/** Each tree's volume and expansion, and each plot's gross merchantable and whole-stem m³/ha. */
export function compileTrees(trees: readonly FieldTree[], o: CompileOptions) {
  const compiled: CompiledTree[] = trees.map((t) => {
    const bec = (t.bec || o.bec).toUpperCase()
    const height = t.heightM ?? NaN
    const problem = treeVolumeProblem({ species: t.species, bec, dbhCm: t.dbhCm, heightM: height })
    const g = (Math.PI * t.dbhCm ** 2) / 40_000
    const perHa =
      t.perHa != null && t.perHa > 0
        ? t.perHa
        : o.design.kind === 'fixed'
          ? 1 / o.design.areaHa
          : g > 0
            ? o.design.baf / g
            : 0
    const volume = problem
      ? null
      : treeVolume({ species: t.species, bec, dbhCm: t.dbhCm, heightM: height, stumpM: o.stumpM, topDibCm: o.topDibCm })
    const merch = volume && t.live && t.dbhCm >= o.minDbhCm ? volume.merchantableM3 * perHa : 0
    return {
      ...t,
      speciesGroup: taperSpecies(t.species),
      volume,
      problem,
      perHa,
      merchM3ha: merch,
      wholeStemM3ha: volume && t.live ? volume.wholeStemM3 * perHa : 0,
    }
  })
  const plots = new Map<string, CompiledPlot>()
  for (const t of compiled) {
    const p = plots.get(t.plot) ?? {
      id: t.plot,
      lonLat: t.lonLat ?? null,
      trees: 0,
      missing: 0,
      merchM3ha: 0,
      wholeStemM3ha: 0,
      stemsHa: 0,
      basalAreaM2ha: 0,
    }
    p.trees++
    if (!p.lonLat && t.lonLat) p.lonLat = t.lonLat
    if (t.live && t.problem) p.missing++
    p.merchM3ha += t.merchM3ha
    p.wholeStemM3ha += t.wholeStemM3ha
    if (t.live) {
      p.stemsHa += t.perHa
      p.basalAreaM2ha += t.perHa * ((Math.PI * t.dbhCm ** 2) / 40_000)
    }
    plots.set(t.plot, p)
  }
  return { trees: compiled, plots: [...plots.values()] }
}

/** Student's t, two-sided 95%, for `df` degrees of freedom. */
export function t95(df: number) {
  const table = [
    12.706, 4.303, 3.182, 2.776, 2.571, 2.447, 2.365, 2.306, 2.262, 2.228, 2.201, 2.179, 2.16, 2.145, 2.131, 2.12, 2.11,
    2.101, 2.093, 2.086, 2.08, 2.074, 2.069, 2.064, 2.06, 2.056, 2.052, 2.048, 2.045, 2.042,
  ]
  if (df < 1) return NaN
  if (df <= 30) return table[df - 1]
  return 1.96 + 2.5 / df // within 0.003 of the exact value above 30
}

const meanSd = (xs: readonly number[]) => {
  const m = xs.reduce((s, x) => s + x, 0) / xs.length
  const v = xs.length > 1 ? xs.reduce((s, x) => s + (x - m) ** 2, 0) / (xs.length - 1) : NaN
  return { m, s: Math.sqrt(v) }
}

function uncertainty(totalM3: number, seM3: number, n: number, basis: string): VolumeUncertainty {
  const h = t95(n - 1) * seM3
  return { n, seM3, ci95: [totalM3 - h, totalM3 + h], basis }
}

export interface FieldEstimateMeta {
  label: string
  quantity: VolumeQuantity
  definition: string
  source: string
}

const SRS = 'a simple random or systematic sample of the area; no finite-population correction'

/** Area × mean plot volume, with its sampling error. Null with fewer than two plots. */
export function plotMeanEstimate(
  plotM3ha: readonly number[],
  areaHa: number,
  meta: FieldEstimateMeta,
): VolumeEstimate | null {
  if (plotM3ha.length < 2 || !(areaHa > 0)) return null
  const { m, s } = meanSd(plotM3ha)
  const total = areaHa * m
  return {
    methodId: 'field_plot_sample',
    label: meta.label,
    quantity: meta.quantity,
    definition: meta.definition,
    evidence: 'field',
    totalM3: total,
    supportedHa: areaHa,
    areaHa,
    missingHa: 0,
    excluded: [],
    partial: [`Area × mean of ${plotM3ha.length} plots. Valid only if the plots are ${SRS.split(';')[0]}.`],
    dates: [],
    source: meta.source,
    uncertainty: uncertainty(total, (areaHa * s) / Math.sqrt(plotM3ha.length), plotM3ha.length, SRS),
  }
}

export interface PairedPlot {
  m3ha: number
  /** The map's m³/ha at the plot; null where the map has no value there (the plot is then dropped). */
  map: number | null
}

/**
 * A map's total corrected by field plots: area × (map mean + mean plot − map difference). The map
 * must measure the plots' quantity and leave (almost) no ground without a value.
 */
export function mapCorrectedEstimate(
  plots: readonly PairedPlot[],
  map: VolumeEstimate,
  meta: FieldEstimateMeta,
): { estimate: VolumeEstimate | null; why: string | null } {
  if (map.quantity !== meta.quantity)
    return { estimate: null, why: `${map.label} measures a different quantity from the plots` }
  if (map.totalM3 === null || map.missingHa > 0.01 * map.areaHa)
    return { estimate: null, why: `${map.label} leaves part of the area without a value` }
  const paired = plots.filter((p): p is { m3ha: number; map: number } => p.map !== null)
  if (paired.length < 2) return { estimate: null, why: 'fewer than two plots fall where the map has a value' }
  const { m: d, s } = meanSd(paired.map((p) => p.m3ha - p.map))
  const total = map.areaHa * (map.totalM3 / map.areaHa + d)
  return {
    why: null,
    estimate: {
      methodId: 'field_map_corrected',
      label: `${map.label}, corrected by ${paired.length} field plots`,
      quantity: meta.quantity,
      definition: meta.definition,
      evidence: 'field',
      totalM3: total,
      supportedHa: map.areaHa,
      areaHa: map.areaHa,
      missingHa: 0,
      excluded: [],
      partial: [
        `Map mean ${(map.totalM3 / map.areaHa).toFixed(1)} m³/ha plus the plots' mean difference ${d >= 0 ? '+' : ''}${d.toFixed(1)} m³/ha.`,
        ...(paired.length < plots.length
          ? [`${plots.length - paired.length} plots fall where the map has no value.`]
          : []),
      ],
      dates: map.dates,
      source: `${meta.source}; ${map.source}`,
      uncertainty: uncertainty(
        total,
        (map.areaHa * s) / Math.sqrt(paired.length),
        paired.length,
        `${SRS}; model-assisted difference estimator`,
      ),
    },
  }
}

/**
 * The VRI map's m³/ha at a point under the same rules as its estimate: the piece's density, 0 on
 * ground the rules leave out (non-treed, too young), null where the inventory has no value or no
 * piece lies under the point.
 */
export function vriValueAt(pieces: readonly VriPieceResult[], lonLat: [number, number]): number | null {
  const [x, y] = lonLat
  for (const p of pieces) {
    const [w, s, e, n] = box(p.geometry)
    if (x < w || x > e || y < s || y > n || !contains(p.geometry, x, y)) continue
    if (p.result.density !== null) return p.result.density
    return /Non-treed|Excluded by age/.test(p.result.status) ? 0 : null
  }
  return null
}

/** Plots whose location lies inside the area; plots without one are kept (their place is unknown). */
export function plotsInside<T extends { lonLat: [number, number] | null }>(plots: readonly T[], shape: Shape) {
  return plots.filter((p) => !p.lonLat || contains(shape, p.lonLat[0], p.lonLat[1]))
}
