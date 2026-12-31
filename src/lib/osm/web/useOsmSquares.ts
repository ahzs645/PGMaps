import type { Map as MapInstance } from 'maplibre-gl'
import { useCallback, useEffect, useRef, useState } from 'react'
import { SQUARES, squareKey, squaresInView, type SquareKind } from '../squares'
import type { SquareAnswer } from './osm.worker'

/** What the page holds at once. The rest is read again from this browser. */
const MAX_HELD = 40
const PAUSE_MS = 250

/** `missing`: part of the view is not in this browser. `get` fetches it, and only then is anybody asked. */
export type SquaresStatus = 'ready' | 'reading' | 'missing' | 'fetching' | 'error' | { closer: SquareKind }

/** What is in view, read a square at a time from this browser while the map moves and kept once read. */
export function useOsmSquares(map: MapInstance | null, kinds: readonly SquareKind[]) {
  const [cells, setCells] = useState<ReadonlyMap<string, unknown>>(new Map())
  const [status, setStatus] = useState<SquaresStatus>('ready')
  const held = useRef(cells)
  const start = useRef(() => {})
  const wanted = kinds.join()

  useEffect(() => {
    if (!map || !wanted) return
    const shown = wanted.split(',') as SquareKind[]
    const worker = new Worker(new URL('./osm.worker.ts', import.meta.url), { type: 'module' })
    /** Not in this browser as far as is known. */
    const absent = new Set<string>()
    /** What `get` was pressed for: the view at that moment, not wherever the map goes after it. */
    let toFetch = new Set<string>()
    let asking = false
    /** Said until somebody presses again, wherever the map goes. */
    let failed = false
    let timer: ReturnType<typeof setTimeout> | undefined

    const inView = () => {
      const bounds = map.getBounds()
      const view = {
        west: bounds.getWest(),
        south: bounds.getSouth(),
        east: bounds.getEast(),
        north: bounds.getNorth(),
        zoom: map.getZoom(),
      }
      return { view, squares: shown.flatMap((kind) => squaresInView(kind, view)) }
    }
    const next = () => {
      if (asking) return
      const { view, squares } = inView()
      const lacking = squares.filter((at) => !held.current.has(squareKey(at)))
      const fetching = lacking.find((at) => toFetch.has(squareKey(at)))
      const at = lacking.find((square) => !absent.has(squareKey(square))) ?? fetching
      if (at) {
        asking = true
        worker.postMessage({ ...at, fetch: at === fetching })
        setStatus(at === fetching ? 'fetching' : 'reading')
        return
      }
      const far = shown.find((kind) => view.zoom < SQUARES[kind].zoom)
      setStatus(lacking.length ? (failed ? 'error' : 'missing') : far ? { closer: far } : 'ready')
    }
    worker.onmessage = ({ data: answer }: MessageEvent<SquareAnswer>) => {
      const { key } = answer
      asking = false
      if ('data' in answer) {
        toFetch.delete(key)
        const visible = new Set(inView().squares.map(squareKey))
        const kept = [...held.current, [key, answer.data] as const]
        const spare = kept.length - MAX_HELD
        let dropped = 0
        held.current = new Map(kept.filter(([old]) => old === key || visible.has(old) || dropped++ >= spare))
        setCells(held.current)
      } else {
        absent.add(key)
        // A server that said no is not asked for the rest either, until somebody presses again.
        if ('error' in answer) {
          toFetch.clear()
          failed = true
        }
      }
      next()
    }
    worker.onerror = () => setStatus('error')
    start.current = () => {
      failed = false
      toFetch = new Set(inView().squares.map(squareKey))
      next()
    }

    const moved = () => {
      timer ??= setTimeout(() => {
        timer = undefined
        next()
      }, PAUSE_MS)
    }
    map.on('move', moved)
    moved()
    return () => {
      map.off('move', moved)
      clearTimeout(timer)
      worker.terminate()
      start.current = () => {}
    }
  }, [map, wanted])

  return { cells, status, get: useCallback(() => start.current(), []) }
}

/** The squares of one kind. What a kind holds is what its reader made of the answer. */
export const cellsOf = <T>(cells: ReadonlyMap<string, unknown>, kind: SquareKind) =>
  [...cells].flatMap(([key, data]) => (key.startsWith(kind) ? [data as T] : []))
