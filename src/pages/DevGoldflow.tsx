import { useCallback, useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { DashboardFrame } from '@/components/ui/dashboard-workspace'
import { FileDropField } from '@/components/ui/file-drop-field'
import type { PickedFile } from '@/components/ui/picked-files'
import { StyledSelect } from '@/components/ui/styled-select'
import { useSetUrlParams } from '@/hooks/useUrlState'
import type { Reach } from '@/lib/goldflow/network'
import { exampleStudy, readStudy, type ReadFile, type Study, type StudyId } from '@/lib/goldflow/study'
import { traceDefaults, type TraceOptions } from '@/lib/goldflow/terrain'
import { FIELD } from './dev-goldflow/look'
import { DrawCreek } from './dev-goldflow/DrawCreek'
import {
  drawnFiles,
  groundIn,
  madeUpFlows,
  pickedFiles,
  WINGDAM_GROUND,
  wingdamDays,
  wingdamFiles,
  wingdamHead,
  wingdamTerrain,
  type StudyFiles,
} from './dev-goldflow/studyFiles'
import { loadGround, openTerrain, type TerrainSession } from './dev-goldflow/terrainFiles'
import { Workbench } from './dev-goldflow/Workbench'

const STUDIES: { id: StudyId; label: string }[] = [
  { id: 'example', label: 'Example creek (made up)' },
  { id: 'wingdam', label: 'Lightning Creek at Wingdam' },
  { id: 'own', label: 'Your own files' },
  { id: 'terrain', label: 'A creek from terrain' },
]
interface Opened {
  study: Study
  files: StudyFiles
  /** Counts up, so the same choice opened again starts afresh. */
  version: number
}
const reasonOf = (error: unknown) => (error instanceof Error ? error.message : 'The study could not be read.')
const NOTHING: ReadFile = () => Promise.resolve(null)
const EXAMPLE_GROUND = 'the example’s made-up ground'
const EXAMPLE: StudyFiles = {
  read: NOTHING,
  ground: { label: EXAMPLE_GROUND, ask: null, load: () => loadGround(null) },
}
/** Terrain being drawn on, with the tables picked beside it and where the drawing had got to. */
interface Drawing {
  session: TerrainSession
  read: ReadFile
  options: TraceOptions
}
/** A person leaving a study drops its place in it. */
const FRESH = { flow: null, hole: null, place: null }

/** goldflow's river-gold model on PGMaps' own panes (docs/goldflow.md). */
export default function DevGoldflow() {
  const [params] = useSearchParams()
  const setParams = useSetUrlParams()
  const wanted = STUDIES.find(({ id }) => id === params.get('study'))?.id ?? 'example'
  const [opened, setOpened] = useState<Opened | null>(null)
  const [problem, setProblem] = useState<{ of: StudyId; reason: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [drawing, setDrawing] = useState<Drawing | null>(null)
  /** The newest request; an older one that finishes late changes nothing. */
  const turn = useRef(0)

  const open = useCallback(async (id: StudyId, files: () => Promise<StudyFiles> | StudyFiles) => {
    const mine = ++turn.current
    setBusy(true)
    setProblem(null)
    try {
      const found = await files()
      const study = id === 'example' ? exampleStudy() : await readStudy(id, found.read)
      if (turn.current === mine) setOpened({ study, files: found, version: mine })
    } catch (error) {
      if (turn.current === mine) setProblem({ of: id, reason: reasonOf(error) })
    } finally {
      if (turn.current === mine) setBusy(false)
    }
  }, [])
  const start = useCallback((id: StudyId) => open(id, () => (id === 'wingdam' ? wingdamFiles() : EXAMPLE)), [open])
  useEffect(() => {
    // Opening a person's own files, or terrain, waits for them to be picked.
    if (wanted === 'own' || wanted === 'terrain') {
      turn.current++
      setBusy(false)
    } else void start(wanted)
  }, [wanted, start])
  const session = drawing?.session
  useEffect(() => () => session?.close(), [session])

  const draw = async (
    label: string,
    terrain: () => Promise<{ file: Blob | null; read?: ReadFile; label?: string; head?: TraceOptions['head'] }>,
  ) => {
    const mine = ++turn.current
    setBusy(true)
    setProblem(null)
    try {
      const { file, read = NOTHING, label: named = label, head = null } = await terrain()
      const next = await openTerrain(file, named)
      if (turn.current !== mine) next.close()
      // The made-up creek is too short to have five hectares above it.
      else setDrawing({ session: next, read, options: { ...traceDefaults(), head, ...(file ? {} : { startHa: 1 }) } })
    } catch (error) {
      if (turn.current === mine) setProblem({ of: 'terrain', reason: reasonOf(error) })
    } finally {
      if (turn.current === mine) setBusy(false)
    }
  }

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
  const reason = problem?.of === wanted ? problem.reason : null
  if (opened?.study.id === wanted)
    return (
      <Workbench
        key={opened.version}
        study={opened.study}
        files={opened.files}
        aside={
          <>
            {picker}
            {wanted === 'terrain' && drawing && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  setOpened(null)
                  setParams(FRESH)
                }}
              >
                Draw it again
              </Button>
            )}
          </>
        }
      />
    )
  if (wanted === 'terrain' && drawing)
    return (
      <DrawCreek
        key={drawing.session.label}
        session={drawing.session}
        options={drawing.options}
        onOptions={(options) => setDrawing({ ...drawing, options })}
        onUse={(reaches: Reach[]) => void open('terrain', () => drawnFiles(drawing.session, reaches, drawing.read))}
        busy={busy}
        problem={reason}
        aside={
          <>
            {picker}
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                setDrawing(null)
                setProblem(null)
              }}
            >
              Other terrain
            </Button>
          </>
        }
      />
    )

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
              creek’s reaches, is needed. Daily flows, drill logs, surveys and terrain are used when they are there.
            </p>
            <FileDropField
              label="Study files"
              accept=".zip,.csv,.json,.tif,.tiff"
              filesLabel="Open files"
              folderLabel="Open folder"
              dropHint={busy ? 'Reading the study…' : 'or drop them here'}
              disabled={busy}
              onFiles={(files: PickedFile[]) =>
                void open('own', async () => {
                  const { read, terrain } = await pickedFiles(files)
                  return { read, ground: groundIn(terrain) }
                })
              }
              onError={() => setProblem({ of: 'own', reason: 'Those files could not be opened.' })}
              className="p-4"
            />
            <p className="text-xs text-muted-foreground">The files are read on this device. Nothing is uploaded.</p>
          </>
        ) : wanted === 'terrain' ? (
          <>
            <p className="text-sm">
              Open bare ground, such as LidarBC’s, as a GeoTIFF of elevations in metres. The creek is drawn by following
              it downhill. A daily.csv or other tables picked with it are used too.
            </p>
            <FileDropField
              label="Terrain files"
              accept=".zip,.tif,.tiff,.csv,.json"
              filesLabel="Open files"
              folderLabel="Open folder"
              dropHint={busy ? 'Following the water…' : 'or drop them here'}
              disabled={busy}
              onFiles={(files: PickedFile[]) =>
                void draw('', async () => {
                  const { read, terrain } = await pickedFiles(files)
                  if (!terrain)
                    throw Error('There is no terrain in those files, or more than one. Choose one .tif of bare ground.')
                  return { file: terrain.file, read, label: terrain.name }
                })
              }
              onError={() => setProblem({ of: 'terrain', reason: 'Those files could not be opened.' })}
              className="p-4"
            />
            <p className="text-xs text-muted-foreground">The files are read on this device. Nothing is uploaded.</p>
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() => void draw(EXAMPLE_GROUND, () => Promise.resolve({ file: null, read: madeUpFlows }))}
              >
                Try the made-up ground
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() =>
                  void draw(WINGDAM_GROUND.label, async () => {
                    const [file, head] = await Promise.all([wingdamTerrain(), wingdamHead()])
                    return { file, head, read: wingdamDays }
                  })
                }
              >
                Try Wingdam’s ({WINGDAM_GROUND.ask})
              </Button>
            </div>
          </>
        ) : (
          !reason && <p className="text-sm text-muted-foreground">Opening the study…</p>
        )}
        {reason && (
          <>
            <p role="alert" className="text-sm text-danger">
              {reason}
            </p>
            {wanted !== 'own' && wanted !== 'terrain' && (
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
