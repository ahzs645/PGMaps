/**
 * *Volume of an area* on any PGMaps map: right-click (or long-press) → **Timber volume of an
 * area…**, or the optional button, then draw a polygon. The card gives the inventory (VRI) volume
 * inside it, live from DataBC, under a utilization you choose, and opens the shape in the timber
 * volume page for every other source. Render it inside `<Map>`. Guide:
 * `docs/forestry-timber-volume.md`, **Volume of any shape**.
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { ExternalLink, RotateCcw, Trees, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useMapContextMenuActions, type MapContextMenuAction } from '@/components/ui/map-context-menu'
import { MapFillLayer } from '@/components/ui/map-layers'
import { InlineAlert, MapFloatingButton } from '@/components/ui/map-panels'
import { MapFloatingPanel } from '@/components/ui/map-overlays'
import { MapSketch, useMapSketch } from '@/components/ui/map-sketch'
import { StyledSelect } from '@/components/ui/styled-select'
import type { Shape } from '@/lib/geo/albersOverlay'
import { sketchPolygon } from '@/lib/geo/mapSketch'
import { ToolState } from '@/lib/state/web/ToolState'
import { VRI_BASELINE_RULES, type VriUtilizationRule } from '@/lib/forestry/vriVolume'
import { AreaVolumeSummary } from './AreaVolumeSummary'
import { handOffArea } from './handoff'
import { useAreaVolume } from './useAreaVolume'

export const TIMBER_VOLUME_PAGE = '/dev/forestry/timber-volume'
const COLOR = '#15803d'
const UTILIZATIONS = [
  { value: '125', label: '12.5 cm DBH' },
  { value: '175', label: '17.5 cm DBH' },
  { value: '225', label: '22.5 cm DBH' },
  { value: 'species', label: 'Pine 12.5, others 17.5' },
]
let drawn = 0

type Position = 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right'

export function MapVolumeTool(props: {
  /** Also show a map button for the tool, beside the right-click entry. */
  button?: boolean
  position?: Position
}) {
  // Its own registry: the tool sits on maps whose pages hold none (the road designer, legal review),
  // and its read is its own on those that do.
  return (
    <ToolState>
      <VolumeTool {...props} />
    </ToolState>
  )
}

function VolumeTool({ button = false, position = 'bottom-left' }: { button?: boolean; position?: Position }) {
  const sketch = useMapSketch()
  const [drawing, setDrawing] = useState(false)
  const [area, setArea] = useState<{ key: string; shape: Shape; name: string } | null>(null)
  const [utilization, setUtilization] = useState<VriUtilizationRule>(175)
  const rules = useMemo(() => ({ ...VRI_BASELINE_RULES, utilization }), [utilization])
  const { vri, result } = useAreaVolume(area?.shape ?? null, area?.key ?? '', rules)

  const start = useRef<(first?: [number, number]) => void>(() => {})
  start.current = (first) => {
    setArea(null)
    setDrawing(true)
    sketch.start('polygon')
    if (first) sketch.add(first)
  }
  const cancel = () => {
    sketch.clear()
    setDrawing(false)
  }
  useEffect(() => {
    if (!drawing || sketch.state.mode !== 'complete') return
    const polygon = sketchPolygon(sketch.state.points)
    sketch.clear()
    setDrawing(false)
    if (polygon) setArea({ key: `drawn-${++drawn}`, shape: polygon, name: `Drawn area ${drawn}` })
    // Taken once, when the sketch completes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sketch.state.mode])

  const actions = useMemo<MapContextMenuAction[]>(
    () => [
      {
        id: 'timber-volume-area',
        label: 'Timber volume of an area…',
        description: 'Draw a polygon from here; VRI volume inside it',
        icon: Trees,
        onSelect: ({ lng, lat }) => start.current([lng, lat]),
      },
    ],
    [],
  )
  useMapContextMenuActions(actions)

  const outline = useMemo(() => area && { type: 'Feature' as const, properties: {}, geometry: area.shape }, [area])
  return (
    <>
      <MapSketch sketch={sketch} color={COLOR} testId="map-volume-sketch" />
      {outline && !drawing && <AreaOutline feature={outline} />}
      {button && !drawing && !area && (
        <MapFloatingButton
          position={position}
          title="Timber volume of an area"
          aria-label="Timber volume of an area"
          onClick={() => start.current()}
        >
          <Trees className="size-4" />
        </MapFloatingButton>
      )}
      {(drawing || area) && (
        <MapFloatingPanel position={position} className="w-72 max-w-[calc(100%-1.5rem)]">
          <section
            className="space-y-2 rounded-lg border bg-background/95 p-2.5 shadow-lg backdrop-blur-sm"
            aria-label="Timber volume of an area"
            data-testid="map-volume-tool"
          >
            <div className="flex items-start justify-between gap-2">
              <h2 className="flex items-center gap-1.5 text-sm font-semibold">
                <Trees className="size-4 text-success" aria-hidden="true" />
                Timber volume of an area
              </h2>
              <button
                type="button"
                className="rounded p-0.5 text-muted-foreground hover:bg-muted"
                aria-label="Close"
                onClick={() => {
                  cancel()
                  setArea(null)
                }}
              >
                <X className="size-4" />
              </button>
            </div>
            {drawing ? (
              <>
                <p className="text-xs text-muted-foreground">
                  Click the map to add corners; click the first corner or double-click to finish.
                </p>
                <div className="flex gap-1.5">
                  <Button size="xs" disabled={!sketch.canFinish} onClick={sketch.finish}>
                    Finish area
                  </Button>
                  <Button size="xs" variant="outline" onClick={cancel}>
                    Cancel
                  </Button>
                </div>
              </>
            ) : area ? (
              <>
                {vri.loading && (
                  <InlineAlert loading>
                    Reading the inventory from DataBC{vri.count ? `: ${vri.count} stands` : '…'}
                  </InlineAlert>
                )}
                {vri.error && (
                  <InlineAlert tone="error">
                    <span>{vri.error}</span>{' '}
                    <Button size="2xs" variant="outline" onClick={vri.retry}>
                      Retry
                    </Button>
                  </InlineAlert>
                )}
                {result && <AreaVolumeSummary estimate={result.estimate} />}
                <StyledSelect
                  aria-label="Utilization"
                  className="h-7 text-xs"
                  value={String(utilization)}
                  onValueChange={(v) => setUtilization((v === 'species' ? 'species' : Number(v)) as VriUtilizationRule)}
                  options={UTILIZATIONS}
                />
                <p className="text-2xs text-muted-foreground">
                  BC VRI rank-1, net of decay, waste and breakage: an inventory estimate, not a cruise.
                </p>
                <div className="flex flex-wrap gap-1.5">
                  <Button size="xs" variant="outline" onClick={() => start.current()}>
                    <RotateCcw className="size-3" />
                    Draw another
                  </Button>
                  <Button size="xs" variant="outline" asChild>
                    <a
                      href={TIMBER_VOLUME_PAGE}
                      target="_blank"
                      rel="noreferrer"
                      onClick={() => handOffArea({ name: area.name, shape: area.shape })}
                    >
                      <ExternalLink className="size-3" />
                      Every source
                    </a>
                  </Button>
                </div>
              </>
            ) : null}
          </section>
        </MapFloatingPanel>
      )}
    </>
  )
}

function AreaOutline({ feature }: { feature: GeoJSON.Feature }) {
  const data = useMemo<GeoJSON.FeatureCollection>(() => ({ type: 'FeatureCollection', features: [feature] }), [feature])
  return (
    <MapFillLayer
      data={data}
      fillColor={COLOR}
      fillOpacity={0.12}
      lineColor={COLOR}
      lineWidth={2.5}
      interactive={false}
    />
  )
}
