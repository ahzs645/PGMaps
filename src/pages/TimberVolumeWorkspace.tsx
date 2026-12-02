import { lazy, Suspense, useEffect, useState } from 'react'
import { WorkspaceKitProvider } from '@/components/interfaces/workspaceKit'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'
import {
  loadVolumeLayouts,
  VOLUME_KIT,
  volumeInterfaces,
  type VolumeInterface,
} from './dev-forestry-volume/interface/layouts'

const TimberVolumeTool = lazy(() => import('./dev-forestry-volume/TimberVolumeTool'))

type Opening = { layouts: VolumeInterface[]; initial: VolumeInterface; fallback: boolean }

/** Opens the timber volume tool in the interface last chosen (or the one a link names), as road design opens its. */
export default function TimberVolumeWorkspace() {
  useDocumentTitle('Timber volume · PGMaps')
  const [opening, setOpening] = useState<Opening | null>(null)
  useEffect(() => {
    const controller = new AbortController()
    void loadVolumeLayouts(controller.signal).then(({ layouts, fallback }) => {
      if (controller.signal.aborted) return
      const id = volumeInterfaces.initialInterfaceId(
        layouts,
        window.location.search,
        volumeInterfaces.readStoredInterface(),
      )
      setOpening({ layouts, initial: layouts.find((l) => l.id === id) ?? layouts[0], fallback })
    })
    return () => controller.abort()
  }, [])
  const loading = (
    <p className="p-6" role="status">
      Opening timber volume…
    </p>
  )
  return (
    <div className="h-full">
      {opening ? (
        <Suspense fallback={loading}>
          <WorkspaceKitProvider kit={VOLUME_KIT}>
            <TimberVolumeTool
              layouts={opening.layouts}
              initialInterface={opening.initial}
              layoutsFallback={opening.fallback}
            />
          </WorkspaceKitProvider>
        </Suspense>
      ) : (
        loading
      )}
    </div>
  )
}
