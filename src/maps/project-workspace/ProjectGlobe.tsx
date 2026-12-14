import { useEffect, useRef, useState } from 'react'
import { globeAnchorStyle, GlobeMap, type GlobeArc } from '@pgmaps/geo-toolkit/globe'
import { haversineKm } from '@pgmaps/geo-toolkit/calculations'
import { createPortal } from 'react-dom'
import { Globe2, Map as FlatMap, RotateCcw, Rotate3d, Pause, Play } from 'lucide-react'
import type { ProjectGlobeMap } from '@/lib/projectPackages'
import { useTheme } from '@/lib/theme/ThemeProvider'
import { Button } from '@/components/ui/button'
import { Slider } from '@/components/ui/slider'
import { ColorField } from '@/components/ui/color-field'
import { SelectField } from '@/components/ui/form-field'
import { ToggleRow } from '@/components/ui/toggle-row'
import { cn } from '@/lib/utils'

type Props = {
  config: ProjectGlobeMap
  visibleLayerIds: Set<string>
  routesHost: HTMLDivElement | null
  styleHost: HTMLDivElement | null
}
const labelClass =
  'pointer-events-none absolute -translate-x-1/2 translate-y-2 whitespace-nowrap rounded border bg-popover px-1.5 py-0.5 text-[10px] font-semibold text-popover-foreground shadow-sm [@supports_not_(left:anchor(center))]:hidden'
const modes = ['Flow', 'Draw', 'Static'] as const
const controls = [
  ['arcHeight', 'Arc height', 0, 0.65, 0.01],
  ['arcWidth', 'Line width', 0.2, 4, 0.1],
  ['trail', 'Trail length', 0.02, 0.8, 0.01],
  ['speed', 'Speed', 0.25, 3, 0.25],
  ['size', 'Marker size', 0.005, 0.04, 0.001],
  ['markerElevation', 'Elevation', 0, 0.12, 0.005],
  ['markerSurface', 'Surface blend', 0, 1, 0.05],
  ['mapSamples', 'Land dots', 4000, 25000, 1000],
  ['mapBrightness', 'Brightness', 1, 12, 0.5],
  ['scale', 'Zoom', 0.6, 1.6, 0.05],
] as const
const defaults = {
  arcHeight: 0.24,
  arcWidth: 0.72,
  speed: 1,
  trail: 0.17,
  size: 0.023,
  markerElevation: 0.015,
  markerSurface: 0,
  mapSamples: 24000,
  mapBrightness: 6,
  scale: 1.04,
}
function rgb(hex: string): [number, number, number] {
  const v = parseInt(hex.slice(1), 16)
  return [(v >> 16) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255]
}
function km(distance: number) {
  return Math.round(distance).toLocaleString('en-US') + ' km'
}

// Like the Index Lab factors, controls move between desktop panels and the
// mobile sheet without replacing the map or losing the current view.
export default function ProjectGlobe(props: Props) {
  const [revision, reset] = useState(0)
  return <Flights key={revision} {...props} reset={() => reset(revision + 1)} />
}

function Flights({
  config: { airports },
  routesHost,
  styleHost,
  visibleLayerIds,
  reset,
}: Props & { reset: () => void }) {
  const { resolvedTheme, forcedTheme } = useTheme()
  const dark = (forcedTheme ?? resolvedTheme) === 'dark'
  const showRoutes = visibleLayerIds.has('routes')
  const showAirports = visibleLayerIds.has('airports')
  const [hub, setHub] = useState(airports[0])
  const [selected, select] = useState('')
  const [flat, setFlat] = useState(0)
  const [spin, setSpin] = useState(false)
  const [playing, play] = useState(() => !matchMedia('(prefers-reduced-motion: reduce)').matches)
  const [mode, setMode] = useState<(typeof modes)[number]>('Flow')
  const [labels, setLabels] = useState('Codes')
  const [color, setColor] = useState<string | null>(null)
  const [dots, setDots] = useState<string | null>(null)
  const [style, setStyle] = useState(defaults)
  const { size, speed, trail, ...appearance } = style
  const destinations = airports
    .filter((a) => a !== hub)
    .map((a) => ({ ...a, distance: haversineKm(...hub.location, ...a.location) }))
    .sort((a, b) => a.distance - b.distance)
  const routes = destinations.filter((a) => !selected || a.code === selected)
  const active = [hub, ...routes]
  // Place the northern label above a pair of nearby markers on the flat map.
  const above = new Set([hub.code])
  if (flat > 0.5 && (labels === 'Codes' || labels === 'Cities')) {
    for (const {
      code,
      location: [lat, lon],
    } of routes) {
      if (routes.some(({ location: [y, x] }) => lat > y && lat - y < 12 && Math.abs(lon - x) < 32)) above.add(code)
    }
  }
  const target = routes[0]
  const delta = ((target.location[1] - hub.location[1] + 540) % 360) - 180
  const longitude = hub.location[1] + (selected ? delta / 2 : 0)
  const latitude = selected ? (target.location[0] + hub.location[0]) / 2 : hub.location[0]
  const routeColor = color ?? (dark ? '#ffb85c' : '#bc4700')
  const landColor = dots ?? (dark ? '#88ddff' : '#d5e7f6')
  const accent = rgb(routeColor)
  const arcs: GlobeArc[] = routes.map((a) => ({ from: hub.location, to: a.location, id: a.code }))
  const clock = useRef({ last: 0, phase: 0 })
  function animate(seconds: number) {
    const time = clock.current
    if (playing) time.phase += (seconds - time.last) * speed
    time.last = seconds
    const animated = arcs.map((arc, i): GlobeArc => {
      const t = (time.phase / (3 + routes[i].distance / 4000) + i * 0.137) % 1
      return {
        ...arc,
        id: mode === 'Draw' ? arc.id : undefined,
        color: accent,
        progress:
          mode === 'Draw' ? Math.min(1, t * 1.4) : [Math.max(0, t * (1 + trail) - trail), Math.min(1, t * (1 + trail))],
      }
    })
    return { arcs: mode === 'Draw' ? animated : [...arcs, ...animated] }
  }
  const transition = useRef(0)
  useEffect(() => () => cancelAnimationFrame(transition.current), [])
  function unfold(to: number) {
    cancelAnimationFrame(transition.current)
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setFlat(to)
      return
    }
    const start = performance.now()
    function tick(now: number) {
      const t = Math.min(1, (now - start) / 1000)
      setFlat(flat + (to - flat) * t * t * (3 - 2 * t))
      if (t < 1) transition.current = requestAnimationFrame(tick)
    }
    transition.current = requestAnimationFrame(tick)
  }

  return (
    <>
      {routesHost &&
        createPortal(
          <div className="space-y-3">
            <SelectField
              label="Departure airport"
              value={hub.code}
              onChange={(e) => {
                setHub(airports.find((a) => a.code === e.target.value)!)
                select('')
              }}
            >
              {airports.map((a) => (
                <option key={a.code} value={a.code}>
                  {a.city} · {a.code}
                </option>
              ))}
            </SelectField>
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold">Destinations</h3>
              <Button
                size="sm"
                variant={selected ? 'outline' : 'secondary'}
                aria-pressed={!selected}
                onClick={() => select('')}
              >
                All routes
              </Button>
            </div>
            <div className="space-y-1.5">
              {destinations.map((a) => (
                <ToggleRow
                  key={a.code}
                  tone="primary"
                  active={selected === a.code}
                  onClick={() => select(selected === a.code ? '' : a.code)}
                  leading={<span className="text-xs font-semibold text-muted-foreground">{a.code}</span>}
                  label={a.city}
                  trailing={<span className="text-xs tabular-nums text-muted-foreground">{km(a.distance)}</span>}
                />
              ))}
            </div>
            <p className="text-xs text-muted-foreground">Illustrative routes · Great-circle distances</p>
          </div>,
          routesHost,
        )}
      {styleHost &&
        createPortal(
          <div className="space-y-4 border-t pt-4">
            <SelectField label="Route animation" value={mode} onChange={(e) => setMode(e.target.value as typeof mode)}>
              {modes.map((m) => (
                <option key={m}>{m}</option>
              ))}
            </SelectField>
            <SelectField label="Labels" value={labels} onChange={(e) => setLabels(e.target.value)}>
              {['Codes', 'Cities', 'Distances', 'Pulse', 'Bars', 'None'].map((m) => (
                <option key={m}>{m}</option>
              ))}
            </SelectField>
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-medium">
              <div className="flex items-center gap-2">
                Routes
                <ColorField label="Route colour" value={routeColor} onChange={setColor} />
              </div>
              <div className="flex items-center gap-2">
                Land
                <ColorField label="Land colour" value={landColor} onChange={setDots} />
              </div>
            </div>
            {controls
              .filter(([key]) => (key !== 'speed' || mode !== 'Static') && (key !== 'trail' || mode === 'Flow'))
              .map(([key, name, min, max, step]) => (
                <div key={key} className="space-y-3 pb-2">
                  <div className="flex justify-between text-xs font-medium">
                    {name}
                    <span className="tabular-nums text-muted-foreground">{style[key]}</span>
                  </div>
                  <Slider
                    aria-label={name}
                    min={min}
                    max={max}
                    step={step}
                    value={[style[key]]}
                    onValueChange={([v]) => setStyle({ ...style, [key]: v })}
                  />
                </div>
              ))}
          </div>,
          styleHost,
        )}
      <section
        aria-label="Route viewer"
        className="flex h-full min-h-0 flex-col bg-muted/40 px-3 pb-24 pt-[calc(env(safe-area-inset-top)+4rem)] md:py-4"
      >
        <div className="flex items-center justify-end gap-2">
          <Button
            size="sm"
            variant={spin && flat < 1 ? 'secondary' : 'outline'}
            aria-pressed={spin && flat < 1}
            disabled={flat === 1}
            onClick={() => setSpin(!spin)}
          >
            <Rotate3d /> Auto-rotate
          </Button>
          <Button size="sm" variant="outline" onClick={reset}>
            <RotateCcw />
            Reset
          </Button>
        </div>
        <div className="flex min-h-0 flex-1 items-center [container-type:inline-size]">
          <GlobeMap
            label={hub.city + ' to ' + routes.map((a) => a.city).join(', ')}
            style={{ width: '100%', height: 'min(100%, 100cqw)', aspectRatio: 'auto' }}
            theme={dark ? 'dark' : 'light'}
            phi={Math.PI * (-0.5 - longitude / 180)}
            theta={latitude * 0.007}
            flatten={flat}
            autoRotate={spin ? 0.1 : false}
            {...appearance}
            baseColor={rgb(landColor)}
            glowColor={dark ? [0.12, 0.38, 0.69] : [0.77, 0.87, 0.95]}
            mapBaseBrightness={dark ? 0.085 : 0.18}
            markerColor={accent}
            markers={
              !showAirports
                ? []
                : active.map((a) => ({
                    id: a.code,
                    location: a.location,
                    size: a === hub ? size * 1.5 : size,
                    color: a === hub ? (dark ? [1, 1, 1] : [0, 0.2, 0.5]) : accent,
                  }))
            }
            arcs={showRoutes ? arcs : []}
            arcColor={mode === 'Static' ? accent : dark ? [0.54, 0.42, 0.29] : [0.66, 0.42, 0.25]}
            paused={!playing}
            onFrame={showRoutes && mode !== 'Static' ? animate : undefined}
            fallback={<p>WebGL is unavailable. You can still explore routes and distances in the airport list.</p>}
          >
            {labels === 'Distances'
              ? showRoutes &&
                routes.map((a) => (
                  <span className={labelClass} key={a.code} style={globeAnchorStyle(a.code, 'arc')}>
                    {km(a.distance)}
                  </span>
                ))
              : showAirports &&
                labels !== 'None' &&
                active.map((a) => (
                  <span
                    key={a.code}
                    style={globeAnchorStyle(a.code)}
                    className={cn(
                      labelClass,
                      above.has(a.code) && '-translate-y-[calc(100%+10px)]',
                      a === hub && 'bg-primary text-primary-foreground',
                      labels === 'Pulse' &&
                        '-translate-y-1/2 rounded-full border-2 border-primary bg-transparent p-2 motion-safe:animate-ping',
                      labels === 'Bars' && a !== hub && '-translate-y-full border-none bg-transparent p-0',
                    )}
                  >
                    {labels === 'Bars' && a !== hub ? (
                      <i
                        className="block w-2 rounded-t-sm"
                        style={{
                          backgroundColor: routeColor,
                          height: Math.round(haversineKm(...hub.location, ...a.location) / 250),
                        }}
                      />
                    ) : labels === 'Pulse' ? (
                      ''
                    ) : labels === 'Cities' ? (
                      a.city
                    ) : (
                      a.code
                    )}
                  </span>
                ))}
          </GlobeMap>
        </div>
        <p className="mb-3 text-center text-xs text-muted-foreground">
          {hub.city} · {selected ? target.city : routes.length + ' destinations'} · Drag to rotate
        </p>
        <div className="mx-auto flex w-full max-w-md items-center gap-2 rounded-lg border bg-card p-2 shadow-sm">
          <Button
            size="sm"
            variant="outline"
            disabled={!showRoutes || mode === 'Static'}
            aria-label={playing ? 'Pause routes' : 'Play routes'}
            onClick={() => play(!playing)}
          >
            {playing && showRoutes && mode !== 'Static' ? <Pause /> : <Play />}
          </Button>
          <Button
            size="sm"
            variant={flat === 0 ? 'secondary' : 'ghost'}
            aria-pressed={flat === 0}
            onClick={() => unfold(0)}
          >
            <Globe2 />
            Globe
          </Button>
          <Slider
            aria-label="Flatten globe"
            min={0}
            max={1}
            step={0.001}
            value={[flat]}
            onValueChange={([v]) => {
              cancelAnimationFrame(transition.current)
              setFlat(v)
            }}
          />
          <Button
            size="sm"
            variant={flat === 1 ? 'secondary' : 'ghost'}
            aria-pressed={flat === 1}
            onClick={() => unfold(1)}
          >
            <FlatMap />
            Map
          </Button>
        </div>
      </section>
    </>
  )
}
