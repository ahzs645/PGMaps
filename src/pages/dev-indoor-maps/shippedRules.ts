import areas from './closed-areas.json'
import { checkRules } from './campusRules'
import doors from './door-hours.json'
import links from './link-edits.json'

/** The links, door hours and blocked areas that the page ships with. `planTrip.test.ts` keeps the files valid. */
export const shippedRules = checkRules({ links, doors, areas }).rules
