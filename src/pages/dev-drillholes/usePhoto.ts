import { useEffect, useState } from 'react'
import type { GroundWindow } from '@pgmaps/geo-toolkit/terrain/dem-grid'
import { eastOf, southOf, type Frame } from '@/lib/drillholes/geometry'
import { loadImageryMosaic } from '../dev-forestry/imageryMosaic'

const FINEST_ZOOM = 17

/** An aerial photo and the ground it covers, in the holes' own metres. */
export interface Photo {
  image: HTMLCanvasElement
  west: number
  east: number
  north: number
  south: number
}

const longitude = (tile: number, zoom: number) => (tile / 2 ** zoom) * 360 - 180
const latitude = (tile: number, zoom: number) =>
  (Math.atan(Math.sinh(Math.PI * (1 - (2 * tile) / 2 ** zoom))) * 180) / Math.PI

/** The aerial photo over the ground being drawn, from the map's own imagery. Null until read, and where it cannot be. */
export function usePhoto(window: GroundWindow | null, frame: Frame): Photo | null {
  const [read, setRead] = useState<{ window: GroundWindow; frame: Frame; photo: Photo } | null>(null)
  useEffect(() => {
    if (!window) return
    const stop = new AbortController()
    loadImageryMosaic([...window.bounds], FINEST_ZOOM, stop.signal)
      .then(({ layer: { zoom, minX, minY, width, height, data } }) => {
        if (stop.signal.aborted) return
        const image = document.createElement('canvas')
        image.width = width
        image.height = height
        image.getContext('2d')?.putImageData(new ImageData(new Uint8ClampedArray(data), width, height), 0, 0)
        setRead({
          window,
          frame,
          photo: {
            image,
            west: eastOf(frame, longitude(minX, zoom)),
            east: eastOf(frame, longitude(minX + width / 256, zoom)),
            north: southOf(frame, latitude(minY, zoom)),
            south: southOf(frame, latitude(minY + height / 256, zoom)),
          },
        })
      })
      .catch(() => {
        // Offline: the ground keeps its plain colour.
      })
    return () => stop.abort()
  }, [window, frame])
  return read && read.window === window && read.frame === frame ? read.photo : null
}
