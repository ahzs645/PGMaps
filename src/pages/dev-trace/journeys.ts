// Illustrative cases from DDC North's Brazil pilot. Route geometry is separate
// from the São Paulo project and never contributes to its inventory or exports.
import roads from './porto-alegre-routes.json'

type Mode = 'cart' | 'smallTruck' | 'largeTruck'
type Stage = 'pickup' | 'weigh' | 'sort' | 'invoice' | 'delivery'
type StageRecord = {
  kind: Stage
  day?: string
  time?: string
  kg?: number
  ref?: string
  photo?: boolean
  status?: 'missing' | 'mismatch' | 'pending'
}

type Leg = { road: keyof typeof roads; mode: Mode }
type Journey = { legs: Leg[]; records: StageRecord[] }
export const journeys: Record<'paper' | 'glass' | 'cardboard' | 'plastic', Journey> = {
  paper: {
    legs: [
      { road: 'market>coopA', mode: 'smallTruck' },
      { road: 'coopA>mill', mode: 'largeTruck' },
    ],
    records: [
      { kind: 'pickup', day: '2026-11-03', time: '08:12', kg: 14000, photo: true },
      { kind: 'weigh', day: '2026-11-03', time: '09:05', kg: 14200, photo: true, ref: 'A-0412' },
      { kind: 'sort', day: '2026-11-04', time: '15:40', kg: 13000, photo: true },
      { kind: 'invoice', day: '2026-11-05', time: '10:20', kg: 13000, ref: '000.218' },
      { kind: 'delivery', day: '2026-11-05', time: '14:48', kg: 12900, photo: true, ref: 'M-7730' },
    ],
  },
  glass: {
    legs: [
      { road: 'restaurants>coopB', mode: 'smallTruck' },
      { road: 'coopB>glassworks', mode: 'largeTruck' },
    ],
    records: [
      { kind: 'pickup', day: '2026-11-06', time: '07:30', kg: 11000 },
      { kind: 'weigh', status: 'missing' },
      { kind: 'invoice', day: '2026-11-08', time: '11:15', kg: 10000, ref: '000.094' },
      { kind: 'delivery', day: '2026-11-08', time: '16:10', kg: 7400, photo: true, ref: 'V-1186', status: 'mismatch' },
    ],
  },
  cardboard: {
    legs: [{ road: 'shops>coopA', mode: 'cart' }],
    records: [
      { kind: 'pickup', day: '2026-11-10', time: '06:50', kg: 300, photo: true },
      { kind: 'weigh', day: '2026-11-10', time: '07:35', kg: 280, photo: true, ref: 'A-0437' },
    ],
  },
  plastic: {
    legs: [
      { road: 'supermarket>coopA', mode: 'smallTruck' },
      { road: 'coopA>upcycler', mode: 'smallTruck' },
    ],
    records: [
      { kind: 'pickup', day: '2026-11-26', time: '07:40', kg: 2100, photo: true },
      { kind: 'weigh', day: '2026-11-26', time: '08:20', kg: 2100, photo: true, ref: 'A-0461' },
      { kind: 'invoice', day: '2026-11-26', time: '10:05', kg: 1900, ref: '000.231' },
      { kind: 'delivery', status: 'pending' },
    ],
  },
}

export type LoadId = keyof typeof journeys
export const loadIds = Object.keys(journeys) as LoadId[]
export const loadId = (value: string | null) => loadIds.find((id) => id === value)

// Scenario assumptions only. No avoided emissions or real vehicle telemetry.
export const litresPer100km = { cart: 0, smallTruck: 14, largeTruck: 32 }
export const kgCo2PerLitre = 2.68

export function journeyDetails(id: LoadId) {
  const { legs, records } = journeys[id]
  const routes = legs.map(({ road, mode }) => {
    const { coordinates, km } = roads[road]
    const path = coordinates.map(([lng, lat]) => ({ lng, lat }))
    return { km, mode, path, litres: (km * litresPer100km[mode]) / 100 }
  })
  const places = [routes[0].path[0], ...routes.map((leg) => leg.path[leg.path.length - 1])]
  const steps = records.map((r) => ({ ...r, place: r.kind === 'pickup' ? 0 : r.kind === 'delivery' ? 2 : 1 }))
  const invoiced = records.find((r) => r.kind === 'invoice')?.kg
  const received = records.find((r) => r.kind === 'delivery')?.kg
  const delta = received === undefined || invoiced === undefined ? null : received - invoiced
  const km = routes.reduce((sum, leg) => sum + leg.km, 0)
  const litres = routes.reduce((sum, leg) => sum + leg.litres, 0)
  return { routes, places, steps, delta, km, litres, co2: litres * kgCo2PerLitre }
}
