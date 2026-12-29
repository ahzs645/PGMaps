import type { AreaScores } from '@/lib/areaMeasures/areaScores'
import type { CityAccess } from './types'

type Blocks = Pick<CityAccess['blocks'], 'id' | 'people'>

/** The areas an index can come by, in the order its scores are packed in. */
export function scoredAreas({ id }: Pick<Blocks, 'id'>): Record<AreaScores['level'], string[]> {
  // A block's code starts with its dissemination area's.
  return { da: [...new Set(id.map((block) => block.slice(0, 8)))].sort(), db: id }
}

/** How much each block's people count, 0 to 1, and the people in areas the index has no score for, who count 0. */
export function indexWeights(blocks: Blocks, { level, scores, low }: Pick<AreaScores, 'level' | 'scores' | 'low'>) {
  const place = new Map(scoredAreas(blocks)[level].map((code, i) => [code, i]))
  let without = 0
  const weights = blocks.id.map((block, i) => {
    const score = scores[place.get(level === 'da' ? block.slice(0, 8) : block)!]
    if (score === null) {
      without += blocks.people[i]
      return 0
    }
    return (low ? 100 - score : score) / 100
  })
  return { weights, without }
}
