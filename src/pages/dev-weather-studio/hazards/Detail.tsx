import { useEffect, useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { MapPopupCard } from '@/components/ui/map-popup-card'
import { KeyValueRows } from '@/components/ui/map-panels'
import { NumericRangeField } from '@/components/ui/numeric-range-field'
import { ExternalLink } from '@/components/ui/text-button'
import { hazardById, type HazardId } from './catalog'
import type { HazardRecord } from './records'
import { BODY_WAVES } from './seismic'
import { usBulletin } from './warnings'

export interface Hit {
  id: HazardId
  source: string
  record: HazardRecord
  faultId?: number
}

function Bulletin({ url }: { url: string }) {
  const [body, setBody] = useState('Reading NWS bulletin…')
  useEffect(() => {
    const controller = new AbortController()
    usBulletin(url, controller.signal).then(
      (value) => {
        if (!controller.signal.aborted) setBody(value)
      },
      () => {
        if (!controller.signal.aborted) setBody('Bulletin text unavailable. Check the official source.')
      },
    )
    return () => controller.abort()
  }, [url])
  return <p className="whitespace-pre-wrap break-words text-xs">{body}</p>
}

function Note({ item }: { item: Hit }) {
  const [open, setOpen] = useState(false)
  const { record } = item
  const cap = record.bulletinUrl
  const body = record.note && (
    <p className="whitespace-pre-wrap break-words text-xs text-muted-foreground">{record.note}</p>
  )
  if (!cap && (record.note?.length ?? 0) < 320) return body
  return (
    <details onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary className="cursor-pointer py-1 font-medium text-primary">Read bulletin</summary>
      {cap ? open && <Bulletin url={cap} /> : body}
    </details>
  )
}

/** Relative travel from focus to an example receiver in uniform rock.
 * No real-time countdown, epicentral distance estimate or prediction. */
export function DepthProfile({ depth, color }: { depth: number; color: string }) {
  const [km, setKm] = useState(50)
  const path = Math.hypot(depth, km)
  const scale = Math.min(1.4, 78 / Math.max(1, depth))
  const x = 58 + km * scale,
    y = 28 + depth * scale
  return (
    <details className="rounded-lg border border-border bg-muted/30">
      <summary className="cursor-pointer px-2 py-1.5 font-medium text-foreground">Depth & wave travel example</summary>
      <div className="space-y-2 p-2 pt-0">
        <svg
          viewBox="0 0 250 120"
          className="rounded bg-background text-foreground ring-1 ring-border"
          role="img"
          aria-label={`Focus at ${depth} km deep. Example receiver ${km} km from the epicentre.`}
        >
          <path className="fill-foreground/20" d="M10 28 42 12H240L208 28Z" />
          <path className="fill-foreground/10" d="M10 28H208V114H10Z" />
          <path className="fill-foreground/15" d="M208 28 240 12V98L208 114Z" />
          <path d={`M58 28V${y}`} className="stroke-muted-foreground" strokeDasharray="3 3" />
          <path d={`M58 ${y}L${x} 28`} stroke="var(--ws-cyan)" strokeWidth="1.8" />
          <circle cx={58} cy={y} r={10} fill={color} opacity={0.24} />
          <circle cx={58} cy={y} r={4} fill={color} />
          <path fill="var(--ws-cyan)" d={`M${x - 5} 28h10l-5 -8Z`} />
          <g fill="currentColor" fontSize="11">
            <text x="10" y="10">
              Surface
            </text>
            <text x="69" y={Math.max(y + 3, 48)}>
              {depth.toFixed(1)} km deep
            </text>
          </g>
        </svg>
        <NumericRangeField label="Distance from epicentre" value={km} onChange={setKm} step={5} max={100} unit="km" />
        <p className="font-medium tabular-nums">
          {BODY_WAVES.map((w) => w.name + ' wave ' + (path / w.speed).toFixed(1) + ' s').join(' · ')}
        </p>
        <p className="text-[11px] leading-4 text-muted-foreground">
          Illustration with constant speeds of 6 and 3.5 km/s in uniform rock. Actual arrival times vary.
        </p>
      </div>
    </details>
  )
}

export function Detail({ items, close }: { items: Hit[]; close: () => void }) {
  const [index, select] = useState(0)
  const { id, record, source } = items[index]
  const rows = record.rows.flatMap(([label, value]) => (value == null || value === '' ? [] : [{ label, value }]))
  const count = items.length
  const action = count > 1 && (
    <div className="flex items-center gap-1 tabular-nums">
      <button
        type="button"
        className="rounded p-1 hover:bg-accent touch:p-2"
        aria-label="Previous hazard"
        onClick={() => select((index + count - 1) % count)}
      >
        <ChevronLeft className="size-4" aria-hidden="true" />
      </button>
      <span>
        {index + 1}/{count}
      </span>
      <button
        type="button"
        className="rounded p-1 hover:bg-accent touch:p-2"
        aria-label="Next hazard"
        onClick={() => select((index + 1) % count)}
      >
        <ChevronRight className="size-4" aria-hidden="true" />
      </button>
    </div>
  )
  return (
    <MapPopupCard
      className="w-[min(290px,78vw,var(--hazard-width))] max-h-[min(440px,var(--hazard-height))] overflow-y-auto overscroll-contain rounded-xl border border-[var(--ws-line)] bg-[var(--ws-panel)] p-3 text-popover-foreground shadow-lg"
      title={record.title}
      eyebrow={
        <>
          <span
            aria-hidden="true"
            className="mr-1.5 inline-block size-2 rounded-full"
            style={{ backgroundColor: record.color }}
          />
          {source}
        </>
      }
      subtitle={record.subtitle}
      onClose={close}
      actions={
        <div className="flex w-full items-center justify-between gap-2">
          <ExternalLink href={record.url ?? hazardById(id).url}>Official source</ExternalLink>
          {action}
        </div>
      }
    >
      {rows.length > 0 && <KeyValueRows variant="stack" rows={rows} />}
      {record.depth !== undefined && record.depth >= 0 && (
        <DepthProfile key={index} depth={record.depth} color={record.color} />
      )}
      <Note key={index} item={items[index]} />
    </MapPopupCard>
  )
}
