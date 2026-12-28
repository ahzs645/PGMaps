import { formatList, nationWithArticle, withPlaceArticle } from '@/lib/acknowledgement/engine'
import type { BuilderLocation } from './builder'
import { organizations } from './organizations'
import type { CandidateNation, RelationshipGraph } from './types'

const orgOfPlace = (placeId: string | undefined) =>
  placeId?.startsWith('statement:') ? organizations.find((org) => `statement:${org.id}` === placeId) : undefined

/** One line saying who names a Nation here and how far that goes. It never says more than the source. */
export function reasonFor(candidate: CandidateNation, { match }: BuilderLocation, graph: RelationshipGraph | null) {
  const { sources } = candidate
  if (sources.verified) {
    const relations = match?.relationships.filter((relation) => relation.nationIds.includes(candidate.id)) ?? []
    const org = orgOfPlace(match?.place.id)
    const titles = [...new Set(relations.flatMap((relation) => relation.sourceRefs))].flatMap(
      (id) => graph?.sources.find((source) => source.id === id)?.title ?? [],
    )
    const by = org ? `Named by ${withPlaceArticle(org.name)}` : `From ${titles[0] ?? 'a reviewed record'}`
    if (org?.statementBasis) {
      const where = { plan_text: 'a plan', draft: 'a draft document', minutes: 'meeting minutes' }[org.statementBasis]
      return `Named in ${where} of ${withPlaceArticle(org.name)}, not in an adopted acknowledgment`
    }
    if (candidate.confidence !== 'strong') return `${by} for the wider area, not this exact place`
    const whole = relations.find((relation) => relation.includedIn)?.includedIn
    if (whole && graph) return `${by} as part of ${nationWithArticle(graph, whole)}`
    return candidate.recognitionOnly ? `${by}. The draft recognizes them without a claim about land` : by
  }
  if (sources.published) return `Named by ${sources.published.replace(/^[^:]*:\s*/, '')}, for their own sites`
  const seen = [
    sources.nativeLand && 'a Native Land Digital map area',
    sources.treaty && 'a treaty record',
    sources.reserve && 'a reserve boundary',
    sources.local && 'the nearest community office',
  ].filter((item) => typeof item === 'string')
  return seen.length ? `Only ${formatList(seen)}` : 'On the Province’s consultation list only'
}
