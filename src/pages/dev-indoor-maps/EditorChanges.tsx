import { useState, type ReactNode } from 'react'
import { Download, Pencil, Redo2, Save, Undo2, Upload } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { ConfirmRemoveButton } from '@/components/ui/confirm-remove'
import { InlineAlert, SidebarSection } from '@/components/ui/map-panels'
import { TextButton } from '@/components/ui/text-button'
import { FileButton } from '@pgmaps/geo-toolkit/ui/file-button'

export const plural = (count: number, one: string, many = one + 's') => count + ' ' + (count === 1 ? one : many)

/** How much has changed in an editor, and what can be done with it. Offices and paths both use it. */
export function EditorChanges({
  title,
  count,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  discarded,
  onDiscard,
  blocked,
  save,
  onDownload,
  accept,
  onImport,
  kept,
  children,
  onDone,
}: {
  title: string
  count: number
  canUndo: boolean
  canRedo: boolean
  onUndo: () => void
  onRedo: () => void
  /** What discarding goes back to. */
  discarded: string
  onDiscard: () => void
  /** Something has to be put right before the changes can be saved. */
  blocked: boolean
  save: { run: () => void; waiting: boolean; done?: 'saved' | 'stale'; failure?: string }
  onDownload: () => void
  /** The kinds of file Import takes. */
  accept: string
  /** Takes the file as one change and says what it did. A file it cannot take throws. */
  onImport: (file: File) => Promise<string>
  /** Whether this browser can keep the changes. */
  kept: boolean
  /** What has to be fixed or checked, under the buttons. */
  children?: ReactNode
  onDone: () => void
}) {
  const [read, setRead] = useState<{ text: string; failed?: true }>()
  async function take(file: File) {
    try {
      setRead({ text: await onImport(file) })
    } catch (error) {
      setRead({ text: error instanceof Error ? error.message : 'The file could not be read.', failed: true })
    }
  }
  return (
    <SidebarSection
      title={title}
      icon={Pencil}
      className="space-y-3"
      actions={<TextButton onClick={onDone}>Done</TextButton>}
    >
      <div className="flex items-center gap-1">
        <p role="status" className="min-w-0 flex-1 text-sm">
          {count ? plural(count, 'unsaved change') : save.done === 'saved' ? 'Saved to the project' : 'No changes'}
        </p>
        <Button size="icon-xs" variant="ghost" aria-label="Undo" title="Undo" disabled={!canUndo} onClick={onUndo}>
          <Undo2 />
        </Button>
        <Button size="icon-xs" variant="ghost" aria-label="Redo" title="Redo" disabled={!canRedo} onClick={onRedo}>
          <Redo2 />
        </Button>
        <ConfirmRemoveButton
          label="Discard all changes"
          question={'Discard ' + plural(count, 'change') + '?'}
          detail={discarded + ' Undo brings the changes back until you leave.'}
          confirmLabel="Discard"
          disabled={!count}
          onConfirm={onDiscard}
        />
      </div>
      <div className="flex flex-wrap gap-2">
        {import.meta.env.DEV && count > 0 && (
          <Button size="sm" disabled={blocked || save.waiting} onClick={save.run}>
            <Save /> {save.waiting ? 'Saving…' : 'Save to project'}
          </Button>
        )}
        <Button
          size="sm"
          variant={import.meta.env.DEV || !count ? 'outline' : 'default'}
          disabled={blocked}
          onClick={onDownload}
        >
          <Download /> Download
        </Button>
        <FileButton label={'Import into ' + title} accept={accept} onFiles={([file]) => void take(file)}>
          <Upload /> Import
        </FileButton>
      </div>
      {read && (
        <InlineAlert tone={read.failed ? 'error' : 'success'} title={read.failed ? 'Not imported' : 'Imported'}>
          <p>{read.text}</p>
          <TextButton onClick={() => setRead(undefined)}>Got it</TextButton>
        </InlineAlert>
      )}
      {children}
      {save.done === 'stale' && (
        <InlineAlert tone="warning" title="Not saved yet">
          Someone changed the project’s file while you were editing. Check your changes and save again.
        </InlineAlert>
      )}
      {save.failure && (
        <InlineAlert tone="error" title="Not saved">
          {save.failure}
        </InlineAlert>
      )}
      {!kept && (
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
