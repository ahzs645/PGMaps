import { useEffect, useMemo, useState } from 'react'
import { useMap } from '@/components/ui/map'
import { boundsToQuad, MapImageLayer } from '@/components/ui/map-layers'
import { fetchBytes } from '@/lib/fetchJson'
import { coverPixels, readForest, type Forest } from './forest'
import type { TreeSource } from './skiDestinations'
import { treeLayer } from './treeLayer'

const TREES = 'ski-trees'
const CREDIT = {
  chmv2:
    'Trees: <a href="https://registry.opendata.aws/dataforgood-fb-forestsv2/">Meta &amp; WRI CHMv2</a> (<a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>)',
  hrdem: 'Trees: <a href="https://open.canada.ca/data/en/dataset/0fe65119-e96e-4a57-8bfe-9d9245fba06b">© NRCan</a>',
}

interface Woods {
  forest: Forest
  cover: ImageBitmap
}

/** The snow and woods of the whole hill as one picture: the file holds only how much of the ground is under trees. */
async function paintCover(bytes: Uint8Array): Promise<ImageBitmap> {
  const picture = await createImageBitmap(new Blob([bytes.slice()], { type: 'image/webp' }))
  const canvas = document.createElement('canvas')
  canvas.width = picture.width
  canvas.height = picture.height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('2D canvas is not available')
  ctx.drawImage(picture, 0, 0)
  picture.close()
  const image = ctx.getImageData(0, 0, canvas.width, canvas.height)
  coverPixels(image.data, canvas.width, canvas.height)
  return createImageBitmap(image)
}

/**
 * The hill's woods, from canopy heights: their cover on the ground, so the cut runs show as cuts, and
 * single trees standing on it. Without the files the map is whole, only barer.
 */
export function SkiForest({
  treeSource,
  coverUrl,
  treesUrl,
  beforeId,
  treesBeforeId,
  visible,
}: {
  treeSource: TreeSource
  coverUrl: string
  treesUrl: string
  /** The cover goes under this layer. */
  beforeId: string | undefined
  /** The trees go under this one. */
  treesBeforeId: string
  visible: boolean
}) {
  const { map, isLoaded } = useMap()
  const [woods, setWoods] = useState<Woods | null>(null)

  useEffect(() => {
    const stop = new AbortController()
    Promise.all([fetchBytes(treesUrl, stop.signal), fetchBytes(coverUrl, stop.signal)])
      .then(async ([trees, cover]) => {
        const forest = readForest(trees.bytes.slice().buffer)
        const picture = await paintCover(cover.bytes)
        if (!stop.signal.aborted) setWoods({ forest, cover: picture })
      })
      .catch((error: unknown) => {
        if (!stop.signal.aborted) console.error('The hill’s trees did not load', error)
      })
    return () => stop.abort()
  }, [coverUrl, treesUrl])

  useEffect(() => {
    if (!map || !isLoaded || !woods || !visible) return
    map.addLayer(treeLayer(TREES, woods.forest), map.getLayer(treesBeforeId) ? treesBeforeId : undefined)
    return () => {
      if (map.getStyle() && map.getLayer(TREES)) map.removeLayer(TREES)
    }
  }, [map, isLoaded, woods, visible, treesBeforeId])

  const corners = useMemo(() => {
    if (!woods) return null
    const [west, south, east, north] = woods.forest.coverBox
    return boundsToQuad({ west, south, east, north })
  }, [woods])
  if (!woods || !corners) return null
  return (
    <MapImageLayer
      id="ski-cover"
      image={woods.cover}
      coordinates={corners}
      opacity={1}
      beforeId={beforeId}
      visible={visible}
      attribution={CREDIT[treeSource]}
    />
  )
}
