import { useEffect, useMemo, useRef } from 'react'
import type { ExpressionSpecification, LngLat, MapMouseEvent } from 'maplibre-gl'
import { usePersistentMap } from '@/components/ui/persistent-map'
import { dispatchMobileMapFeatureClick } from '@/components/ui/map-context'
import { attachPointerDismiss } from '@/components/ui/map-pointer'
import { useFlyToSelection } from '@/components/ui/map-fly-to'
import { transitLayout } from './layout'
import type { RouteInput } from '../lib/transitiveBundling'
import { drawNetwork, type Hit, type NetworkView } from './drawNetwork'
import { byId, type Exchange } from './network'

interface Props extends NetworkView {
  shapes: RouteInput[]
  allExchanges: Exchange[]
  onPick: (hit: Hit | null) => void
}

export function TransitLayer({ shapes, allExchanges, onPick, ...view }: Props) {
  const { map, isLoaded, theme } = usePersistentMap()
  const network = useMemo(() => transitLayout(shapes, allExchanges), [shapes, allExchanges])
  const diagrams = useMemo(() => network(view.hidden), [network, view.hidden])
  const current = useRef({ view, onPick, diagrams })
  const redraw = useRef<() => void>(undefined)
  useFlyToSelection(view.selected, {
    zoom: view.selected && 'stops' in view.selected ? 14.5 : 16,
    padding: { top: 150 },
  })
  useEffect(() => {
    current.current = { view, onPick, diagrams }
    redraw.current?.()
  })

  // CARTO places the city name directly under the Downtown transfer.
  // Leave other cities visible on the regional route and restore the
  // persistent basemap when the transit tab closes.
  useEffect(() => {
    if (!map || !isLoaded) return
    const layer = map.getLayer('place_city_r5')
    if (!layer) return
    const filter = map.getFilter(layer.id)
    if (!filter) return
    map.setFilter(layer.id, [
      'all',
      filter as ExpressionSpecification,
      ['any', ['<', ['zoom'], 10], ['!=', ['get', 'name'], 'Prince George']],
    ])
    return () => {
      if (map.style && map.getLayer(layer.id) === layer) map.setFilter(layer.id, filter)
    }
  }, [map, isLoaded])

  useEffect(() => {
    if (!map || !isLoaded) return
    const surface = document.createElement('canvas')
    const ctx = surface.getContext('2d')
    if (!ctx) return
    surface.className = 'pointer-events-none absolute inset-0 h-full w-full'
    surface.setAttribute('aria-hidden', 'true')
    surface.dataset.transitNetwork = 'true'
    const container = map.getCanvasContainer()
    container.appendChild(surface)
    const canvas = map.getCanvas()
    const tooltip = document.createElement('div')
    tooltip.className =
      'pointer-events-none absolute hidden max-w-56 rounded-lg border bg-popover px-2.5 py-1.5 text-xs font-semibold text-popover-foreground shadow-md'
    container.appendChild(tooltip)
    let pick: ReturnType<typeof drawNetwork>['pick'] | undefined
    let anchors: { id: string; point: LngLat; side: LngLat }[] = []
    let lastSearch: { center: LngLat; zoom: number; count: number } | undefined
    let moving = false
    const dismiss = () => {
      tooltip.classList.add('hidden')
      canvas.style.cursor = ''
    }
    const draw = () => {
      dismiss()
      const width = canvas.clientWidth,
        height = canvas.clientHeight
      if (!width || !height || ctx.isContextLost?.()) {
        pick = undefined
        return
      }
      const ratio = Math.min(window.devicePixelRatio || 1, 2)
      if (surface.width !== Math.round(width * ratio)) surface.width = Math.round(width * ratio)
      if (surface.height !== Math.round(height * ratio)) surface.height = Math.round(height * ratio)
      const zoom = map.getZoom()
      const { view, diagrams } = current.current
      // Follow existing labels throughout a gesture. Search for additional
      // numbers only after a substantial camera change or when it settles.
      const origin = lastSearch && map.project(lastSearch.center)
      moving = map.isMoving()
      const refresh =
        !lastSearch ||
        !origin ||
        anchors.length < lastSearch.count * 0.7 ||
        Math.abs(zoom - lastSearch.zoom) >= 0.35 ||
        Math.abs(origin.x - width / 2) > width / 3 ||
        Math.abs(origin.y - height / 2) > height / 3
      const frame = drawNetwork(
        ctx,
        (p) => map.project(p),
        { width, height, ratio, zoom, dark: theme === 'dark' },
        diagrams(zoom, view.mode, view.stopMode === 'show'),
        view,
        {
          search: !moving ? 'settled' : refresh ? 'fill' : 'track',
          anchors: anchors.map(({ id, point, side }) => ({ id, point: map.project(point), side: map.project(side) })),
        },
      )
      pick = frame.pick
      anchors = frame.shields.map(({ id, point, box }) => ({
        id,
        point: map.unproject([point.x, point.y]),
        side: map.unproject([box.x, box.y]),
      }))
      if (!moving || refresh)
        lastSearch = { center: map.unproject([width / 2, height / 2]), zoom, count: anchors.length }
    }
    const settle = () => {
      if (moving && !map.isMoving()) draw()
    }
    const hover = (event: MapMouseEvent) => {
      if (map.isMoving() || event.originalEvent.buttons) return dismiss()
      const hit = pick?.(event.point)
      if (!hit) return dismiss()
      canvas.style.cursor = 'pointer'
      tooltip.textContent =
        'place' in hit
          ? hit.place.name + ('stops' in hit.place ? ' Exchange' : '')
          : `${hit.route} · ${byId.get(hit.route)?.name}`
      tooltip.classList.remove('hidden')
      tooltip.style.left =
        Math.max(4, Math.min(event.point.x + 12, canvas.clientWidth - tooltip.offsetWidth - 4)) + 'px'
      tooltip.style.top = Math.max(4, event.point.y - tooltip.offsetHeight - 12) + 'px'
    }
    const click = (event: MapMouseEvent) => {
      const hit = pick?.(event.point, window.matchMedia('(pointer: coarse)').matches) ?? null
      if (hit) dispatchMobileMapFeatureClick(map)
      current.current.onPick(hit)
    }
    const detach = attachPointerDismiss(map, dismiss)
    // A restored 2D context is blank even if the camera never moved.
    surface.addEventListener('contextrestored', draw)
    redraw.current = draw
    draw()
    map.on('move', draw)
    map.on('moveend', settle)
    map.on('resize', draw)
    map.on('mousemove', hover)
    map.on('click', click)
    return () => {
      redraw.current = undefined
      surface.removeEventListener('contextrestored', draw)
      map.off('move', draw)
      map.off('moveend', settle)
      map.off('resize', draw)
      map.off('mousemove', hover)
      map.off('click', click)
      dismiss()
      detach()
      tooltip.remove()
      surface.remove()
    }
  }, [isLoaded, map, theme])
  return null
}
