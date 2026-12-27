import { useEffect, useMemo, useState } from 'react'
import { useMap } from '@/components/ui/map'
import { boundsToQuad, MapImageLayer } from '@/components/ui/map-layers'
import { fetchBytes } from '@/lib/fetchJson'
import { coverPixels, readCoverBox, readForest, type Box } from './forest'
import type { TreeSource } from './skiDestinations'
import { treeLayer } from './treeLayer'
import { NIGHT_TREES, type WinterPalette } from './winterStyle'

const TREES = 'ski-trees'
export const TREE_CREDIT = {
  chmv2:
    'Trees: <a href="https://registry.opendata.aws/dataforgood-fb-forestsv2/">Meta &amp; WRI CHMv2</a> (<a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>)',
  hrdem: 'Trees: <a href="https://open.canada.ca/data/en/dataset/0fe65119-e96e-4a57-8bfe-9d9245fba06b">© NRCan</a>',
}

/** The same credit without its links, for a picture. */
export const TREE_CREDIT_PLAIN = { chmv2: 'Meta & WRI CHMv2 (CC BY 4.0)', hrdem: '© NRCan' }

interface Woods {
  trees: Uint8Array
  box: Box
  /** How much of the ground is under trees, as a grey. */
  cover: ImageData
}

async function readCover(bytes: Uint8Array): Promise<ImageData> {
  const picture = await createImageBitmap(new Blob([bytes.slice()], { type: 'image/webp' }))
  const canvas = document.createElement('canvas')
  canvas.width = picture.width
  canvas.height = picture.height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('2D canvas is not available')
  ctx.drawImage(picture, 0, 0)
  picture.close()
  return ctx.getImageData(0, 0, canvas.width, canvas.height)
}

/** The snow and woods of the whole hill as one picture, in a look's colours. */
function paintCover({ data, width, height }: ImageData, palette: WinterPalette): ImageData {
  const pixels = new Uint8ClampedArray(data)
  coverPixels(pixels, width, height, palette)
  return new ImageData(pixels, width, height)
}

/**
 * The hill's woods, from canopy heights: their cover on the ground, so the cut runs show as cuts, and
 * single trees standing on it where the reader asks for them. Without the files the map is whole, only barer.
 */
export function SkiForest({
  treeSource,
  coverUrl,
  treesUrl,
  beforeId,
  treesBeforeId,
  visible,
  trees,
  palette,
  dark,
}: {
  treeSource: TreeSource
  coverUrl: string
  treesUrl: string
  /** The cover goes under this layer. */
  beforeId: string | undefined
  /** The trees go under this one. */
  treesBeforeId: string
  visible: boolean
  /** The single trees, over the cover. */
  trees: boolean
  palette: WinterPalette
  dark: boolean
}) {
  const { map, isLoaded } = useMap()
  const [woods, setWoods] = useState<Woods | null>(null)

  useEffect(() => {
    const stop = new AbortController()
    Promise.all([fetchBytes(treesUrl, stop.signal), fetchBytes(coverUrl, stop.signal)])
      .then(async ([trees, cover]) => {
        const next = { trees: trees.bytes, box: readCoverBox(trees.bytes), cover: await readCover(cover.bytes) }
        if (!stop.signal.aborted) setWoods(next)
      })
      .catch((error: unknown) => {
        if (!stop.signal.aborted) console.error('The hill’s trees did not load', error)
      })
    return () => stop.abort()
  }, [coverUrl, treesUrl])

  const standing = visible && trees
  const forest = useMemo(() => (woods && standing ? readForest(woods.trees.slice().buffer) : null), [woods, standing])
  useEffect(() => {
    if (!map || !isLoaded || !forest) return
    map.addLayer(
      treeLayer(TREES, forest, dark ? NIGHT_TREES : undefined),
      map.getLayer(treesBeforeId) ? treesBeforeId : undefined,
    )
    return () => {
      if (map.getStyle() && map.getLayer(TREES)) map.removeLayer(TREES)
    }
  }, [map, isLoaded, forest, dark, treesBeforeId])

  const corners = useMemo(() => {
    if (!woods) return null
    const [west, south, east, north] = woods.box
    return boundsToQuad({ west, south, east, north })
  }, [woods])
  const picture = useMemo(() => woods && paintCover(woods.cover, palette), [woods, palette])
  if (!picture || !corners) return null
  return (
    <MapImageLayer
      id="ski-cover"
      image={picture}
      coordinates={corners}
      opacity={1}
      beforeId={beforeId}
      visible={visible}
      attribution={TREE_CREDIT[treeSource]}
    />
  )
}
