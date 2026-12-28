import { z } from 'zod'

const id = z.string().regex(/^[A-Za-z0-9_-]{1,50}$/)
const positive = z.number().nonnegative()
const ring = z
  .array(z.tuple([z.number().min(-180).max(180), z.number().min(-85).max(85)]))
  .min(4)
  .max(50000)
  .refine((v) => v[0][0] === v.at(-1)?.[0] && v[0][1] === v.at(-1)?.[1])
const polygon = z.object({ type: z.literal('Polygon'), coordinates: z.array(ring).min(1) })
const feature = z.object({ type: z.literal('Feature'), geometry: polygon, properties: z.object({ id }) })
const attributes = z.object({
  id,
  stand: id,
  valid_ha: positive.positive(),
  area_ha: positive.positive(),
  outside: z.boolean(),
  detected: positive.int(),
  SPH_GT_10m: positive,
  SPH_MERCH: positive,
  TOT_STEM_GT_10m: positive,
  TOT_STEM_MERCH: positive,
  GROSS_MVOL_PRED_HA: positive,
  NET_MVOL_PRED_HA: positive,
  DWB_Factor: positive.max(1).nullable(),
  NET_VOL_TREE: positive.nullable(),
  QMD: positive.nullable(),
  AV_DIAM: positive.nullable(),
  Basal_Area_Ha: positive,
  Top_Height: positive.nullable(),
  LoreyHt: positive.nullable(),
  MAX_HT: positive.nullable(),
  SPECIES_LABEL: z.string().max(500),
  suppressed_ha: positive,
  unlinked_ha: positive,
  unlinked_suppressed_ha: positive,
  aba_sph: positive,
  logs: positive.int(),
  cad: positive,
  paid: positive,
  trim: positive,
  residual: positive,
})
const schema = z.object({
  format: z.literal('pgmaps-hybrid-1'),
  calibration: z
    .object({
      plots: z.number().int().positive(),
      links: z.number().int().positive(),
      method: z.enum(['Forest', 'Structure']),
    })
    .optional(),
  cells: z
    .array(feature.extend({ properties: attributes }))
    .min(1)
    .max(10000),
  stands: z.array(feature).min(1).max(10000),
})
export type HybridCell = z.infer<typeof attributes>
export type HybridData = ReturnType<typeof parseHybrid>
export function parseHybrid(text: string) {
  const v = schema.safeParse(JSON.parse(text))
  if (!v.success) throw Error('Choose a PGMaps hybrid inventory file with WGS84 hexagons and stands.')
  const { cells, stands } = v.data
  const standIds = new Set(stands.map((s) => s.properties.id))
  const keys = new Set<string>()
  const bounds: [number, number, number, number] = [180, 90, -180, -90]
  const close = (a: number, b: number) => Math.abs(a - b) <= 0.0001
  for (const f of cells) {
    const p = f.properties
    if (
      keys.has(p.id) ||
      !standIds.has(p.stand) ||
      p.valid_ha > p.area_ha ||
      (p.SPH_MERCH > p.SPH_GT_10m && !close(p.SPH_MERCH, p.SPH_GT_10m)) ||
      !close(p.SPH_GT_10m * p.valid_ha, p.TOT_STEM_GT_10m) ||
      !close(p.SPH_MERCH * p.valid_ha, p.TOT_STEM_MERCH) ||
      (p.GROSS_MVOL_PRED_HA > 0 && p.DWB_Factor === null) ||
      !close(p.GROSS_MVOL_PRED_HA * (p.DWB_Factor ?? 0), p.NET_MVOL_PRED_HA) ||
      (p.SPH_MERCH === 0) !== (p.NET_VOL_TREE === null) ||
      !close(p.SPH_MERCH * (p.NET_VOL_TREE ?? 0), p.NET_MVOL_PRED_HA)
    )
      throw Error('Check cell IDs, stand membership, hectares, stem counts and volume arithmetic.')
    keys.add(p.id)
    for (const [x, y] of f.geometry.coordinates[0]) {
      bounds[0] = Math.min(x, bounds[0])
      bounds[1] = Math.min(y, bounds[1])
      bounds[2] = Math.max(x, bounds[2])
      bounds[3] = Math.max(y, bounds[3])
    }
  }
  if (
    standIds.size !== stands.length ||
    new Set(cells.map((c) => c.properties.stand)).size !== stands.length ||
    bounds[0] >= bounds[2] ||
    bounds[1] >= bounds[3]
  )
    throw Error('Check stand IDs and extent.')
  return { cells, stands, bounds, calibration: v.data.calibration }
}

// Cell densities are over valid hectares. Missing ground contributes neither stems nor volume.
export function standSummary(cells: HybridData['cells'], id: string) {
  let area = 0,
    valid = 0,
    total = 0,
    net = 0,
    flagged = 0,
    count = 0
  for (const { properties: p } of cells) {
    if (p.stand !== id) continue
    area += p.area_ha
    valid += p.valid_ha
    total += p.TOT_STEM_GT_10m
    net += p.NET_MVOL_PRED_HA * p.valid_ha
    if (p.outside) flagged += p.valid_ha
    count++
  }
  return { count, area, valid, total, net, flagged }
}
const green = ['#006100', '#619900', '#C5DB00', '#FFD900', '#FF8400', '#FF2600']
const blue = ['#2892C7', '#8CB8A4', '#D7E37D', '#FCCF51', '#F77A2D', '#E81515']
export const themes = [
  { key: 'outside', title: 'Calibration range', breaks: [0], palette: ['#13745c', '#d97706'] },
  { key: 'SPH_MERCH', title: 'Merchantable stems/ha', breaks: [250, 500, 750, 1000, 1250], palette: blue },
  { key: 'NET_MVOL_PRED_HA', title: 'Net volume (m³/ha)', breaks: [100, 200, 300, 400, 500], palette: green },
  { key: 'Basal_Area_Ha', title: 'Basal area (m²/ha)', breaks: [10, 25, 40, 55, 70], palette: green },
  { key: 'NET_VOL_TREE', title: 'Net piece (m³/tree)', breaks: [0.2, 0.4, 0.6, 1, 2], palette: green },
  { key: 'Top_Height', title: 'Top height (m)', breaks: [5, 10, 15, 20, 25], palette: green },
  { key: 'SPH_GT_10m', title: 'Stems over 10 m/ha', breaks: [250, 500, 750, 1000, 1500], palette: blue },
  { key: 'suppressed_ha', title: 'Estimated suppressed stems/ha', breaks: [10, 25, 50, 100, 200], palette: green },
  { key: 'AV_DIAM', title: 'Mean diameter (cm)', breaks: [10, 15, 20, 25, 35], palette: green },
] as const
export function colour(p: HybridCell, t: (typeof themes)[number]) {
  const x = p[t.key]
  if (x === null) return '#94a3b8'
  const i = t.breaks.findIndex((b) => Number(x) <= b)
  return t.palette[i < 0 ? t.palette.length - 1 : i]
}
