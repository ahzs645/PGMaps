/**
 * What the parcel review's worker is asked and answers, for the worker and `state/parcelReview.ts`
 * alike. The screen's own type stays with the worker (`ParcelWorkerReply<ParcelScreen>`): reaching
 * `screen.ts` from here would take its bundled boundary files into every module that imports this.
 */
import type { MultiPolygon, Polygon } from 'geojson'

export interface ParcelWorkerAsk {
  geometry: Polygon | MultiPolygon
  pid: string | null
}

export type ParcelWorkerReply<Screen = unknown> = { result: Screen; error?: never } | { result?: never; error: string }
