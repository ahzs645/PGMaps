import { createContext, useContext, useLayoutEffect, useState } from 'react'
import type { SceneCamera } from '@pgmaps/geo-toolkit/visualizations/react'
import type { Ramp } from '../../attributes'
import type { PanelSession } from '../../panelSession'
import type { TileMetric } from '../../tileMetrics'
import type { ComparisonProduct } from '../../viewChoices'
import type { TileMode } from '../../viewState'
import type { RasterPair, Zoom } from './dateRasters'
import type { Measure } from './dateVoxels'

export const DateSession = createContext<PanelSession | undefined>(undefined)

/** Display choices only. Never retain either survey's buffers or a source return in the session. */
interface Choices {
  camera: SceneCamera
  palette: Ramp | 'RGB'
  edl: boolean
  step: 1 | 2 | 5
  band: number | null
  tile: number
  metric: TileMetric
  model: TileMode
  raster: RasterPair['key']
  zoom: Zoom
  pixel: number | null
  measure: Measure
  level: number
  hideLowest: boolean
}

interface SavedDates extends Partial<Choices> {
  product: ComparisonProduct
  initial: ComparisonProduct
  request: number
}

function saved(session?: PanelSession) {
  // This plot-local slot is owned exclusively by DatesView. It is never hydrated from shared input.
  return session?.local as SavedDates | undefined
}

export function initialProduct(session: PanelSession | undefined, initial: ComparisonProduct, request: number) {
  const prior = saved(session)
  return prior?.request === request && prior.initial === initial ? prior.product : initial
}

export function rememberProduct(
  session: PanelSession | undefined,
  product: ComparisonProduct,
  initial: ComparisonProduct,
  request: number,
) {
  if (!session) return
  session.code = '&product=' + product
  session.local = { ...saved(session), product, initial, request }
}

function rememberChoice<Key extends keyof Choices>(session: PanelSession, key: Key, value: Choices[Key]) {
  session.local = { ...saved(session), [key]: value }
}

export function useDateChoice<Key extends keyof Choices>(key: Key, fallback: Choices[Key]) {
  const session = useContext(DateSession)
  const state = useState<Choices[Key]>(() => {
    const prior: Partial<Choices> | undefined = saved(session)
    return prior?.[key] ?? fallback
  })
  const [value] = state
  useLayoutEffect(() => {
    if (session) rememberChoice(session, key, value)
  }, [session, key, value])
  return state
}
