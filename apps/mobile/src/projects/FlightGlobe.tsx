import { useState, useMemo, useRef, useEffect } from 'react'
import { View, type GestureResponderEvent } from 'react-native'
import { clampFlightZoom, flightPinch } from '@/lib/mapApps/flightStyle'
import Svg, { Circle, Path, Text, G, Rect, Defs, RadialGradient, Stop } from 'react-native-svg'
import type { flightDestinations, ProjectGlobeMap } from '@/lib/mapApps/projectMaps'
import type { defaults, modes } from '@/lib/mapApps/flightStyle'
import { arcPath, globeGeometry } from './flightGeometry'
import { useTheme } from '../components/theme'

type Props = {
  hub: ProjectGlobeMap['airports'][number]
  routes: ReturnType<typeof flightDestinations>
  selected: string
  spin: boolean
  playing: boolean
  mode: (typeof modes)[number]
  flat: boolean
  style: typeof defaults
  onZoom: (scale: number) => void
  labels: string
  landColor: string
  routeColor: string
  showRoutes: boolean
  showAirports: boolean
}
export function FlightGlobe({
  hub,
  routes,
  selected,
  spin,
  playing,
  mode,
  flat,
  style,
  onZoom,
  labels,
  landColor,
  routeColor,
  showRoutes,
  showAirports,
}: Props) {
  const theme = useTheme()
  const dest = routes[0]
  const [lat, lon] = hub.location
  const startLon = lon + (selected ? (((dest.location[1] - lon + 540) % 360) - 180) / 2 : 0)
  const startLat = selected ? (dest.location[0] + lat) / 2 : lat
  const [drag, setDrag] = useState({ x: 0, y: 0 })
  const pinch = useMemo(() => flightPinch(), [])
  const touching = useRef(false)
  const lastTouch = useRef<{ pageX: number; pageY: number } | undefined>(undefined)
  function touch({ nativeEvent: { touches } }: GestureResponderEvent) {
    touching.current = touches.length > 0
    const zoom = pinch(touches, style.scale)
    const previous = lastTouch.current
    // Rebase when going between one and two fingers. The pinch must
    // never rotate the globe, even if the fingers leave separately.
    const next = touches.length === 1 ? touches[0] : undefined
    lastTouch.current = next
    if (zoom !== undefined) onZoom(zoom)
    if (!previous || !next) return
    const dx = ((next.pageX - previous.pageX) * 0.45) / style.scale
    const dy = ((next.pageY - previous.pageY) * 0.45) / style.scale
    setDrag((p) => ({
      x: p.x - dx,
      y: flat ? p.y : Math.max(-88 - startLat, Math.min(88 - startLat, p.y + dy)),
    }))
  }
  function endTouch() {
    touching.current = false
    lastTouch.current = undefined
    pinch([], style.scale)
  }
  const [time, tick] = useState(0)
  const rotation = useRef(0)
  const active = playing && mode !== 'Static' && showRoutes
  useEffect(() => {
    if (!(active || (spin && !flat))) return
    let last = Date.now()
    const timer = setInterval(() => {
      const now = Date.now(),
        delta = Math.min(0.12, (now - last) / 1000)
      last = now
      if (active) tick((t) => t + delta * style.speed)
      if (spin && !flat && !touching.current) {
        rotation.current += delta * 6
        setDrag((p) => ({ ...p }))
      }
    }, 1000 / 24)
    return () => clearInterval(timer)
  }, [active, spin, flat, style.speed])
  const centerLon = startLon + drag.x + rotation.current
  const centerLat = startLat + drag.y
  const geo = useMemo(
    () => globeGeometry([centerLon, centerLat], flat, style.scale),
    [centerLon, centerLat, flat, style.scale],
  )
  const arcs = useMemo(() => routes.map((a) => geo.arc(hub, a, style.arcHeight)), [geo, routes, hub, style.arcHeight])
  const r = style.size * 370
  const placed: { x: number; y: number; w: number }[] = []
  function label(text: string, x: number, y: number) {
    const w = text.length * 12 + 22
    const left = Math.max(w / 2 + 4, Math.min(796 - w / 2, x))
    for (const offset of [-36, 38, -78, 80]) {
      const mid = y + offset
      if (
        mid < 18 ||
        mid > 782 ||
        placed.some((a) => Math.abs(a.x - left) < (a.w + w) / 2 + 4 && Math.abs(a.y - mid) < 38)
      )
        continue
      placed.push({ x: left, y: mid, w })
      return (
        <G>
          <Rect x={left - w / 2} y={mid - 17} width={w} height={34} rx={9} fill={theme.card} opacity={0.96} />
          <Text x={left} y={mid + 7} fontSize={21} fontWeight="600" textAnchor="middle" fill={theme.label}>
            {text}
          </Text>
        </G>
      )
    }
    return null
  }
  return (
    <View
      onStartShouldSetResponder={() => true}
      onResponderStart={touch}
      onResponderMove={touch}
      onResponderEnd={touch}
      onResponderRelease={endTouch}
      onResponderTerminate={endTouch}
      style={{ flex: 1 }}
      accessible
      accessibilityLabel={hub.city + ' to ' + routes.map((a) => a.city).join(', ')}
      accessibilityHint={flat ? 'Drag to pan. Pinch to zoom.' : 'Drag to rotate. Pinch to zoom.'}
      accessibilityRole="adjustable"
      accessibilityValue={{ text: 'Zoom ' + Math.round(style.scale * 100) + '%' }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={({ nativeEvent: { actionName } }) => {
        if (actionName === 'increment' || actionName === 'decrement')
          onZoom(clampFlightZoom(style.scale + (actionName === 'increment' ? 0.1 : -0.1)))
      }}
    >
      <Svg width="100%" height="100%" viewBox="0 0 800 800">
        <Defs>
          <RadialGradient id="shade" cx="40%" cy="32%" rx="68%" ry="68%">
            <Stop offset={0} stopColor={theme.card} stopOpacity={0.15} />
            <Stop offset={1} stopColor={theme.tint} stopOpacity={0.22} />
          </RadialGradient>
        </Defs>
        <Path d={geo.ocean} fill="url(#shade)" stroke={theme.tint} strokeWidth={1.4} strokeOpacity={0.5} />
        <Path
          d={geo.land}
          fill={landColor}
          fillOpacity={Math.min(1, style.mapBrightness / 10)}
          stroke={landColor}
          strokeWidth={0.85}
        />
        <Path d={geo.grid} stroke={theme.secondaryLabel} strokeOpacity={0.22} strokeWidth={0.8} fill="none" />
        {showRoutes
          ? arcs.map((arc, i) => {
              const a = routes[i]
              const t = (time / (3 + a.distance / 4000) + i * 0.137) % 1
              const end = t * (1 + style.trail)
              const mid = arc[40]
              return (
                <G key={a.code}>
                  <Path
                    d={arcPath(arc, 0, mode === 'Draw' ? Math.min(1, t * 1.4) : 1)}
                    fill="none"
                    stroke={routeColor}
                    strokeWidth={style.arcWidth * 4}
                    strokeOpacity={mode === 'Flow' ? 0.5 : 1}
                  />
                  {mode === 'Flow' ? (
                    <Path
                      d={arcPath(arc, Math.max(0, end - style.trail), Math.min(1, end))}
                      fill="none"
                      stroke={routeColor}
                      strokeWidth={style.arcWidth * 7}
                      strokeLinecap="round"
                    />
                  ) : null}
                  {labels === 'Distances' && mid
                    ? label(Math.round(a.distance).toLocaleString() + ' km', mid.x, mid.y)
                    : null}
                </G>
              )
            })
          : null}
        {showAirports
          ? [hub, ...routes].map((a, i) => {
              const p = geo.airport(a, style.markerElevation * (1 - style.markerSurface))
              if (!p) return null
              const { x, y } = p
              return (
                <G key={a.code}>
                  <Circle
                    cx={x}
                    cy={y}
                    r={i ? r : r * 1.4}
                    fill={i ? routeColor : theme.label}
                    stroke={theme.card}
                    strokeWidth={3}
                  />
                  {labels === 'Pulse' ? (
                    <Circle
                      cx={x}
                      cy={y}
                      r={r + 22 * (time % 1)}
                      fill="none"
                      stroke={routeColor}
                      strokeWidth={2}
                      opacity={1 - (time % 1)}
                    />
                  ) : null}
                  {labels === 'Bars' && i > 0 ? (
                    <Path
                      d={'M' + x + ' ' + y + 'v-' + routes[i - 1].distance / 160}
                      stroke={routeColor}
                      strokeWidth={8}
                    />
                  ) : null}
                  {labels === 'Cities' || labels === 'Codes'
                    ? label(labels === 'Cities' ? a.city : a.code, x, y)
                    : null}
                </G>
              )
            })
          : null}
      </Svg>
    </View>
  )
}
