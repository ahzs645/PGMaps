/**
 * Valley floors delineated in the browser for the area in view: flooded's valley confinement
 * algorithm (`src/lib/floodplain/vca.ts`) on NRCan's MRDEM-30 and the FWA streams, in a worker.
 * The result is a picture on the map and the area inside the view. A screen, not a survey: 30 m
 * elevation, no waterbodies, the bankfull regression's defaults.
 */
import { useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { SelectField } from '@/components/ui/form-field'
import type { MapRef } from '@/components/ui/map'
import { InlineAlert, KeyValueRows } from '@/components/ui/map-panels'
import { FLOOD_SCENARIOS } from '@/lib/floodplain/vca'
import { runValleyConfinement, type VcaRunResult } from '@/lib/floodplain/vcaClient'
import { FWA_STREAMS_CREDIT, MRDEM_CREDIT, VCA_DEFAULT_MIN_ORDER, type LonLatBounds } from '@/lib/floodplain/vcaRun'
import type { ValleyPicture } from './FloodplainLayers'

type Run =
  | { state: 'idle' }
  | { state: 'running'; stage: string }
  | { state: 'done'; result: VcaRunResult; floodFactor: number }
  | { state: 'error'; message: string }

const ORDERS = [1, 2, 3, 4, 5]
const fmt = (v: number, digits = 0) =>
  v.toLocaleString('en-CA', { minimumFractionDigits: digits, maximumFractionDigits: digits })

export function ValleyDelineation({
  map,
  onPicture,
}: {
  /** The page's map (its sidebar is outside the map's context). */
  map: MapRef | null
  onPicture: (picture: ValleyPicture | null) => void
}) {
  const [floodFactor, setFloodFactor] = useState(6)
  const [minOrder, setMinOrder] = useState(VCA_DEFAULT_MIN_ORDER)
  const [run, setRun] = useState<Run>({ state: 'idle' })
  const abort = useRef<AbortController | null>(null)
  useEffect(() => () => abort.current?.abort(), [])

  const start = async () => {
    if (!map) return
    abort.current?.abort()
    const controller = new AbortController()
    abort.current = controller
    const b = map.getBounds()
    const bounds: LonLatBounds = [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()]
    const canvas = map.getCanvas()
    // About one picture pixel to a screen pixel, at most 1600 wide.
    const scale = Math.min(1, 1600 / canvas.clientWidth)
    const pictureWidth = Math.max(64, Math.round(canvas.clientWidth * scale))
    const pictureHeight = Math.max(64, Math.round(canvas.clientHeight * scale))
    setRun({ state: 'running', stage: 'Starting' })
    try {
      const result = await runValleyConfinement(
        { bounds, minOrder, params: { floodFactor }, pictureWidth, pictureHeight },
        controller.signal,
        (stage) => setRun({ state: 'running', stage }),
      )
      const image = await createImageBitmap(
        new ImageData(new Uint8ClampedArray(result.rgba), pictureWidth, pictureHeight),
      )
      onPicture({ image, bounds })
      setRun({ state: 'done', result, floodFactor })
    } catch (error) {
      if (!controller.signal.aborted)
        setRun({ state: 'error', message: error instanceof Error ? error.message : 'The delineation failed.' })
    }
  }

  const clear = () => {
    abort.current?.abort()
    onPicture(null)
    setRun({ state: 'idle' })
  }

  const done = run.state === 'done' ? run : null
  return (
    <div className="space-y-3" data-testid="valley-delineation">
      <div className="grid grid-cols-2 gap-2">
        <SelectField
          label="Flood factor"
          value={String(floodFactor)}
          onChange={(event) => setFloodFactor(Number(event.target.value))}
        >
          {FLOOD_SCENARIOS.map((s) => (
            <option key={s.id} value={String(s.floodFactor)}>
              {s.floodFactor} · {s.label}
            </option>
          ))}
        </SelectField>
        <SelectField
          label="Streams from order"
          value={String(minOrder)}
          onChange={(event) => setMinOrder(Number(event.target.value))}
        >
          {ORDERS.map((o) => (
            <option key={o} value={String(o)}>
              {o}
            </option>
          ))}
        </SelectField>
      </div>
      <div className="flex gap-2">
        <Button size="sm" onClick={() => void start()} disabled={!map || run.state === 'running'}>
          {run.state === 'running' ? 'Delineating…' : 'Delineate in this view'}
        </Button>
        {(done || run.state === 'error') && (
          <Button size="sm" variant="outline" onClick={clear}>
            Clear
          </Button>
        )}
      </div>
      {run.state === 'running' && <InlineAlert loading>{run.stage}</InlineAlert>}
      {run.state === 'error' && <InlineAlert tone="error">{run.message}</InlineAlert>}
      {done && (
        <KeyValueRows
          variant="divided"
          rows={[
            { key: 'area', label: 'Valley floor in view', value: `${fmt(done.result.areaHa, 1)} ha` },
            { key: 'ff', label: 'Flood factor', value: String(done.floodFactor) },
            { key: 'streams', label: 'Stream lines', value: fmt(done.result.streams) },
            {
              key: 'grid',
              label: 'Grid (30 m)',
              value: `${fmt(done.result.cells[0])} × ${fmt(done.result.cells[1])}`,
            },
            { key: 'gentle', label: 'Slope ≤ 9 %', value: `${fmt(done.result.counts.gentleSlope)} cells` },
            { key: 'flood', label: 'Under the flood surface', value: `${fmt(done.result.counts.flooded)} cells` },
            { key: 'time', label: 'Time', value: `${fmt(done.result.millis / 1000, 1)} s` },
          ]}
        />
      )}
      <p className="text-xs text-muted-foreground">
        flooded&apos;s valley confinement algorithm run here, on 30 m elevation, without lakes and wetlands. On
        flooded&apos;s own test area it gives 288.8 ha against its published 287.3. {MRDEM_CREDIT}. {FWA_STREAMS_CREDIT}
        .
      </p>
    </div>
  )
}
