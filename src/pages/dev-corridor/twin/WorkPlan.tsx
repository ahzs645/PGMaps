import { useMemo } from 'react'
import {
  circleRing,
  lineBetween,
  lineLength,
  nearestOnLine,
  offsetLine,
  pointOnBearing,
  stationAlong,
} from '@pgmaps/geo-toolkit/calculations/corridor-geometry'
import { valueAt } from '@pgmaps/geo-toolkit/calculations/watch'
import { Map, MapMarker, MarkerContent } from '@/components/ui/map'
import { MapFillLayer, MapLineLayer } from '@/components/ui/map-layers'
import { satelliteFlat } from './styles'
import { TRIM_HOURS } from './models'
import type { JobId } from './windows'
import { drawnRoute } from './exposure'
import { clock, type ConditionKind, type Point, type TwinCondition, type TwinSite } from './model'

const line = (points: readonly Point[]): GeoJSON.FeatureCollection => ({
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      properties: {},
      geometry: { type: 'LineString', coordinates: points.map((point) => [...point]) },
    },
  ],
})
const area = (ring: readonly Point[]): GeoJSON.FeatureCollection => ({
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      properties: {},
      geometry: { type: 'Polygon', coordinates: [[...ring, ring[0]].map((point) => [...point])] },
    },
  ],
})

interface Work {
  /** Dashed ground being worked on, metres along and across. */
  cut: { label: string; along: number; across: number }
  /** A straight run of work beside the pipe. */
  wall: { label: string; metres: number }
  /** An arc above the work, if any. */
  drain?: string
  crew: string
  materials: string
  /** Hours, and thousands of dollars low to high; planning figures set by hand. */
  hours: number
  /** Which limits of `windows.ts` it works to. Digging and rock work unless said. */
  job?: JobId
  cost: [number, number]
}
const works: Partial<Record<ConditionKind, Work>> & { other: Work } = {
  digging: {
    cut: { label: 'Cut to backfill', along: 26, across: 14 },
    wall: { label: 'Palisade', metres: 32 },
    drain: 'Crest drain',
    crew: '1 crew, 1 excavator',
    materials: '180 m³ fill, 32 m timber',
    hours: 9,
    cost: [18, 26],
  },
  slope: {
    cut: { label: 'Regrade', along: 60, across: 26 },
    wall: { label: 'Toe berm', metres: 60 },
    drain: 'Crest drain',
    crew: '1 crew, 1 excavator',
    materials: '70 m lined ditch',
    hours: 6,
    cost: [14, 22],
  },
  fire: {
    cut: { label: 'Staging area', along: 40, across: 30 },
    wall: { label: 'Firebreak, 30 m wide', metres: 260 },
    crew: '1 crew, 1 dozer',
    materials: 'none',
    hours: 5,
    cost: [9, 15],
  },
  clearance: {
    cut: { label: 'Trim area', along: 90, across: 24 },
    wall: { label: 'Access', metres: 120 },
    crew: '1 crew, 1 bucket truck',
    materials: 'none',
    hours: TRIM_HOURS,
    job: 'bucket',
    cost: [4, 7],
  },
  rupture: {
    cut: { label: 'Hand dig', along: 30, across: 6 },
    wall: { label: 'Fence', metres: 60 },
    crew: '1 crew, hand tools and a vacuum truck',
    materials: '60 m fence',
    hours: 12,
    cost: [15, 25],
  },
  other: {
    cut: { label: 'Work area', along: 60, across: 30 },
    wall: { label: 'Rock armour', metres: 60 },
    crew: '1 crew, 2 excavators',
    materials: '900 t rock',
    hours: 14,
    cost: [120, 180],
  },
}
export const workFor = (kind: ConditionKind) => works[kind] ?? works.other

/** Hours from now to 07:00 tomorrow. */
const workStart = (site: TwinSite) => Math.max(2, 21 - Number(clock(site, 0, 'hour').slice(0, 2)) + 10)
/** Where the planned work goes: beside the line, on the side the condition is on. */
function workPlace(condition: TwinCondition, site: TwinSite) {
  const { cut } = workFor(condition.kind)
  const line = site.lines.find((item) => item.asset === condition.asset)!
  const path = drawnRoute(line)
  const near = nearestOnLine(condition.point, path)
  const { bearing, point } = stationAlong(path, near.along)
  // On the side the condition is on, the reported distance away where that is short.
  const right = Math.sin(((near.bearing ?? bearing) * Math.PI) / 180)
  const side = right >= 0 ? 90 : -90
  // Trees are cut under the wire itself; other work stands clear of the line.
  const away =
    condition.kind === 'clearance' ? 0 : (condition.kind === 'digging' ? condition.series[0][1] : 15) + cut.across / 2
  return { line, path, near, bearing, point, side, middle: pointOnBearing(point, bearing + side, away) as Point }
}

export interface ApprovedPlan {
  /** Hours from the replay's now, and minutes on site. */
  start: number
  onSite: number
  crew: string
  title: string
  objective: string
  job: JobId
  point: Point
}
/** The same plan as a mission: what it is for, when, how long, with whom and to which limits. */
export function approvedPlan(condition: TwinCondition, site: TwinSite): ApprovedPlan {
  const { hours, crew, job = 'dig' } = workFor(condition.kind)
  const { line, near, middle } = workPlace(condition, site)
  const action = condition.actions.find(({ kind }) => kind === 'plan')
  const at = `${line.name}, km ${(near.along / 1000).toFixed(1)}`
  const title = action?.title ?? 'Planned work'
  return {
    start: workStart(site),
    onSite: hours * 60,
    crew,
    title: `${title}, ${at}`,
    objective: `${title} at ${at}. ${action?.draft.lines.map((words) => `${words}.`).join(' ') ?? ''}`.trim(),
    job,
    point: middle,
  }
}

/** The planned work drawn on the ground at its real size, with what it takes and the weather it lands in. */
export function WorkPlan({ condition, site }: { condition: TwinCondition; site: TwinSite }) {
  const work = workFor(condition.kind)
  const pipe = site.lines.find((item) => item.asset === condition.asset)!
  const shapes = useMemo(() => {
    const { path, near, bearing, point, side, middle } = workPlace(condition, site)
    const total = lineLength(path)
    const reach = Math.max(220, work.wall.metres)
    const centre = lineBetween(path, Math.max(0, near.along - reach), Math.min(total, near.along + reach)) as Point[]
    const corner = (along: number, across: number) =>
      pointOnBearing(pointOnBearing(middle, bearing, along), bearing + 90, across) as Point
    const [a, c] = [work.cut.along / 2, work.cut.across / 2]
    const wallAt = pointOnBearing(point, bearing + side, 7)
    const arc = circleRing(middle, Math.max(a, c) + 16, 48)
    const turn = Math.round((((bearing + side - 62 + 360) % 360) / 360) * 48)
    return {
      point: stationAlong(path, Math.min(total, near.along + (reach > 220 ? 150 : 45))).point as Point,
      middle,
      centre,
      row: [...(offsetLine(centre, -15) as Point[]), ...(offsetLine(centre, 15) as Point[]).reverse()],
      rowEdge: pointOnBearing(
        stationAlong(path, Math.max(0, near.along - (reach > 220 ? 180 : 60))).point,
        bearing - side,
        15,
      ) as Point,
      cut: [corner(-a, -c), corner(a, -c * 0.8), corner(a * 0.8, c), corner(-a * 0.9, c * 0.85)],
      wall: [
        pointOnBearing(wallAt, bearing, -work.wall.metres / 2),
        pointOnBearing(wallAt, bearing, work.wall.metres / 2),
      ] as Point[],
      drain: Array.from({ length: 17 }, (_, i) => arc[(turn + i) % 48]) as Point[],
      km: near.along / 1000,
    }
  }, [condition, site, work])
  const start = workStart(site)
  const rain = Array.from({ length: Math.ceil(work.hours) }, (_, i) =>
    valueAt(site.stations[0].rain, start + i),
  ).reduce((sum, value) => sum + value, 0)
  return (
    <figure className="tw-workplan">
      <div>
        <Map
          center={shapes.middle}
          zoom={work.wall.metres > 150 ? 15.3 : 17.4}
          controls={null}
          showLoadingOverlay={false}
          interactive={false}
          styles={satelliteFlat}
          theme="dark"
        >
          <MapFillLayer
            data={area(shapes.row)}
            sourceKey="row"
            fillColor="#ffffff"
            fillOpacity={0.05}
            lineColor="#ffffff"
            lineWidth={1}
            lineOpacity={0.6}
            interactive={false}
          />
          <MapFillLayer
            data={area(shapes.cut)}
            sourceKey="cut"
            fillColor="#f3b04c"
            fillOpacity={0.22}
            lineColor="#f3b04c"
            lineWidth={1.8}
            interactive={false}
          />
          <MapLineLayer data={line(shapes.centre)} sourceKey="pipe" color="#ffc4d8" width={2.4} interactive={false} />
          <MapLineLayer
            data={line(shapes.wall)}
            sourceKey="wall"
            color="#8fc7ff"
            width={4}
            dashArray={[0.6, 0.5]}
            interactive={false}
          />
          {work.drain && (
            <MapLineLayer data={line(shapes.drain)} sourceKey="drain" color="#8fc7ff" width={2} interactive={false} />
          )}
          <Note at={shapes.point} text={`${pipe.kind === 'pipe' ? 'Pipe' : 'Line'} km ${shapes.km.toFixed(1)}`} />
          <Note at={shapes.rowEdge} text="Right-of-way, 30 m assumed" />
          <Note below at={shapes.cut[0]} text={`${work.cut.label}, ${work.cut.along} by ${work.cut.across} m`} />
          <Note at={shapes.wall[1]} text={`${work.wall.label}, ${work.wall.metres} m`} />
          {work.drain && <Note at={shapes.drain[8]} text={work.drain} />}
        </Map>
        <span className="tw-north" aria-hidden="true">
          N<i />
        </span>
        <span
          className="tw-scale"
          style={{
            width: scaleWidth(
              condition.point[1],
              work.wall.metres > 150 ? 15.3 : 17.4,
              work.wall.metres > 150 ? 100 : 25,
            ),
          }}
        >
          {work.wall.metres > 150 ? 100 : 25} m
        </span>
      </div>
      <figcaption>
        <dl className="tw-facts">
          <div>
            <dt>Crew</dt>
            <dd>{work.crew}</dd>
          </div>
          <div>
            <dt>When</dt>
            <dd>
              {clock(site, start)}, {work.hours} h
            </dd>
          </div>
          <div>
            <dt>Materials</dt>
            <dd>{work.materials}</dd>
          </div>
          <div>
            <dt>Cost, planning figure</dt>
            <dd>
              ${work.cost[0]},000 to ${work.cost[1]},000
            </dd>
          </div>
          <div>
            <dt>Rain while working</dt>
            <dd>{rain.toFixed(0)} mm</dd>
          </div>
        </dl>
        <small>Placed on the mapped line. Sizes, crew and cost are planning figures set by hand.</small>
      </figcaption>
    </figure>
  )
}
/** Pixels a distance takes on the 512 px world at a zoom. */
const scaleWidth = (lat: number, zoom: number, metres: number) =>
  metres / ((40_075_017 * Math.cos((lat * Math.PI) / 180)) / (512 * 2 ** zoom))

const Note = ({ at, text, below }: { at: Point; text: string; below?: boolean }) => (
  <MapMarker longitude={at[0]} latitude={at[1]} anchor={below ? 'top-left' : 'bottom-left'} opacityWhenCovered="1">
    <MarkerContent className="tw-note">{text}</MarkerContent>
  </MapMarker>
)
