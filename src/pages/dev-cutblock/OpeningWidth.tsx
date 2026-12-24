import { useEffect, useMemo, useState } from 'react'
import { Check, MoveHorizontal, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { FORM_INPUT_CLASS, FormField } from '@/components/ui/form-field'
import { MapFillLayer, MapLineLayer } from '@/components/ui/map-layers'
import { ToolbarPopover } from '@/components/ui/toolbar-popover'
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

const hectares = (n: number) => n.toLocaleString(DEFAULT_LOCALE, { minimumFractionDigits: 1, maximumFractionDigits: 1 })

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
  finish?: { label?: string; apply?: () => void; cancel: () => void }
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
        // One row with the map's first button: the same top, height and gap, so nothing stands proud of it.
        className="absolute left-2 top-2 z-10 flex max-w-[calc(100%-3.75rem)] gap-1.5 text-sm"
      >
        <div className="flex min-w-0 items-center gap-1 rounded-md bg-background pl-2.5 shadow-sm ring-1 ring-inset ring-border">
          <span className="whitespace-nowrap tabular-nums">
            <strong>{hectares(ha(shape))}</strong> ha
          </span>
          <ToolbarPopover
            label="Widest place across, and its limit"
            icon={<MoveHorizontal style={{ color }} />}
            variant="ghost"
            buttonSize="sm"
            width={256}
            buttonClassName="min-w-0 shrink"
            caption={
              <span className="truncate font-normal tabular-nums">
                <strong style={over > 0 ? { color: OVER } : undefined}>{width ? metres(width.metres) : '–'}</strong>
                {(over > 0 || most || offer) && (
                  <span className="text-muted-foreground" style={over > 0 ? { color: OVER } : undefined}>
                    {over > 0
                      ? ` +${over.toLocaleString(DEFAULT_LOCALE)}`
                      : most
                        ? ` of ${metres(most)}`
                        : ` · order ${metres(offer!.metres)}`}
                  </span>
                )}
              </span>
            }
          >
            <div className="space-y-3 p-3 text-sm">
              <FormField label="Most metres across">
                <input
                  type="number"
                  inputMode="numeric"
                  min={1}
                  placeholder="No limit"
                  className={cn(FORM_INPUT_CLASS, 'tabular-nums')}
                  value={limit}
                  onChange={(event) => setLimit(event.target.value)}
                />
              </FormField>
              {offer && (
                <div className="space-y-1.5">
                  {offer.metres !== most && (
                    <Button size="sm" variant="outline" onClick={() => setLimit(String(offer.metres))}>
                      Use {offer.metres} m
                    </Button>
                  )}
                  <p className="text-xs text-muted-foreground">
                    Winter range {offer.order} is on this ground. {offer.says} It sets other conditions too, so read the
                    order.
                  </p>
                </div>
              )}
              <p className="text-xs text-muted-foreground">
                {over > 0 && `${metres(over)} over the limit. `}Measured on the widest circle that fits inside the
                boundary. The two farthest corners are {width ? metres(width.longest) : 'not measured'} apart. {note}
              </p>
            </div>
          </ToolbarPopover>
        </div>
        {finish && (
          <>
            {finish.apply && (
              <Button
                size="icon-sm"
                className="shrink-0 shadow-sm"
                aria-label={finish.label ?? 'Apply'}
                title={finish.label ?? 'Apply'}
                onClick={finish.apply}
              >
                <Check />
              </Button>
            )}
            <Button
              size="icon-sm"
              variant="outline"
              className="shrink-0 shadow-sm"
              aria-label="Cancel"
              title="Cancel"
              onClick={finish.cancel}
            >
              <X />
            </Button>
          </>
        )}
      </div>
    </>
  )
}
