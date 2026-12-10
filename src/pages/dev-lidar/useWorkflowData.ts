import contextUrl from './species-context.generated.json?url'
import speciesUrl from './species.generated.json?url'
import { useAtomValue } from '@effect/atom-react'
import { useState } from 'react'
import { shownRead } from '@/lib/state/results'
import { noRead } from './state/reads'
import { workflowReadAtom, type WorkflowRequest } from './state/web/products'
import heatmapUrl from './heatmaps.generated.json?url'
import workflowUrl from './workflows.generated.json?url'
import forestUrl from './forestry.generated.json?url'
import modelUrl from './models.generated.json?url'
export { default as cityJsonUrl } from './buildings.generated.city.jsonl?url'
export { workflowUrl, modelUrl, forestUrl, speciesUrl, contextUrl, heatmapUrl }

/** The analysis workflows, read through `workflowReadAtom` once a workflow is first asked for. */
export function useWorkflowData(enabled: boolean, analysisBase: string, sourceHash: string) {
  const [attempt, setAttempt] = useState(0)
  const request: WorkflowRequest = {
    urls: {
      workflows: workflowUrl,
      models: modelUrl,
      checksums: new URL('checksums.json', analysisBase).href,
      forestry: forestUrl,
      heatmaps: heatmapUrl,
      species: speciesUrl,
      speciesContext: contextUrl,
    },
    sourceHash,
    attempt,
  }
  const { data, error } = shownRead(useAtomValue(enabled ? workflowReadAtom(request) : noRead))
  return { data, error, retry: () => setAttempt((n) => n + 1) }
}
