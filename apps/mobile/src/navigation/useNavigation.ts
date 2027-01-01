import { useCallback, useReducer } from 'react'
import type { RecordTarget } from '../components/RecordSheet'
import type { SavedPlace } from '@/lib/mapApps/places'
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
  const mapRoute = route?.kind === 'map' ? route : undefined
  return {
    panel: mapRoute?.panel ?? null,
    mapRoute,
    setPanel,
    openLinkedCatalogue: () => dispatch({ kind: 'map', panel: 'results', previous: { kind: 'map', panel: 'maps' } }),
    back: () => {
      if (mapRoute) dispatch({ kind: 'back', from: mapRoute })
    },
    popPage: (depth: number) => {
      if (mapRoute) dispatch({ kind: 'popPage', from: mapRoute, depth })
    },
    showDownload: (id: string) => dispatch({ kind: 'showDownload', id }),
    showFavourite: (item: SavedPlace) => dispatch({ kind: 'showFavourite', item }),
    sheet: route?.kind === 'field' ? route.sheet : null,
    setSheet,
    closeSheet: (sheet: FieldSheet) => dispatch({ kind: 'dismiss', owner: 'field', sheet }),
    target: route?.kind === 'record' ? route.target : null,
    setTarget,
  }
}
export type PanelNavigation = Pick<
  ReturnType<typeof useNavigation>,
  'panel' | 'openLinkedCatalogue' | 'back' | 'setPanel' | 'mapRoute' | 'popPage' | 'showDownload' | 'showFavourite'
>
