import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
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
}: {
  mode: RelativeLensMode
  regions: readonly ScoredBoundaryRegion[]
  weights: ScoreMetricWeightMap
  pinnedId: string | null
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

  const lensRegions = useMemo<RelativeLensRegion[]>(
    () =>
      mode === 'off'
        ? []
        : regions.map((entry) => ({
            id: entry.region.id,
            score: entry.score / 100,
            normalizedMetrics: entry.normalizedMetrics,
          })),
    [mode, regions],
  )
  const classes = useMemo(
    () => (mode === 'off' || lensRegions.length < 2 ? null : relativeLensClasses(mode, lensRegions, weights)),
    [lensRegions, mode, weights],
  )
  const byId = useMemo(() => new Map(regions.map((entry) => [entry.region.id, entry])), [regions])
  const candidateId = pinnedId ?? hoveredId ?? lastHoveredId
  const activeId = candidateId && byId.has(candidateId) ? candidateId : null
  const featureState = useMemo(
    () => (mode === 'off' ? NO_STATE : relativeLensFeatureState(mode, lensRegions, activeId, weights, classes)),
    [activeId, classes, lensRegions, mode, weights],
  )

  return {
    onRegionHover,
    featureState,
    classes,
    activeRegion: activeId ? (byId.get(activeId) ?? null) : null,
    pinned: Boolean(pinnedId && activeId === pinnedId),
  }
}
