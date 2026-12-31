import { sentinelPair } from '@/lib/forestry/sentinel'
import grid from './roadside.sentinel.json'

export const roadsideObservations = sentinelPair(grid, '2020-08-16', '2023-08-16')
