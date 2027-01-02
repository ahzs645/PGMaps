import { useEffect, useMemo, useState } from 'react'
import type { Cloud } from '../cloud'
import type { ExtraStart, SceneExtra } from '../extras/sceneExtra'
import { surveyDateInfo, validCaptureDate } from '../overview/location/imageryDates'
import { publicPlot } from '../overview/location/site'
import type { ImageryPicture, Surface } from './drape'
import { linkedPicture, pictureCode, type Picture } from './settings'

interface Drawn {
  surface?: Surface
  imagery?: ImageryPicture
  terrain?: ImageBitmap
  /** What is on the ground now. It stays until the other picture is ready. */
  shown?: Picture
}

/** Air photos or shaded relief on the ground round a published plot. Nothing is requested until it is switched on. */
export function useBasemap(cloud: Cloud, { hash, start }: ExtraStart) {
  const available = publicPlot(cloud)
  const [asked, show] = useState(start)
  const visible = asked && available
  const [picture, choose] = useState(() => linkedPicture(hash))
  const [opacity, setOpacity] = useState(100)
  const [drawn, setDrawn] = useState<Drawn>({})
  const [done, setDone] = useState<Partial<Record<Picture, boolean>>>({})
  const [failed, setFailed] = useState<{ picture: Picture; message: string } | null>(null)
  const [attempt, setAttempt] = useState(0)
  const ready = !!done[picture]
  const { surface } = drawn

  useEffect(() => {
    if (!visible || ready) return
    const controller = new AbortController()
    const { signal } = controller
    const update = (next: Drawn) => {
      if (!signal.aborted) setDrawn((old) => ({ ...old, ...next }))
    }
    const load = async () => {
      const [{ placeOf }, drape] = await Promise.all([import('./place'), import('./drape')])
      const place = placeOf(cloud)
      const day = surveyDateInfo(cloud)?.date
      if (!place || !day || signal.aborted) return
      // Heights that did not come are asked for again with the next picture.
      const heights = surface?.terrain ? Promise.resolve(surface) : drape.loadSurface(place, signal)
      if (picture === 'terrain') {
        const ground = await heights
        if (!ground.terrain) throw Error('The terrain heights could not be read.')
        const terrain = await drape.drawRelief(place, ground.terrain.window)
        update({ surface: ground, terrain, shown: 'terrain' })
      } else {
        await Promise.all([
          heights,
          drape.drawImagery(place, day, signal, (imagery) => {
            void heights.then((ground) => update({ surface: ground, imagery, shown: 'imagery' }))
          }),
        ])
      }
      if (!signal.aborted) setDone((old) => ({ ...old, [picture]: true }))
    }
    load().catch((error: unknown) => {
      if (signal.aborted) return
      controller.abort()
      setFailed({ picture, message: error instanceof Error ? error.message : 'The basemap could not be loaded.' })
    })
    return () => controller.abort()
    // The surface is an input only when a load starts. Its own arrival must not restart that load.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cloud, visible, picture, ready, attempt])

  const shown = drawn[picture] && ready ? picture : drawn.shown
  const image = shown === 'terrain' ? drawn.terrain : drawn.imagery?.image
  const ground = useMemo(
    () =>
      visible && surface && image
        ? { positions: surface.positions, uvs: surface.uvs, image, opacity: opacity / 100 }
        : null,
    [visible, surface, image, opacity],
  )
  const error = failed?.picture === picture && !ready ? failed.message : null
  const capture = drawn.imagery?.capture
  const layer = {
    key: 'basemap',
    visible,
    show: (next: boolean) => show(next && available),
    geometry: null,
    ground,
    summary: visible ? 'basemap' : undefined,
    legend: ground
      ? shown === 'terrain'
        ? 'Terrain © Mapterhorn'
        : 'Imagery © Esri' +
          (capture?.provider ? ', ' + capture.provider : '') +
          (validCaptureDate(capture?.date) ? ' · ' + capture.date : '')
      : undefined,
    code: pictureCode(picture),
  } satisfies SceneExtra
  return {
    ...layer,
    available,
    picture,
    choose(next: Picture) {
      setFailed(null)
      choose(next)
    },
    opacity,
    setOpacity,
    shown,
    surface: surface ?? null,
    imagery: drawn.imagery ?? null,
    loading: visible && !ready && !error,
    error,
    retry() {
      setFailed(null)
      setDone((old) => ({ ...old, [picture]: false }))
      setAttempt((n) => n + 1)
    },
  }
}
export type Basemap = ReturnType<typeof useBasemap>
