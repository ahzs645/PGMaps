import { Images } from '@maplibre/maplibre-react-native'
import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import { HAZARD_BAND_COLORS, VIOLATION_BAND_COLORS } from '@/lib/mapApps/foodBands'
import { useLiveAction } from '../components/useLiveAction'
import { onMapRendered } from '../weather/mapRendered'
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
/** A cluster's points of each colour, by the number `categoryRings` gave them. */
export function categoryBands(palette: readonly string[]) {
  return Object.fromEntries(
    palette.map((_, i) => {
      const key = 'category' + i
      return [
        key,
        [
          ['+', ['accumulated'], ['get', key]],
          ['case', ['==', ['get', 'category'], i], 1, 0],
        ],
      ]
    }),
  )
}
/** The colours belong in a picture's name. MapLibre keeps one set of pictures for every map, and asks
 * for a name once: two maps whose rings split alike would otherwise share the first one's colours. */
export const ringKey = (mode: 'category' | 'record', colors: readonly string[]) =>
  mode + '-' + colors.map((color) => color.slice(1)).join('')
const RING_STEPS = 12
/** Name the picture by twelfths of the ring, not by counts: tens of thousands of records make
 * thousands of tallies, but few rings that look different. */
export function categoryRingName(
  palette: readonly string[],
): [
  'concat',
  string,
  ...(string | ['to-string', ['round', ['/', ['*', number, ['get', string]], ['get', string]]]])[],
] {
  return [
    'concat',
    ringKey('category', palette) + ':',
    ...palette.flatMap<string | ['to-string', ['round', ['/', ['*', number, ['get', string]], ['get', string]]]]>(
      (_, i) => [
        ['to-string', ['round', ['/', ['*', RING_STEPS, ['get', 'category' + i]], ['get', 'point_count']]]],
        ':',
      ],
    ),
  ]
}
type BandName = ['to-string', ['get', string]]
export function ringName(
  mode: Ring | 'record',
  colors: readonly string[] = mode === 'record' ? [] : palettes[mode],
): ['concat', string, ...(BandName | string)[]] {
  return [
    'concat',
    (mode === 'record' ? ringKey(mode, colors) : mode) + ':',
    ...colors.flatMap<BandName | string>((_, i) => [['to-string', ['get', mode + i]], ':']),
  ]
}
export const ringNames = {
  carrier: ringName('carrier'),
  hazard: ringName('hazard'),
  violations: ringName('violations'),
}

/** The pictures the numbered circles in view need, as the layers above name them. */
export function ringsInView(
  mode: Ring | 'category' | 'record',
  colors: readonly string[],
  clusters: readonly GeoJSON.Feature[],
) {
  const custom = mode === 'category' || mode === 'record'
  const names = clusters.flatMap(({ properties }) => {
    const counts = colors.map((_, i) => Number(properties?.[mode + i]))
    if (counts.some((n) => !Number.isFinite(n))) return []
    const shares =
      mode === 'category' ? counts.map((n) => Math.round((RING_STEPS * n) / Number(properties?.point_count))) : counts
    return [(custom ? ringKey(mode, colors) : mode) + ':' + shares.join(':') + ':']
  })
  return [...new Set(names)]
}

/** The pictures each set of colours has needed. They leave the map with it, and MapLibre does not ask
 * for them again when it is reopened, so they are supplied from the start. */
const drawn = new Map<string, Record<string, string>>()
const MAX_PALETTES = 8
const MAX_IMAGES = 768

// MapLibre requests a sprite once for each distinct histogram in view.
// Keep a bounded set for this source. The circle and text work on their own too.
export function ClusterImages({
  revision,
  refresh,
  records,
  categories,
  mode,
  clusters,
  data,
}: {
  mode: Ring | 'category' | 'record'
  /** The numbered circles the map is showing. */
  clusters(): Promise<GeoJSON.Feature[]>
  /** What the circles group. A new one means new rings. */
  data: unknown
  records?: string[]
  categories?: readonly string[]
  revision: number
  refresh: Dispatch<SetStateAction<number>>
}) {
  const custom = records ? ringKey('record', records) : categories?.length ? ringKey('category', categories) : undefined
  const customColors = records ?? categories
  const kept = custom ?? 'shared'
  const [images, setImages] = useState<Record<string, string>>(() => drawn.get(kept) ?? {})
  const [requested] = useState(() => new Set(Object.keys(images)))
  useEffect(() => {
    if (!Object.keys(images).length) return
    drawn.delete(kept)
    drawn.set(kept, images)
    if (drawn.size > MAX_PALETTES) drawn.delete(drawn.keys().next().value!)
  }, [images, kept])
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
  function draw(image: string) {
    if (requested.has(image) || requested.size >= MAX_IMAGES) return
    const [name, ...values] = image.slice(0, -1).split(':')
    const colors =
      name === custom
        ? customColors
        : name === 'violations' || name === 'hazard' || name === 'carrier'
          ? palettes[name]
          : undefined
    if (!colors || colors.length !== values.length) return
    requested.add(image)
    queue.add(image, colors, values.map(Number))
  }
  // Android reports one missing picture a frame and drops the rest, which left most rings white. Ask the
  // map what it shows as well: soon after new data or a report, and once it has finished drawing.
  const look = useLiveAction(async () => {
    const shown = await clusters().catch(() => [])
    const colors = customColors ?? (mode === 'category' || mode === 'record' ? [] : palettes[mode])
    ringsInView(mode, colors, shown).forEach(draw)
  })
  const soon = useRef<ReturnType<typeof setTimeout>>(undefined)
  const lookSoon = useCallback(() => {
    soon.current ??= setTimeout(() => {
      soon.current = undefined
      void look()
    }, 60)
  }, [look])
  useEffect(() => {
    const timers = [200, 700, 1600, 3500].map((ms) => setTimeout(look, ms))
    return () => timers.forEach(clearTimeout)
  }, [look, data, mode])
  useEffect(() => {
    const stop = onMapRendered(lookSoon)
    return () => {
      stop()
      clearTimeout(soon.current)
      soon.current = undefined
    }
  }, [lookSoon])
  // MapLibre Native initially lays out missing icons at placeholder size. Relayout
  // the icon layer only once the new batch has been registered, also on style swaps.
  useEffect(() => {
    if (!Object.keys(images).length) return
    // Android decodes the pictures behind an empty stand-in, without saying when they are ready.
    const timers = [180, 900].map((ms) => setTimeout(() => refresh((i) => i + 1), ms))
    return () => timers.forEach(clearTimeout)
  }, [images, refresh, revision])
  return <Images key={revision} images={images} onImageMissing={({ nativeEvent: { image } }) => draw(image)} />
}
