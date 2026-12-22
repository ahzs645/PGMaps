import { useRef, useState, type ReactNode } from 'react'
import { Copy, Download, Ellipsis, FileText, FolderPlus, Pencil, Upload } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { PanelDialog } from '@/components/ui/dialog-shell'
import { FileButton } from '@/components/ui/file-button'
import { ConfirmRemoveButton } from '@/components/ui/confirm-remove'
import { FORM_ROW_INPUT_CLASS, SelectField } from '@/components/ui/form-field'
import { SaveAsButton } from '@/components/ui/save-as-button'
import { downloadText } from '@/lib/download'
import { emptyPlan } from '../block-planning/plan'
import { Defaults } from './Defaults'
import { changeProject, loadWorkspace, type ProjectChange, type Workspace } from '../block-planning/store'
import { MAX_PROJECT_FILE_BYTES, readProjectFile, writeProjectFile } from './backup'

type Action = 'create' | 'duplicate' | 'rename'
const actions = { create: 'Create project', duplicate: 'Save copy', rename: 'Save name' }

export function Projects({
  workspace,
  refresh,
  report,
  links,
  examples,
}: {
  workspace: Workspace
  refresh: () => void
  report: () => void
  /** The page's own ways on, listed in the window on a phone, where the page has no room for them. */
  links?: ReactNode
  /** The practice plans, offered beside the saved ones. */
  examples?: ReactNode
}) {
  const { project, projects, plan, stored } = workspace
  const [error, setError] = useState('')
  const [mode, setMode] = useState<Action>()
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [managing, setManaging] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const filename = (project.name.replace(/[^a-zA-Z0-9_-]+/g, '-').slice(0, 80) || 'block-plan') + '.forestry.json'
  function ask(action: Action) {
    setError('')
    // The name is asked for on the page, so the dialog makes way for it.
    setManaging(false)
    setMode(action)
    setName(action === 'create' ? '' : action === 'duplicate' ? project.name.slice(0, 93) + ' copy' : project.name)
    requestAnimationFrame(() => input.current?.select())
  }
  async function run(fn: () => Promise<void>) {
    if (busy) return
    setError('')
    setBusy(true)
    try {
      await fn()
      setManaging(false)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save the project.')
    } finally {
      setBusy(false)
    }
  }
  async function latest() {
    const fresh = await loadWorkspace()
    if (fresh.project.id !== project.id || fresh.project.revision !== project.revision)
      throw Error('The project has changed. Reload the project list before continuing.')
    return {
      name: project.name,
      rows: fresh.rows,
      plan: fresh.plan,
      pick: fresh.project.pick,
      roads: fresh.roads,
      answers: fresh.rulings,
    }
  }
  async function build() {
    return writeProjectFile(await latest())
  }
  const change = async (action: ProjectChange) => {
    await changeProject(project, action)
    refresh()
  }
  function submit(action: Action) {
    void run(async () => {
      if (action === 'rename') return change({ kind: 'rename', name })
      const content = action === 'duplicate' ? await latest() : { plan: emptyPlan(), rows: [] }
      await change({ kind: 'create', file: { ...content, name } })
    })
  }
  // Said in the window while it is open, so a backup that cannot be read can be swapped for another.
  const problem = error && (
    <p className="text-sm text-danger" role="alert">
      {error}{' '}
      <button type="button" className="underline" onClick={refresh}>
        Reload project list
      </button>
    </p>
  )
  return (
    <section aria-label="Forestry projects" className="min-w-0 mb-3 space-y-3 sm:mb-4">
      <div className="flex items-end gap-2 sm:flex-wrap">
        <div className="min-w-0 grow sm:w-64 sm:grow-0">
          <SelectField
            className={FORM_ROW_INPUT_CLASS}
            label="Project in this browser"
            labelClassName="max-sm:sr-only"
            value={project.id}
            disabled={busy}
            onValueChange={(id) => {
              if (id !== project.id) void run(() => change({ kind: 'open', id }))
            }}
          >
            {projects.map((row) => (
              <option key={row.id} value={row.id}>
                {row.name}
              </option>
            ))}
          </SelectField>
        </div>
        <Button size="sm" variant="outline" className="max-sm:hidden" disabled={busy} onClick={() => ask('create')}>
          <FolderPlus />
          New project
        </Button>
        {plan.blocks.length > 0 && (
          <Button
            size="sm"
            aria-label="Planning report"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                await latest()
                report()
              })
            }
          >
            <FileText className="max-sm:hidden" />
            <span className="sm:hidden">Report</span>
            <span className="max-sm:hidden">Planning report</span>
          </Button>
        )}
        <Button
          size="sm"
          variant="ghost"
          aria-haspopup="dialog"
          aria-label="Manage projects and backups"
          className="max-sm:w-9 max-sm:shrink-0 max-sm:border max-sm:p-0"
          onClick={() => {
            setError('')
            setManaging(true)
          }}
        >
          <Ellipsis className="sm:hidden" aria-hidden="true" />
          <span className="max-sm:hidden">Manage</span>
        </Button>
      </div>
      {managing && (
        <PanelDialog title={'Manage ' + project.name} size="md" onClose={() => setManaging(false)}>
          <div className="mb-4 space-y-4 border-b pb-4 sm:hidden">
            <Defaults className="mb-0 justify-between" />
            {links && <div className="grid gap-2">{links}</div>}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" variant="outline" className="sm:hidden" disabled={busy} onClick={() => ask('create')}>
              <FolderPlus />
              New project
            </Button>
            <Button size="sm" variant="outline" disabled={busy} onClick={() => ask('rename')}>
              <Pencil />
              Rename
            </Button>
            {stored && !workspace.unreadable && (
              <>
                <Button size="sm" variant="outline" disabled={busy} onClick={() => ask('duplicate')}>
                  <Copy />
                  Duplicate
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={() => void run(async () => downloadText(await build(), filename, 'application/json'))}
                >
                  <Download />
                  Download backup
                </Button>
                <SaveAsButton
                  size="sm"
                  disabled={busy}
                  suggestedName={filename}
                  fileType={{ description: 'Forestry project', extension: '.json', mime: 'application/json' }}
                  content={build}
                  rememberFolderAs="forestry-project"
                />
              </>
            )}
            <FileButton
              label="Restore forestry backup"
              accept=".json,application/json"
              disabled={busy}
              onFiles={([file]) => {
                if (file)
                  void run(async () => {
                    if (file.size > MAX_PROJECT_FILE_BYTES) throw Error('Choose a project backup under 100 MB.')
                    const restored = readProjectFile(JSON.parse(await file.text()))
                    await change({ kind: 'create', file: restored })
                  })
              }}
            >
              <Upload />
              Restore as new project
            </FileButton>
            {stored && (
              <ConfirmRemoveButton
                label="Remove this project"
                question={'Remove “' + project.name + '” from this browser?'}
                detail="The plan, saved checks and route copies will be removed. Download a backup first to keep them. Separate road projects and visual sites stay in their own tools."
                onConfirm={() => void run(() => change({ kind: 'remove' }))}
                disabled={busy}
              >
                Remove
              </ConfirmRemoveButton>
            )}
          </div>
          {problem && <div className="mt-3">{problem}</div>}
          <p className="mt-3 text-xs text-muted-foreground">
            Projects save automatically in this browser. A backup contains the block plan, review records, saved checks
            and copied road lines. Save full road designs and visual sites in their own tools. Restoring a backup opens
            a separate copy.
          </p>
          {examples && <div className="mt-5 max-w-md border-t pt-4">{examples}</div>}
        </PanelDialog>
      )}
      {mode && (
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            submit(mode)
          }}
        >
          <label className="min-w-0 basis-64 text-sm font-medium">
            Project name
            <input
              ref={input}
              className={FORM_ROW_INPUT_CLASS + ' mt-1'}
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={100}
              required
            />
          </label>
          <Button size="sm" type="submit" disabled={busy || !name.trim()}>
            {actions[mode]}
          </Button>
          <Button size="sm" type="button" variant="ghost" onClick={() => setMode(undefined)}>
            Cancel
          </Button>
        </form>
      )}
      {busy && (
        <p className="text-sm" role="status">
          Updating project…
        </p>
      )}
      {!managing && problem}
    </section>
  )
}
