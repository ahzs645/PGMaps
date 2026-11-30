import { lazy, Suspense, useEffect, useState } from 'react'
import { WorkspaceKitProvider } from '@/components/interfaces/workspaceKit'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'
import { loadReviewLayouts, REVIEW_KIT, reviewInterfaces, type ReviewInterface } from './legal-review/interface/layouts'
import { emptyReviewFile, type ReviewFile } from './legal-review/reviewFile'
import { loadStoredReview } from './legal-review/store'

const LegalReviewTool = lazy(() => import('./legal-review/LegalReviewTool'))

type Opening = {
  layouts: ReviewInterface[]
  initial: ReviewInterface
  fallback: boolean
  file: ReviewFile
  notes: string[]
  storageBroken: boolean
}

/**
 * Opens the legal review tool straight into the interface last chosen (or the one a link names) with the review kept
 * in this browser, as the block planner, road design and visual quality open theirs.
 */
export default function LegalReviewWorkspace() {
  useDocumentTitle('Legal review · PGMaps')
  const [opening, setOpening] = useState<Opening | null>(null)
  useEffect(() => {
    const controller = new AbortController()
    async function restore() {
      try {
        const stored = await loadStoredReview()
        return { file: stored?.file ?? emptyReviewFile(), notes: stored?.notes ?? [], storageBroken: false }
      } catch (e) {
        return {
          file: emptyReviewFile(),
          notes: [
            `The review kept in this browser could not be opened: ${e instanceof Error ? e.message : 'unreadable'}.`,
          ],
          storageBroken: true,
        }
      }
    }
    void Promise.all([loadReviewLayouts(controller.signal), restore()]).then(([{ layouts, fallback }, restored]) => {
      if (controller.signal.aborted) return
      const id = reviewInterfaces.initialInterfaceId(
        layouts,
        window.location.search,
        reviewInterfaces.readStoredInterface(),
      )
      setOpening({ ...restored, layouts, initial: layouts.find((l) => l.id === id) ?? layouts[0], fallback })
    })
    return () => controller.abort()
  }, [])
  const loading = (
    <p className="p-6" role="status">
      Opening the legal review…
    </p>
  )
  return (
    <div className="h-full">
      {opening ? (
        <Suspense fallback={loading}>
          <WorkspaceKitProvider kit={REVIEW_KIT}>
            <LegalReviewTool
              layouts={opening.layouts}
              initialInterface={opening.initial}
              layoutsFallback={opening.fallback}
              initialFile={opening.file}
              initialNotes={opening.notes}
              storageBroken={opening.storageBroken}
            />
          </WorkspaceKitProvider>
        </Suspense>
      ) : (
        loading
      )}
    </div>
  )
}
