import { useEffect, useMemo, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { DialogShell } from '@/components/ui/dialog-shell'
import { Map, MapControls, MapScaleBar, useMap } from '@/components/ui/map'
import { MapLineLayer } from '@/components/ui/map-layers'
import { SegmentedControl } from '@/components/ui/segmented-control'
import {
  MOST_ROWS,
  MOST_WELLS,
  packWells,
  WELL_LOGS,
  wellFilter,
  wellsOf,
  type Box,
} from '@/lib/drillholes/publicWells'
import { wfsRead } from '@/lib/forestry/wfsReads'
import { localDayOf } from '@/lib/localDay'

/** Kilometres across. */
const SIZES = ['2', '5', '10'] as const
type Size = (typeof SIZES)[number]
const START = { center: [-122.75, 53.92] as [number, number], zoom: 10 }
const KM_PER_DEGREE = 111.32
const PAGE_SIZE = 5000
/** Three holes make a layer. */
const LEAST_WELLS = 3
const OUTLINE = '#db2777'

const boxRound = ([lon, lat]: readonly [number, number], size: Size): Box => {
  const up = Number(size) / 2 / KM_PER_DEGREE
  const across = up / Math.cos((lat * Math.PI) / 180)
  return { west: lon - across, south: lat - up, east: lon + across, north: lat + up }
}

/** Follows the middle of the map, which is the middle of the area. */
function Middle({ onMove }: { onMove: (center: [number, number]) => void }) {
  const { map } = useMap()
  useEffect(() => {
    if (!map) return
    const move = () => {
      const { lng, lat } = map.getCenter()
      onMove([lng, lat])
    }
    map.on('move', move)
    return () => {
      map.off('move', move)
    }
  }, [map, onMove])
  return null
}

/** Picks a square of BC and opens the public water-well logs in it as drillholes. */
export default function AreaDialog({
  onOpen,
  onClose,
}: {
  onOpen: (bytes: Uint8Array, wells: number) => void
  onClose: () => void
}) {
  const [center, setCenter] = useState(START.center)
  const [size, setSize] = useState<Size>('5')
  const [status, setStatus] = useState<{ reading: boolean; problem: string | null }>({ reading: false, problem: null })
  const stop = useRef<AbortController | null>(null)
  useEffect(() => () => stop.current?.abort(), [])
  const box = useMemo(() => boxRound(center, size), [center, size])
  const outline = useMemo<GeoJSON.FeatureCollection>(() => {
    const { west, south, east, north } = box
    const coordinates = [
      [west, south],
      [east, south],
      [east, north],
      [west, north],
      [west, south],
    ]
    return {
      type: 'FeatureCollection',
      features: [{ type: 'Feature', properties: { id: 'area' }, geometry: { type: 'LineString', coordinates } }],
    }
  }, [box])

  const read = async () => {
    stop.current?.abort()
    const mine = new AbortController()
    stop.current = mine
    setStatus({ reading: true, problem: null })
    const settle = (problem: string) => {
      if (!mine.signal.aborted) setStatus({ reading: false, problem })
    }
    try {
      const { features, truncated } = await wfsRead({
        ...WELL_LOGS,
        fetch: (...args) => fetch(...args),
        signal: mine.signal,
        filter: wellFilter(box),
        cap: MOST_ROWS,
        pageSize: PAGE_SIZE,
      })
      if (mine.signal.aborted) return
      if (truncated) return settle('Too many wells here to read at once. Choose a smaller area.')
      const wells = wellsOf(features, box)
      if (wells.length < LEAST_WELLS)
        return settle('Fewer than three wells here have a log. Move the map or choose a larger area.')
      onOpen(packWells(wells, 'Public water wells', localDayOf(new Date())), wells.length)
    } catch {
      settle('The provincial well records could not be read. Try again.')
    }
  }

  return (
    <DialogShell
      title="Public water wells"
      subtitle="Move the map until the square is over your area."
      size="lg"
      onClose={onClose}
      footer={
        <div className="flex w-full flex-wrap items-center justify-between gap-2">
          <SegmentedControl
            label="Size of the area"
            size="sm"
            value={size}
            onChange={setSize}
            options={SIZES.map((value) => ({ value, label: `${value} km` }))}
          />
          <Button size="sm" disabled={status.reading} onClick={() => void read()}>
            {status.reading ? 'Reading…' : 'Open these wells'}
          </Button>
        </div>
      }
    >
      <div className="relative h-80 overflow-hidden rounded-lg border">
        <Map
          center={START.center}
          zoom={START.zoom}
          controls={<MapControls position="top-right" showZoom showCompass={false} />}
        >
          <MapScaleBar position="bottom-left" />
          <Middle onMove={setCenter} />
          <MapLineLayer data={outline} color={OUTLINE} width={2.5} opacity={1} interactive={false} />
        </Map>
      </div>
      {status.problem && (
        <p role="alert" className="mt-2 text-sm text-danger">
          {status.problem}
        </p>
      )}
      <p className="mt-2 text-xs text-muted-foreground">
        Drillers wrote these logs, many of them decades ago, and a well can be plotted hundreds of metres out. The{' '}
        {MOST_WELLS} nearest the middle are used. Contains information licensed under the Open Government Licence –
        British Columbia.
      </p>
    </DialogShell>
  )
}
