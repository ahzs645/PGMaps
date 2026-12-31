import { requireOptionalNativeModule } from 'expo'
import type { MapData } from './index'

export const nativeMapData = requireOptionalNativeModule<MapData>('PGMapsMapData')
