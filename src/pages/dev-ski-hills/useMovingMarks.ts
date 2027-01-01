import { useEffect } from 'react'
import type * as maplibregl from 'maplibre-gl'
import { useReducedMotion } from '@pgmaps/geo-toolkit/ui/motion'
import { useMap } from '@/components/ui/map'
import { addSymbolImage } from '@/lib/mapSheet/mapSymbols'
import type { Project } from './liftCarriers'
import { IMAGE_RATIO } from './mapSigns'

/** Twenty places a second: they move a pixel or less at a time. */
const STEP_MS = 50
/** After a camera move the map is left to finish its tiles first, but no longer than this. */
const LONGEST_WAIT_MS = 3000

export interface MovingMarks {
  /** Its source and its layer. */
  id: string
  /** Each picture's name, and how it is drawn. */
  images: Readonly<Record<string, () => HTMLCanvasElement>>
  size: maplibregl.ExpressionSpecification
  /** Where each mark is when the hill's clock reads `clock` seconds, its picture in `image` and `offset` in its properties. */
  features: (clock: number, project: Project) => GeoJSON.FeatureCollection<GeoJSON.Point>
  /** How many times faster than the hill's own clock to run at this zoom. */
  speed: (project: Project) => number
}

/**
 * Small pictures moving over a ski hill's map: its lifts' chairs and its skiers. Under its stations and names, still for a
 * reader who asked for less motion, and while the camera moves. `marks`: kept the same between renders; null for none.
 */
export function useMovingMarks(marks: MovingMarks | null) {
  const { map, isLoaded } = useMap()
  const still = useReducedMotion()

  useEffect(() => {
    if (!map || !isLoaded || !marks) return
    const { id, images, features, speed: speedAt } = marks
    const project = (place: [number, number]) => map.project(place)
    for (const [name, draw] of Object.entries(images)) {
      if (map.hasImage(name)) continue
      const canvas = draw()
      const image = canvas.getContext('2d')?.getImageData(0, 0, canvas.width, canvas.height)
      if (image) addSymbolImage(map, { id: name, image, pixelRatio: IMAGE_RATIO })
    }
    let clock = 0
    map.addSource(id, { type: 'geojson', data: features(clock, project) })
    map.addLayer(
      {
        id,
        type: 'symbol',
        source: id,
        layout: {
          'icon-image': ['get', 'image'],
          'icon-size': marks.size,
          'icon-offset': ['get', 'offset'],
          'icon-allow-overlap': true,
          'icon-ignore-placement': true,
        },
      },
      map.getLayer('ski-station') ? 'ski-station' : undefined,
    )

    let speed = speedAt(project)
    const show = () => map.getSource<maplibregl.GeoJSONSource>(id)?.setData(features(clock, project))
    let frame = 0
    let last = 0
    let wait = 0
    const tick = (now: number) => {
      frame = requestAnimationFrame(tick)
      if (now - last < STEP_MS || !map.isSourceLoaded(id)) return
      // A hidden tab stops the frames: carry on from there rather than jump.
      clock += (Math.min(now - last, STEP_MS * 4) / 1000) * speed
      last = now
      show()
    }
    const go = () => {
      window.clearTimeout(wait)
      map.off('idle', go)
      speed = speedAt(project)
      if (still) show()
      else if (!frame) {
        last = performance.now()
        frame = requestAnimationFrame(tick)
      }
    }
    // The camera's own framing waits for the map to be idle after a move (`useTerrainFraming`), which new data puts off.
    const rest = () => {
      window.clearTimeout(wait)
      wait = window.setTimeout(go, LONGEST_WAIT_MS)
      map.on('idle', go)
    }
    const hold = () => {
      cancelAnimationFrame(frame)
      frame = 0
      window.clearTimeout(wait)
      map.off('idle', go)
    }
    if (!map.isMoving()) rest()
    map.on('movestart', hold)
    map.on('moveend', rest)
    return () => {
      hold()
      map.off('movestart', hold)
      map.off('moveend', rest)
      if (!map.getStyle()) return
      if (map.getLayer(id)) map.removeLayer(id)
      if (map.getSource(id)) map.removeSource(id)
    }
  }, [map, isLoaded, marks, still])
}
