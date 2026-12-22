import { regionById } from './regions'
import type { AskMemory } from './types'

/** Questions to open with. Each works on its own. */
export const EXAMPLE_QUESTIONS = [
  'How far is it from Prince George to Vancouver?',
  'What are all the national parks in BC?',
  'Show me some places to stay near downtown Prince George',
  'What are all the national parks in Utah?',
  'Is there any construction in BC?',
] as const

/** One trip talked through, each question leaning on the last. */
export const ROAD_TRIP = [
  'How far is it from Prince George to Vancouver?',
  'As the crow flies?',
  'Are there any provincial parks along the way?',
  'Is there any construction along the way?',
  'Turn off the construction',
  'How far would it be if I went through Kamloops vs the original route?',
  'Show me some places to stay near downtown Vancouver',
] as const

const NEXT_REGION: Record<string, string> = { BC: 'AB', AB: 'BC', UT: 'AZ' }

/** Follow-ups that make sense from here, without the ones already asked. */
export function suggestNext(memory: AskMemory, asked: readonly string[]): string[] {
  const ideas: string[] = []
  const { route, parks, places } = memory
  if (route) {
    const american = route.legs.every(({ from, to }) => from.country === 'us' && to.country === 'us')
    ideas.push('As the crow flies?', `Are there any ${american ? 'state' : 'provincial'} parks along the way?`)
    if (!american) ideas.push('Is there any construction along the way?', 'What are the road conditions along the way?')
    ideas.push(`Show me some places to stay near downtown ${route.legs[route.legs.length - 1].to.name}`)
  }
  if (parks?.region) {
    const next = regionById(NEXT_REGION[parks.region] ?? 'BC')
    if (next && next.id !== parks.region) ideas.push(`What about ${next.name}?`)
  }
  if (places?.near) ideas.push(`Places to eat near ${places.near}`)
  const known = new Set(asked.map((question) => question.toLowerCase()))
  return ideas.filter((idea) => !known.has(idea.toLowerCase())).slice(0, 3)
}
