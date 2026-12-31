import type { Map as MapLibreMap } from 'maplibre-gl'
import { useViewWindow } from '@/components/ui/map-view-window'
import { useWindowAnswer, type UseViewReadOptions, type ViewReadState } from '@/lib/geo/useWindowAnswer'

export type { UseViewReadOptions, ViewReadState } from '@/lib/geo/useWindowAnswer'

export function useViewWindowRead<T>(map: MapLibreMap | null, options: UseViewReadOptions<T>): ViewReadState<T> {
  return useWindowAnswer(useViewWindow(map, options), options)
}
