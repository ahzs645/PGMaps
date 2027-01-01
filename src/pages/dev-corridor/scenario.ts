// Simulated conditions for the two demonstration corridors.
// Samples are three hours apart, starting at midnight local time.
import { Flame, Mountain, Trees, Waves, type LucideIcon } from 'lucide-react'

export type Point = [number, number]
export type Risk = 'High' | 'Medium' | 'Low'
export const colors = { High: '#ff6050', Medium: '#ffbc54', Low: '#79c8fa' }

export interface Condition {
  id: string
  name: string
  site: string
  asset: string
  spans?: [number, number]
  point: Point
  bearing: number
  icon: LucideIcon
  metric: string
  unit: string
  samples: number[]
  medium: number
  high: number
  decreasing?: boolean
  description: string
  alert: string
  action: string
}

// Span numbers are one-based. Span 1 joins supports T–001 and T–002.
function spanGroup(first: number, last: number): Pick<Condition, 'asset' | 'spans'> {
  return { asset: `Spans ${first}–${last}`, spans: [first, last] }
}

export const conditions: Condition[] = [
  {
    id: 'fire',
    name: 'Wildfire',
    site: 'West ridge',
    ...spanGroup(45, 50),
    point: [-120.304, 53.332],
    bearing: -19,
    icon: Flame,
    metric: 'Burn area',
    unit: 'ha',
    samples: [8, 12, 18, 34, 51, 76, 93, 98, 102],
    medium: 12,
    high: 30,
    description:
      'A fire on the wooded ridge is spreading toward the line. Afternoon winds could push smoke across the service road.',
    alert: 'Fire perimeter expanding',
    action: 'Survey the fire perimeter',
  },
  {
    id: 'trees',
    name: 'Vegetation',
    site: 'McBride south',
    ...spanGroup(76, 81),
    point: [-120.154, 53.302],
    bearing: 116,
    icon: Trees,
    metric: 'Clearance loss',
    unit: 'm',
    samples: [1.1, 1.3, 1.7, 2.3, 2.1, 2.9, 3.2, 2.2, 1.9],
    medium: 1.5,
    high: 3,
    description:
      'Tree crowns are moving into the clearance zone along the south approach. Wind increases the reach of branches near the conductors.',
    alert: 'Canopy inside clearance zone',
    action: 'Check tree clearance',
  },
  {
    id: 'slope',
    name: 'Slope movement',
    site: 'North slope',
    asset: 'Access road 4',
    point: [-120.157, 53.358],
    bearing: 28,
    icon: Mountain,
    metric: 'Displacement',
    unit: 'mm',
    samples: [3, 6, 8, 11, 12, 14, 15, 18, 19],
    medium: 8,
    high: 16,
    description:
      'The slope above the access road has shifted since the previous survey. The outer shoulder is the most exposed section.',
    alert: 'Slope displacement increasing',
    action: 'Inspect the road shoulder',
  },
  {
    id: 'water',
    name: 'Flooding',
    site: 'Fraser crossing',
    asset: 'Tower T–038',
    point: [-120.311, 53.38],
    bearing: -112,
    icon: Waves,
    metric: 'River level',
    unit: 'm',
    samples: [3.2, 3.1, 3.3, 3.5, 3.8, 4.1, 4.4, 4.3, 4.1],
    medium: 4,
    high: 4.7,
    description:
      'The Fraser River is rising beside the crossing. The low approach to the tower is the first part of the access track exposed to flooding.',
    alert: 'River level rising',
    action: 'Check the river crossing',
  },
]

export const pgConditions: Condition[] = [
  {
    ...conditions[0],
    site: 'South ridge',
    ...spanGroup(6, 10),
    point: [-122.869768, 53.7925837],
    bearing: 18,
    metric: 'Distance to line',
    unit: 'km',
    samples: [2.2, 1.8, 1.4, 0.9, 0.5, 0, 0, 0, 0],
    medium: 1.8,
    high: 1,
    decreasing: true,
    description:
      'The simulated fire front moves north toward spans 6–10. The outline shows its estimated extent in this scenario.',
  },
  {
    ...conditions[1],
    site: 'East approach',
    ...spanGroup(1, 3),
    point: [-122.8337896, 53.79258],
    bearing: -64,
    description:
      'The simulated loss of clearance varies with wind. Inspect the line to compare this scenario with the separate 2024 LiDAR profile.',
  },
  { ...conditions[2], site: 'North slope', point: [-122.889, 53.826], bearing: -25 },
  {
    ...conditions[3],
    site: 'West bend',
    point: [-122.898, 53.799],
    bearing: 52,
    asset: 'Tower T–015',
    description: 'In this scenario, rising water could affect the low approach to the west bend.',
  },
]

// For the PG scenario the north edge moves to the selected distance
// south of the line. The marker follows the same synthetic front.
export function locationAt(c: Condition, hour: number): Point {
  if (c.id !== 'fire' || !c.decreasing) return c.point
  return [c.point[0], c.point[1] - reading(c, hour).value / 111.195]
}

export function reading(condition: Condition, hour: number) {
  const index = Math.min(Math.floor(hour / 3), condition.samples.length - 2)
  const start = condition.samples[index]
  const end = condition.samples[index + 1]
  const interpolated = start + (end - start) * (hour / 3 - index)
  const value = Number(interpolated.toFixed(1))
  const crossed = (threshold: number) => (condition.decreasing ? value <= threshold : value >= threshold)
  const risk: Risk = crossed(condition.high) ? 'High' : crossed(condition.medium) ? 'Medium' : 'Low'
  return { value, interpolated, risk, color: colors[risk] }
}

export const timeSteps = Array.from({ length: 97 }, (_, i) => {
  const start = new Date(2025, 7, 14, 0, i * 15)
  const tickLabel = [start.getHours(), start.getMinutes()].map((n) => String(n).padStart(2, '0')).join(':')
  return {
    key: String(i),
    label: `Aug ${start.getDate()}, ${tickLabel}`,
    tickLabel,
    periodStart: i % 12 === 0,
    start,
    end: new Date(start.getTime() + 900000 - 1),
  }
})

export const winds = new Map(
  timeSteps.map(({ key }, i) => [
    key,
    Math.round(10 + 5 * Math.sin(i / 5) ** 2 + 14 * Math.exp(-(((i - 61) / 21) ** 2)) + 4 * Math.sin(i * 7) ** 2),
  ]),
)

// Schematic footprints vary with the simulated measurements. They do not
// describe surveyed boundaries or the output of a hazard model.
export function footprints(hour: number, sites: Condition[] = conditions): GeoJSON.FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: sites.map((condition) => {
      const [x, y] = locationAt(condition, hour)
      const { value, color } = reading(condition, hour)
      const pg = sites === pgConditions
      const front = condition.id === 'fire' && pg
      const size = front ? 0.003 + (2.2 - value) * 0.002 : (pg ? 0.0025 : 0.009) * Math.sqrt(value / condition.high)
      const ring = Array.from({ length: 56 }, (_, i) => {
        const t = (i / 56) * Math.PI * 2
        const radius = size * (1 + 0.13 * Math.cos(5 * t) + 0.09 * Math.sin(13 * t) + 0.2 * Math.sin(3 * t))
        return [x + radius * 1.55 * Math.cos(t), y + radius * (0.72 * Math.sin(t) - 0.27 * Math.cos(t))]
      })
      if (front) {
        const [northX, northY] = ring.reduce((a, b) => (a[1] > b[1] ? a : b))
        for (const p of ring) {
          p[0] += x - northX
          p[1] += y - northY
        }
      }
      ring.push(ring[0])
      return {
        type: 'Feature',
        properties: { id: condition.id, color },
        geometry: { type: 'Polygon', coordinates: [ring] },
      }
    }),
  }
}

// The simulated "now" is fixed so a replay is independent of the viewer's clock.
export const nowStep = 9 * 4
// Derive event times from the same rounded readings as the map and detail panel.
export const eventsFor = (sites: Condition[]) =>
  timeSteps.flatMap(({ tickLabel }, step) =>
    sites.flatMap((condition) => {
      if (!step) return []
      const previous = reading(condition, (step - 1) / 4).risk
      const { risk, color } = reading(condition, step / 4)
      if (risk === 'Low' || risk === previous || previous === 'High') return []
      const label = `${tickLabel} · ${condition.name} reaches ${risk.toLowerCase()} risk`
      return [{ step, condition, color, label, tickLabel }]
    }),
  )

export const riskEvents = eventsFor(conditions)
