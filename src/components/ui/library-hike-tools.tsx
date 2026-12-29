import { useRef, type ComponentProps, type PointerEvent } from 'react'
import { formatDuration } from '@pgmaps/geo-toolkit/calculations/travel-time'
import { TrailProfile } from '@/components/map/TrailProfile'
import { fetchBytes } from '@/lib/fetchJson'
import pack0 from '@/lib/library/bc-topo-0.zip?url'
import pack1 from '@/lib/library/bc-topo-1.zip?url'
import pack2 from '@/lib/library/bc-topo-2.zip?url'
import pack3 from '@/lib/library/bc-topo-3.zip?url'
import terrain from '@/lib/library/bc-relief.zip?url'
import { HikeTools, type MapProps } from '@/lib/library/hooks/HikeTools'
import { useRouteMap } from '@/lib/library/hooks/useRouteMap'
import type { TripDevice, TripProps } from '@/lib/library/hooks/useHikeTrip'
import { Button } from './button'
import { FORM_INPUT_CLASS } from './form-field'

const device: TripDevice = {
  watch: async (accept, error) => {
    const id = navigator.geolocation.watchPosition(
      ({ timestamp, coords: c }) =>
        accept({
          at: timestamp,
          point: [c.longitude, c.latitude],
          accuracy: c.accuracy,
          altitude: c.altitude ?? undefined,
        }),
      () => error('GPS unavailable. Enable location access and retry.'),
      { enableHighAccuracy: true, maximumAge: 3000, timeout: 30000 },
    )
    return () => navigator.geolocation.clearWatch(id)
  },
  warn: () => {
    navigator.vibrate?.([300, 150, 300])
  },
  topo: async (part) => (await fetchBytes([pack0, pack1, pack2, pack3][part])).bytes,
  terrain: async () => (await fetchBytes(terrain)).bytes,
}
export function RouteMap(props: MapProps) {
  const m = useRouteMap(props)
  const ref = useRef<SVGSVGElement>(null)
  function xy(e: PointerEvent): [number, number] {
    const r = ref.current!.getBoundingClientRect()
    return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height]
  }
  return (
    <figure className="space-y-1">
      <svg
        ref={ref}
        className="aspect-square w-full rounded-lg bg-[#ecf1e8]"
        viewBox={m.viewBox}
        aria-label={props.move ? 'Drag a route point' : 'Route overview'}
        style={{ touchAction: props.move ? 'none' : undefined }}
        onPointerDown={(e) => {
          if (m.start(...xy(e))) ref.current?.setPointerCapture(e.pointerId)
        }}
        onPointerMove={(e) => m.update(...xy(e))}
        onPointerUp={(e) => m.update(...xy(e), true)}
        onPointerCancel={m.cancel}
      >
        {m.paths.map((v, i) => (
          <path key={i} fill="none" {...v} />
        ))}
        {m.labels.map(({ x, y, z }, i) => (
          <text
            key={'z' + i}
            x={x}
            y={y}
            textAnchor="middle"
            fill="#40331f"
            fontSize={2.2 / props.zoom}
            fontWeight="bold"
            stroke="#fffbe8"
            strokeWidth={0.12 / props.zoom}
          >
            {z}
          </text>
        ))}
        {m.dots.map((v, i) => (
          <circle key={i} {...v} />
        ))}
      </svg>
      <figcaption className="text-2xs text-muted-foreground">{m.label}</figcaption>
    </figure>
  )
}
export const ui: ComponentProps<typeof HikeTools>['ui'] = {
  Group: ({ title, children }) => (
    <section className="space-y-2 rounded-lg border border-border p-2.5 text-xs">
      <h4 className="font-semibold">{title}</h4>
      {children}
    </section>
  ),
  Text: ({ children, warning }) => (
    <p
      role={warning ? 'alert' : undefined}
      className={warning ? 'font-semibold text-destructive' : 'whitespace-pre-wrap leading-relaxed'}
    >
      {children}
    </p>
  ),
  Action: ({ go, children, active }) => (
    <Button
      type="button"
      size="xs"
      variant={active ? 'default' : 'outline'}
      disabled={!go}
      onClick={go}
      className="mr-1 h-auto max-w-full whitespace-normal py-1.5"
    >
      {children}
    </Button>
  ),
  Field: ({ label, set, value }) => (
    <label className="block">
      {label}
      <input className={FORM_INPUT_CLASS} value={value} onChange={(e) => set(e.target.value)} />
    </label>
  ),
  Map: RouteMap,
  link: (url) => window.open(url, '_blank', 'noopener,noreferrer'),
}
export function WebHikeTools(props: TripProps) {
  const { stats } = props
  return (
    <>
      {stats.heights !== 'none' && (
        <div className="space-y-1 text-xs">
          <p className="font-medium">
            Est. walk · {formatDuration(stats.hours)} · {Math.round(stats.lossMetres ?? 0)} m down
          </p>
          {props.item.trail?.terrain && (
            <TrailProfile samples={stats.profile.elevations} distance={stats.lengthMetres} />
          )}
        </div>
      )}
      <HikeTools {...props} device={device} ui={ui} />
    </>
  )
}
