import { useCallback, useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { DashboardFrame } from '@/components/ui/dashboard-workspace'
import { FileDropField } from '@/components/ui/file-drop-field'
import type { PickedFile } from '@/components/ui/picked-files'
import { StyledSelect } from '@/components/ui/styled-select'
import { useSetUrlParams } from '@/hooks/useUrlState'
import { exampleStudy, readStudy, type ReadFile, type Study, type StudyId } from '@/lib/goldflow/study'
import { FIELD } from './dev-goldflow/look'
import { pickedFiles, wingdamFiles } from './dev-goldflow/studyFiles'
import { Workbench } from './dev-goldflow/Workbench'

const STUDIES: { id: StudyId; label: string }[] = [
  { id: 'example', label: 'Example creek (made up)' },
  { id: 'wingdam', label: 'Lightning Creek at Wingdam' },
  { id: 'own', label: 'Your own files' },
]
interface Opened {
  study: Study
  read: ReadFile
  /** Counts up, so the same choice opened again starts afresh. */
  version: number
}
const reasonOf = (error: unknown) => (error instanceof Error ? error.message : 'The study could not be read.')
const NO_FILES: ReadFile = () => Promise.resolve(null)
/** A person leaving a study drops its place in it. */
const FRESH = { flow: null, hole: null }

/** goldflow's river-gold model on PGMaps' own panes (docs/goldflow.md). */
export default function DevGoldflow() {
  const [params] = useSearchParams()
  const setParams = useSetUrlParams()
  const wanted = STUDIES.find(({ id }) => id === params.get('study'))?.id ?? 'example'
  const [opened, setOpened] = useState<Opened | null>(null)
  const [problem, setProblem] = useState<{ of: StudyId; reason: string } | null>(null)
  const [busy, setBusy] = useState(false)
  /** The newest request; an older one that finishes late changes nothing. */
  const turn = useRef(0)

  const open = useCallback(async (id: StudyId, files: () => Promise<ReadFile> | ReadFile) => {
    const mine = ++turn.current
    setBusy(true)
    setProblem(null)
    try {
      const read = await files()
      const study = id === 'example' ? exampleStudy() : await readStudy(id, read)
      if (turn.current === mine) setOpened({ study, read, version: mine })
    } catch (error) {
      if (turn.current === mine) setProblem({ of: id, reason: reasonOf(error) })
    } finally {
      if (turn.current === mine) setBusy(false)
    }
  }, [])
  const start = useCallback((id: StudyId) => open(id, () => (id === 'wingdam' ? wingdamFiles() : NO_FILES)), [open])
  useEffect(() => {
    // Opening a person's own files waits for them to be picked.
    if (wanted === 'own') turn.current++
    else void start(wanted)
  }, [wanted, start])

  const picker = (
    <StyledSelect
      aria-label="Study"
      value={wanted}
      onChange={(event) => setParams({ study: event.target.value === 'example' ? null : event.target.value, ...FRESH })}
      className={`${FIELD} w-52`}
    >
      {STUDIES.map(({ id, label }) => (
        <option key={id} value={id}>
          {label}
        </option>
      ))}
    </StyledSelect>
  )
  if (opened?.study.id === wanted)
    return <Workbench key={opened.version} study={opened.study} read={opened.read} aside={picker} />

  const reason = problem?.of === wanted ? problem.reason : null
  return (
    <DashboardFrame className="items-center md:pt-16">
      <section aria-labelledby="creek-gate" className="w-full max-w-lg space-y-3 rounded-xl border bg-card p-6">
        <h1 id="creek-gate" className="text-lg font-semibold">
          Creek gold model
        </h1>
        {picker}
        {wanted === 'own' ? (
          <>
            <p className="text-sm">
              Open a study’s folder, or a zip of it. Only <strong className="font-medium">network.csv</strong>, the
              creek’s reaches, is needed. Daily flows, drill logs and surveys are used when they are there.
            </p>
            <FileDropField
              label="Study files"
              accept=".zip,.csv,.json"
              filesLabel="Open files"
              folderLabel="Open folder"
              dropHint={busy ? 'Reading the study…' : 'or drop them here'}
              disabled={busy}
              onFiles={(files: PickedFile[]) => void open('own', () => pickedFiles(files))}
              onError={() => setProblem({ of: 'own', reason: 'Those files could not be opened.' })}
              className="p-4"
            />
            <p className="text-xs text-muted-foreground">The files are read on this device. Nothing is uploaded.</p>
          </>
        ) : (
          !reason && <p className="text-sm text-muted-foreground">Opening the study…</p>
        )}
        {reason && (
          <>
            <p role="alert" className="text-sm text-danger">
              {reason}
            </p>
            {wanted !== 'own' && (
              <Button size="sm" variant="outline" onClick={() => void start(wanted)}>
                Try again
              </Button>
            )}
          </>
        )}
      </section>
    </DashboardFrame>
  )
}
