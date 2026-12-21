import { compareMethods, type Trial } from './compare'
import { patchEvolution, type EvolutionInput } from './evolution'

self.onmessage = ({ data }: MessageEvent<Trial | { evolution: EvolutionInput }>) => {
  try {
    self.postMessage({ result: 'evolution' in data ? patchEvolution(data.evolution) : compareMethods(data) })
  } catch (error) {
    self.postMessage({ error: error instanceof Error ? error.message : 'The comparison failed.' })
  }
}
