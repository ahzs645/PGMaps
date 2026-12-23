import { useEffect, useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import { FORM_INPUT_CLASS } from '@/components/ui/form-field'
import { InfoTip } from '@/components/ui/info-tip'
import { MapFillLayer, MapLineLayer } from '@/components/ui/map-layers'
import { DEFAULT_LOCALE } from '@/lib/format'
import { albersToLngLat } from '@/lib/geo/bcAlbers'
import { openingWidth, widthCircle } from '@/lib/geo/openingWidth'
import { cn } from '@/lib/utils'
import type { Surface } from '@pgmaps/geo-toolkit/editing'
import { automaticLookups } from '../forestry-plan/lookupSetting'
import { ha } from './model'
import { readWidthOffer, type WidthOffer } from './orderWidth'

const WIDTH = '#c2410c',
  OVER = '#be123c'
const metres = (n: number) => Math.round(n).toLocaleString(DEFAULT_LOCALE) + ' m'

/** The width the wildlife order here asks for, read once for the ground the change started on. */
function useWidthOffer(ground: Surface | null) {
  const [found, setFound] = useState<{ ground: Surface; offer: WidthOffer | null; note: string } | null>(null)
  useEffect(() => {
    if (!ground || !automaticLookups()) return
    const stop = new AbortController()
    readWidthOffer(ground, (url, init) => fetch(url, init), stop.signal).then(
      (offer) =>
        setFound({
          ground,
          offer,
          note: offer ? '' : 'The winter range orders PGMaps holds give no width for this ground.',
        }),
      () => {
        if (!stop.signal.aborted)
          setFound({ ground, offer: null, note: 'Winter ranges could not be read, so an order here may set a width.' })
      },
    )
    return () => stop.abort()
  }, [ground])
  return found && found.ground === ground
    ? found
    : { offer: null, note: ground ? 'Winter ranges have not been read for this ground.' : '' }
}

/** Hectares and the widest place across, on the map and in one line over it, as the boundary moves. */
export function OpeningWidthStrip({
  shape,
  ground,
  limit,
  setLimit,
  finish,
}: {
  /** The boundary as it is this moment. */
  shape: Surface
  /** The boundary before the change. */
  ground: Surface | null
  limit: string
  setLimit: (value: string) => void
  /** On a phone the panel with these is folded away under the map. */
  finish?: { apply?: () => void; cancel: () => void }
}) {
  const { offer, note } = useWidthOffer(ground)
  const width = useMemo(() => openingWidth(shape), [shape])
  const most = Number(limit) > 0 ? Number(limit) : null
  const over = width && most ? Math.round(width.metres) - most : 0
  const color = over > 0 ? OVER : WIDTH
  const drawn = useMemo(() => {
    const feature = (geometry: GeoJSON.Geometry): GeoJSON.FeatureCollection => ({
      type: 'FeatureCollection',
      features: [{ type: 'Feature', properties: { id: 'width' }, geometry }],
    })
    const place = (points: [number, number][]) => points.map((p) => albersToLngLat(...p))
    return (
      width && {
        circle: feature({ type: 'Polygon', coordinates: [place(widthCircle(width))] }),
        line: feature({ type: 'LineString', coordinates: place(width.line) }),
      }
    )
  }, [width])
  return (
    <>
      {drawn && (
        <>
          <MapFillLayer
            data={drawn.circle}
            sourceKey="cutblock-width-circle"
            fillColor={color}
            fillOpacity={0.12}
            lineColor={color}
            lineWidth={1.5}
            lineOpacity={0.9}
          />
          <MapLineLayer
            data={drawn.line}
            sourceKey="cutblock-width-line"
            color={color}
            width={3}
            opacity={1}
            interactive={false}
          />
        </>
      )}
      <div
        role="group"
        aria-label="Size while you reshape"
        className="absolute left-2 top-2 z-10 flex max-w-[calc(100%-4rem)] flex-wrap items-center gap-x-3 gap-y-1 rounded-md border bg-background/95 px-2.5 py-1.5 text-sm shadow-sm"
      >
        <span className="tabular-nums">
          <strong>{ha(shape).toFixed(1)}</strong> ha
        </span>
        <span className="flex items-center gap-1 tabular-nums">
          <span>
            <strong style={{ color }}>{width ? metres(width.metres) : '–'}</strong> across
          </span>
          <InfoTip label="How across is measured">
            The widest circle that fits inside the boundary, drawn on the map. Its middle is{' '}
            {width ? metres(width.metres / 2) : 'the farthest ground'} from the nearest edge. The two farthest corners
            are {width ? metres(width.longest) : 'not measured'} apart. {note}
          </InfoTip>
        </span>
        <span className="flex items-center gap-1.5">
          <label className="flex items-center gap-1.5">
            Limit
            <input
              type="number"
              inputMode="numeric"
              min={1}
              aria-label="Most metres across"
              className={cn(FORM_INPUT_CLASS, 'h-7 min-h-0 w-16 px-1.5 py-0 text-sm tabular-nums')}
              value={limit}
              onChange={(event) => setLimit(event.target.value)}
            />
            m
          </label>
          {over > 0 && (
            <strong className="tabular-nums" style={{ color: OVER }}>
              {metres(over)} over
            </strong>
          )}
        </span>
        {offer && (
          <span className="flex items-center gap-1">
            {offer.metres === most ? (
              <span className="text-muted-foreground">{offer.order}</span>
            ) : (
              <Button size="xs" variant="outline" onClick={() => setLimit(String(offer.metres))}>
                Use {offer.metres} m
              </Button>
            )}
            <InfoTip label={'What ' + offer.order + ' says'}>
              Winter range {offer.order} is on this ground. {offer.says} It sets other conditions too, so read the
              order.
            </InfoTip>
          </span>
        )}
        {finish && (
          <span className="flex gap-1.5">
            {finish.apply && (
              <Button size="xs" onClick={finish.apply}>
                Apply
              </Button>
            )}
            <Button size="xs" variant="outline" onClick={finish.cancel}>
              Cancel
            </Button>
          </span>
        )}
      </div>
    </>
  )
}
