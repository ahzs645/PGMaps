import type { BusRoute } from './types'

/** Trips a weekday when the riders were counted, which the plan gives only as boardings a day and a trip. */
export const tripsThen = ({ daily, perTrip }: Pick<BusRoute, 'daily' | 'perTrip'>) => Math.round(daily / perTrip)
