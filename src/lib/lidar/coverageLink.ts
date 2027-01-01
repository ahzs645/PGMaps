/**
 * A link into the LiDAR coverage page with an area already chosen: `?area=` a GeoJSON URL of the
 * area's polygons, `name=` what to call it and `survey=` the survey (`year|project`, as
 * `surveyKey` writes it) whose point-cloud files to choose. A project page links each area's
 * flights this way.
 *
 * The area is read only from this site's data or the Province's map services, so a link cannot make
 * the page fetch from anywhere else. No DOM and no network.
 */

/** Hosts a linked area may come from, besides this site's `/data/`. */
export const COVERAGE_LINK_HOSTS: readonly string[] = ['maps.gov.bc.ca', 'openmaps.gov.bc.ca']

/** The parameters such a link sets, which the LiDAR workspace keeps when it tidies its address. */
export const COVERAGE_LINK_PARAMS = ['area', 'name', 'survey'] as const

const MAX_NAME = 120

export interface CoverageLink {
  /** The area's GeoJSON URL, when the link names an allowed one. */
  area: string | null
  name: string | null
  /** `year|project`, the point-cloud survey to choose. */
  survey: string | null
  /** Why a named area is not read. */
  error: string
}

function allowedArea(value: string) {
  if (value.startsWith('/data/') && !value.includes('..')) return true
  try {
    const url = new URL(value)
    return url.protocol === 'https:' && COVERAGE_LINK_HOSTS.includes(url.hostname)
  } catch {
    return false
  }
}

export function readCoverageLink(search: string | URLSearchParams): CoverageLink {
  const params = typeof search === 'string' ? new URLSearchParams(search) : search
  const area = params.get('area')?.trim() || null
  const name = params.get('name')?.trim().slice(0, MAX_NAME) || null
  const rawSurvey = params.get('survey')?.trim() || null
  const survey = rawSurvey && /^\d{4}\|/.test(rawSurvey) ? rawSurvey : null
  if (!area) return { area: null, name, survey, error: '' }
  if (!allowedArea(area))
    return {
      area: null,
      name,
      survey,
      error:
        'The link names an area outside the sources this page reads (this site’s data and the Province’s map services).',
    }
  return { area, name, survey, error: '' }
}

/** The coverage page's address for an area, and a survey's files when one is given. */
export function coverageLinkHref(base: string, link: { area: string; name?: string; survey?: string }) {
  const params = new URLSearchParams({ area: link.area })
  if (link.name) params.set('name', link.name)
  if (link.survey) params.set('survey', link.survey)
  return `${base}?${params}`
}
