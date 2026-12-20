import { useState, type ReactNode } from 'react'
import { RotateCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { ResultRow, ResultRowDetail } from '@/components/ui/result-list'
import { ExternalLink } from '@/components/ui/text-button'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { knownRotation } from '@/lib/airphotos/footprint'
import type { QuarterTurn } from '@/lib/airphotos/flyTables'
import type { PlacedThumbnail } from '@/lib/airphotos/reads'
import type { FrameOverPoint, YearChoice } from '@/lib/airphotos/selection'
import { AirphotoPicture } from './AirphotoPicture'

export interface ShownAirphoto {
  hit: FrameOverPoint
  rotation: QuarterTurn
  /** Where the rotation came from: fly's measurement, or the reviewer's turn. */
  rotationSource: 'digital' | 'roll' | 'chosen'
  /** The thumbnail's ground pixel, metres, once loaded. */
  pixelM: number | null
  placed: PlacedThumbnail | null
}

const ROTATION_NOTE: Record<ShownAirphoto['rotationSource'], string> = {
  digital: 'Turned by fly’s measured mapping for digital frames.',
  roll: 'Turned by fly’s measured rotation for this roll.',
  chosen:
    'No rotation is measured for this roll: turn the picture until its roads and streams match the map. The mark is only right once they do.',
}

function YearDetail({
  choice,
  point,
  placed,
  actions,
  onShow,
}: {
  choice: YearChoice
  point: readonly [number, number]
  placed: Map<number, PlacedThumbnail>
  actions?: (shown: ShownAirphoto) => ReactNode
  onShow?: (shown: ShownAirphoto | null) => void
}) {
  const [frameId, setFrameId] = useState(choice.best.frame.id)
  const hit = choice.frames.find((f) => f.frame.id === frameId) ?? choice.best
  const known = knownRotation(hit.frame)
  const [chosen, setChosen] = useState<Record<number, QuarterTurn>>({})
  const rotation = chosen[hit.frame.id] ?? known?.rotation ?? 0
  const [view, setView] = useState<'close' | 'frame'>('close')
  const [pixelM, setPixelM] = useState<number | null>(null)
  const shown: ShownAirphoto = {
    hit,
    rotation,
    rotationSource: chosen[hit.frame.id] !== undefined || !known ? 'chosen' : known.source,
    pixelM,
    placed: placed.get(hit.frame.id) ?? null,
  }
  const turn = () => {
    const next = ((rotation + 90) % 360) as QuarterTurn
    setChosen((c) => ({ ...c, [hit.frame.id]: next }))
    onShow?.({ ...shown, rotation: next, rotationSource: 'chosen' })
  }
  const f = hit.frame
  return (
    <div className="space-y-2" data-testid="airphoto-year-detail">
      {choice.frames.length > 1 && (
        <div className="flex flex-wrap gap-1" role="group" aria-label={`Frames of ${choice.year}`}>
          {choice.frames.map((h) => (
            <Button
              key={h.frame.id}
              size="sm"
              variant={h.frame.id === hit.frame.id ? 'default' : 'outline'}
              aria-pressed={h.frame.id === hit.frame.id}
              onClick={() => {
                setFrameId(h.frame.id)
                setPixelM(null)
                onShow?.(null)
              }}
            >
              {h.frame.tag} · {h.frame.scale}
            </Button>
          ))}
        </div>
      )}
      <SegmentedControl
        size="sm"
        label="Picture view"
        value={view}
        options={[
          { value: 'close', label: 'Close up' },
          { value: 'frame', label: 'Whole frame' },
        ]}
        onChange={setView}
      />
      {f.thumbnailUrl ? (
        <AirphotoPicture
          key={`${f.id}-${view}`}
          url={f.thumbnailUrl}
          footprint={hit.footprint}
          rotation={rotation}
          point={point}
          view={view}
          label={`Air photo ${f.tag}, ${f.date}`}
          onPixelSize={setPixelM}
        />
      ) : (
        <p className="text-muted-foreground">The catalogue lists no thumbnail for this frame.</p>
      )}
      <div className="flex items-start gap-2">
        <Button size="sm" variant="outline" onClick={turn} aria-label="Turn the picture a quarter clockwise">
          <RotateCw className="h-3.5 w-3.5" aria-hidden="true" /> Turn
        </Button>
        <p className="text-2xs text-muted-foreground" data-testid="airphoto-rotation-note">
          {ROTATION_NOTE[shown.rotationSource]}
        </p>
      </div>
      <p className="text-2xs text-muted-foreground">
        {f.date} · {f.scale || f.media} · {f.media}
        {pixelM ? ` · thumbnail pixel about ${pixelM.toFixed(1)} m` : ''}. Footprint estimated from the catalogued scale
        on flat ground (fly’s method), so it is smaller than the true frame on most terrain.
      </p>
      <div className="flex flex-wrap gap-x-3 gap-y-1">
        {f.thumbnailUrl && <ExternalLink href={f.thumbnailUrl}>Thumbnail</ExternalLink>}
        {f.flightLogUrl && <ExternalLink href={f.flightLogUrl}>Flight log</ExternalLink>}
        {shown.placed && <ExternalLink href={shown.placed.itemUrl}>Placed by fly (STAC)</ExternalLink>}
      </div>
      {onShow && (
        <Button size="sm" variant="outline" onClick={() => onShow(shown)}>
          Show on the map
        </Button>
      )}
      {actions?.(shown)}
    </div>
  )
}

/**
 * Historic air photos over a point, one row a year (the best frame of the year, `bestPerYear`), the
 * open row showing its picture with the point marked, its other frames, and the caller's actions
 * (mark the crossing seen, show it on a map).
 */
export function AirphotoYears({
  years,
  point,
  placed,
  actions,
  onShow,
}: {
  years: readonly YearChoice[]
  point: readonly [number, number]
  placed: Map<number, PlacedThumbnail>
  actions?: (shown: ShownAirphoto) => ReactNode
  onShow?: (shown: ShownAirphoto | null) => void
}) {
  const [open, setOpen] = useState<number | null>(null)
  return (
    <ul className="divide-y divide-border" data-testid="airphoto-years">
      {years.map((y) => (
        <li key={y.year} data-year={y.year}>
          <ResultRow
            selected={open === y.year}
            title={`${y.year} · ${y.best.frame.tag}`}
            subtitle={`${y.best.frame.scale || y.best.frame.media} · ${y.best.frame.date}${placed.has(y.best.frame.id) ? ' · placed by fly' : ''}`}
            meta={y.reason}
            trailing={
              y.frames.length > 1 ? <span className="text-xs font-normal">{y.frames.length} frames</span> : undefined
            }
            onClick={() => {
              setOpen(open === y.year ? null : y.year)
              onShow?.(null)
            }}
          />
          {open === y.year && (
            <ResultRowDetail>
              <YearDetail choice={y} point={point} placed={placed} actions={actions} onShow={onShow} />
            </ResultRowDetail>
          )}
        </li>
      ))}
    </ul>
  )
}
