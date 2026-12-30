import { useEffect, useMemo, useRef, useState, type PointerEvent } from 'react'
import { Columns2, ScanLine } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { FORM_INPUT_CLASS, SelectField } from '@/components/ui/form-field'
import { InlineAlert } from '@/components/ui/map-panels'
import { NumericRangeField } from '@/components/ui/numeric-range-field'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { ExternalLink, TextButton } from '@/components/ui/text-button'
import { ToggleRow } from '@/components/ui/toggle-row'
import type { Product, StationPair, StationReply, StationRequest } from './level3'
import { classes, products, stationGate, stationPixels } from './level3View'
import { SITE_PATTERN } from './sources'

const size = 460
const note = 'text-[11px] leading-4 text-[var(--ws-dim)]'
type Point = { east: number; north: number }

// A displayed pixel can span several native gates. Read its exact centre.
function pixelCentre(value: number) {
  const index = Math.min(size - 1, Math.max(0, Math.floor(((1 + value) * size) / 2)))
  return ((index + 0.5) / size) * 2 - 1
}

function Snapshot({ scan, reference, warning }: StationPair) {
  const [radius, setRadius] = useState(120)
  const [split, setSplit] = useState(50)
  const [point, setPoint] = useState<Point | null>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const images = useMemo(
    () =>
      (reference ? [scan, reference] : [scan]).map((field) => {
        const view = stationPixels(field, radius, size)
        return { ...view, image: new ImageData(view.pixels, size, size) }
      }),
    [scan, reference, radius],
  )
  useEffect(() => {
    const context = canvas.current?.getContext('2d')
    context?.putImageData(images[0].image, 0, 0)
    const start = Math.round((size * split) / 100)
    if (images[1] && start < size) context?.putImageData(images[1].image, 0, 0, start, 0, size - start, size)
  }, [images, split])
  function inspect(event: PointerEvent<HTMLCanvasElement>) {
    const box = event.currentTarget.getBoundingClientRect()
    const east = pixelCentre((2 * (event.clientX - box.left)) / box.width - 1)
    const north = -pixelCentre((2 * (event.clientY - box.top)) / box.height - 1)
    setPoint(Math.hypot(east, north) <= 1 ? { east, north } : null)
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap justify-between gap-1 font-medium tabular-nums">
        <span>{scan.time.slice(0, 19).replace('T', ' ')} UTC</span>
        <span>{scan.tilt.toFixed(1)}°</span>
      </div>
      {warning && <InlineAlert tone="warning">{warning}</InlineAlert>}
      <SegmentedControl
        label="Level III radius"
        value={String(radius)}
        size="sm"
        options={[60, 120, 230].map((r) => ({ value: String(r), label: r + ' km' }))}
        onChange={(r) => {
          setRadius(Number(r))
          setPoint(null)
        }}
      />
      <div className="relative rounded-md bg-slate-100 dark:bg-slate-950 text-[11px] text-foreground">
        <canvas
          ref={canvas}
          width={size}
          height={size}
          className="block aspect-square w-full cursor-crosshair"
          style={{ imageRendering: 'pixelated' }}
          aria-label="North-up Level III radar. Tap, point or use arrow keys to sample the scan."
          tabIndex={0}
          onPointerMove={inspect}
          onPointerDown={inspect}
          onKeyDown={(event) => {
            const dx = Number(event.key === 'ArrowRight') - Number(event.key === 'ArrowLeft')
            const dy = Number(event.key === 'ArrowUp') - Number(event.key === 'ArrowDown')
            if (!dx && !dy) return
            event.preventDefault()
            const east = pixelCentre((point?.east ?? 0) + dx / radius)
            const north = -pixelCentre(-(point?.north ?? 0) - dy / radius)
            if (Math.hypot(east, north) <= 1) setPoint({ east, north })
          }}
        />
        <div aria-hidden="true" className="pointer-events-none absolute inset-0">
          <div className="absolute inset-0 rounded-full border border-foreground/35" />
          <div className="absolute inset-1/4 rounded-full border border-foreground/25" />
          <div className="absolute top-1/2 left-1/2 size-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white ring-1 ring-black" />
          <span className="absolute top-0 left-1/2 -translate-x-1/2 bg-card/80 px-1">N</span>
          <span className="absolute top-1 left-1">{scan.product}</span>
          <span className="absolute top-1 right-1">{reference?.product}</span>
          {reference && <div className="absolute inset-y-0 w-px bg-foreground" style={{ left: split + '%' }} />}
          {point && (
            <span
              className="absolute size-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white ring-1 ring-black"
              style={{ left: 50 + 50 * point.east + '%', top: 50 - 50 * point.north + '%' }}
            />
          )}
        </div>
      </div>
      {reference && (
        <NumericRangeField label="Split" value={split} min={0} max={100} step={1} unit="%" onChange={setSplit} />
      )}
      <p className={note}>
        {point
          ? Math.round(radius * Math.hypot(point.east, point.north)) +
            ' km from radar · ' +
            (Math.round(360 + (Math.atan2(point.east, point.north) * 180) / Math.PI) % 360) +
            '°'
          : 'Tap or point for readings. Rings at ' + radius / 2 + ' and ' + radius + ' km.'}
      </p>
      {images.map(({ scan: field, gradient, labels, ticks, unit }) => (
        <div key={field.product} className="space-y-1">
          <div className="flex justify-between gap-1 tabular-nums">
            <ExternalLink href={field.url} title="Original NOAA Level III product">
              {field.product}
            </ExternalLink>
            <span>{point ? labels[stationGate(field, point.east * radius, point.north * radius)] : unit}</span>
          </div>
          {gradient ? (
            <div className="ws-ramp">
              <div className="h-2 rounded-sm" style={{ background: gradient }} />
              {ticks.map(({ position, value }) => (
                <span key={position} style={{ left: position + '%' }}>
                  {Number(value.toFixed(2))}
                </span>
              ))}
            </div>
          ) : (
            <details>
              <summary className="cursor-pointer">Hydrometeor key</summary>
              <div className="grid grid-cols-2 gap-1 pt-1 text-[11px]">
                {Object.values(classes).map(([label, color]) => (
                  <span key={label} className="flex items-center gap-1">
                    <span className="size-2 rounded-sm" style={{ background: color }} />
                    {label}
                  </span>
                ))}
              </div>
            </details>
          )}
        </div>
      ))}
      <p className={note}>
        {reference && 'The two products share a volume start. '}Violet marks range folding. Blank gates have no value.
      </p>
    </div>
  )
}

function LoadProduct({ site, product, reference, at }: StationRequest) {
  const [reply, setReply] = useState<StationReply | null>(null)
  const [busy, setBusy] = useState(false)
  const worker = useRef<Worker | null>(null)
  useEffect(
    () => () => {
      worker.current?.terminate()
      worker.current = null
    },
    [],
  )
  function finish(next: StationReply | null) {
    worker.current?.terminate()
    worker.current = null
    setBusy(false)
    setReply(next)
  }
  function load() {
    setReply(null)
    if (at > Date.now() + 60000) return finish({ error: 'Choose a UTC time in the past.' })
    try {
      const active = new Worker(new URL('./level3.worker.ts', import.meta.url), { type: 'module' })
      worker.current = active
      setBusy(true)
      active.onmessage = ({ data }: MessageEvent<StationReply>) => {
        if (active === worker.current) finish(data)
      }
      active.onerror = () => {
        if (active === worker.current) finish({ error: 'The Level III reader stopped.' })
      }
      active.postMessage({ site, product, reference, at: at || Date.now() })
    } catch {
      finish({ error: 'Unable to start the Level III reader.' })
    }
  }
  return (
    <>
      <Button
        variant="outline"
        size="sm"
        className="w-full"
        type="button"
        disabled={!SITE_PATTERN.test(site) || !Number.isFinite(at)}
        onClick={busy ? () => finish(null) : load}
      >
        {busy ? 'Cancel Level III' : 'Load Level III'}
      </Button>
      {busy && <InlineAlert loading>Reading {site} products…</InlineAlert>}
      {reply && ('error' in reply ? <InlineAlert tone="error">{reply.error}</InlineAlert> : <Snapshot {...reply} />)}
    </>
  )
}

/** Changing the source cancels the outstanding worker and removes its
 * result. No network access before the explicit Load Level III action.
 */
export function StationProducts({ site, when }: { site: string; when: string | null }) {
  const [open, setOpen] = useState(false)
  const [product, setProduct] = useState<Product>('N0C')
  const [compare, setCompare] = useState(true)
  const base = product === 'N0S' || product === 'N0B' ? 'N0G' : 'N0B'
  const reference = compare ? base : undefined
  const at = when === null ? 0 : when ? Date.parse(when + ':59.999Z') : NaN
  return (
    <div className="space-y-2 border-y border-border py-2">
      <TextButton aria-expanded={open} onClick={() => setOpen(!open)}>
        <ScanLine className="size-3.5" aria-hidden="true" />
        {open ? 'Close Level III comparison' : 'Compare Level III products'}
      </TextButton>
      {open && (
        <>
          <p className={note}>
            {site} · {when === null ? 'Latest' : 'Archive time'} · NOAA via Unidata. This snapshot is independent of the
            Level II map and timeline.
          </p>
          <SelectField
            label="Level III product"
            className={FORM_INPUT_CLASS + ' md:text-xs'}
            value={product}
            onChange={(event) => setProduct(event.target.value as Product)}
          >
            {Object.entries(products).map(([id, [name]]) => (
              <option key={id} value={id}>
                {id} · {name}
              </option>
            ))}
          </SelectField>
          <p className={note}>{products[product][1]}</p>
          <ToggleRow
            label={'Compare with ' + products[base][0].toLowerCase()}
            tone="cyan"
            icon={Columns2}
            active={compare}
            onClick={() => setCompare(!compare)}
          />
          <LoadProduct
            key={[site, product, reference, at].join('/')}
            site={site}
            product={product}
            reference={reference}
            at={at}
          />
        </>
      )}
    </div>
  )
}
