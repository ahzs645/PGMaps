/**
 * The state of a sketch for a page that keeps no draft of its own: points, Undo and Redo, and what they measure. It needs
 * no map, so a 3D scene keeps its measurements with it too (`/dev/lidar/explorer`). On a map use `useMapSketch`.
 */
import { useCallback, useMemo, useReducer, useState } from 'react'
import { canFinishSketch, sketchReducer, type SketchAction, type SketchState } from '@/lib/geo/mapSketch'

type Shape = Parameters<typeof canFinishSketch>[0]

export interface SketchController<P extends number[], S extends Shape, Stats> {
  state: SketchState<P, S>
  cursor: P | null
  stats: Stats | null
  canFinish: boolean
  canUndo: boolean
  canRedo: boolean
  setCursor: (point: P | null) => void
  start: (shape: S, points?: P[]) => void
  add: (point: P) => void
  finish: () => void
  undo: () => void
  redo: () => void
  clear: () => void
  /** Moves a circle's edge and finishes it (a phone's drag handle). */
  setRadius: (point: P) => void
}

export function useSketch<P extends number[], S extends Shape, Stats>(
  /** What the points measure. Keep it the same function between renders. */
  measure: (shape: S, points: readonly P[], complete: boolean, cursor: P | null) => Stats | null,
  /** The shape an idle sketch names. */
  idleShape: S,
  /** Start drawing this at once. */
  initialShape?: S,
): SketchController<P, S, Stats> {
  const [state, dispatch] = useReducer(
    sketchReducer as (state: SketchState<P, S>, action: SketchAction<P, S>) => SketchState<P, S>,
    initialShape,
    (shape): SketchState<P, S> => ({
      mode: shape ? 'drawing' : 'idle',
      shape: shape ?? idleShape,
      points: [],
      redo: [],
    }),
  )
  const [cursor, setCursor] = useState<P | null>(null)
  const stats = useMemo(
    () => measure(state.shape, state.points, state.mode === 'complete', state.mode === 'drawing' ? cursor : null),
    [cursor, measure, state],
  )
  const start = useCallback((shape: S, points?: P[]) => {
    setCursor(null)
    dispatch({ type: 'start', shape, points })
  }, [])
  const add = useCallback((point: P) => dispatch({ type: 'add', point }), [])
  const finish = useCallback(() => {
    setCursor(null)
    dispatch({ type: 'finish' })
  }, [])
  const undo = useCallback(() => dispatch({ type: 'undo' }), [])
  const redo = useCallback(() => dispatch({ type: 'redo' }), [])
  const clear = useCallback(() => {
    setCursor(null)
    dispatch({ type: 'clear' })
  }, [])
  const setRadius = useCallback((point: P) => {
    setCursor(null)
    dispatch({ type: 'radius', point })
  }, [])
  return {
    state,
    cursor,
    stats,
    canFinish: state.mode === 'drawing' && canFinishSketch(state.shape, state.points),
    canUndo: state.points.length > 0,
    canRedo: state.redo.length > 0 && state.mode === 'drawing',
    setCursor,
    start,
    add,
    finish,
    undo,
    redo,
    clear,
    setRadius,
  }
}
