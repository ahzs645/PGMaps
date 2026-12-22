import { useState } from 'react'
import { decodeReliefLens, RELIEF_LENS_PARAM } from '@/features/relief-lens/reliefLensState'
import { ToolState } from '@/lib/state/web/ToolState'
import ReliefLens from './ReliefLens'
import { lensAtom } from './state/lens'

export default function DevReliefLens() {
  // The link's state, read once: the address bar follows the controls from then on.
  const [initialValues] = useState(
    () => [[lensAtom, decodeReliefLens(new URLSearchParams(window.location.search).get(RELIEF_LENS_PARAM))]] as const,
  )
  return (
    <ToolState initialValues={initialValues}>
      <ReliefLens />
    </ToolState>
  )
}
