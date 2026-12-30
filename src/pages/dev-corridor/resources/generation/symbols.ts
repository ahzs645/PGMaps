import { useEffect, useMemo } from 'react'
import type { MapMouseEvent } from 'maplibre-gl'
import { metresPerPixel } from '@pgmaps/geo-toolkit/calculations/solid-models'
import type { MapEffect, MapEffectFrame } from '@pgmaps/geo-toolkit/map/map-effects'
import { useMap } from '@/components/ui/map'
import type { Site } from '../model'
import { dimensions, type Turbine } from './turbine'

type WindSymbol = { id: string; x: number; y: number; height: number; radius: number }

/** A screen symbol upright over the recorded point. Enlarge it at provincial
 * scale and limit it at street level. Keep the hub and radius in proportion. */
export function symbols(
  records: Turbine[],
  selected: string | undefined,
  project: MapEffectFrame['project'],
  width: number,
  height: number,
  zoom: number,
) {
  const visible: WindSymbol[] = []
  const draw = (t: Turbine) => {
    const point = project(...t.at)
    if (!point) return
    const [x, y] = point
    if (x < 0 || y < 0 || x > width || y > height) return
    const size = dimensions(t)
    if (!size) return
    const px = Math.max(0.2, Math.min(0.44, 1 / metresPerPixel(t.at[1], zoom)))
    const radius = size.radius * px
    const top = y - size.top * px
    if (
      visible.some(
        (s) => Math.abs(s.x - x) < s.radius + radius + 4 && top < s.y + 6 && s.y - s.height - s.radius < y + 6,
      )
    )
      return
    visible.push({ id: t.name, x, y, radius, height: size.hub * px })
  }
  const focused = selected && records.find((t) => t.name === selected)
  if (focused) draw(focused)
  for (const record of records) if (record !== focused) draw(record)
  return visible
}

const DARK = { halo: '#06141f', chosen: '#86ffe7', mast: '#e0f4fa', sweep: 'rgba(118,255,225,0.65)' }
const LIGHT = { halo: '#ffffff', chosen: '#0b7a69', mast: '#23465a', sweep: 'rgba(11,122,105,0.6)' }

function drawings(records: Turbine[], light: boolean, selected?: string) {
  const ink = light ? LIGHT : DARK
  let drawn: WindSymbol[] = []
  const effect: MapEffect = ({ context, project, width, height, map }) => {
    drawn = symbols(records, selected, project, width, height, map.getZoom())
    for (const s of drawn) {
      context.save()
      context.translate(s.x, s.y - s.height)
      context.shadowBlur = 3
      context.shadowColor = ink.halo
      context.fillStyle = s.id === selected ? ink.chosen : ink.mast
      const r = s.radius
      context.beginPath()
      context.moveTo(-0.55, 0)
      context.lineTo(-1.35, s.height)
      context.lineTo(1.35, s.height)
      context.lineTo(0.55, 0)
      context.fill()
      if (s.id === selected) {
        context.strokeStyle = ink.sweep
        context.beginPath()
        context.arc(0, 0, r, 0, Math.PI * 2)
        context.stroke()
      }
      context.rotate(0.38)
      for (let i = 0; i < 3; i++) {
        context.rotate((2 * Math.PI) / 3)
        context.beginPath()
        context.moveTo(-0.6, 0)
        context.lineTo(-1.2, -r * 0.27)
        context.lineTo(0, -r)
        context.lineTo(0.7, -r * 0.32)
        context.lineTo(0.5, 0)
        context.fill()
      }
      context.restore()
    }
  }
  const pick = ({ point }: MapMouseEvent) =>
    drawn.find((s) => {
      const dx = point.x - s.x
      const dy = s.y - point.y
      return dy > 6 && ((Math.abs(dx) < 4 && dy <= s.height) || Math.hypot(dx, dy - s.height) < s.radius + 2)
    })
  const pinHeight = () => {
    const first = drawn[0]
    return first && first.id === selected ? first.height + first.radius + 25 : 47
  }
  return { effect, pick, pinHeight }
}

export function useTurbineSymbols(
  records: Turbine[] | undefined,
  selected: string | undefined,
  rows: Site[],
  choose: (row: Site) => void,
  interactive: boolean,
  light: boolean,
) {
  const { map, isLoaded } = useMap()
  const drawing = useMemo(() => records && drawings(records, light, selected), [records, light, selected])
  useEffect(() => {
    if (!map || !isLoaded || !drawing || !interactive) return
    const canvas = map.getCanvas()
    let hovering = false
    const hover = (e: MapMouseEvent) => {
      const on = !map.isMoving() && !!drawing.pick(e)
      if (hovering !== on) canvas.style.cursor = on ? 'pointer' : ''
      hovering = on
    }
    const clear = () => {
      if (hovering) canvas.style.cursor = ''
      hovering = false
    }
    const click = (e: MapMouseEvent) => {
      const symbol = drawing.pick(e)
      if (!symbol || e.defaultPrevented || e.originalEvent.defaultPrevented) return
      const site = rows.find((row) => row.id === symbol.id)
      if (site) {
        e.preventDefault()
        choose(site)
      }
    }
    map.on('click', click)
    map.on('mousemove', hover)
    map.on('movestart', clear)
    return () => {
      clear()
      map.off('click', click)
      map.off('mousemove', hover)
      map.off('movestart', clear)
    }
  }, [map, isLoaded, drawing, rows, choose, interactive])
  return drawing
}
