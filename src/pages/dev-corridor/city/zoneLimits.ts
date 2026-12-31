/**
 * The zoning bylaw's height limits for a zone, from the bylaw catalogue of the BC Assessment page's municipal review
 * (docs/municipal-bylaw-engine.md). Loaded when a building or zone is first selected: the catalogue is large.
 */
import catalogue from '@/maps/bcassessment/bylaws/municipal/catalogue.json'
import type { Catalogue } from '@/maps/bcassessment/bylaws/municipal/model'
import { baseZone } from '@/maps/bcassessment/bylaws/municipal/zoning'

const { zones } = catalogue as unknown as Catalogue

/** The tallest principal building the zone's own regulations allow, in metres, with its clause; null when they set none. */
export function heightLimit(code: string) {
  const limits = (zones[baseZone(code)]?.limits ?? []).filter(
    (limit) => limit.field === 'height' && limit.scope === 'principal' && limit.op === 'max',
  )
  if (!limits.length) return null
  const { value, clause } = limits.reduce((most, limit) => (limit.value > most.value ? limit : most))
  // Some zones allow more, or less, by use or lot. One figure would hide that.
  return { metres: value, clause, varies: limits.length > 1 || limits.some((limit) => limit.conditional) }
}
