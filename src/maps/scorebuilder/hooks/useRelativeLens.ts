import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  commuteFeatureState,
  commuteFocus,
  commuteLensClasses,
  regionCsd,
  type CommutingData,
} from '../lib/commuteLens'
import {
  isCommuteMode,
  relativeLensClasses,
  relativeLensFeatureState,
  type RelativeLensMode,
  type RelativeLensRegion,
} from '../lib/relativeLens'
import type { ScoredBoundaryRegion, ScoreMetricWeightMap } from '../types'

const NO_STATE: Record<string, { relClass: number }> = {}

/**
 * The "compare to" lens's state: the region compared with (the pinned one, else the hovered one,
 * else the last one hovered, so the map does not snap back when the pointer leaves it), the
 * feature state that colours every other region, and the fixed classes behind the legend. Hover
 * changes are applied once per animation frame, however fast the pointer crosses regions.
 */
export function useRelativeLens({
  mode,
  regions,
  weights,
  pinnedId,
  commuting = null,
}: {
  mode: RelativeLensMode
  regions: readonly ScoredBoundaryRegion[]
  weights: ScoreMetricWeightMap
  pinnedId: string | null
  /** The commuting flows, for the commuting modes; until they load those modes colour nothing. */
  commuting?: CommutingData | null
}) {
  const [hoveredId, setHoveredId] = useState<string | null>(null)
  const [lastHoveredId, setLastHoveredId] = useState<string | null>(null)
  const pendingRef = useRef<string | null>(null)
  const frameRef = useRef<number | null>(null)

  const onRegionHover = useCallback((id: string | null) => {
    pendingRef.current = id
    if (frameRef.current !== null) return
    frameRef.current = requestAnimationFrame(() => {
      frameRef.current = null
      const next = pendingRef.current
      setHoveredId(next)
      if (next) setLastHoveredId(next)
    })
  }, [])

  useEffect(
    () => () => {
      if (frameRef.current !== null) cancelAnimationFrame(frameRef.current)
    },
    [],
  )

  const commute = isCommuteMode(mode)
  const lensRegions = useMemo<RelativeLensRegion[]>(
    () =>
      mode === 'off' || isCommuteMode(mode)
        ? []
        : regions.map((entry) => ({
            id: entry.region.id,
            score: entry.score / 100,
            normalizedMetrics: entry.normalizedMetrics,
          })),
    [mode, regions],
  )
  const classes = useMemo(() => {
    if (mode === 'off') return null
    if (isCommuteMode(mode)) return commuting ? commuteLensClasses(mode) : null
    return lensRegions.length < 2 ? null : relativeLensClasses(mode, lensRegions, weights)
  }, [commuting, lensRegions, mode, weights])
  const commuteRegions = useMemo(
    () =>
      commute
        ? regions.map((entry) => ({ id: entry.region.id, level: entry.region.level, code: entry.region.code }))
        : [],
    [commute, regions],
  )
  const byId = useMemo(() => new Map(regions.map((entry) => [entry.region.id, entry])), [regions])
  const candidateId = pinnedId ?? hoveredId ?? lastHoveredId
  const activeId = candidateId && byId.has(candidateId) ? candidateId : null
  const featureState = useMemo(() => {
    if (mode === 'off') return NO_STATE
    if (isCommuteMode(mode))
      return commuting ? commuteFeatureState(mode, commuteRegions, activeId, commuting) : NO_STATE
    return relativeLensFeatureState(mode, lensRegions, activeId, weights, classes)
  }, [activeId, classes, commuteRegions, commuting, lensRegions, mode, weights])
  const activeEntry = activeId ? (byId.get(activeId) ?? null) : null
  const focus = useMemo(
    () =>
      isCommuteMode(mode) && commuting && activeEntry
        ? commuteFocus(mode, regionCsd(activeEntry.region, commuting), commuting)
        : null,
    [activeEntry, commuting, mode],
  )

  return {
    onRegionHover,
    featureState,
    classes,
    activeRegion: activeEntry,
    /** In a commuting mode, the hovered place's CSD and its commuters. */
    commuteFocus: focus,
    pinned: Boolean(pinnedId && activeId === pinnedId),
  }
}
