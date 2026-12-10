import { useEffect, useMemo, useState } from 'react'
import {
  REGIONAL_GROUND_MARGIN_M,
  boxHolds,
  effectiveGround,
  groundSource,
  readingOrder,
  regionalBox,
  regionalCellM,
  regionalGroundUnavailable,
  type GroundChoice,
  type GroundLayerId,
} from './groundLayers'
import { loadRegionalTerrain } from './terrain'
import { terrainResolution } from './tinGround'
import type { RoadProject, TerrainSource } from './types'

/** The regional DEM is loaded this far past the roads, so a few edits do not load it again. */
const REGIONAL_LOAD_MARGIN_M = 1500

export type RegionalGroundState =
  | { state: 'off' }
  | { state: 'loading' }
  | { state: 'ready'; cellM: number; missingTiles: boolean }
  | { state: 'failed'; message: string }

export interface ProjectGround {
  /** The choice the analysis applies (`effectiveGround`): the terrain alone where the regional DEM cannot be read. */
  choice: GroundChoice
  /** The choice as stored, or the terrain alone when none is. */
  stored: GroundChoice | undefined
  /** The read layers in the order each point asks them. */
  order: GroundLayerId[]
  /** The layers the analysis reads now, in order: `order` less the regional DEM while it has not loaded. */
  applied: GroundLayerId[]
  /** Each layer's cell size, in metres: the regional DEM's from the roads' latitude until it has loaded. */
  cellM: Record<GroundLayerId, number>
  /** Why the regional DEM cannot be read beside this terrain, or null. */
  unavailable: string | null
  regional: RegionalGroundState
  /** The regional DEM's own source while it is read and loaded, for the steps at its joins (`groundJoins`). */
  regionalSource: TerrainSource | null
  /** The ground the analysis reads. */
  source: TerrainSource
}

/**
 * The ground the open project reads: its terrain, and the regional DEM round the roads while the
 * choice reads it. The regional DEM is loaded for the session only and again when a road goes past it.
 */
export function useRegionalGround(project: RoadProject, terrain: TerrainSource, opening: boolean): ProjectGround {
  const choice = effectiveGround(project.ground, project.terrain)
  const unavailable = regionalGroundUnavailable(project.terrain)
  const wantsRegional = !opening && choice.read.includes('regional')
  const points = useMemo(
    () => project.alignments.flatMap((road) => road.points.map((point) => point.coordinate)),
    [project.alignments],
  )
  const needed = useMemo(
    () => (wantsRegional ? regionalBox(points, REGIONAL_GROUND_MARGIN_M) : null),
    [wantsRegional, points],
  )
  const [held, setHeld] = useState<{ box: number[]; source: TerrainSource; cellM: number; missing: boolean } | null>(
    null,
  )
  const [status, setStatus] = useState<{ loading: boolean; failed?: string; tried?: string }>({ loading: false })
  const neededKey = needed?.map((n) => n.toFixed(5)).join(',') ?? ''
  const covered = !!needed && !!held && boxHolds(held.box, needed)
  useEffect(() => {
    if (!needed || covered) return
    const wide = regionalBox(
      [
        [needed[0], needed[1]],
        [needed[2], needed[3]],
      ],
      REGIONAL_LOAD_MARGIN_M,
    )!
    const controller = new AbortController()
    setStatus({ loading: true })
    // The wide box first, then the roads' own when the wide one is past the 64 tiles the loader reads.
    loadRegionalTerrain(wide, controller.signal)
      .catch((cause: unknown) => {
        if (controller.signal.aborted) throw cause
        return loadRegionalTerrain(needed, controller.signal)
      })
      .then((loaded) => {
        if (controller.signal.aborted) return
        const box = loaded.metadata.bounds ?? needed
        setHeld({
          box: [...box],
          source: loaded.source,
          cellM: loaded.metadata.resolutionM,
          missing: /missing tiles/.test(loaded.metadata.name),
        })
        setStatus({ loading: false })
      })
      .catch((cause: unknown) => {
        if (controller.signal.aborted) return
        const message = cause instanceof Error ? cause.message : String(cause)
        setStatus({
          loading: false,
          failed: /maximum 64 tiles/.test(message)
            ? 'The roads span more ground than the regional DEM loads at once (64 tiles).'
            : message,
          tried: neededKey,
        })
      })
    return () => controller.abort()
    // `neededKey` stands for `needed`, which is a new array whenever a road is edited.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [neededKey, covered])
  const latitude = needed ? (needed[1] + needed[3]) / 2 : centreLatitude(points)
  const terrainCell = useMemo(() => {
    const resolution = terrainResolution(project.terrain)
    return resolution.kind === 'tin' ? resolution.spacingM : project.terrain.resolutionM
  }, [project.terrain])
  const cellM: Record<GroundLayerId, number> = {
    terrain: terrainCell,
    regional: held?.cellM ?? regionalCellM(latitude),
  }
  const order = readingOrder(choice, cellM)
  const regionalSource = wantsRegional && held ? held.source : null
  const source = useMemo(
    () =>
      groundSource(
        order.map((id) =>
          id === 'terrain' ? { id, source: terrain } : regionalSource ? { id, source: regionalSource } : null,
        ),
        terrain,
      ),
    // `order` is a new array each render; its text says what it holds.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [order.join(','), terrain, regionalSource],
  )
  const regional: RegionalGroundState = !wantsRegional
    ? { state: 'off' }
    : status.failed && status.tried === neededKey && !covered
      ? { state: 'failed', message: status.failed }
      : covered && held
        ? { state: 'ready', cellM: held.cellM, missingTiles: held.missing }
        : { state: 'loading' }
  const applied = order.filter((id) => id === 'terrain' || !!regionalSource)
  return { choice, stored: project.ground, order, applied, cellM, unavailable, regional, regionalSource, source }
}

function centreLatitude(points: readonly (readonly number[])[]): number {
  const lats = points.map((p) => p[1]).filter(Number.isFinite)
  return lats.length ? (Math.min(...lats) + Math.max(...lats)) / 2 : 54
}
