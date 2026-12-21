import { lazy, Suspense } from 'react'
import { StepToolGate } from '@/components/interfaces/StepToolGate'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'
import { VOLUME_TOOL } from './dev-forestry-volume/interface/layouts'

const TimberVolumeTool = lazy(() => import('./dev-forestry-volume/TimberVolumeTool'))

/** Opens the timber volume tool in the interface last chosen (or the one a link names), as road design opens its. */
export default function TimberVolumeWorkspace() {
  useDocumentTitle('Timber volume · PGMaps')
  return (
    <StepToolGate tool={VOLUME_TOOL}>
      {(opened) => (
        <Suspense
          fallback={
            <p className="p-6" role="status">
              Opening Timber volume…
            </p>
          }
        >
          <TimberVolumeTool {...opened} />
        </Suspense>
      )}
    </StepToolGate>
  )
}
