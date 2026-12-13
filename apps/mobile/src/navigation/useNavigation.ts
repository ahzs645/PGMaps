import { useCallback, useReducer } from 'react'
import type { RecordTarget } from '../components/RecordSheet'
import { transition, type Panel, type FieldSheet } from './routes'

export function useNavigation() {
  const [route, dispatch] = useReducer(transition, null)
  const setPanel = useCallback(
    (panel: Panel | null) => dispatch(panel ? { kind: 'map', panel } : { kind: 'dismiss', owner: 'map' }),
    [],
  )
  const setSheet = useCallback(
    (sheet: FieldSheet | null) => dispatch(sheet ? { kind: 'field', sheet } : { kind: 'dismiss', owner: 'field' }),
    [],
  )
  const setTarget = useCallback(
    (target: RecordTarget | null) =>
      dispatch(target ? { kind: 'record', target } : { kind: 'dismiss', owner: 'record' }),
    [],
  )
  return {
    panel: route?.kind === 'map' ? route.panel : null,
    setPanel,
    sheet: route?.kind === 'field' ? route.sheet : null,
    setSheet,
    closeSheet: (sheet: FieldSheet) => dispatch({ kind: 'dismiss', owner: 'field', sheet }),
    target: route?.kind === 'record' ? route.target : null,
    setTarget,
  }
}
export type PanelNavigation = Pick<ReturnType<typeof useNavigation>, 'panel' | 'setPanel'>
