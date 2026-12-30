import { useEffect, useMemo, useRef, useState } from 'react'
import { Pause, Play, RotateCcw } from 'lucide-react'
import type { GeoJSONSource } from 'maplibre-gl'
import { Button } from '@/components/ui/button'
import { DialogShell } from '@/components/ui/dialog-shell'
import { MapSteppedLegend } from '@/components/ui/map-panels'
import { NumericRangeField } from '@/components/ui/numeric-range-field'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { StatGroup } from '@/components/ui/stat-group'
import { ExternalLink, TextButton } from '@/components/ui/text-button'
import { usePictureLight } from '@/lib/theme/picture'
import { DEPTH_SCALE, energyLabel, type Earthquake } from './earthquakes'
import { quantity } from './records'
import { BODY_WAVES, camera, INITIAL_VIEW, PROFILE_RADII, seismicVolume, type Volume } from './seismic'
import { drawVolume, landPath } from './seismicCanvas'
import type { EarthquakeSelection } from './useHazards'

interface Props {
  focus: Earthquake
  events: Earthquake[]
  windowLabel?: string
  map: EarthquakeSelection['map']
  radius: number
  onRadius: (km: number) => void
  onClose: () => void
}

function OrbitPlot({
  map,
  focus,
  volume,
  gain,
  seconds,
}: Pick<Props, 'map' | 'focus'> & { volume: Volume; gain: number; seconds: number }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const light = usePictureLight()
  const drag = useRef<{ x: number; y: number } | null>(null)
  const hits = useRef<ReturnType<typeof drawVolume>>([])
  const [over, setOver] = useState<Earthquake>()
  const [angles, setAngles] = useState(INITIAL_VIEW)
  const [land, setLand] = useState<Path2D | null>(null)
  const [size, setSize] = useState({ width: 0, height: 0 })
  useEffect(() => {
    let active = true
    map
      ?.getSource<GeoJSONSource>('basemap-land')
      ?.getData()
      .then((data) => {
        if (active) setLand(landPath(data, focus.geometry.coordinates))
      })
      .catch(() => {
        /* The quake geometry also works without a basemap. */
      })
    return () => {
      active = false
    }
  }, [focus, map])
  useEffect(() => {
    const el = canvas.current
    if (!el) return
    const observer = new ResizeObserver(() => {
      const dpr = Math.min(2, window.devicePixelRatio || 1)
      el.width = Math.ceil(el.clientWidth * dpr)
      el.height = Math.ceil(el.clientHeight * dpr)
      el.getContext('2d')?.setTransform(dpr, 0, 0, dpr, 0, 0)
      setSize({ width: el.clientWidth, height: el.clientHeight })
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  useEffect(() => {
    const ctx = canvas.current?.getContext('2d')
    const { width, height } = size
    if (!ctx || !width || !height) return
    const view = camera(volume, angles, gain, width, height)
    hits.current = drawVolume(ctx, width, height, view, volume, focus, land, seconds, light)
  }, [angles, size, volume, gain, focus, land, seconds, light])

  function rotate(dx: number, dy: number) {
    setOver(undefined)
    setAngles((v) => ({
      azimuth: (360 + v.azimuth + dx) % 360,
      elevation: Math.max(10, Math.min(85, v.elevation + dy)),
    }))
  }
  return (
    <div className="space-y-2">
      <div className="relative h-[clamp(260px,48dvh,460px)] overflow-hidden rounded-xl border border-border bg-card">
        <canvas
          ref={canvas}
          tabIndex={0}
          className="absolute inset-0 h-full w-full touch-none cursor-grab active:cursor-grabbing"
          aria-label="Earthquake locations by depth. Drag or use the arrow keys to rotate."
          onPointerDown={(e) => {
            if (!e.isPrimary) return
            e.currentTarget.setPointerCapture(e.pointerId)
            drag.current = { x: e.clientX, y: e.clientY }
          }}
          onPointerMove={(e) => {
            if (!e.isPrimary) return
            if (drag.current) {
              rotate((e.clientX - drag.current.x) * 0.5, (e.clientY - drag.current.y) * 0.35)
              drag.current = { x: e.clientX, y: e.clientY }
            } else {
              const b = e.currentTarget.getBoundingClientRect()
              setOver(
                hits.current.find((p) => Math.hypot(p.x - e.clientX + b.left, p.y - e.clientY + b.top) < p.size + 5)
                  ?.event,
              )
            }
          }}
          onPointerLeave={() => setOver(undefined)}
          onLostPointerCapture={() => {
            drag.current = null
          }}
          onKeyDown={(e) => {
            if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return
            e.stopPropagation()
            e.preventDefault()
            rotate(
              e.key === 'ArrowLeft' ? -10 : e.key === 'ArrowRight' ? 10 : 0,
              e.key === 'ArrowUp' ? 5 : e.key === 'ArrowDown' ? -5 : 0,
            )
          }}
        />
        <div className="pointer-events-none absolute left-3 top-3 text-xs text-foreground tabular-nums">
          {volume.radius} km radius · {gain}× depth
        </div>
        {over && volume.points.some((point) => point.event === over) && (
          <div className="pointer-events-none absolute inset-x-2 bottom-2 rounded-lg bg-card/95 px-3 py-1.5 text-xs text-card-foreground">
            {over.title} · {quantity(over.depth, 'km', 2)} deep
          </div>
        )}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-1">
        <span>Drag or use arrow keys to rotate.</span>
        <TextButton tone="accent" onClick={() => setAngles(INITIAL_VIEW)}>
          <RotateCcw size={13} /> Reset view
        </TextButton>
      </div>
      <MapSteppedLegend bands={DEPTH_SCALE} />
    </div>
  )
}

const RUN_MS = 12_000

export default function EarthquakeVolume({ map, focus, events, windowLabel, radius, onRadius, onClose }: Props) {
  const volume = useMemo(() => seismicVolume(focus, events, radius), [focus, events, radius])
  const [enhance, setEnhance] = useState(true)
  const gain = enhance ? volume.enhanced : 1
  const [start, setStart] = useState<number | null>(null)
  const maxTime = Math.ceil(Math.hypot(radius, focus.depth ?? 0) / BODY_WAVES[1].speed)
  const light = usePictureLight()
  const [progress, setProgress] = useState(() => Math.min(0.22, radius / (maxTime * BODY_WAVES[0].speed)))
  const seconds = progress * maxTime
  useEffect(() => {
    if (start === null) return
    let frame: number
    const tick = (now: number) => {
      const t = Math.min(1, Math.max(0, (now - start) / RUN_MS))
      setProgress(t)
      if (t < 1) frame = requestAnimationFrame(tick)
      else setStart(null)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [start])
  return (
    <DialogShell
      title="3D earthquake view"
      subtitle={focus.title}
      context={focus.subtitle}
      portalContainer={map?.getContainer().closest<HTMLElement>('.weather-studio')}
      size="xl"
      onClose={onClose}
      closeLabel="Close 3D earthquake view"
    >
      <div className="grid gap-5 text-xs text-muted-foreground lg:grid-cols-[minmax(0,1fr)_295px]">
        <OrbitPlot {...{ map, focus, volume, gain, seconds }} />
        <div className="min-w-0 space-y-4">
          <StatGroup
            variant="tiles"
            size="sm"
            columns={3}
            items={[
              { label: 'Events', value: volume.points.length },
              { label: 'Depth', value: quantity(focus.depth, 'km', 2), compact: true },
              { label: 'Energy', value: energyLabel(focus.magnitude), compact: true, tone: 'primary' },
            ]}
          />
          <div className="space-y-1.5">
            <p className="font-medium text-foreground">Radius from epicentre</p>
            <SegmentedControl
              label="Volume radius"
              size="sm"
              value={String(radius)}
              options={PROFILE_RADII}
              onChange={(v) => onRadius(Number(v))}
            />
            {volume.enhanced > 1 && (
              <SegmentedControl
                label="Depth scale"
                size="sm"
                value={enhance ? 'expand' : 'true'}
                onChange={(v) => setEnhance(v === 'expand')}
                options={[
                  { value: 'true', label: 'True scale' },
                  { value: 'expand', label: volume.enhanced + '× depth' },
                ]}
              />
            )}
            {windowLabel && <p className="text-foreground">{windowLabel}</p>}
            <p>Filtered USGS events with reported depths. Larger dots indicate higher magnitudes.</p>
          </div>
          <div className="space-y-2 border-t border-border pt-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-semibold text-foreground">Wave illustration</h3>
              <Button
                size="sm"
                variant="secondary"
                onClick={() =>
                  setStart(start === null ? performance.now() - RUN_MS * (progress >= 1 ? 0 : progress) : null)
                }
              >
                {start === null ? (
                  <>
                    <Play size={13} /> Play waves
                  </>
                ) : (
                  <>
                    <Pause size={13} /> Pause waves
                  </>
                )}
              </Button>
            </div>
            <NumericRangeField
              label="Model time"
              value={seconds}
              max={maxTime}
              step={0.1}
              display={seconds.toFixed(1) + ' s'}
              onChange={(v) => {
                setStart(null)
                setProgress(v / maxTime)
              }}
            />
            <div className="flex items-center justify-between font-medium">
              {BODY_WAVES.map((w) => (
                <span key={w.name} style={{ color: light ? w.onLight : w.color }}>
                  {w.name} wave · {w.speed} km/s
                </span>
              ))}
            </div>
            <p>
              Accelerated illustration in uniform rock. Real arrivals depend on local geology. Follow official alerts
              for safety.
            </p>
          </div>
          <p>
            Estimated energy uses the Gutenberg–Richter relation, log₁₀ E (J) ≈ 1.5M + 4.8. The result varies with
            magnitude scale and fault properties.
          </p>
          <div className="flex justify-between">
            {focus.url && <ExternalLink href={focus.url}>USGS event</ExternalLink>}
            <span>Land · Natural Earth</span>
          </div>
        </div>
      </div>
    </DialogShell>
  )
}
