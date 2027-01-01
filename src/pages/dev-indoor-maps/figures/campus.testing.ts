import { readFileSync } from 'node:fs'
import { campusStats, readStatsPacket } from '../campusStats'
import entrances from '../entrances.json'

/** Use the same campus, floor plans and graph revision as the page and the directions. */
export const packet = readStatsPacket(readFileSync(new URL('../campus-stats.bin', import.meta.url)), {
  revision: entrances.graph,
  outline: entrances.outline,
})
export const stats = campusStats(packet)
