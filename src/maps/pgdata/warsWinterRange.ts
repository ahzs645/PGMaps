import { useAtomSet, useAtomValue } from '@effect/atom-react'
import { AsyncResult } from 'effect/reactivity'
import { useLayoutEffect } from 'react'
import type {
  WinterRangeCollection,
  WinterRangeCoverage,
  WinterRangeLegendEntry,
  WinterRangePoint,
} from './warsWinterRangeCore'
import type { WarsWinterRangeMode } from './warsWinterRangeProtocol'
import { warsWinterRangeAskAtom, warsWinterRangeLoadAtom, warsWinterRangeOverlapAtom } from './state/warsWinterRange'
import { readStatus } from '@/lib/state/results'
import { winterRangePropertiesFromSource } from './warsWinterRangeCore'

export {
  buildFootprint,
  computeWinterRangeOverlap,
  getWinterRangeBounds,
  isInsideFootprint,
  isUsableWinterRangeGeometry,
  isWithinFootprintExtent,
} from './warsWinterRangeCore'
export { winterRangePropertiesFromSource }
export type {
  WinterRangeCollection,
  WinterRangeCoverage,
  WinterRangeLegendEntry,
  WinterRangeOverlap,
  WinterRangePoint,
  WinterRangeProperties,
} from './warsWinterRangeCore'
import { mapTooltipHtml } from '@/components/ui/map-tooltip-card'
import { DEFAULT_LOCALE } from '@/lib/format'

export { WARS_WINTER_RANGE_PATH, type WarsWinterRangeMode } from './warsWinterRangeProtocol'

const EMPTY_COLLECTION: WinterRangeCollection = { type: 'FeatureCollection', features: [] }
const EMPTY_COVERAGE: WinterRangeCoverage = { clippedTo: null, window: null, isProvinceWide: false }
const NO_LEGEND: WinterRangeLegendEntry[] = []

export function formatWinterRangeHectares(hectares: number): string {
  return Number.isFinite(hectares) && hectares > 0 ? `${Math.round(hectares).toLocaleString(DEFAULT_LOCALE)} ha` : ''
}

export function winterRangeTooltipHtml(properties: Record<string, unknown>): string {
  const normalized =
    'speciesLabel' in properties
      ? properties
      : winterRangePropertiesFromSource(properties, String(properties.UNGULATE_WINTER_RANGE_ID ?? ''))
  const species = String(normalized.speciesLabel ?? 'Ungulate')
  const label = String(normalized.label ?? 'Ungulate winter range')
  const harvestCode = String(normalized.harvestCode ?? '').trim()
  const size = formatWinterRangeHectares(Number(normalized.hectares))
  return mapTooltipHtml({
    title: `${species} winter range`,
    subtitle: label,
    lines: [harvestCode.toLowerCase()],
    footer: size,
  })
}

/**
 * The winter range layer for the WARS tab: its worker and reads are atoms of PG Data's registry
 * (`state/warsWinterRange.ts`), given this hook's arguments.
 */
export function useWarsWinterRange(enabled: boolean, points: WinterRangePoint[], mode: WarsWinterRangeMode) {
  const setAsk = useAtomSet(warsWinterRangeAskAtom)
  useLayoutEffect(() => setAsk({ enabled, mode, points }), [enabled, mode, points, setAsk])
  const load = readStatus(useAtomValue(warsWinterRangeLoadAtom))
  const overlap = readStatus(useAtomValue(warsWinterRangeOverlapAtom))
  const loaded = AsyncResult.isSuccess(load.result) && !load.result.waiting ? load.result.value : null
  const sourceLoading = enabled && load.loading
  const overlapLoading = enabled && !load.error && overlap.loading
  const overlapValue = AsyncResult.isSuccess(overlap.result) && !overlap.result.waiting ? overlap.result.value : null
  const source = { data: loaded?.data ?? null, loading: sourceLoading, error: load.error }
  return {
    source,
    data: loaded?.data ?? EMPTY_COLLECTION,
    legend: loaded?.legend ?? NO_LEGEND,
    coverage: loaded?.coverage ?? EMPTY_COVERAGE,
    overlap: overlapValue,
    overlapLoading,
    overlapError: overlap.error,
    loading: sourceLoading || overlapLoading,
    error: load.error ?? overlap.error,
  }
}

export type WarsWinterRangeState = ReturnType<typeof useWarsWinterRange>
