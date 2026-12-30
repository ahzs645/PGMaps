import { X } from 'lucide-react'
import { useMemo } from 'react'
import { Button } from '@/components/ui/button'
import { formatNumber } from '@/lib/format'
import { compass, reading, windFrom } from '../inspector/measurements'
import { cellAt, groundAt, inFootprint } from './grid'
import { CITY_SWAY_GAIN, cityArrival, citySway } from './quake'
import { rainIndex, sceneTime, type CityFrame } from './scenario'
import { footprintCentre } from './surface'
import { CITY_CELL, type CityBuilding, type CityGrid, type CityProbe, type CitySite } from './types'

interface Props {
  grid: CityGrid
  site: CitySite
  frame: CityFrame
  onClear: () => void
}

// Footprints and DEM samples are continuous. The flow solvers classify a
// whole cell at once, so the roof at the pick can differ from the mask.
function locate(site: CitySite, east: number, north: number, partIndex?: number) {
  const cell = cellAt(east, north)
  if (cell < 0) return null
  let roof: CityBuilding | undefined = partIndex != null ? site.features.buildings[partIndex] : undefined
  if (partIndex == null)
    for (const part of site.features.buildings) {
      if (Number.isFinite(part.height) && part.height > (roof?.height ?? 0) && inFootprint(part.rings, east, north))
        roof = part
    }
  const [x, y] = roof ? footprintCentre(roof.rings[0]) : [east, north]
  return { cell, x, y, roof, ground: groundAt(site.terrain, east, north) }
}

function values(grid: CityGrid, frame: CityFrame, point: NonNullable<ReturnType<typeof locate>>) {
  const { cell, x, y, roof } = point
  const { simulation, scenario, time } = frame
  const blocked = grid.buildings[cell] > 0
  const cellLabel = CITY_CELL.toFixed(1) + ' m cell'
  if (simulation.mode !== scenario.mode) return ['Updating simulation…']
  if (simulation.mode === 'quake') {
    const arrival = 'Simulated S arrival · ' + cityArrival(x, y, scenario.bearing).toFixed(2) + ' s'
    if (!roof) return [arrival, blocked ? 'Cell blocked · no roof here' : 'No roof at this point']
    const sway = citySway(x, y, roof.height, scenario.bearing, scenario.strength, time)
    const bearing = scenario.bearing + (sway > 0 ? 90 : -90)
    const side = Math.abs(sway) < 0.005 ? '' : ' ' + compass(((bearing % 360) + 360) % 360)
    return [arrival, 'Sway ×' + CITY_SWAY_GAIN + ' · ' + Math.abs(sway).toFixed(2) + ' m' + side]
  }
  const wind = simulation.mode === 'wind'
  if (blocked || roof)
    return [
      !roof ? 'No roof here · cell blocked' : blocked ? 'Roof blocks this cell' : 'Roof edge in an open cell',
      wind ? 'No street wind reading' : 'No ground depth reading',
    ]
  if (simulation.mode === 'rain') {
    if (grid.water[cell]) return ['Water drains out here', 'Depth unavailable']
    const minute = rainIndex(time)
    const depth = simulation.frames[minute]?.depth[cell]
    return ['Surface depth · ' + reading('rain', depth, 'metric'), 'Minute ' + minute + ' · ' + cellLabel]
  }
  const u = simulation.wind.east[cell]
  const v = simulation.wind.north[cell]
  const speed = Math.hypot(u, v) * scenario.speed
  const direction = speed > 0 ? 'From ' + compass(windFrom(u, v)) : speed === 0 ? 'Calm' : '—'
  return ['Wind · ' + reading('wind', speed, 'metric'), direction + ' · ' + cellLabel]
}

function describePoint(grid: CityGrid, site: CitySite, point: NonNullable<ReturnType<typeof locate>>) {
  const { roof, cell, ground } = point
  const title = roof ? roof.name || 'Building' : grid.water[cell] ? 'Mapped water' : 'Ground point'
  const details = ['Ground elevation · ' + (Number.isFinite(ground) ? formatNumber(ground) + ' m' : '—')]
  if (roof) {
    details.push(
      'Roof ' + formatNumber(roof.height, { maximumFractionDigits: 1 }) + ' m above ground',
      site.features.credit.includes('City of Prince George')
        ? 'City-reported height'
        : roof.estimated
          ? 'Estimated from map data'
          : 'Mapped height · unverified',
    )
  }
  return { title, details }
}

/** Snapshot at a deliberate inspection, separate from the continuously updating visible reading. */
export function cityAnnouncement(grid: CityGrid, site: CitySite, frame: CityFrame, probe: CityProbe | null) {
  const point = probe && locate(site, ...probe)
  if (!point || !probe) return 'No city surface here. Press Home to reset the camera.'
  const { title, details } = describePoint(grid, site, point)
  const east = Math.round(probe[0])
  const north = Math.round(probe[1])
  const offsets = [
    east && Math.abs(east) + (east > 0 ? ' m east' : ' m west'),
    north && Math.abs(north) + (north > 0 ? ' m north' : ' m south'),
  ].filter(Boolean)
  return [
    title,
    offsets.length ? offsets.join(', ') + ' of centre' : 'At centre',
    frame.scenario.mode + ' simulation · ' + sceneTime(frame.scenario.mode, frame.time),
    ...details,
    ...values(grid, frame, point),
  ].join('. ')
}

export function CityReading({ grid, site, frame, onClear }: Props) {
  const [east, north, part] = frame.probe ?? [NaN, NaN]
  const point = useMemo(() => locate(site, east, north, part), [site, east, north, part])
  if (!point) return null
  const { title, details } = describePoint(grid, site, point)
  return (
    <section
      aria-label="Selected city point"
      className="min-w-0 space-y-1 text-[13px] font-medium leading-5 text-white tabular-nums"
    >
      <div className="flex items-center justify-between gap-1">
        <h4 className="truncate text-sm font-semibold" title={title}>
          {title}
        </h4>
        <Button
          type="button"
          variant="ghost"
          size="icon-field"
          touchSize="default"
          className="shrink-0 hover:bg-white/15 hover:text-white focus-visible:ring-white"
          aria-label="Clear city reading"
          title="Clear city reading"
          onClick={onClear}
        >
          <X aria-hidden />
        </Button>
      </div>
      {details.map((line) => (
        <p key={line}>{line}</p>
      ))}
      {values(grid, frame, point).map((line, i) => (
        <p key={i} className="text-cyan-100">
          {line}
        </p>
      ))}
    </section>
  )
}
