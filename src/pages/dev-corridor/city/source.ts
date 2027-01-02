import { corridorData } from '../corridorData'

// These two sheets always use the same local coordinate frame.
export { CITY_SHEET as city } from '@/lib/pgCitySheet'
export const terrain = corridorData('city-8km/relief.json')
