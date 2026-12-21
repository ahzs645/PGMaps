import { Images } from '@maplibre/maplibre-react-native'
import { useRef, useState, useEffect, type Dispatch, type SetStateAction } from 'react'
import { HAZARD_BAND_COLORS, VIOLATION_BAND_COLORS } from '@/lib/mapApps/foodBands'
import { clusterRing } from './clusterRing'
import { CELL_SITE_BAND_COLORS } from '@/maps/networks/cellSites'

const foodPalettes = { violations: VIOLATION_BAND_COLORS, hazard: HAZARD_BAND_COLORS }
const palettes = { ...foodPalettes, carrier: CELL_SITE_BAND_COLORS }
type Ring = keyof typeof palettes
// One site adds one to each operator present, while point_count counts the site only once.
export const carrierBands = Object.fromEntries(
  CELL_SITE_BAND_COLORS.map((_, i) => {
    const key = 'carrier' + i
    return [
      key,
      [
        ['+', ['accumulated'], ['get', key]],
        ['get', 'site' + i],
      ],
    ]
  }),
)
export const clusterBands = Object.fromEntries(
  (Object.keys(foodPalettes) as (keyof typeof foodPalettes)[]).flatMap((mode) =>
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
export function ringName(
  mode: Ring | 'record',
  colors: readonly string[] = mode === 'record' ? [] : palettes[mode],
): ['concat', string, ...(BandName | string)[]] {
  return ['concat', mode + ':', ...colors.flatMap<BandName | string>((_, i) => [['to-string', ['get', mode + i]], ':'])]
}
export const ringNames = {
  carrier: ringName('carrier'),
  hazard: ringName('hazard'),
  violations: ringName('violations'),
}

// MapLibre requests a sprite once for each distinct histogram in view.
// Keep a bounded set for this source. The circle and text work on their own too.
export function ClusterImages({
  revision,
  refresh,
  records,
}: {
  records?: string[]
  revision: number
  refresh: Dispatch<SetStateAction<number>>
}) {
  const requested = useRef(new Set<string>())
  const [images, setImages] = useState<Record<string, string>>({})
  // A map can request dozens of different PNGs in the same native frame.
  // Bound the synchronous work and publish the batch in one bridge update.
  const [queue] = useState(() => {
    const jobs: { image: string; colors: readonly string[]; counts: number[] }[] = []
    let batch: Record<string, string> = {}
    let timer: ReturnType<typeof setTimeout> | undefined
    function drain() {
      timer = undefined
      const start = performance.now()
      while (jobs.length) {
        const { image, colors, counts } = jobs.shift()!
        const uri = clusterRing(counts, colors)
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
      add(image: string, colors: readonly string[], counts: number[]) {
        jobs.push({ image, colors, counts })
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
        const colors =
          mode === 'record'
            ? records
            : mode === 'violations' || mode === 'hazard' || mode === 'carrier'
              ? palettes[mode]
              : undefined
        if (!colors || colors.length !== values.length) return
        requested.current.add(image)
        queue.add(image, colors, values.map(Number))
      }}
    />
  )
}
