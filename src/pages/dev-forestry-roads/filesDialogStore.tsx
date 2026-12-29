import { useMemo, useSyncExternalStore, type ComponentProps } from 'react'
import { useToolRegistry } from '@/lib/state/web/ToolState'
import { FilesDialog } from './FilesDialog'
import { filesDialogStore, type FilesDialogState, type FilesDialogStore } from './state/session'

/**
 * Which Save & export output is open and shown: `filesDialogAtom` (`state/session.ts`), kept outside
 * the designer page's state. Opening, closing or choosing an output then renders the dialog alone: as
 * page state, each click re-rendered the charts, the cost breakdown and the plan (59–118 ms a click
 * in the dev build).
 */
export type { FilesDialogState, FilesDialogStore } from './state/session'

/** The dialog's store over the designer's registry; the same object on every render. */
export function useFilesDialogStore(): FilesDialogStore {
  const registry = useToolRegistry()
  return useMemo(() => filesDialogStore(registry), [registry])
}

const NO_SUBSCRIPTION = () => () => {}

/** The dialog's state, re-rendering the caller on a change only while `follow` is set. */
export function useFilesDialogState(store: FilesDialogStore, follow = true): FilesDialogState {
  return useSyncExternalStore(follow ? store.subscribe : NO_SUBSCRIPTION, store.get)
}

type StoredProps = Omit<
  ComponentProps<typeof FilesDialog>,
  'open' | 'initialOutput' | 'selected' | 'onSelectedChange' | 'onOpenChange' | 'today'
> & {
  store: FilesDialogStore
  /** False hides the dialog whatever the store says (an access investigation has no Save & export). */
  available: boolean
}

/** Save & export, opened, closed and switched between outputs through its store. */
export function StoredFilesDialog({ store, available, ...props }: StoredProps) {
  const { output, selected, today } = useFilesDialogState(store)
  return (
    <FilesDialog
      {...props}
      open={available && output !== null}
      initialOutput={output ?? 'project'}
      selected={selected}
      onSelectedChange={store.select}
      onOpenChange={(open) => {
        if (!open) store.close()
      }}
      today={today}
    />
  )
}
