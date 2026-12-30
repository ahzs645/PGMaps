import { useEffect, useMemo } from 'react'
import { Crosshair, LocateFixed, X } from 'lucide-react'
import type { MapMouseEvent } from 'maplibre-gl'
import { cssPictureColour } from '@/lib/theme/picture'
import { Button } from '@/components/ui/button'
import { MapMarker, MarkerContent, useMap } from '@/components/ui/map'
import { MapImageLayer } from '@/components/ui/map-layers'
import { useRegister } from '../state/web'
import type { Point, Site } from '../model'
import {
  colours,
  corners,
  decodeOverview,
  rockPoint,
  rockTypes,
  sample,
  type Grid,
  type Overview,
  type Reading,
} from './grid'
import { corridorData } from '../../corridorData'

const overviewUrl = corridorData('resources/geology/bedrock.json')

export function useBedrock(enabled: boolean, selected: string | null, omitted: string[]) {
  const register = useRegister<Overview>(enabled ? overviewUrl : null)
  const grid = useMemo(() => {
    if (!register.data) return null
    try {
      return decodeOverview(register.data)
    } catch {
      return null
    }
  }, [register.data])
  const at = rockPoint(selected)
  const unit = at && grid ? sample(grid, at) : null
  const group = unit ? rockTypes[unit[0]].group : null
  const reading = grid && at && (!group || !omitted.includes(group)) ? { at, unit } : null
  return {
    grid,
    group,
    reading,
    loading: register.loading,
    failed: register.error || (register.data && !grid) ? register : null,
  }
}

export function Bedrock({
  grid,
  omitted,
  visible,
  interactive,
  reading,
  pick,
}: {
  grid: Grid
  omitted: string[]
  visible: boolean
  interactive: boolean
  reading: Reading | null
  pick: (at: Point) => void
}) {
  const { map, isLoaded } = useMap()
  const coordinates = useMemo(() => corners(grid), [grid])
  const image = useMemo(() => new ImageData(colours(grid, omitted), grid.width, grid.height), [grid, omitted])
  useEffect(() => {
    if (!isLoaded || !map || !visible || !interactive) return
    const tap = (event: MapMouseEvent) => {
      // Site and reference layers call preventDefault when they take a click.
      // Wait for them even when the image was added before the markers.
      queueMicrotask(() => {
        if (event.defaultPrevented || event.originalEvent.defaultPrevented) return
        const at: Point = [event.lngLat.lng, event.lngLat.lat]
        const unit = sample(grid, at)
        if (!unit || !omitted.includes(rockTypes[unit[0]].group)) pick(at)
      })
    }
    map.on('click', tap)
    return () => {
      map.off('click', tap)
    }
  }, [map, isLoaded, interactive, visible, omitted, grid, pick])

  return (
    <>
      <MapImageLayer
        id="resource-bedrock"
        image={image}
        coordinates={coordinates}
        attribution="BC Geological Survey · Open Government Licence – British Columbia"
        resampling="nearest"
        opacity={0.62}
        layerOrder={2.5}
        visible={visible}
      />
      {reading && visible && (
        <MapMarker longitude={reading.at[0]} latitude={reading.at[1]}>
          <MarkerContent className="pointer-events-none">
            <Crosshair size={24} className="text-white drop-shadow-lg" />
          </MarkerContent>
        </MapMarker>
      )}
    </>
  )
}

export function BedrockRecord({ reading, close }: { reading: Reading; close: () => void }) {
  const { at, unit } = reading
  const rock = unit ? rockTypes[unit[0]] : null
  const [code, ...description] = unit?.[1].split(' - ') ?? []
  return (
    <section className="rc-record" aria-label="Bedrock sample" aria-live="polite">
      <header>
        <div>
          <small style={{ color: rock ? cssPictureColour(rock.tint) : undefined }}>
            {rock?.group ?? 'No mapped class'}
          </small>
          <h2>{code ?? 'No bedrock reading'}</h2>
        </div>
        <Button variant="ghost" size="icon-field" aria-label="Clear bedrock sample" onClick={close}>
          <X size={17} />
        </Button>
      </header>
      {unit && <div>{description.filter(Boolean).join(' · ')}</div>}
      <p>
        Overview cell · {at[1].toFixed(3)}°, {at[0].toFixed(3)}°
      </p>
    </section>
  )
}

export function BedrockKey({
  grid,
  rows,
  omitted,
  onToggle,
  onCentre,
  choice,
}: {
  grid: Grid | null
  rows: Site[]
  omitted: string[]
  onToggle: (name: string) => void
  onCentre: () => void
  choice?: Site
}) {
  const nearby = grid && choice ? sample(grid, choice.at) : null
  const differs = nearby && choice && rockTypes[nearby[0]].group !== choice.group
  return (
    <section aria-label="Bedrock geology" className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <strong>Bedrock geology</strong>
        <Button size="xs" variant="ghost" disabled={!grid} onClick={onCentre}>
          <LocateFixed size={13} /> Read map centre
        </Button>
      </div>
      <p className="rc-muted">
        Select a map cell for its unit and age. Cells span about 690–920 m. Gaps have no mapped class.
      </p>
      {differs && (
        <p className="rc-muted">
          The cell centre is {rockTypes[nearby[0]].group.toLowerCase()}. The mine point falls in a different unit.
        </p>
      )}
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter bedrock and mines by rock class">
        {Object.values(rockTypes).map(({ group, tint }) => {
          const count = rows.filter((row) => row.group === group).length
          return (
            <Button
              type="button"
              key={group}
              size="xs"
              variant="outline"
              aria-pressed={!omitted.includes(group)}
              onClick={() => onToggle(group)}
              className="aria-[pressed=false]:line-through aria-[pressed=false]:opacity-60"
            >
              <span className="size-2 rounded-sm" style={{ background: tint }} />
              {group} <span className="tabular-nums">{count}</span>
            </Button>
          )
        })}
        {omitted.length > 0 && (
          <Button size="xs" variant="ghost" onClick={() => onToggle('')}>
            Show all
          </Button>
        )}
      </div>
      <p className="rc-muted">Counts refer to mine points. Their units can differ from the cell centre.</p>
    </section>
  )
}
