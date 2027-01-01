import { useAtomValue } from '@effect/atom-react'
import { useState } from 'react'
import { noRead } from './state/reads'
import { summaryReadAtom } from './state/products'
import { shownRead } from '@/lib/state/results'

const MISSING = import.meta.env.DEV
  ? 'The processed analysis is not in public/data/lidar-analysis. Run `npm run lidar:fetch-analysis` to copy the deployed one.'
  : 'The processed analysis is not available in this deployment.'

/** Local-only tools can skip the published analysis entirely. */
export function useLidarSummary(analysisBase: string, enabled = true) {
  const [attempt, setAttempt] = useState(0)
  const { data, error } = shownRead(
    useAtomValue(
      enabled
        ? summaryReadAtom({ url: new URL('summary.json', analysisBase).href, missing: MISSING, attempt })
        : noRead,
    ),
  )
  return { summary: data, error, retrySummary: () => setAttempt((n) => n + 1) }
}
