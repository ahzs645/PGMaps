import { useAtomValue } from '@effect/atom-react'
import { useState } from 'react'
import benchmarkUrl from '../treeBenchmarks.generated.json?url'
import rgbUrl from './rgb.generated.json?url'
import shapesUrl from './shapes.generated.json?url'
import provenanceUrl from './provenance.generated.json?url'
import { shownRead } from '@/lib/state/results'
import { noRead } from '../state/reads'
import { comparisonReadAtom } from '../state/web/products'

/** The model comparisons for the analysis's source, read through `comparisonReadAtom`. */
export function useComparisonData(sourceSha?: string) {
  const [attempt, setAttempt] = useState(0)
  const request = sourceSha
    ? {
        urls: { benchmark: benchmarkUrl, rgb: rgbUrl, shapes: shapesUrl, provenance: provenanceUrl },
        sourceSha,
        attempt,
      }
    : null
  const { data, error } = shownRead(useAtomValue(request ? comparisonReadAtom(request) : noRead))
  return { data, error, retry: () => setAttempt((n) => n + 1) }
}
