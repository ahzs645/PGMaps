import type { Detail, Selection } from './area'
export { transfer, type Output } from '@/lib/fieldNotes/streetTransfer'
export type Progress = import('@/lib/fieldNotes/streetTransfer').Progress & { media?: boolean }
/** `pack`: terrain and conditions to keep beside the streets and records (`@/lib/offlinePacks`). */
export type Download = {
  selection: Selection
  name: string
  includeData: boolean
  zoom?: Detail
  pack?: import('@/lib/offlinePacks/model').PackRequest
}
