// Ported from the supplied TRACE fixtures and domain.js. Keep the v1 project
// fields so the cooperative can also open an export in the original workspace.
import { parseCsvRows } from '@/lib/parseCsv'

export const materials = ['paper', 'plastic', 'glass', 'metal'] as const
export type Material = (typeof materials)[number]
export const colors: Record<Material, string> = {
  paper: '#079b83',
  plastic: '#4279e5',
  glass: '#eda532',
  metal: '#9064d9',
}
export type Point = { lat: number; lng: number }
type NamedPoint = Point & { id: string; name: string }
export type Stop = NamedPoint & {
  material: Material
  neighborhood: string
  kind: string
  estimatedKg: number
  selected: boolean
  claimed?: boolean
  serviceMinutes: number
  independent: boolean
}
export type Quantity = { value: number; unit: 'kg' | 't' }
export type Batch = {
  id: string
  material: Material
  source: string
  date: string
  notes: string
  declared: Quantity
  received: Quantity | null
  stopId: string | null
  receiptRef: string | null
  manifest: string
  systems: string[]
  cdf: string | null
}
export type Project = {
  schemaVersion: 1
  scenarioId: string
  name: string
  date: string
  cooperative: NamedPoint
  stops: Stop[]
  batches: Batch[]
  vehicles: { id: string; name: string; capacityKg: number; color: string; enabled: boolean }[]
  buyers: (NamedPoint & {
    material: Material
    pricePerKg: number
    deliveryCost: number
    minimumKg: number
    paymentDays: number
  })[]
  settings: { roadFactor: number; speedKmh: number; costPerKm: number }
  selectedBuyerId: string
}
export const kg = (q: Quantity) => Math.round(q.value * (q.unit === 't' ? 1000 : 1) * 1000) / 1000
export const measured = (b: Batch) => (b.received === null ? null : kg(b.received))
export const difference = (b: Batch) =>
  b.received === null ? null : Math.round((kg(b.received) - kg(b.declared)) * 1000) / 1000
export const documented = (b: Batch) => b.received !== null && !!b.receiptRef
export const review = (b: Batch) => !documented(b) || (!!difference(b) && !b.notes.trim())
export const planned = (p: Project) => p.stops.filter((s) => s.selected && !p.batches.some((b) => b.stopId === s.id))
export const sum = (values: number[]) => Math.round(values.reduce((s, n) => s + n, 0) * 1000) / 1000

export function pickupStatus(p: Project, stop: Stop) {
  return p.batches.some((b) => b.stopId === stop.id) ? 'recorded' : stop.claimed ? 'claimed' : 'open'
}

export function setClaim(p: Project, id: string, claimed: boolean): Project {
  const stop = p.stops.find((s) => s.id === id)
  if (!stop || !!stop.claimed === claimed || pickupStatus(p, stop) === 'recorded') return p
  return { ...p, stops: p.stops.map((s) => (s === stop ? { ...s, claimed } : s)) }
}

export function evidenceSummary(batches: Batch[]) {
  const weights = batches.flatMap((b) => (b.received ? [kg(b.received)] : []))
  const pending = batches.filter((b) => !b.received)
  return {
    declared: sum(batches.map((b) => kg(b.declared))),
    batches: batches.length,
    received: weights.length ? sum(weights) : null,
    documented: batches.filter(documented).length,
    missing: pending.length,
    pendingKg: sum(pending.map((b) => kg(b.declared))),
    delta: weights.length ? sum(batches.flatMap((b) => difference(b) ?? [])) : null,
    review: batches.filter(review).length,
  }
}

export type Grouping = 'material' | 'day' | 'week' | 'month' | 'year'
function bucket(b: Batch, grouping: Grouping) {
  if (grouping === 'material') return b.material
  if (grouping === 'day') return b.date
  if (grouping === 'month') return b.date.slice(0, 7)
  if (grouping === 'year') return b.date.slice(0, 4)
  const monday = new Date(b.date + 'T00:00:00Z')
  monday.setUTCDate(monday.getUTCDate() - ((monday.getUTCDay() + 6) % 7))
  return monday.toISOString().slice(0, 10)
}
export function groupedEvidence(batches: Batch[], grouping: Grouping) {
  const groups = new Map<string, Batch[]>()
  for (const b of batches) {
    const key = bucket(b, grouping)
    const group = groups.get(key)
    if (group) group.push(b)
    else groups.set(key, [b])
  }
  const keys =
    grouping === 'material' ? materials.filter((key) => groups.has(key)) : [...groups.keys()].sort().reverse()
  return keys.map((key) => ({ key, ...evidenceSummary(groups.get(key)!) }))
}

export function totals(p: Project) {
  const stops = planned(p)
  return materials.map((material) => {
    const pickups = stops.filter((s) => s.material === material)
    const batches = p.batches.filter((b) => b.material === material)
    return {
      material,
      count: pickups.length,
      planned: sum(pickups.map((s) => s.estimatedKg)),
      ...evidenceSummary(batches),
    }
  })
}
export function offers(p: Project, material: Material) {
  const stock = totals(p).find((row) => row.material === material)!.received
  return p.buyers
    .filter((b) => b.material === material)
    .map((b) => {
      const gross = stock === null ? null : Math.round(stock * b.pricePerKg * 100) / 100
      return {
        ...b,
        stock,
        eligible: stock !== null && stock > 0 && stock >= b.minimumKg,
        gross,
        net: gross === null ? null : Math.round((gross - b.deliveryCost) * 100) / 100,
      }
    })
    .sort((a, b) => Number(b.eligible) - Number(a.eligible) || (b.net ?? 0) - (a.net ?? 0))
}

/** Great-circle distance in kilometres. */
export function distance(a: Point, b: Point) {
  const rad = Math.PI / 180
  const h =
    Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lng - a.lng) * rad) / 2) ** 2
  return 12742.0176 * Math.asin(Math.sqrt(Math.min(h, 1)))
}
// Keep first-fit assignments fixed across both tours. Never claim savings
// from removing a pickup or from a longer nearest-neighbour sequence.
export function plan(p: Project, optimize = true) {
  const loads = p.vehicles.filter((v) => v.enabled).map((vehicle) => ({ vehicle, load: 0, stops: [] as Stop[] }))
  const unserved: Stop[] = []
  for (const stop of planned(p)) {
    const slot = loads.find((r) => r.load + stop.estimatedKg <= r.vehicle.capacityKg + 1e-7)
    if (!slot) {
      unserved.push(stop)
      continue
    }
    slot.stops.push(stop)
    slot.load += stop.estimatedKg
  }
  const depot = p.cooperative
  const tour = (stops: Stop[]) => {
    const points = [depot, ...stops, depot]
    return points.slice(1).reduce((d, s, i) => d + distance(points[i], s), 0) * p.settings.roadFactor
  }
  const routes = loads.map(({ vehicle, load, stops }) => {
    const pool = [...stops]
    const ordered: Stop[] = []
    while (pool.length) {
      const prev = ordered[ordered.length - 1] ?? depot
      const idx = pool.reduce((i, s, j) => (distance(prev, s) < distance(prev, pool[i]) ? j : i), 0)
      ordered.push(...pool.splice(idx, 1))
    }
    const baseline = tour(stops)
    const sequence = optimize && tour(ordered) < baseline ? ordered : stops
    const km = tour(sequence)
    const minutes = (km / p.settings.speedKmh) * 60 + sum(sequence.map((s) => s.serviceMinutes))
    let elapsed = 0
    const arrivals = sequence.map((s, i) => {
      elapsed += ((distance(i ? sequence[i - 1] : depot, s) * p.settings.roadFactor) / p.settings.speedKmh) * 60
      const eta = elapsed
      elapsed += s.serviceMinutes
      return eta
    })
    return { vehicle, load, stops: sequence, km, baseline, minutes, arrivals }
  })
  const km = sum(routes.map((r) => r.km))
  return { routes, unserved, km, baseline: sum(routes.map((r) => r.baseline)), cost: km * p.settings.costPerKm }
}

// Local wall time with a common 08:00 departure. Keep a day offset for long runs.
export function clock(minutes: number) {
  const time = 8 * 60 + Math.round(minutes)
  const days = Math.floor(time / 1440)
  return (
    String(Math.floor(time / 60) % 24).padStart(2, '0') +
    ':' +
    String(time % 60).padStart(2, '0') +
    (days ? ' (+' + days + ')' : '')
  )
}

export function record(p: Project, b: Batch): Project {
  const exists = p.batches.some((old) => old.id === b.id)
  if (
    p.batches.some((old) => old.id !== b.id && (old.manifest === b.manifest || (b.stopId && old.stopId === b.stopId)))
  )
    throw Error('duplicate')
  return {
    ...p,
    stops: p.stops.map((s) => (s.id === b.stopId ? { ...s, selected: false, claimed: false } : s)),
    batches: exists ? p.batches.map((old) => (old.id === b.id ? b : old)) : [b, ...p.batches],
  }
}

export const manifestExample = `system,manifest,date,source,material,value,unit
SINIR,SP-2601,2026-11-30,Mosaic Market,paper,500,kg
SIGOR,SP-2607,2026-12-01,Oficina Norte,metal,0.18,t
SINIR,SP-2607,2026-12-01,Oficina Norte,metal,180,kg`
// In this demo template "manifest" is an agreed cross-system movement key.
// A collision with different facts must be resolved upstream, never guessed.
export function importManifests(p: Project, text: string) {
  if (text.length > 100000) throw Error('invalid')
  const [header, ...rows] = parseCsvRows(text.replace(/^\uFEFF/, ''))
  if (header?.join(',') !== manifestExample.split('\n')[0] || !rows.length || rows.length > 250) throw Error('invalid')
  const batches = p.batches.slice()
  let duplicates = 0
  for (const row of rows) {
    const [system, manifest, date, source, kind, raw, unit] = row.map((s) => s.trim())
    const material = materials.find((m) => m === kind)
    if (
      row.length !== 7 ||
      !['SIGOR', 'SINIR'].includes(system) ||
      !/^SP-[A-Z0-9-]{1,32}$/.test(manifest) ||
      !/^\d{4}-\d\d-\d\d$/.test(date) ||
      !Number.isFinite(Date.parse(date)) ||
      new Date(date).toISOString().slice(0, 10) !== date ||
      !source ||
      source.length > 120 ||
      !material ||
      !/^\d+(\.\d{1,3})?$/.test(raw) ||
      Number(raw) <= 0 ||
      Number(raw) > 1e6 ||
      (unit !== 'kg' && unit !== 't')
    )
      throw Error('invalid')
    const declared: Quantity = { value: Number(raw), unit }
    const i = batches.findIndex((b) => b.manifest === manifest)
    if (i !== -1) {
      const old = batches[i]
      if (kg(old.declared) !== kg(declared) || old.source !== source || old.date !== date || old.material !== material)
        throw Error('conflict')
      if (!old.systems.includes(system)) batches[i] = { ...old, systems: [...old.systems, system] }
      duplicates++
    } else
      batches.push({
        id: 'import-' + manifest,
        manifest,
        systems: [system],
        source,
        material,
        date,
        declared,
        stopId: null,
        received: null,
        receiptRef: null,
        cdf: null,
        notes: '',
      })
  }
  if (batches.length > 500) throw Error('invalid')
  return { project: { ...p, batches }, added: rows.length - duplicates, duplicates }
}

export function csv(rows: (string | number | null)[][]) {
  return (
    '\uFEFF' +
    rows
      .map((row) =>
        row
          .map((cell) => {
            const value = typeof cell === 'string' && /^\s*[=+@-]/.test(cell) ? "'" + cell : String(cell ?? '')
            return '"' + value.replace(/"/g, '""') + '"'
          })
          .join(','),
      )
      .join('\r\n') +
    '\r\n'
  )
}
export const publicCsv = (p: Project) =>
  csv([
    [
      'scope',
      'material',
      'planned_pickups',
      'estimated_kg',
      'declared_kg',
      'received_kg',
      'batches',
      'missing_weights',
      'with_receipt_and_weight',
      'open_reviews',
      'declared_kg_awaiting_weight',
      'paired_measured_minus_declared_kg',
    ],
    ...totals(p).map((r) => [
      'TRACE_DEMO',
      r.material,
      r.count,
      r.planned,
      r.declared,
      r.received,
      r.batches,
      r.missing,
      r.documented,
      r.review,
      r.pendingKg,
      r.delta,
    ]),
  ])
export const ledgerCsv = (p: Project) =>
  csv([
    [
      'scope',
      'date',
      'source',
      'pickup',
      'material',
      'manifest',
      'systems',
      'declared_value',
      'unit',
      'received_kg',
      'delta_kg',
      'receipt',
      'cdf',
      'notes',
    ],
    ...p.batches.map((b) => [
      'TRACE_DEMO',
      b.date,
      b.source,
      b.stopId,
      b.material,
      b.manifest,
      b.systems.join('/'),
      b.declared.value,
      b.declared.unit,
      measured(b),
      difference(b),
      b.receiptRef,
      b.cdf,
      b.notes,
    ]),
  ])
