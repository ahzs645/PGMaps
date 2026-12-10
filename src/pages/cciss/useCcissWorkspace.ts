import { useAtomSet, useAtomValue } from '@effect/atom-react'
import { AsyncResult } from 'effect/reactivity'
import { useEffect, useState } from 'react'
import { ccissTileId, type CcissLayerSelection } from './layers'
import { readCcissWorkspace, writeCcissWorkspace, type CcissAnalysisMode, type CcissTraceMethod } from './workspace'
import type { CcissRenderSource } from './mapSources'
import { publishedTilesAskAtom, publishedTilesCheckAtom } from './state/publishedTiles'

/**
 * The page's shareable state: inspection point, layer selection, map source and open analysis.
 * Read once from the address bar; every change is written back with `replaceState`, on top of
 * the live URL so the camera keys `SyncMapUrl` writes survive.
 */
export function useCcissWorkspace() {
  const [initial] = useState(() => readCcissWorkspace(window.location.search))
  const [analysis, setAnalysis] = useState<CcissAnalysisMode>(initial.analysis)
  const [point, setPoint] = useState<[number, number]>(initial.point)
  const [selection, setSelection] = useState<CcissLayerSelection>(initial.selection)
  const [renderSource, setRenderSource] = useState<CcissRenderSource>(initial.renderSource)
  const [traceMethod, setTraceMethod] = useState<CcissTraceMethod>(initial.traceMethod)

  useEffect(() => {
    const url = new URL(window.location.href)
    url.search = writeCcissWorkspace(url.search, { point, selection, renderSource, traceMethod, analysis }).toString()
    if (url.href !== window.location.href) window.history.replaceState(window.history.state, '', url)
  }, [point, selection, renderSource, traceMethod, analysis])

  return {
    initial,
    analysis,
    setAnalysis,
    point,
    setPoint,
    selection,
    setSelection,
    renderSource,
    setRenderSource,
    traceMethod,
    setTraceMethod,
  }
}

/**
 * Whether CCISS's own tile server has this selection, checked only while its tiles are shown
 * (`state/publishedTiles.ts`). `available` is `null` until the TileJSON answers.
 */
export function usePublishedTiles(selection: CcissLayerSelection, enabled: boolean) {
  const tileId = ccissTileId(selection)
  const [attempt, setAttempt] = useState(0)
  const ask = useAtomSet(publishedTilesAskAtom)
  useEffect(() => {
    ask(enabled ? { tileId, attempt } : null)
  }, [ask, tileId, enabled, attempt])
  const check = useAtomValue(publishedTilesCheckAtom)
  const answered = AsyncResult.isSuccess(check) ? check.value : null
  const status = answered && answered.tileId === tileId && answered.attempt === attempt ? answered : null
  // The last set known to be published stays on the map while the next one is checked, so a change
  // of period or species hands over (`MapRasterHandoff`) instead of blanking for the check.
  const [lastAvailable, setLastAvailable] = useState<string | null>(null)
  if (!enabled && lastAvailable) setLastAvailable(null)
  if (enabled && status?.available && lastAvailable !== tileId) setLastAvailable(tileId)

  return {
    tileId,
    available: status ? status.available : null,
    /** The tiles to draw: the selection's once published, the previous set while that is checked, none if it is not. */
    shownTileId: !enabled ? null : status ? (status.available ? tileId : null) : lastAvailable,
    retry: () => setAttempt((value) => value + 1),
  }
}
