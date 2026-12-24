import areas from './closed-areas.json'
import { checkRules } from './campusRules'
import doors from './door-hours.json'
import links from './link-edits.json'
import outages from './out-of-service.json'

/** The links, door hours, blocked areas and lifts out of service that the page ships with. `planTrip.test.ts` keeps the files valid. */
export const shippedRules = checkRules({ links, doors, areas, outages }).rules
