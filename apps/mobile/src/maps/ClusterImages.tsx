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
  const pending = useRef(new Set<string>())
  const [images, setImages] = useState<Record<string, string>>({})
  // MapLibre Native initially lays out missing icons at placeholder size. Relayout
  // the icon layer only once the new batch has been registered, also on style swaps.
  useEffect(() => {
    if (!pending.current.size) return
    const timer = setTimeout(() => refresh((i) => i + 1), 180)
    return () => clearTimeout(timer)
  }, [images, refresh, revision])
  return (
    <Images
      key={revision}
      images={images}
      onImageMissing={({ nativeEvent: { image } }) => {
        if (pending.current.has(image) || pending.current.size >= 256) return
        const [mode, ...values] = image.slice(0, -1).split(':')
        if (mode !== 'violations' && mode !== 'hazard') return
        const uri = clusterRing(values.map(Number), palettes[mode])
        if (!uri) return
        pending.current.add(image)
        setImages((prev) => ({ ...prev, [image]: uri }))
      }}
    />
  )
}
