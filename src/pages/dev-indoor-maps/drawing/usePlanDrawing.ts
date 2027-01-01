import { useMemo } from 'react'
import { useAtomValue } from '@effect/atom-react'
import { AsyncResult } from 'effect/reactivity'
import { useRead } from '@/lib/state/web/hooks'
import {
  drawnFloorsAtom,
  paleFloorAtom,
  planDrawingAtom,
  planDrawingIdle,
  planDrawingModeAtom,
} from '../state/planDrawing'

/** The drawing of the open floor, once somebody asked to see it and where the photo server has it. */
export function usePlanDrawing(floor?: string) {
  const mode = useAtomValue(planDrawingModeAtom)
  const pale = useAtomValue(paleFloorAtom)
  const floors = useAtomValue(drawnFloorsAtom)
  const has = !!floor && mode !== 'off' && AsyncResult.isSuccess(floors) && floors.value.includes(floor)
  const drawing = useRead(has ? planDrawingAtom(floor) : planDrawingIdle).data
  return useMemo(() => (has && drawing ? { drawing, mode, pale } : undefined), [has, drawing, mode, pale])
}
