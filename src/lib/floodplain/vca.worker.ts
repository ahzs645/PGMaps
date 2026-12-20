/**
 * Delineates valley floors for an area off the page's thread: reads MRDEM-30's window (byte ranges)
 * and the FWA streams in it, runs `valleyConfine` and draws the result on a Web Mercator picture.
 * The page's side is `vcaClient.ts`.
 */
import { fromUrl, type GeoTIFF } from 'geotiff'
import { valleyConfine, type VcaCounts, type VcaParams } from './vca'
import {
  MRDEM_HREF,
  demWindowFor,
  valleyHaInside,
  fwaStreamsUrl,
  streamsOnWindow,
  valleyPicture,
  type LonLatBounds,
} from './vcaRun'

export type VcaWorkerRequest = {
  id: number
  bounds: LonLatBounds
  minOrder: number
  params: Partial<VcaParams>
  pictureWidth: number
  pictureHeight: number
}
export type VcaWorkerAnswer =
  | { id: number; stage: string }
  | {
      id: number
      rgba: Uint8ClampedArray
      /** Valley hectares inside the bounds asked for. */
      areaHa: number
      counts: VcaCounts
      streams: number
      cells: [number, number]
      millis: number
    }
  | { id: number; error: string }

let mrdem: Promise<GeoTIFF> | null = null
const scope = self as unknown as {
  onmessage: ((event: MessageEvent<VcaWorkerRequest>) => void) | null
  postMessage(message: VcaWorkerAnswer, transfer?: Transferable[]): void
}

scope.onmessage = async ({ data }) => {
  const { id } = data
  const started = Date.now()
  try {
    const dem = demWindowFor(data.bounds)
    scope.postMessage({ id, stage: 'Reading elevations and streams' })
    mrdem ??= fromUrl(MRDEM_HREF, { allowFullFile: false, credentials: 'omit', blockSize: 65536, cacheSize: 64 })
    const [tiff, streamsBody] = await Promise.all([
      mrdem,
      fetch(fwaStreamsUrl(data.bounds, data.minOrder)).then((r) => {
        if (!r.ok) throw Error(`The FWA API answered ${r.status}.`)
        return r.json() as Promise<{ features?: unknown[] }>
      }),
    ])
    const image = await tiff.getImage(0)
    const nodata = image.getGDALNoData()
    const [raw] = (await image.readRasters({ window: dem.window })) as unknown as [ArrayLike<number>]
    const elevations = Float64Array.from(raw, (v) => (v === nodata ? NaN : v))
    const streams = streamsOnWindow((streamsBody.features ?? []) as Parameters<typeof streamsOnWindow>[0], dem)
    if (!streams.length) throw Error('No Freshwater Atlas streams of that order are in the area.')
    scope.postMessage({ id, stage: `Delineating on ${dem.width} × ${dem.height} cells` })
    const result = valleyConfine(
      { dem: elevations, width: dem.width, height: dem.height, cell: 30, streams },
      data.params,
    )
    const rgba = valleyPicture(result.valley, dem, data.bounds, data.pictureWidth, data.pictureHeight)
    scope.postMessage(
      {
        id,
        rgba,
        areaHa: valleyHaInside(result.valley, dem, data.bounds),
        counts: result.counts,
        streams: streams.length,
        cells: [dem.width, dem.height],
        millis: Date.now() - started,
      },
      [rgba.buffer],
    )
  } catch (error) {
    scope.postMessage({ id, error: error instanceof Error ? error.message : 'The delineation failed.' })
  }
}
