import { useEffect, useRef, useState } from 'react'
import { Download, Plus } from 'lucide-react'
import { documentTitle, titleFileStem } from '@/lib/documentTitle'
import { cn } from '@/lib/utils'
import { downloadBlob } from '@/lib/download'
import { blankColumn, layoutSettings, PAGE_SIZES, restoreLayout, type WordLayout } from '@/lib/tableWord/layout'
import { Button } from './button'
import { PanelDialog } from './dialog-shell'
import { DocumentContents } from './document-contents'
import { DocumentTitleField } from './document-title-field'
import { FORM_INPUT_CLASS, StyledSelect } from './form-field'
import { SaveAsButton } from './save-as-button'
import { useSavedContents } from './use-saved-contents'

const WORD = {
  description: 'Word document',
  extension: 'docx',
  mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
}

export default function TableWordDialog({
  title,
  count,
  defaults,
  onClose,
}: {
  title: string
  count: number
  defaults: WordLayout
  onClose: () => void
}) {
  const [ownTitle, setTitle] = useState<string>()
  const [layout, setLayout] = useState(defaults)
  const [newHeading, setNewHeading] = useState('')
  const [progress, setProgress] = useState<string>()
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const job = useRef<AbortController | null>(null)
  useEffect(() => () => job.current?.abort(), [])
  const { columns, rowsPerPage } = layout
  const byKey = new Map(columns.map((column) => [column.key, column]))
  const printed = columns.filter((column) => column.enabled)
  const hasImages = printed.some((c) => c.kind === 'thumbnail')
  const pages = Math.ceil(count / rowsPerPage)
  const name = documentTitle(ownTitle, title)
  const filename = titleFileStem(name, 'Table') + '.docx'
  const store = useSavedContents('table-word')
  const [preset, setPreset] = useState<string | null>('default')
  const [modified, setModified] = useState(false)
  const message = progress || error || store.writeError || notice || (!printed.length && 'Choose at least one column.')
  function change(next: WordLayout) {
    setLayout(next)
    setModified(true)
    setNotice('')
    setError('')
  }
  function choose(id: string) {
    const entry = store.saved.find((item) => item.id === id)
    const { layout, missing } = entry ? restoreLayout(defaults, entry) : { layout: defaults, missing: 0 }
    change(layout)
    setModified(false)
    setPreset(entry ? id : 'default')
    if (missing) setNotice(`Left out ${missing} saved ${missing === 1 ? 'field' : 'fields'} unavailable in this table.`)
  }
  const toggle = (states: Record<string, string>) =>
    change({
      ...layout,
      columns: columns.map((column) =>
        states[column.key] ? { ...column, enabled: states[column.key] === 'on' } : column,
      ),
    })

  async function build() {
    const controller = new AbortController()
    job.current = controller
    setError('')
    setNotice('')
    setProgress(hasImages ? 'Preparing thumbnails…' : 'Creating Word file…')
    try {
      const [{ tableWordBytes }, { loadThumbnail }] = await Promise.all([
        import('@/lib/tableWord/document'),
        import('@/lib/tableWord/thumbnail'),
      ])
      const { bytes, missing } = await tableWordBytes({
        title: name,
        count,
        layout,
        load: loadThumbnail,
        signal: controller.signal,
        progress: (done) => {
          if (done === count) setProgress('Creating Word file…')
          else if (done % 10 === 0) setProgress(`Thumbnails ${done} of ${count}`)
        },
      })
      setNotice(
        missing
          ? `All rows included. ${missing} ${missing === 1 ? 'thumbnail' : 'thumbnails'} unavailable.`
          : `Word file ready with ${count} ${count === 1 ? 'row' : 'rows'}.`,
      )
      return new Blob([bytes as BlobPart], { type: WORD.mime })
    } finally {
      job.current = null
      setProgress(undefined)
    }
  }
  async function download() {
    try {
      downloadBlob(await build(), filename)
    } catch (reason) {
      if (reason instanceof Error && reason.name === 'AbortError') setNotice('Export cancelled.')
      else setError('Could not create the Word document. Try fewer rows or columns.')
    }
  }
  return (
    <PanelDialog
      title="Export to Word"
      size="md"
      subtitle={`${count.toLocaleString('en-CA')} ${count === 1 ? 'row' : 'rows'} · Letter landscape · About ${pages} ${pages === 1 ? 'page' : 'pages'}`}
      onClose={onClose}
      footer={
        <div className="flex flex-wrap items-center justify-end gap-2">
          <div
            className="min-w-0 basis-full text-xs text-muted-foreground empty:hidden sm:flex-1"
            role="status"
            aria-live="polite"
          >
            {message}
          </div>
          {progress && (
            <Button size="sm" variant="outline" onClick={() => job.current?.abort()}>
              Cancel
            </Button>
          )}
          <SaveAsButton
            className={progress ? 'max-sm:hidden' : undefined}
            suggestedName={filename}
            fileType={WORD}
            content={build}
            size="sm"
            disabled={!!progress || !printed.length}
          />
          <Button size="sm" onClick={() => void download()} disabled={!!progress || !printed.length}>
            <Download /> Download Word
          </Button>
        </div>
      }
    >
      <fieldset disabled={!!progress} className="min-w-0 space-y-4">
        <DocumentTitleField value={ownTitle} onChange={setTitle} follows={title} followsLabel="the table name" />
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="font-medium">Rows per page</span>
          <StyledSelect
            aria-label="Rows per page"
            value={rowsPerPage}
            className={cn(FORM_INPUT_CLASS, 'w-20 py-1 md:text-xs')}
            onChange={(event) => change({ ...layout, rowsPerPage: Number(event.target.value) })}
          >
            {PAGE_SIZES.map((size) => (
              <option key={size} value={size}>
                {size}
              </option>
            ))}
          </StyledSelect>
          {hasImages && <span className="text-muted-foreground">Thumbnails are embedded for offline review.</span>}
        </div>
        <DocumentContents
          title="Columns"
          subject="the Word table"
          parts={columns.map((c) => ({
            key: c.key,
            label: c.label,
            state: c.enabled ? 'on' : 'off',
            removable: c.kind === 'blank',
          }))}
          onStates={toggle}
          onState={(key, state) => toggle({ [key]: state })}
          onMove={(_key, _index, order) => {
            change({ ...layout, columns: order.map((key) => byKey.get(key)!) })
          }}
          onRemove={(key) => change({ ...layout, columns: columns.filter((c) => c.key !== key) })}
          rowAction={(part) => {
            const column = byKey.get(part.key)!
            return (
              <input
                aria-label={`Heading for ${part.label}`}
                className={cn(FORM_INPUT_CLASS, 'w-[38%] py-1 sm:w-3/5 md:text-xs')}
                maxLength={100}
                value={column.heading}
                placeholder={column.label}
                disabled={!column.enabled}
                onChange={(event) =>
                  change({
                    ...layout,
                    columns: columns.map((c) => (c === column ? { ...c, heading: event.target.value } : c)),
                  })
                }
              />
            )
          }}
          presets={{
            options: [
              { id: 'default', label: 'Table defaults' },
              ...store.saved.map(({ id, name }) => ({ id, label: name, saved: true })),
            ],
            value: preset,
            modified,
            onChoose: choose,
            onReset: () => choose(preset ?? 'default'),
            onSaveAs: (name) => {
              const { states, order } = layoutSettings(layout)
              const result = store.save(name, states, order)
              if ('error' in result) return setError(result.error)
              setPreset(result.preset.id)
              setModified(false)
              setNotice('Layout saved in this browser.')
            },
            onDelete: (id) => {
              store.remove(id)
              setPreset(null)
            },
          }}
        />
        <form
          className="flex items-center gap-2"
          onSubmit={(event) => {
            event.preventDefault()
            if (!newHeading.trim()) return
            let id = columns.length
            while (columns.some((c) => c.key === 'blank:' + id)) id++
            change({ ...layout, columns: [...columns, blankColumn('blank:' + id, newHeading.trim())] })
            setNewHeading('')
          }}
        >
          <input
            className={cn(FORM_INPUT_CLASS, 'flex-1 md:text-xs')}
            value={newHeading}
            maxLength={100}
            onChange={(event) => setNewHeading(event.target.value)}
            aria-label="New blank column heading"
            placeholder="Top 50, rank, notes…"
          />
          <Button type="submit" size="sm" variant="outline" disabled={!newHeading.trim()}>
            <Plus /> Add blank column
          </Button>
        </form>
        <p className="text-xs text-muted-foreground">
          Edit headings here. Fill in blank columns in Word or by hand. Presets save your layout in this browser. Share
          exported files only with authorized reviewers.
        </p>
      </fieldset>
    </PanelDialog>
  )
}
