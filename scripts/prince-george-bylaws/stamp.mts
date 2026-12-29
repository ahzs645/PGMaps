import { writeFileSync } from 'node:fs'
import { base, edition } from './inputs.mts'

// Hash the evaluator, source catalogue, spatial rules and history independently of the observation date.
writeFileSync(base + 'revision.json', JSON.stringify({ engine: edition }, null, 2) + '\n')
