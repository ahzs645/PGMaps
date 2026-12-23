import type { ReactNode } from 'react'
import { ConfirmRemoveButton } from '@/components/ui/confirm-remove'
import { InlineAlert, SidebarSection } from '@/components/ui/map-panels'

export const plural = (count: number, one: string, many = one + 's') => count + ' ' + (count === 1 ? one : many)

/** One of the editor's files: what has changed in it and what can be done with it. Paths and offices each have one. */
export type EditorFile = {
  count: number
  canUndo: boolean
  canRedo: boolean
  /** What the next one would take back or do again, such as "change hours". */
  undoes?: string
  redoes?: string
  undo: () => void
  redo: () => void
  discard: () => void
  /** What discarding goes back to. */
  discarded: string
  /** Something has to be put right before the changes can be saved. */
  blocked: boolean
  save: () => void
  saving: boolean
  saved?: 'saved' | 'stale'
  failure?: string
  download: () => void
  /** The same as a spreadsheet, where it can be one. */
  downloadTable?: () => void
  /** The kinds of file it takes. */
  accept: string
  /** Takes a file as one change and says what it did, or shows what it would do. A file it cannot take throws. */
  take: (file: File) => Promise<string | undefined>
  /** Whether this browser can keep the changes. */
  kept: boolean
}

/** How much has changed in a file and what has to be looked at first. Its commands are in the workspace's toolbar. */
export function EditorChanges({ file, children }: { file: EditorFile; children?: ReactNode }) {
  const { count } = file
  return (
    <SidebarSection className="space-y-3">
      <div className="flex min-h-7 items-center gap-1">
        <p role="status" className="min-w-0 flex-1 text-sm">
          {count ? plural(count, 'unsaved change') : file.saved === 'saved' ? 'Saved to the project' : 'No changes'}
        </p>
        {count > 0 && (
          <ConfirmRemoveButton
            label="Discard all changes"
            question={'Discard ' + plural(count, 'change') + '?'}
            detail={file.discarded + ' Undo brings the changes back until you leave.'}
            confirmLabel="Discard"
            onConfirm={file.discard}
          />
        )}
      </div>
      {children}
      {file.saved === 'stale' && (
        <InlineAlert tone="warning" title="Not saved yet">
          Someone changed the project’s file while you were editing. Check your changes and save again.
        </InlineAlert>
      )}
      {file.failure && (
        <InlineAlert tone="error" title="Not saved">
          {file.failure}
        </InlineAlert>
      )}
      {!file.kept && (
        <InlineAlert tone="warning" title="This browser cannot keep your changes">
          Download them before you leave.
        </InlineAlert>
      )}
      {count > 0 && (
        <p className="text-xs leading-5 text-muted-foreground">
          {import.meta.env.DEV
            ? 'Changes stay in this browser until you save them.'
            : 'Changes stay in this browser and only you see them. Download the file to add them to the map for everyone.'}
        </p>
      )}
    </SidebarSection>
  )
}

/** Typing keeps the browser's own keys. */
export const inField = (target: EventTarget | null) =>
  target instanceof HTMLElement && !!target.closest('input, textarea, select, [contenteditable], [role="dialog"]')
