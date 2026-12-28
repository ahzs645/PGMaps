/**
 * Adds the visits in a file shared from PGMaps Field to a list, each waiting for someone to read it.
 *
 *   npm run visits:add -- curb_visit notes.geojson scripts/sidewalks/visits/prince-george.json
 *
 * Then set each new visit's "decision" to "accepted" or "rejected", with a "note" saying why, and build the map.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { addVisits, readVisits, type Visit } from '../../src/lib/visits/visits'

const [form, notes, list] = process.argv.slice(2)
if (!list) throw new Error('Say which form, the file from Field, and the list to add to.')
const held: Visit[] = existsSync(list) ? JSON.parse(readFileSync(list, 'utf8')) : []
const all = addVisits(held, readVisits(JSON.parse(readFileSync(notes, 'utf8')) as GeoJSON.FeatureCollection, form))
writeFileSync(list, `${JSON.stringify(all, null, 2)}\n`)
console.log(`${all.length - held.length} new, ${all.filter(({ decision }) => decision === 'waiting').length} waiting`)
