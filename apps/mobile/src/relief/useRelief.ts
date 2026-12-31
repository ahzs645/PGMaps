import { useRef } from 'react'
import { reliefMeasureKey } from '@pgmaps/geo-toolkit/terrain/relief-params'
import type { ReliefValues } from '@pgmaps/geo-toolkit/terrain/relief'
import type { ReliefLensState } from '@/features/relief-lens/reliefLensState'
import { useLiveAction } from '../components/useLiveAction'
import { measureRelief, paintRelief, type ReliefGrid } from './picture'
import { usePicture } from './usePicture'

/** The relief of a grid as a picture and the legend that belongs to it. Null state draws nothing. */
export function useRelief<Grid extends ReliefGrid>(
  grid: Grid | undefined,
  state: ReliefLensState | null,
  name: string,
  keep = false,
) {
  // Colour, contrast and water level repaint what was measured last.
  const measured = useRef<{ grid: ReliefGrid; key: string; values: ReliefValues } | undefined>(undefined)
  const view = state?.settings.view
  const key =
    state && view
      ? JSON.stringify([reliefMeasureKey(state.settings, 'light'), state.looks[view], state.waterLevel])
      : null
  const draw = useLiveAction(async (ground: Grid, signal: AbortSignal) => {
    if (!state) throw Error('Cancelled')
    const measure = reliefMeasureKey(state.settings, 'light')
    const last = measured.current
    const values =
      last?.grid === ground && last.key === measure ? last.values : await measureRelief(ground, state.settings, signal)
    if (signal.aborted) throw Error('Cancelled')
    measured.current = { grid: ground, key: measure, values }
    const { png, legend } = paintRelief(ground, state, values)
    return { png, extra: legend }
  })
  const picture = usePicture(grid, key, name, draw, keep)
  return { ...picture, legend: picture.image?.extra ?? [], on: key !== null, waiting: key !== null && !picture.ready }
}
export type ReliefPictureState = ReturnType<typeof useRelief<ReliefGrid>>
