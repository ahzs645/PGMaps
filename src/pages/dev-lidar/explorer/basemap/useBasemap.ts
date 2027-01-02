import { useEffect, useState } from 'react'
import type { Cloud } from '../cloud'
import type { ExtraStart, SceneExtra } from '../extras/sceneExtra'
import { surveyDateInfo, validCaptureDate } from '../overview/location/imageryDates'
import { publicPlot } from '../overview/location/site'
import type { DatedImagery } from './imagery'
import type { Place } from './place'
import { linkedPicture, pictureCode, type Picture } from './settings'

export interface PlotImagery extends DatedImagery {
  /** The closer zoom at which the plot shows the same photo, or null. */
  sharp: number | null
}

/**
 * The live map that a published plot can stand on, with the photo taken closest to its survey. While it is off the scene
 * has its own canvas and nothing is requested.
 */
export function useBasemap(cloud: Cloud, { hash, start }: ExtraStart) {
  const available = publicPlot(cloud)
  const [asked, show] = useState(start)
  const visible = asked && available
  const [picture, choose] = useState(() => linkedPicture(hash))
  const [opacity, setOpacity] = useState(100)
  const [place, setPlace] = useState<Place | null>(null)
  const [imagery, setImagery] = useState<PlotImagery | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)
  const [mapError, setMapError] = useState<string | null>(null)

  useEffect(() => {
    if (!visible || place) return
    let open = true
    import('./place')
      .then(({ placeOf }) => {
        if (open) setPlace(placeOf(cloud))
      })
      .catch(() => {
        if (open) setMapError('The map could not be loaded.')
      })
    return () => {
      open = false
    }
  }, [cloud, visible, place, attempt])

  const seeking = visible && picture === 'imagery'
  useEffect(() => {
    if (!seeking || !place || (imagery && !imagery.undated)) return
    const controller = new AbortController()
    const { signal } = controller
    const load = async () => {
      const day = surveyDateInfo(cloud)?.date
      if (!day) throw Error('This survey has no date to match a photo to.')
      const { detailZoom, findImagery } = await import('./imagery')
      const found = await findImagery(place.lngLat, day, signal)
      if (signal.aborted) return
      setImagery({ ...found, sharp: null })
      const sharp = await detailZoom(found, place.lngLat, signal)
      if (!signal.aborted && sharp) setImagery({ ...found, sharp })
    }
    load().catch((cause: unknown) => {
      if (!signal.aborted) setError(cause instanceof Error ? cause.message : 'The imagery could not be loaded.')
    })
    return () => controller.abort()
    // The picture that a load sets must not stop the rest of that load.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cloud, place, seeking, attempt])

  const taken = validCaptureDate(imagery?.capture?.date) ? imagery.capture.date : null
  const shown = visible && !mapError
  const layer = {
    key: 'basemap',
    visible,
    show: (next: boolean) => show(next && available),
    geometry: null,
    summary: shown ? 'map' : undefined,
    legend: shown && picture === 'imagery' && taken ? 'Photo of ' + taken : undefined,
    code: pictureCode(picture),
  } satisfies SceneExtra
  return {
    ...layer,
    available,
    picture,
    choose(next: Picture) {
      setError(null)
      choose(next)
    },
    opacity,
    setOpacity,
    /** Set while the scene stands on the map. */
    place: shown ? place : null,
    imagery,
    loading: seeking && !imagery && !error,
    error: mapError ?? (picture === 'imagery' ? error : null),
    /** The map cannot be drawn. The scene goes back to its own canvas. */
    fail: setMapError,
    retry() {
      setError(null)
      setMapError(null)
      setAttempt((n) => n + 1)
    },
  }
}
export type Basemap = ReturnType<typeof useBasemap>
