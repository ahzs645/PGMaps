import { usePictureLight } from '@/lib/theme/picture'
import { useEffect, useRef } from 'react'
import { flushSync } from 'react-dom'
import { createRoot } from 'react-dom/client'
import { Popup, type GeoJSONSource, type Map as MapLibre, type MapMouseEvent } from 'maplibre-gl'
import type { HazardId } from './catalog'
import { Detail, type Hit } from './Detail'
import { hazardLayers, setHazardStamp, sourceId } from './layers'
import type { HazardView } from './selection'
import { isEarthquake, type Earthquake } from './earthquakes'
import { FAULT_CREDIT, FAULT_SOURCE } from './faultSections'
import type { HazardRecord } from './records'
import { GEFS_CREDIT } from './gefs'
import { MET_LICENSE } from './warnings'

interface Mounted {
  view: HazardView
  layers: string[]
  hits: Map<number, Hit>
}
type FaultRecords = ReadonlyMap<number, HazardRecord> | undefined

// Alerts often finish loading after the smaller point feeds. Their fills
// always sit below the paths and markers, regardless of request order.
const STACK: HazardId[] = [
  'fire-danger',
  'warnings-ca',
  'warnings-us',
  'warnings-no',
  'fire-perimeters',
  'fronts',
  'tropical-axes',
  'hurricanes',
  'hotspots',
  'wildfires',
  'earthquakes',
]

function priority(hit: Hit) {
  if (hit.record.geometry.type === 'Point') return hit.record.ensemble ? 1 : 0
  if (hit.record.ensemble) return 4
  return hit.record.geometry.type.includes('Line') ? 2 : 3
}

/** Keep the selected records in application memory so full alert text never
 * gets copied through the tile worker. Fresh keys prevent clicks on fading
 * tiles from opening unrelated results after a filter or clock change. */
function createRenderer(map: MapLibre, select: (event: Earthquake) => void, light: boolean) {
  const mounted = new Map<HazardId, Mounted>()
  let desired: HazardView[] = []
  let faults: FaultRecords
  let selectedId: string | undefined
  let nextId = 1
  let active: { popup: Popup; items: Hit[]; selectedId?: string } | undefined

  function remove(id: HazardId) {
    const item = mounted.get(id)
    if (!item) return
    mounted.delete(id)
    if (!map.getStyle()) return
    for (const name of item.layers) if (map.getLayer(name)) map.removeLayer(name)
    if (map.getSource(sourceId(id))) map.removeSource(sourceId(id))
  }

  function draw(view: HazardView) {
    const { id, source, records } = view
    const key = sourceId(id)
    const previous = mounted.get(id)
    const existing = map.getSource<GeoJSONSource>(key)
    if (
      previous &&
      existing &&
      previous.view.source === source &&
      previous.view.records.length === records.length &&
      records.every((record, i) => previous.view.records[i] === record)
    )
      return
    const hits = new Map<number, Hit>()
    const data: GeoJSON.FeatureCollection = {
      type: 'FeatureCollection',
      features: records.map((record) => {
        const uid = nextId++
        const credit = record.motionEstimate ? 'PGMaps · experimental estimate' : record.ensemble ? GEFS_CREDIT : source
        hits.set(uid, { id, source: credit, record })
        return {
          type: 'Feature',
          geometry: record.geometry,
          properties: {
            uid,
            color: record.color,
            line: record.line ?? 'solid',
            radius: record.radius ?? 5,
            ...(record.ensemble ? { ensemble: record.ensemble } : {}),
            ...(record.motionEstimate ? { motionEstimate: true } : {}),
            ...(record.label ? { label: record.label } : {}),
          },
        }
      }),
    }
    if (existing && previous?.view.source === source) existing.setData(data)
    else {
      remove(id)
      // Keep attribution stable when filters change. The active time window
      // belongs in recording credits, not this long-lived source.
      const attribution =
        id === 'warnings-no'
          ? source + ' (<a href="' + MET_LICENSE + '">licence</a>)'
          : id === 'earthquakes'
            ? source
            : (view.status.credit ?? source)
      map.addSource(key, { type: 'geojson', data, attribution })
    }
    if (id === 'hurricanes' || id === 'tropical-axes')
      setHazardStamp(map.getSource(key), {
        asOf: view.status.asOf,
        motionEstimate: records.some((item) => item.motionEstimate),
      })
    const layers = hazardLayers(id, light)
    const before =
      STACK.slice(STACK.indexOf(id) + 1)
        .map((next) => mounted.get(next)?.layers[0])
        .find((name) => name && map.getLayer(name)) ?? map.getLayer('weather-studio-air-stations')?.id
    for (const layer of layers) {
      if (!map.getLayer(layer.id)) map.addLayer(layer, before)
    }
    mounted.set(id, { view, layers: layers.map((layer) => layer.id), hits })
  }

  function render() {
    for (const id of mounted.keys()) {
      if (!desired.some((view) => view.id === id && view.records.length)) remove(id)
    }
    for (const view of desired) if (view.records.length) draw(view)
    if (
      active &&
      !active.items.every((hit) =>
        hit.faultId === undefined
          ? mounted.get(hit.id)?.view.records.includes(hit.record)
          : active?.selectedId === selectedId && faults?.get(hit.faultId) === hit.record,
      )
    )
      active.popup.remove()
  }

  function click(event: MapMouseEvent) {
    active?.popup.remove()
    if (event.defaultPrevented || !mounted.size) return
    const { x, y } = event.point
    const visible = [...mounted.values()]
    const layers = visible.flatMap((entry) =>
      entry.layers.filter((name) => map.getLayer(name) && !name.endsWith('-halo')),
    )
    if (faults) {
      for (const layer of [FAULT_SOURCE + '-line', FAULT_SOURCE + '-labels']) {
        if (map.getLayer(layer)) layers.push(layer)
      }
    }
    if (!layers.length) return
    const features = map.queryRenderedFeatures(
      [
        [x - 3, y - 3],
        [x + 3, y + 3],
      ],
      { layers },
    )
    const unique = new Set<Hit>()
    const sections = new Set<number>()
    const messages = new Set<string>()
    for (const feature of features) {
      if (feature.source === FAULT_SOURCE) {
        sections.add(feature.properties.faultId)
        continue
      }
      const sheet = visible.find((item) => sourceId(item.view.id) === feature.source)
      const hit = sheet?.hits.get(feature.properties.uid)
      if (!hit) continue
      if (hit.id === 'warnings-us' && hit.record.url) {
        // One CAP alert often covers several adjacent forecast zones.
        if (messages.has(hit.record.url)) continue
        messages.add(hit.record.url)
      }
      unique.add(hit)
    }
    // Dozens of tracks converge at initialization. A point already contains
    // that member's identity and valid time, so omit coincident track cards.
    const picked = [...unique]
    const hasPoint = picked.some((hit) => hit.record.geometry.type === 'Point')
    // An epicentre or other point takes priority over the geological
    // context beneath it. Line and label hits on one section count once.
    if (!hasPoint && faults) {
      for (const faultId of sections) {
        const record = faults.get(faultId)
        if (record) picked.push({ id: 'earthquakes', source: FAULT_CREDIT, faultId, record })
      }
    }
    const items = picked
      .filter((hit) => !hasPoint || !hit.record.ensemble || hit.record.geometry.type === 'Point')
      .sort((a, b) => priority(a) - priority(b))
    if (!items.length) return
    event.preventDefault()
    if (isEarthquake(items[0].record)) {
      select(items[0].record)
      // The inspector presents nearby events too. Keep the map unobscured
      // when the hit has no additional alerts to show.
      if (items.every((hit) => isEarthquake(hit.record))) return
    }
    const container = document.createElement('div')
    // MapLibre measures the card during addTo. Reserve the larger side of the
    // click for the body, then let the popup re-anchor as the profile expands.
    const { clientWidth: w, clientHeight: h } = map.getContainer()
    const width = Math.max(2 * Math.min(x, w - x) - 8, Math.max(x, w - x) - 26)
    container.style.setProperty('--hazard-width', Math.floor(width) + 'px')
    container.style.setProperty('--hazard-height', Math.floor(Math.max(y, h - y) - 34) + 'px')
    const root = createRoot(container)
    const popup = new Popup({
      // On narrow phones the popup can cross the scene caption and zoom
      // stack. Keep its title and close control reachable above both.
      className: 'mapcn-popup z-20',
      offset: 14,
      closeButton: false,
      closeOnClick: false,
      maxWidth: 'none',
    })
    active = { popup, items, selectedId }
    const observer = new ResizeObserver(() => popup.setOffset(14))
    popup.on('close', () => {
      observer.disconnect()
      if (active?.popup === popup) active = undefined
      queueMicrotask(() => root.unmount())
    })
    flushSync(() => root.render(<Detail items={items} close={() => popup.remove()} />))
    popup.setLngLat(event.lngLat).setDOMContent(container).addTo(map)
    observer.observe(container)
  }
  map.on('click', click)
  map.on('style.load', render)
  return {
    update(views: HazardView[], sections: FaultRecords, eventId?: string) {
      desired = views
      faults = sections
      selectedId = eventId
      if (views.length || mounted.size) render()
    },
    destroy() {
      map.off('click', click)
      map.off('style.load', render)
      active?.popup.remove()
      for (const id of mounted.keys()) remove(id)
    },
  }
}

export function useHazardMap(
  map: MapLibre | null,
  views: HazardView[],
  select: (event: Earthquake) => void,
  faults: FaultRecords,
  selectedId?: string,
) {
  const light = usePictureLight()
  const renderer = useRef<ReturnType<typeof createRenderer> | undefined>(undefined)
  const onSelect = useRef(select)
  useEffect(() => {
    onSelect.current = select
  }, [select])
  useEffect(() => {
    if (!map) return
    const instance = createRenderer(map, (event) => onSelect.current(event), light)
    renderer.current = instance
    return () => {
      instance.destroy()
      renderer.current = undefined
    }
  }, [map, light])
  useEffect(() => {
    renderer.current?.update(views, faults, selectedId)
  }, [map, views, faults, selectedId, light])
}
