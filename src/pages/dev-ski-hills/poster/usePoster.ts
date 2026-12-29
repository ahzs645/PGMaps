import { useEffect, useState } from 'react'
import { withBase } from '@/lib/dataUrl'
import type { SheetPicture } from '@/lib/mapSheet/sheetFormats'
import type { SkiHill } from '../skiHill'
import type { PosterAnswer, PosterFiles, PosterPicture, PosterRequest } from './messages'

const BUILT = import.meta.glob<string>('/vendor/hart-ski-hill/public/hills/*/{roads,buildings}.geojson', {
  query: '?url',
  import: 'default',
  eager: true,
})
const builtUrl = (ridePackage: string | null, name: string) =>
  BUILT[`/vendor/hart-ski-hill/public/hills/${ridePackage}/${name}.geojson`] ?? null

export interface Poster {
  images: ImageBitmap[]
  picture: PosterPicture
  sheet: SheetPicture
  unnamed: string[]
  seconds: number
}
export interface PosterSource {
  hill: SkiHill
  name: string
  credit: string
  files: Pick<PosterFiles, 'land' | 'cover' | 'trees'>
  ridePackage: string | null
}

/** The last poster painted, so leaving the view and coming back does not paint it again. */
let kept: { key: string; poster: Poster } | null = null

/** Has a worker paint the hill's poster while `wanted`. The last one stays until the next is ready. */
export function usePoster(source: PosterSource, wanted: boolean, bearing: number | null, dots: number) {
  const key = [source.hill.id, source.hill.osmDate, bearing ?? 'best', dots].join('/')
  const [state, setState] = useState<{ key: string; stage?: string; error?: string }>({ key: '' })
  const [shown, setShown] = useState(() => (kept?.key === key ? kept : null))
  const [tries, setTries] = useState(0)
  const { hill, name, credit, files, ridePackage } = source
  const { land, cover, trees } = files
  useEffect(() => {
    if (!wanted || kept?.key === key) return
    const worker = new Worker(new URL('./poster.worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = ({ data }: MessageEvent<PosterAnswer>) => {
      if (data.kind === 'stage') return setState({ key, stage: data.stage })
      worker.terminate()
      if (data.kind === 'failed') return setState({ key, error: data.message })
      const { images, picture, sheet, unnamed, seconds } = data
      kept = { key, poster: { images, picture, sheet, unnamed, seconds } }
      setShown(kept)
      setState({ key })
    }
    worker.onerror = () => {
      worker.terminate()
      setState({ key, error: 'The painter could not start.' })
    }
    const address = (url: string) => new URL(url, window.location.href).href
    const roads = builtUrl(ridePackage, 'roads')
    const buildings = builtUrl(ridePackage, 'buildings')
    worker.postMessage({
      hill,
      name,
      credit,
      bearing,
      dots,
      files: {
        land: address(land),
        cover: address(cover),
        trees: address(trees),
        roads: roads && address(roads),
        buildings: buildings && address(buildings),
        font: address(withBase('/brand/Inter-SemiBold.woff2')),
      },
    } satisfies PosterRequest)
    return () => worker.terminate()
  }, [wanted, key, hill, name, credit, land, cover, trees, ridePackage, bearing, dots, tries])
  const now = kept?.key === key ? kept : shown
  const current = state.key === key ? state : null
  return {
    /** Of this hill only; perhaps still from another side. */
    poster: now?.key.startsWith(`${hill.id}/`) ? now.poster : null,
    ready: now?.key === key,
    stage: current?.stage ?? 'Starting',
    error: current?.error ?? null,
    retry: () => {
      setState({ key })
      setTries(tries + 1)
    },
  }
}
