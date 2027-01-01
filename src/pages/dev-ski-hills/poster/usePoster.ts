import { useEffect, useState } from 'react'
import { withBase } from '@/lib/dataUrl'
import type { SheetPicture } from '@/lib/mapSheet/sheetFormats'
import type { SkiHill } from '../skiHill'
import type { PosterAnswer, PosterFiles, PosterLayout, PosterPicture, PosterRequest, SignSpace } from './messages'
import type { SignEdits } from './signEdits'

const BUILT = import.meta.glob<string>('/vendor/hart-ski-hill/public/hills/*/{roads,buildings}.geojson', {
  query: '?url',
  import: 'default',
  eager: true,
})
const builtUrl = (ridePackage: string | null, name: string) =>
  BUILT[`/vendor/hart-ski-hill/public/hills/${ridePackage}/${name}.geojson`] ?? null

export interface Poster {
  layout: PosterLayout
  signSpace?: SignSpace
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

/** Keep only unedited paintings in the cache. A viewer's artwork belongs to this view and direction alone. */
export function usePoster(
  source: PosterSource,
  layout: PosterLayout | null,
  bearing: number | null,
  isMobile: boolean,
) {
  const dots = layout === 'sign' || isMobile ? 1 : 1.5
  const key = [source.hill.id, source.hill.osmDate, layout, bearing ?? 'best', dots].join('/')
  const [state, setState] = useState<{ key: string; stage?: string; error?: string }>({ key: '' })
  const [shown, setShown] = useState(() => (kept?.key === key ? kept : null))
  const [tries, setTries] = useState(0)
  const { hill, name, credit, files, ridePackage } = source
  const { land, cover, trees } = files
  useEffect(() => {
    if (!layout || kept?.key === key) return
    const worker = new Worker(new URL('./poster.worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = ({ data }: MessageEvent<PosterAnswer>) => {
      if (data.kind === 'stage') return setState({ key, stage: data.stage })
      worker.terminate()
      if (data.kind === 'failed') return setState({ key, error: data.message })
      const { images, picture, sheet, unnamed, seconds, signSpace } = data
      kept = { key, poster: { layout, images, picture, sheet, unnamed, seconds, signSpace } }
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
      layout,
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
  }, [layout, key, hill, name, credit, land, cover, trees, ridePackage, bearing, dots, tries])
  const now = kept?.key === key ? kept : shown
  const current = state.key === key ? state : null
  const original = now?.key.startsWith(`${hill.id}/`) ? now.poster : null
  const [byView, setByView] = useState<Record<string, SignEdits | null>>({})
  const edits = byView[now?.key ?? ''] ?? null
  const [applied, setApplied] = useState<{
    original: Poster
    edits: SignEdits
    result?: Poster
    error?: string
  } | null>(null)
  // Release the previous full-size copy when switching sheets or removing the last addition.
  if (applied && (applied.original !== original || !edits)) setApplied(null)
  useEffect(() => {
    if (!original || !edits) return
    let cancelled = false
    import('./signEdits')
      .then(({ editSign }) => editSign(original, edits))
      .then(
        (result) => {
          if (cancelled) result.images.forEach((image) => image.close())
          else setApplied({ original, edits, result })
        },
        () => {
          if (!cancelled) setApplied({ original, edits, error: 'The sign details could not be drawn.' })
        },
      )
    return () => {
      cancelled = true
    }
  }, [original, edits, tries])
  const custom = applied?.original === original && applied.edits === edits ? applied : null
  return {
    /** Of this hill only; perhaps still from another side. */
    poster: (edits && applied?.original === original ? applied.result : null) ?? original,
    original,
    edits,
    setEdits: (next: SignEdits | null) => setByView((was) => ({ ...was, [key]: next })),
    ready: now?.key === key && (!edits || !!custom?.result),
    stage: now?.key === key && edits ? 'Drawing your details' : (current?.stage ?? 'Starting'),
    error: current?.error ?? (now?.key === key ? custom?.error : null) ?? null,
    retry: () => {
      if (custom?.error) setApplied(null)
      setState({ key })
      setTries(tries + 1)
    },
  }
}
