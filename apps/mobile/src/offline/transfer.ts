import type { Detail, Selection } from './area'
export { transfer, type Progress, type Output } from '@/lib/fieldNotes/streetTransfer'
export type Download = { selection: Selection; name: string; includeData: boolean; zoom?: Detail }
