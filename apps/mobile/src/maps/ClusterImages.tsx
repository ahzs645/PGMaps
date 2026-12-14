import { Images } from '@maplibre/maplibre-react-native'
import { useRef, useState, useEffect, type Dispatch, type SetStateAction } from 'react'
import { HAZARD_BAND_COLORS, VIOLATION_BAND_COLORS } from '@/lib/mapApps/foodBands'
import { clusterRing } from './clusterRing'

const palettes = { violations: VIOLATION_BAND_COLORS, hazard: HAZARD_BAND_COLORS }
type Ring = keyof typeof palettes
export const clusterBands = Object.fromEntries(
  (Object.keys(palettes) as Ring[]).flatMap((mode) =>
    palettes[mode].map((_, i) => {
      const key = mode + i
      return [
        key,
        [
          ['+', ['accumulated'], ['get', key]],
          ['case', ['==', ['get', mode === 'hazard' ? 'hazardIndex' : 'bandIndex'], i], 1, 0],
        ],
      ]
    }),
  ),
)
type BandName = ['to-string', ['get', string]]
function ringName(mode: Ring): ['concat', string, ...(BandName | string)[]] {
  return [
    'concat',
    mode + ':',
    ...palettes[mode].flatMap<BandName | string>((_, i) => [['to-string', ['get', mode + i]], ':']),
  ]
}
export const ringNames = { hazard: ringName('hazard'), violations: ringName('violations') }

// MapLibre requests a sprite once for each distinct histogram in view.
// Keep a bounded set for this source. The circle and text work on their own too.
export function ClusterImages({ revision, refresh }: { revision: number; refresh: Dispatch<SetStateAction<number>> }) {
  const requested = useRef(new Set<string>())
  const [images, setImages] = useState<Record<string, string>>({})
  // A map can request dozens of different PNGs in the same native frame.
  // Bound the synchronous work and publish the batch in one bridge update.
  const [queue] = useState(() => {
    const jobs: { image: string; mode: Ring; counts: number[] }[] = []
    let batch: Record<string, string> = {}
    let timer: ReturnType<typeof setTimeout> | undefined
    function drain() {
      timer = undefined
      const start = performance.now()
      while (jobs.length) {
        const { image, mode, counts } = jobs.shift()!
        const uri = clusterRing(counts, palettes[mode])
        if (uri) batch[image] = uri
        if (performance.now() - start >= 10) break
      }
      if (jobs.length) {
        timer = setTimeout(drain, 0)
        return
      }
      const ready = batch
      batch = {}
      if (Object.keys(ready).length) setImages((prev) => ({ ...prev, ...ready }))
    }
    return {
      add(image: string, mode: Ring, counts: number[]) {
        jobs.push({ image, mode, counts })
        if (timer === undefined) timer = setTimeout(drain, 0)
      },
      stop() {
        clearTimeout(timer)
        timer = undefined
      },
    }
  })
  useEffect(() => queue.stop, [queue])
  // MapLibre Native initially lays out missing icons at placeholder size. Relayout
  // the icon layer only once the new batch has been registered, also on style swaps.
  useEffect(() => {
    if (!Object.keys(images).length) return
    const timer = setTimeout(() => refresh((i) => i + 1), 180)
    return () => clearTimeout(timer)
  }, [images, refresh, revision])
  return (
    <Images
      key={revision}
      images={images}
      onImageMissing={({ nativeEvent: { image } }) => {
        if (requested.current.has(image) || requested.current.size >= 256) return
        const [mode, ...values] = image.slice(0, -1).split(':')
        if (mode !== 'violations' && mode !== 'hazard') return
        requested.current.add(image)
        queue.add(image, mode, values.map(Number))
      }}
    />
  )
}
