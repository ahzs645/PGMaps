import { stemFields, stemDefinition } from '../stems/assessment'
import type { FeatureCollection } from 'geojson'
import { strToU8, zipSync } from 'fflate'
import { albersToLngLat } from '@/lib/geo/bcAlbers'
import { META_CHM_CREDIT } from '@/lib/forestry/canopy/metaChm'
import { area, lonLat, type Shape } from './grid'
import { fhopsFiles } from './pgmaps-fhops'
import { speciesLabel, type Summary } from './model'
import type { Cell, Tree, Inventory } from './inventory'
import { beyondMassFit, calculator, massModel, sumMass, type Mass } from './biomass'
import type { profile } from './terrain'

import { availableSearch, searches, type Candidate, type Search } from './recovery'
export function reviewRow(p: Candidate, method: Search): Row {
  const [lon, lat] = albersToLngLat(...p.xy)
  return {
    id: p.key,
    cell: p.cell,
    method: searches[method],
    evidence: p.evidence,
    'Height m': p.h,
    'Support pixels': p.support,
    'Detached pixels above': p.evidence === 'Shoulder' ? null : p.above,
    status: 'Unverified · excluded from totals',
    lon,
    lat,
  }
}
export type Row = Record<string, string | number | null>
export function metrics(s: Summary | null) {
  const m = s?.values
  return {
    TOT_STEM_GT_10m: m?.stems ?? null,
    SPH_GT_10m: m?.sph ?? null,
    TOT_STEM_MERCH: m?.merchantable ?? null,
    SPH_MERCH: m?.merch ?? null,
    'Net total m³': m?.volume ?? null,
    GROSS_MVOL_PRED_HA: m?.gross ?? null,
    DWB_Factor: m?.retained ?? null,
    NET_MVOL_PRED_HA: m?.net ?? null,
    NET_VOL_TREE: m?.piece ?? null,
    Basal_Area_Ha: m?.basal ?? null,
    AV_DIAM: m?.dbh ?? null,
    QMD: m?.qmd ?? null,
    LoreyHt: m?.lorey ?? null,
    Top_Height: m?.top ?? null,
    MAX_HT: m?.max ?? null,
    'Suppressed/ha': m?.suppressed ?? null,
    'Unlinked/ha': m?.unlinked ?? null,
    'Unlinked suppressed/ha': m?.hidden ?? null,
  }
}
export function massFields(title: string, m: Mass | null, unit: string): Row {
  return {
    [title + ' biomass ' + unit]: m?.biomass ?? null,
    [title + ' carbon ' + unit + ' C']: m?.carbon ?? null,
    [title + ' wood ' + unit]: m?.wood ?? null,
    [title + ' bark ' + unit]: m?.bark ?? null,
    [title + ' branches ' + unit]: m?.branches ?? null,
    [title + ' foliage ' + unit]: m?.foliage ?? null,
  }
}
export function stockTotals(cs: Cell[]) {
  const trees = cs.flatMap((c) => c.trees)
  const modelHa = sum(cs, (c) => c.ha)
  const hybrid = sumMass(cs.map((c) => c.stock.hybrid))
  const mapped = sumMass(
    trees.map((t) => t.mass),
    1 / 1000,
  )
  const vriHa = sum(cs, (c) => (c.carbon !== null ? c.total : 0))
  return {
    modelHa,
    hybrid,
    mapped,
    vriHa,
    vriBio: vriHa ? sum(cs, (c) => (c.carbon != null ? c.total * c.vri!.biomass! : 0)) : null,
    vriC: vriHa ? sum(cs, (c) => (c.carbon != null ? c.total * c.carbon : 0)) : null,
    covered: sum(cs, (c) => c.stock.covered),
    outside: sum(cs, (c) => c.stock.outside),
    scored: sum(trees, (t) => Number(!!t.mass)),
    peakOutside: sum(trees, (t) => Number(!!t.mass && beyondMassFit(t.dbh, t.h))),
  }
}
export function stockFields(o: ReturnType<typeof stockTotals>): Row {
  return {
    ...massFields('Hybrid', o.hybrid, 't'),
    'Hybrid biomass t/ha': o.hybrid ? o.hybrid.biomass / o.modelHa : null,
    'Hybrid carbon t C/ha': o.hybrid ? o.hybrid.carbon / o.modelHa : null,
    'Hybrid stems with mass': o.covered,
    'Hybrid stems outside mass range': o.outside,
    ...massFields('Dots', o.mapped, 't'),
    'Dots with mass': o.scored,
    'Dots outside mass range': o.peakOutside,
    'VRI biomass t': o.vriBio,
    'VRI carbon t C': o.vriC,
    'VRI carbon area ha': o.vriHa,
  }
}
export function cellRow(c: Cell): Row {
  const v = c.vri
  return {
    id: c.id,
    stand: c.stand,
    status: c.support,
    'Area ha': c.total,
    'Observed ha': c.observed,
    'Model ha': c.ha,
    'Training range': c.summary ? (c.outside ? 'Outside' : 'Within') : null,
    Crowns: c.trees.length,
    ...metrics(c.summary),
    'ABA stems/ha': c.abaSph,
    'ABA net m³/ha': c.abaNet,
    'Cover >3 m %': c.cover,
    'Cell >3 m %': c.x.length ? 100 * c.x[0] : null,
    'Cell >10 m %': c.x.length ? 100 * c.x[1] : null,
    'P95 m': c.x[2] ?? null,
    'Mean m': c.x[3] ?? null,
    'SD m': c.x[4] ?? null,
    'Peaks/ha': c.x[5] ?? null,
    'Mean peak m': c.x[6] ?? null,
    'Mean crown m²': c.x[7] ?? null,
    'Peak SD m': c.x[8] ?? null,
    ...stockFields(stockTotals([c])),
    'Mass donor mix': speciesLabel(c.stock.mix),
    'VRI mix': speciesLabel(c.mix),
    'VRI ID': v?.id ?? null,
    'VRI fraction': c.vriFraction,
    'VRI year': v?.year ?? null,
    BEC: v?.zone ?? null,
    'VRI age': v?.age ?? null,
    'VRI height m': v?.height ?? null,
    'VRI closure %': v?.closure ?? null,
    'VRI live/ha': v?.live ?? null,
    'VRI dead/ha': v?.dead ?? null,
    'VRI BA m²/ha': v?.basal ?? null,
    'VRI biomass t/ha': v?.biomass ?? null,
    'Carbon t C/ha': c.carbon,
    'Winter screen': c.winter,
  }
}
export function treeRow(t: Tree): Row {
  const [lon, lat] = albersToLngLat(...t.xy)
  return {
    id: t.key,
    cell: t.cell,
    'Height m': t.h,
    'Crown m²': t.area,
    'Width m': Math.sqrt((4 * t.area) / Math.PI),
    'DBH cm': t.dbh,
    ...stemFields(t.stem),
    entered_dbh_cm: t.observations.dbh_cm,
    recent_lean: t.observations.recentLean ? 'Observed' : null,
    root_movement: t.observations.rootMovement ? 'Observed' : null,
    stem_damage: t.observations.damage ? 'Observed' : null,
    exposed_target: t.observations.target ? 'Observed' : null,
    ...massFields('Tree', t.mass, 'kg'),
    'Mass range': t.mass ? (beyondMassFit(t.dbh, t.h) ? 'Outside' : 'Within') : null,
    'DBH range': t.extrapolated ? 'Outside' : 'Within',
    'Species proxy': t.species,
    BEC: t.zone,
    'Whole m³': t.cut?.wholeStemM3 ?? null,
    'Gross merch m³': t.cut?.merchantableM3 ?? null,
    'Paid m³': t.cut?.paid ?? null,
    'Trim m³': t.cut?.trim ?? null,
    'Residual m³': t.cut?.residual ?? null,
    'Non-merch m³': t.cut?.nonMerchantable ?? null,
    Logs: t.cut?.logs.length ?? null,
    CAD: t.cut?.cad ?? null,
    lon,
    lat,
  }
}
export function productRows(input: { species: string; weight: number; cut: Tree['cut'] }[]) {
  const rows = new Map<
    string,
    {
      species: string
      sort: string
      length: number
      topBand: number
      logs: number
      paid: number
      trim: number
      cad: number
    }
  >()
  for (const { species, weight, cut } of input)
    for (const log of cut?.logs ?? []) {
      const topBand = 2 * Math.floor(log.smallEndCm / 2)
      const id = [species, log.sort, log.lengthM, topBand].join('/')
      const r = rows.get(id) ?? {
        species,
        sort: log.sort,
        length: log.lengthM,
        topBand,
        logs: 0,
        paid: 0,
        trim: 0,
        cad: 0,
      }
      r.logs += weight
      r.paid += weight * log.m3
      r.trim += weight * log.trimM3
      r.cad += weight * log.cad
      rows.set(id, r)
    }
  return Array.from(rows.values()).sort(
    (a, b) => a.species.localeCompare(b.species) || b.length - a.length || a.topBand - b.topBand,
  )
}
export const sum = <T>(items: T[], fn: (x: T) => number) => items.reduce((a, x) => a + fn(x), 0)
export function overview(cs: Cell[]) {
  const trees = cs.flatMap((c) => c.trees)
  const ha = sum(cs, (c) => c.ha)
  const stock = stockTotals(cs)
  return {
    trees,
    ha,
    observed: sum(cs, (c) => c.observed),
    total: sum(cs, (c) => c.total),
    flagged: sum(cs, (c) => (c.outside ? c.ha : 0)),
    cut: trees.filter((t) => t.cut).length,
    paid: sum(trees, (t) => t.cut?.paid ?? 0),
    logs: sum(trees, (t) => t.cut?.logs.length ?? 0),
    cad: sum(trees, (t) => t.cut?.cad ?? 0),
    net: sum(cs, (c) => c.summary?.values.volume ?? 0),
    count: sum(cs, (c) => c.summary?.values.stems ?? 0),
    merchantable: sum(cs, (c) => c.summary?.values.merchantable ?? 0),
    suppressed: sum(cs, (c) => (c.summary?.values.suppressed ?? 0) * c.ha),
    stock,
    carbonHa: stock.vriHa,
    carbon: stock.vriC ?? 0,
  }
}
export function standRows(data: Inventory): Row[] {
  return data.stands.map((g) => {
    const o = overview(data.cells.filter((c) => c.stand === g.id))
    return {
      id: g.id,
      'Area ha': area(g.shape) / 10000,
      'Model ha': o.ha,
      'Outside ha': o.flagged,
      Crowns: o.trees.length,
      ...metrics(g.summary),
      ...stockFields(o.stock),
      'Candidate logs': o.logs,
      'Paid m³': o.paid,
      CAD: o.cut ? o.cad : null,
    }
  })
}
const csv = (rows: Row[]) => {
  const headers = Object.keys(rows[0] ?? {})
  const field = (v: Row[string]) =>
    typeof v === 'number'
      ? String(v)
      : '"' +
        String(v ?? '')
          .replace(/^[\s]*[=+@-]/, "'$&")
          .replace(/"/g, '""') +
        '"'
  return [headers.map(field).join(','), ...rows.map((r) => headers.map((h) => field(r[h])).join(','))].join('\r\n')
}
export function geo(shape: Shape, properties: Record<string, string | number | boolean | null>) {
  return {
    type: 'Feature' as const,
    geometry: { type: 'MultiPolygon' as const, coordinates: lonLat(shape) },
    properties,
  }
}
export function collection(features: FeatureCollection['features']): FeatureCollection {
  return { type: 'FeatureCollection', features }
}
export function archive(
  data: Inventory,
  route: ReturnType<typeof profile>,
  path: Shape[0][0],
  method: Search = availableSearch(data.review),
) {
  const files: Record<string, Uint8Array> = {}
  const table = (name: string, rows: Row[]) => {
    files[name + '.csv'] = strToU8(csv(rows))
  }
  const json = (name: string, value: unknown) => {
    files[name] = strToU8(JSON.stringify(value))
  }
  const { cells, stands, property, settings, s } = data
  const o = overview(cells),
    trees = o.trees,
    sr = standRows(data)
  const models = [{ id: 'Property', summary: property }, ...stands, ...cells]
  table('property', [
    {
      ...metrics(property),
      'Requested ha': o.total,
      'Observed ha': o.observed,
      'Model ha': o.ha,
      'Outside ha': o.flagged,
      ...stockFields(o.stock),
      'Carbon t': o.carbonHa ? o.carbon : null,
      'Carbon ha': o.carbonHa,
    },
  ])
  table('cells', cells.map(cellRow))
  table('stands', sr)
  table('crowns', trees.map(treeRow))
  table(
    'height-classes',
    models.flatMap(({ id, summary }) => (summary?.classes ?? []).map((c) => ({ id, ...c }))),
  )
  table(
    'height-cohorts',
    models.flatMap(({ id, summary }) =>
      (summary?.cohorts ?? []).flatMap((c) =>
        Object.entries(c.mix).map(([species, pct]) => ({ id, from: c.lo, to: c.hi, stems: c.count, species, pct })),
      ),
    ),
  )
  table(
    'candidate-logs',
    trees.flatMap((t) => (t.cut?.logs ?? []).map((log) => ({ id: t.key, cell: t.cell, species: t.species, ...log }))),
  )
  table('candidate-sorts', productRows(trees.map((t) => ({ ...t, weight: 1 }))))
  table('reconstructed-sorts', productRows(data.reconstructed))
  table(
    'reconstructed-cuts',
    data.reconstructed.map(({ cut, ...row }) => ({
      ...row,
      logs: cut ? cut.logs.length * row.weight : null,
      paid: cut ? cut.paid * row.weight : null,
      trim: cut ? cut.trim * row.weight : null,
      residual: cut ? cut.residual * row.weight : null,
      cad: cut ? cut.cad * row.weight : null,
    })),
  )
  json('property.geojson', geo(data.shape, { ...stockFields(o.stock), 'Model ha': o.ha }))
  json('cells.geojson', collection(cells.map((c) => geo(c.shape, cellRow(c)))))
  json('stands.geojson', collection(stands.map((g, i) => geo(g.shape, sr[i]))))
  json(
    'treetops.geojson',
    collection(
      trees.map((t) => ({
        type: 'Feature',
        properties: treeRow(t),
        geometry: { type: 'Point', coordinates: albersToLngLat(...t.xy) },
      })),
    ),
  )
  json(
    'crowns.geojson',
    collection(
      trees.map((t) => ({
        type: 'Feature',
        properties: treeRow(t),
        geometry: { type: 'MultiLineString', coordinates: lonLat([t.outline])[0] },
      })),
    ),
  )
  if (route.rows.length) {
    table('profile', route.rows)
    json('route.geojson', { type: 'LineString', coordinates: path })
  }
  const review = data.review[method]
  if (review) {
    const rows = review.map((p) => reviewRow(p, method))
    table('review', rows)
    json(
      'review.geojson',
      collection(
        rows.map((r) => ({
          type: 'Feature',
          geometry: { type: 'Point', coordinates: [Number(r.lon), Number(r.lat)] },
          properties: r,
        })),
      ),
    )
  }
  json('run.json', {
    stems: stemDefinition,
    review: review
      ? {
          method: searches[method],
          extra: review.length,
          returns: data.s.echoes?.returns ?? null,
          rule: 'One review set only. Excluded from all inventory and timber totals. No physical stem ID.',
        }
      : null,
    settings,
    sources: s.sources,
    estimated: s.estimated,
    massModel,
    calculator,
    model: 'BC 130 plots / ExtraTrees 160',
    crs: 'EPSG:3005, vector exports WGS84',
    credit: [
      'Contains information licensed under the Open Government Licence – British Columbia.',
      ...(s.estimated ? [META_CHM_CREDIT] : []),
    ],
    notes: [
      'Research scenario. Counts and volumes apply on model ha only.',
      'Crown IDs are local to the raster. Species use stand proxies or an override.',
      'Candidate and reconstructed cuts are alternatives. Top band is the lower 2 cm edge. CAD is gross scenario value.',
      'Height bins use inclusive lower edges. The last includes 48 m and above. Cohorts start at the tallest height.',
      'Hybrid, dots and VRI are alternative estimates. Never add the totals. Carbon t, Carbon ha and Carbon t C/ha remain VRI fields.',
      'Hybrid uses weighted live donor stems taller than 10 m. Unsupported species are excluded, including KC. Rates use model hectares.',
      'Dots use peak height, fitted DBH and the supported donor mix for their cell. Species proxy is for taper only. No suppressed stem is positioned.',
      'Aboveground dry mass comprises wood, bark, branches and foliage. Multiply by settings.carbon for elemental carbon. Mass fit bounds are DBH 5–115 cm and height 10–50 m.',
      'VRI uses component sums with majority coverage. Cover screen thresholds are assumptions.',
    ],
  })
  Object.assign(files, fhopsFiles(data))
  return new Blob([new Uint8Array(zipSync(files, { level: 3 }))], { type: 'application/zip' })
}
