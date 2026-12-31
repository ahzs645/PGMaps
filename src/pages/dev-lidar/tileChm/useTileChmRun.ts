import { useAtomSet, useAtomValue } from '@effect/atom-react'
import * as Option from 'effect/Option'
import { AsyncResult, Atom } from 'effect/reactivity'
import { useCallback, useEffect, useMemo, useState } from 'react'
import type { estimateTileRun } from '@/lib/lidar/tileChmTime'
import { useRasterFormatChoice } from '@/components/ui/raster-format-field'
import { neighboursOf, type FolderTile } from '@/lib/lidar/tileChmFolder'
import { useOwnedRun } from '@/lib/state/web/hooks'
import { useToolRegistry } from '@/lib/state/web/ToolState'
import {
  defaultWorkers,
  settleStopped,
  tileChmOpenAtom,
  tileChmRunAtom,
  tileChmScanAtom,
  tileChmStatesAtom,
} from '../state/web/tileChm'
import type { ChmFolder } from './chmFolderAccess'

export {
  defaultWorkers,
  finishedSurveys,
  gridCorners,
  MAX_WORKERS,
  phaseLabel,
  type Corners,
  type TilePicture,
  type TileState,
  type Unreadable,
} from '../state/web/tileChm'

const failureOf = (result: AsyncResult.AsyncResult<unknown, string>) =>
  AsyncResult.isFailure(result) ? Option.getOrElse(AsyncResult.error(result), () => 'The run stopped.') : null

/** The page's view of the tile run (`state/web/tileChm.ts`): the folder, its tiles, the run and its settings. */
export function useTileChmRun() {
  const registry = useToolRegistry()
  const { folder, tiles, unreadable } = useAtomValue(tileChmScanAtom)
  const states = useAtomValue(tileChmStatesAtom)
  const [scan, openFolder] = useOwnedRun(tileChmOpenAtom)
  const [run, runTiles] = useOwnedRun(tileChmRunAtom)
  const setStates = useAtomSet(tileChmStatesAtom)
  const [workerCount, setWorkerCount] = useState(defaultWorkers)
  const [matchEdges, setMatchEdges] = useState(true)
  const [rustHeights, setRustHeights] = useState(false)
  const [formatId, setFormatId] = useRasterFormatChoice('lidar-chm', 'height')
  const [estimate, setEstimate] = useState<ReturnType<typeof estimateTileRun> | null>(null)
  const [started, setStarted] = useState<number | null>(null)
  const scanning = AsyncResult.isWaiting(scan)
  const running = AsyncResult.isWaiting(run)

  // The folder and its tiles are this visit to the page's, as they were in its `useState`s.
  useEffect(
    () => () => {
      registry.set(tileChmScanAtom, { folder: null, tiles: [], unreadable: [] })
      registry.set(tileChmStatesAtom, {})
    },
    [registry],
  )

  const neighbourNames = useCallback(
    (list: FolderTile[], i: number) => (matchEdges ? neighboursOf(list, i).map((j) => list[j].name) : []),
    [matchEdges],
  )

  const open = useCallback(
    (next: ChmFolder) => {
      setStarted(null)
      runTiles(Atom.Reset)
      openFolder({ folder: next, matchEdges })
    },
    [runTiles, openFolder, matchEdges],
  )

  const start = useCallback(
    (plan: ReturnType<typeof estimateTileRun>) => {
      if (!folder || running) return
      setEstimate(plan)
      setStarted(Date.now())
      runTiles({
        folder,
        tiles,
        states: registry.get(tileChmStatesAtom),
        matchEdges,
        workerCount,
        formatId,
        rustHeights,
      })
    },
    [folder, running, tiles, registry, matchEdges, workerCount, formatId, rustHeights, runTiles],
  )

  const stop = useCallback(() => {
    runTiles(Atom.Reset)
    setStates(settleStopped)
  }, [runTiles, setStates])

  const counts = useMemo(() => {
    const c = { done: 0, failed: 0, working: 0, waiting: 0 }
    for (const t of tiles) c[states[t.name]?.status ?? 'waiting']++
    return c
  }, [tiles, states])

  return {
    folder,
    tiles,
    unreadable,
    states,
    scanning,
    running,
    started,
    estimate,
    counts,
    runError: failureOf(run) ?? failureOf(scan),
    workerCount,
    setWorkerCount,
    rustHeights,
    setRustHeights,
    matchEdges,
    setMatchEdges: (value: boolean) => {
      setMatchEdges(value)
      if (folder && counts.done) {
        setStarted(null)
        openFolder({ folder, matchEdges: value })
      }
    },
    formatId,
    setFormatId,
    neighbourNames,
    open,
    start,
    stop,
  }
}
