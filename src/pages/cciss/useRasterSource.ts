/**
 * CCISS's rasters as the page reads them (`state/raster.ts`): the hooks keep the shapes the page
 * had, over atoms keyed by the file, the hosted path and the point.
 */
import { useAtomValue } from '@effect/atom-react'
import { AsyncResult } from 'effect/reactivity'
import { causeMessage } from '@/lib/state/results'
import type { GeoTIFFImage, RasterSample } from './raster'
import {
  fileRasterAtom,
  hostedRasterAtom,
  hostedRasterKey,
  noRasterAtom,
  noSampleAtom,
  rasterSampleAtom,
} from './state/raster'

export type SampleState = { status: 'empty' | 'loading' | 'error'; message?: string } | RasterSample

/**
 * Opens a local GeoTIFF, or else the hosted one (then its fallback on a 404). A local file always wins.
 * `missing` means the hosted file is not published here, which is not an error.
 */
export function useRasterSource(file: File | null, hostedUrl: string | null, fallbackHostedUrl?: string) {
  const atom = file
    ? fileRasterAtom(file)
    : hostedUrl
      ? hostedRasterAtom(hostedRasterKey(hostedUrl, fallbackHostedUrl))
      : noRasterAtom
  const result = useAtomValue(atom)
  const opened = AsyncResult.isSuccess(result) ? result.value : null
  const loaded = opened && 'image' in opened ? opened : null
  return {
    image: loaded?.image ?? null,
    origin: loaded?.origin ?? null,
    error: AsyncResult.isFailure(result) ? causeMessage(result.cause) : '',
    missing: opened !== null && 'missing' in opened,
  }
}

/** The numeric cell under `point` ([longitude, latitude]); never a rendered colour. */
export function useRasterSample(image: GeoTIFFImage | null, point: [number, number]): SampleState {
  const result = useAtomValue(image ? rasterSampleAtom(image, point[0], point[1]) : noSampleAtom)
  if (!image) return { status: 'empty' }
  if (AsyncResult.isSuccess(result)) return result.value
  if (AsyncResult.isFailure(result)) return { status: 'error', message: causeMessage(result.cause) }
  return { status: 'loading' }
}
