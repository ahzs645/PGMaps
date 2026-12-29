import type { RoadFeatureSelection } from './roadSelection'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  calculatedAlignment as calculatedRoad,
  designInputsOf,
  safeAnalyzeRoad,
  type DesignInputs,
} from './analysisResult'
import { createDemoProject, demoTerrain, terrainFromMetadata } from './terrain'
import { loadRoadScenario } from './scenarios'
import { parseProject } from './project'
import { shareUnchanged } from './shareUnchanged'
import { investigationAnalysis, isAccessInvestigation } from './investigationWorkspace'
import { snapshotActiveVerticalAlternative } from './verticalAlternatives'
import { terrainReferenceSurfaces } from './terrain'
import {
  addProject,
  deleteProject,
  readLibrary,
  readProject,
  writeProject,
  writeTraining,
  type LibraryEntry,
} from './projectLibrary'
import type { Alignment, RoadAnalysis, RoadProject, TerrainSource } from './types'
import { reuseAnalyses, type AnalysisCache } from './analysisReuse'
import type { BrowserSave } from './saveState'
import { useAtomValue } from '@effect/atom-react'
import { useToolRegistry } from '@/lib/state/web/ToolState'
import { checkpointName, historyRows } from './undoHistory'
import {
  cancelGesture,
  commitEdit,
  deleteCheckpoint as withoutCheckpoint,
  endGesture,
  openInTimeline,
  restoreCheckpoint as returnToCheckpoint,
  roadTimelineAtom,
  saveCheckpoint as withCheckpoint,
  shownTimelineAtom,
  startGesture,
  startTimeline,
  travelTimeline,
  type Timeline,
} from './state/workspace'
import { describeProjectChange } from './projectChangeLabel'
import type { ProfileSearchBand } from './profileSearchBand'
import { createStationStore } from './stationStore'
import { useRegionalGround } from './useRegionalGround'

const training = () => new URLSearchParams(location.search).get('example') === 'training'

export function useRoadWorkspace(startFromBlock = false) {
  // Only the initial request affects startup. Leaving a block offer must not restart a project.
  const awaitingBlock = useRef(startFromBlock)
  const [trainingSession, setTrainingSession] = useState(training)
  const trainingRef = useRef(trainingSession)
  /** Opening a project or importing data adopts it into normal browser persistence. */
  const leaveTraining = useCallback(() => {
    if (!trainingRef.current) return
    trainingRef.current = false
    setTrainingSession(false)
    const query = new URLSearchParams(location.search)
    if (query.get('example') === 'training') {
      query.delete('example')
      const search = query.toString()
      window.history.replaceState(
        window.history.state,
        '',
        `${location.pathname}${search ? `?${search}` : ''}${location.hash}`,
      )
    }
  }, [])
  // The project and its undo history are one kept-alive atom in the designer's registry
  // (`state/workspace.ts`). Every write reads the timeline as it stands in the registry, never a
  // value from the last render, and the page re-renders only for what it draws from it.
  const registry = useToolRegistry()
  const [seed] = useState(() => {
    const kept = registry.get(roadTimelineAtom)
    if (kept) return kept
    const started = startTimeline(createDemoProject())
    registry.set(roadTimelineAtom, started)
    return started
  })
  const timeline = useCallback(() => registry.get(roadTimelineAtom) ?? seed, [registry, seed])
  const writeTimeline = useCallback(
    (change: (timeline: Timeline<RoadProject>) => Timeline<RoadProject>) =>
      registry.set(roadTimelineAtom, change(timeline())),
    [registry, timeline],
  )
  const shown = useAtomValue(shownTimelineAtom) ?? {
    project: seed.project,
    revision: seed.revision,
    canUndo: false,
    canRedo: false,
    checkpoints: seed.checkpoints,
  }
  const project = shown.project
  /** The open project as it stands now, after any write in this handler. */
  const currentProject = useCallback(() => timeline().project, [timeline])
  /** The terrain's own source; the analysis reads `source`, the ground the project chose (`groundLayers.ts`). */
  const [terrainSource, setSource] = useState<TerrainSource>(demoTerrain)
  /**
   * True from mount until startup has decided which project opens: the one saved in this browser,
   * or the training example when there is none. Until then `project` is the training example as a
   * stand-in, and nothing is calculated, drawn or fetched for it: the saved project replaces it about
   * a second later, and analysing, drawing and loading map tiles for the stand-in was thrown away.
   * Training mode (`?example=training`) opens the example at once and never holds.
   */
  const [opening, setOpening] = useState(() => !trainingSession)
  // The selected station is held outside React state (`stationStore.ts`): a hover sets it every
  // frame, and only what subscribes re-renders. `setStation` is the store's, so it never changes.
  const [stationStore] = useState(() => createStationStore(0))
  const setStation = stationStore.set
  const [featureSelection, setFeatureSelection] = useState<RoadFeatureSelection | null>(null)
  // The last profile search's band, drawn on its road's profile (`shownSearchBand`). Session only.
  const [profileSearchBand, setProfileSearchBand] = useState<ProfileSearchBand | null>(null)
  const [busyState, setBusyState] = useState({ message: 'Opening road workspace…', id: 1 })
  const [busyCancel, setBusyCancel] = useState<{ label: string; title?: string; onCancel: () => void } | null>(null)
  /** `text` replaces the "step of total" beside the message, for a job measured in something else. */
  const [busyProgress, setBusyProgress] = useState<{ step: number; total: number; text?: string } | null>(null)
  const busy = busyState.message
  const setBusy = useCallback((message: string) => {
    setBusyState((previous) => ({ message, id: previous.id + (!previous.message && message ? 1 : 0) }))
    if (!message) {
      setBusyCancel(null)
      setBusyProgress(null)
    }
  }, [])
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [ready, setReady] = useState(false)
  const [canPersist, setCanPersist] = useState(false)
  const [saving, setSaving] = useState('')
  // The same state as `saving`, structured for the header's save line (`saveState.ts`).
  const [browserSave, setBrowserSave] = useState<BrowserSave>({ kind: 'pending' })
  const revision = shown.revision
  // The project file last written or opened in this session, and the revision it holds.
  const [fileSaved, setFileSaved] = useState<{ at: number; revision: number } | null>(null)
  /** True while the example opened on a first visit is still the open project and the hint was not dismissed. */
  const [exampleStart, setExampleStart] = useState(false)
  /** Set once at startup when a project saved in this browser was reopened. */
  const [sessionRestored, setSessionRestored] = useState<{
    name: string
    savedAt: number | null
    restoredAt: number
  } | null>(null)
  // The open project's slot in this browser's library; null in training mode, which keeps its own.
  const [projectId, setProjectIdState] = useState<string | null>(null)
  // Saves read the id from a ref, so two quick saves never open two slots.
  const projectIdRef = useRef<string | null>(null)
  const setProjectId = useCallback((id: string | null) => {
    projectIdRef.current = id
    setProjectIdState(id)
  }, [])
  // Rises each time another project becomes the open one, in training mode too, where there is no id.
  const [openedCount, setOpenedCount] = useState(0)
  const [library, setLibraryState] = useState<LibraryEntry[]>([])
  // Each library write builds on the list the last one returned. The ref follows at once, not at the
  // next render: a save and a switch in one action (`openProject`'s flush) otherwise wrote the
  // switch from the list before the save, and the project just saved left the library.
  const libraryRef = useRef(library)
  const libraryLoaded = useRef(false)
  const setLibrary = useCallback((entries: LibraryEntry[]) => {
    libraryRef.current = entries
    setLibraryState(entries)
  }, [])
  // Named states to return to within the session (`undoHistory.ts`); cleared when another project opens.
  const checkpoints = shown.checkpoints
  // Each road's section and engineering inputs as last calculated, for when an edit is invalid.
  const [lastValidInputs] = useState(() => new Map<string, DesignInputs>())
  const abort = useRef<AbortController | null>(null)

  /**
   * `label` names the step in the undo history; without one it is named from what changed. Edits
   * within `UNDO_MERGE_MS` merge into one step unless `ownStep` is set (a button, not typing or a drag).
   */
  const commit = useCallback(
    (next: RoadProject, remember = true, label?: string, ownStep = false) => {
      next = { ...next, alignments: next.alignments.map(snapshotActiveVerticalAlternative) }
      // However long a drag pauses, it is one step (`commitEdit`).
      writeTimeline((t) => commitEdit(t, next, { remember, label, ownStep, at: Date.now() }))
    },
    [writeTimeline],
  )
  /** Opens `next` with a fresh history: no step, no drag, no checkpoints. */
  const open = useCallback(
    (next: RoadProject) => {
      next = { ...next, alignments: next.alignments.map(snapshotActiveVerticalAlternative) }
      writeTimeline((t) => openInTimeline(t, next))
    },
    [writeTimeline],
  )
  /** Records that a project file now holds exactly what is open. */
  const markFileSaved = useCallback(() => setFileSaved({ at: Date.now(), revision: timeline().revision }), [timeline])
  const update = useCallback(
    (change: (previous: RoadProject) => RoadProject, label?: string, options?: { ownStep?: boolean }) =>
      commit(change(currentProject()), true, label, options?.ownStep),
    [commit, currentProject],
  )
  /**
   * Commits an edited project once it parses (`parseProject`), keeping every part the edit did not
   * change as the very object it was (`shareUnchanged`, after parsing, which rebuilds every part), so
   * the undo history names only what this edit changed. Builds on the project as it stands now.
   * Throws what `parseProject` throws, and then nothing is committed.
   */
  const commitParsed = useCallback(
    (next: RoadProject, label?: string, ownStep = false) =>
      commit(shareUnchanged(currentProject(), parseProject(next)), true, label, ownStep),
    [commit, currentProject],
  )
  const updateAlignment = useCallback(
    (change: (alignment: Alignment) => Alignment, label?: string) =>
      update(
        (p) => ({
          ...p,
          alignments: p.alignments.map((a) => (a.id === p.activeAlignmentId ? change(a) : a)),
        }),
        label,
      ),
    [update],
  )

  /**
   * Opens a project. `id` is its library slot; omit it to keep the project as a new one. `training`
   * keeps a training session one (a live lesson's Watch reopening its own saved copy): no library
   * slot, nothing persisted, and a reload starts the training project fresh again.
   */
  const restore = useCallback(
    async (
      next: RoadProject,
      signal?: AbortSignal,
      id: string | null = crypto.randomUUID(),
      options: { training?: boolean } = {},
    ) => {
      let terrain = terrainFromMetadata(next.terrain)
      if (!terrain && next.terrain.kind === 'geotiff') {
        const { loadTerrainMetadata } = await import('./terrain')
        terrain = await loadTerrainMetadata(next.terrain, signal)
      }
      if (!terrain && next.terrain.kind === 'regional') {
        const coords = next.alignments.flatMap((a) => a.points.map((p) => p.coordinate))
        const { loadRegionalTerrain } = await import('./terrain')
        // The recorded extent where there is one (older files have none), widened to every road.
        const recorded = next.terrain.bounds
        const loaded = await loadRegionalTerrain(
          [
            Math.min(recorded?.[0] ?? Infinity, ...coords.map((p) => p[0] - 0.001)),
            Math.min(recorded?.[1] ?? Infinity, ...coords.map((p) => p[1] - 0.001)),
            Math.max(recorded?.[2] ?? -Infinity, ...coords.map((p) => p[0] + 0.001)),
            Math.max(recorded?.[3] ?? -Infinity, ...coords.map((p) => p[1] + 0.001)),
          ],
          signal,
        )
        terrain = loaded.source
        next = { ...next, terrain: loaded.metadata }
      }
      if (!terrain) throw Error('This project needs its original terrain. Import its GeoTIFF before reopening.')
      if (signal?.aborted) return
      const training = options.training && trainingRef.current
      if (!training) leaveTraining()
      setSource(terrain)
      lastValidInputs.clear()
      open(next)
      setStation(0)
      setOpenedCount((count) => count + 1)
      setProjectId(training ? null : id)
      if (!training) setCanPersist(true)
      setFileSaved(null)
      setBrowserSave({ kind: 'pending' })
      setExampleStart(false)
      setOpening(false)
    },
    [open, setProjectId, lastValidInputs, leaveTraining, setStation],
  )
  /** Makes an already-built project the open one, in a new library slot. */
  const startProject = useCallback(
    (next: RoadProject, terrain: TerrainSource) => {
      leaveTraining()
      setSource(terrain)
      lastValidInputs.clear()
      open(next)
      setStation(0)
      setFeatureSelection(null)
      setOpenedCount((count) => count + 1)
      setProjectId(crypto.randomUUID())
      setCanPersist(true)
      setFileSaved(null)
      setBrowserSave({ kind: 'pending' })
      setExampleStart(false)
      setOpening(false)
    },
    [open, setProjectId, lastValidInputs, leaveTraining, setStation],
  )

  /** The first visit's example road while it loads; null once loaded, or on a return visit. */
  const exampleLoad = useRef<AbortController | null>(null)
  /** True while the first visit's example road loads: New project, Open, Projects and Import stop it. */
  const [loadingExample, setLoadingExample] = useState(false)
  /**
   * Stops loading the first visit's example road (its 1 m terrain takes minutes) because the person
   * opened a project of their own, which replaces it. True when there was such a load to stop; a
   * return visit's restore, or the library read before it, is never skipped.
   */
  const skipExampleLoad = useCallback(() => {
    const controller = exampleLoad.current
    if (!controller || controller.signal.aborted) return false
    exampleLoad.current = null
    controller.abort()
    setLoadingExample(false)
    setBusy('')
    setReady(true)
    setNotice(
      'Stopped loading the example road. Start your own from Projects → New project, or open the example there.',
    )
    return true
  }, [setBusy])
  useEffect(() => {
    const controller = new AbortController()
    abort.current = controller
    async function open() {
      try {
        // ?example=training is a deliberate, network-free teaching/testing mode.
        if (trainingRef.current) {
          const params = new URLSearchParams(location.search)
          if (params.has('watershed')) {
            const { openRoadExample } = await import('./roadExample')
            const example = await openRoadExample(params, controller.signal)
            if (controller.signal.aborted || !trainingRef.current) return
            await restore(example, controller.signal, null, { training: true })
            if (!controller.signal.aborted) setCanPersist(true)
            if (!controller.signal.aborted)
              setNotice(
                'Watershed example · ' +
                  example.name +
                  ' · open Terrain for crossing checks. Download to keep changes.',
              )
            return
          }
          setCanPersist(true)
          return
        }
        let saved: RoadProject | undefined, savedId: string | null, savedAt: number | null
        try {
          const stored = await readLibrary()
          libraryLoaded.current = true
          setLibrary(stored.entries)
          // A new design for a proposed block needs the project list, never the previous project's
          // terrain or an unrelated training road. Keep the stand-in hidden until startProject.
          if (awaitingBlock.current) return
          savedId = stored.entries.some((e) => e.id === stored.activeId)
            ? stored.activeId
            : (stored.entries[0]?.id ?? null)
          savedAt = stored.entries.find((e) => e.id === savedId)?.updatedAt ?? null
          saved = savedId ? await readProject(savedId) : undefined
        } catch {
          // A failed read does not establish that this device has no project. In
          // particular, a transient storage failure must not authorize replacing
          // an existing save with the default terrain once storage recovers.
          throw Error(
            'Could not read the locally saved road project. Reopen a project or explicitly choose terrain to recover.',
          )
        }
        if (controller.signal.aborted) return
        if (saved) {
          const reopened = parseProject(saved)
          await restore(reopened, controller.signal, savedId)
          if (controller.signal.aborted) return
          if (savedAt !== null) setBrowserSave({ kind: 'saved', at: savedAt })
          setSessionRestored({ name: reopened.name, savedAt, restoredAt: Date.now() })
          setNotice(`Restored ${reopened.name} from this browser.`)
        } else {
          // Nothing is saved, so the training example stays open while the first visit's example
          // road loads, exactly as before the hold.
          setOpening(false)
          // Only this stage may be skipped for a project the person opens (`skipExampleLoad`).
          exampleLoad.current = controller
          setLoadingExample(true)
          // Its 1 m terrain takes minutes: the person may start their own project rather than wait.
          setBusyCancel({
            label: 'Skip the example road',
            title: 'Stop loading the example road and start your own project',
            onCancel: skipExampleLoad,
          })
          const loaded = await loadRoadScenario('bc-lidar', { signal: controller.signal, onProgress: setBusy })
          exampleLoad.current = null
          setLoadingExample(false)
          if (controller.signal.aborted) return
          startProject(loaded.project, loaded.source)
          setExampleStart(true)
          // The action leads: the header shows one line, and the rest sits behind its disclosure.
          setNotice(`This is an example road. Start your own from Projects → New project. ${loaded.notice}`)
        }
      } catch (cause) {
        if (!controller.signal.aborted)
          setError(
            `${cause instanceof Error ? cause.message : 'Could not load terrain.'} The visible terrain is the synthetic training example; your saved project has not been overwritten.`,
          )
      } finally {
        // A failed example load can no longer be skipped.
        if (exampleLoad.current === controller) exampleLoad.current = null
        setLoadingExample(false)
        if (!controller.signal.aborted) {
          // A failed restore leaves the training example open, with the error saying so.
          if (!awaitingBlock.current) setOpening(false)
          setBusy('')
          setReady(true)
        }
      }
    }
    void open()
    return () => controller.abort()
  }, [restore, startProject, setBusy, skipExampleLoad, setLibrary])

  const persist = useCallback(
    async (value: RoadProject) => {
      if (trainingRef.current) {
        await writeTraining(value)
        return 'training' as const
      }
      // Training startup leaves the library unread. Read it before the first real save, so
      // adopting an import cannot replace the list of projects already kept on this device.
      if (!libraryLoaded.current) {
        const stored = await readLibrary()
        setLibrary(stored.entries)
        libraryLoaded.current = true
      }
      // Nothing is open after a startup restore failed; the explicit action that enabled saving
      // starts a new slot, so the save that could not be restored is never overwritten.
      let id = projectIdRef.current
      if (!id) {
        id = crypto.randomUUID()
        setProjectId(id)
      }
      setLibrary(await writeProject(id, value, libraryRef.current))
      return 'saved' as const
    },
    [setProjectId, setLibrary],
  )
  useEffect(() => {
    if (!ready || !canPersist || busy || error) return
    const timer = window.setTimeout(() => {
      setSaving('Saving locally…')
      setBrowserSave((previous) => (previous.kind === 'saved' ? previous : { kind: 'saving' }))
      try {
        persist(parseProject(project))
          .then((kind) => {
            if (currentProject() !== project || (kind === 'training' && !trainingRef.current)) return
            setSaving(
              kind === 'training'
                ? 'Training session saved · reload starts fresh; download to keep edits'
                : 'Saved on this device',
            )
            setBrowserSave({ kind, at: Date.now() })
          })
          .catch(() => {
            setSaving('Local save unavailable — download your project')
            setBrowserSave({ kind: 'failed' })
          })
      } catch (cause) {
        const reason = cause instanceof Error ? cause.message : 'correct the current inputs'
        setSaving(`Last valid save retained: ${reason}`)
        setBrowserSave({ kind: 'invalid', reason })
      }
    }, 650)
    return () => window.clearTimeout(timer)
  }, [project, ready, canPersist, busy, error, persist, trainingSession, currentProject])

  /** Saves the open project now, so switching away never loses the last edits. */
  const flush = useCallback(
    async ({ required = false } = {}) => {
      try {
        await persist(parseProject(currentProject()))
      } catch (error) {
        if (required) throw Error(`Could not save the open project. ${error instanceof Error ? error.message : ''}`)
        // An invalid draft keeps its last valid save, as autosave does.
      }
    },
    [persist, currentProject],
  )
  const openProject = useCallback(
    async (id: string, signal?: AbortSignal) => {
      // With no slot and nothing to keep, what is open is the stand-in shown while a project is chosen.
      if (projectIdRef.current || canPersist || trainingRef.current) await flush()
      const stored = await readProject(id)
      if (!stored) {
        setLibrary(await deleteProject(id, libraryRef.current))
        throw Error('That project is no longer saved in this browser.')
      }
      const project = parseProject(stored)
      await restore(project, signal, id)
      // Record it as the one to reopen now, not at the next autosave.
      setLibrary(await writeProject(id, project, libraryRef.current))
    },
    [flush, restore, setLibrary, canPersist],
  )
  const duplicateProject = useCallback(
    async (id: string) => {
      const stored = id === projectId ? currentProject() : await readProject(id)
      if (!stored) throw Error('That project is no longer saved in this browser.')
      const copy = parseProject({ ...stored, name: `${stored.name} copy`.slice(0, 200) })
      setLibrary(await addProject(crypto.randomUUID(), copy, libraryRef.current))
    },
    [projectId, setLibrary, currentProject],
  )
  const removeProject = useCallback(
    async (id: string) => {
      if (id === projectId) throw Error('Open another project before deleting this one.')
      setLibrary(await deleteProject(id, libraryRef.current))
    },
    [projectId, setLibrary],
  )

  // An edit recalculates the roads it changed; every road again when a project-wide input changes
  // (`analysisReuse.ts`). Recalculating every road on every edit cost seven analyses per keystroke on a
  // seven-road project and pinned ~93 MB of fresh section points per edit in renders kept alive.
  const investigation = isAccessInvestigation(project)
  const ground = useRegionalGround(project, terrainSource, opening)
  const source = ground.source
  const referenceSurfaces = useMemo(() => terrainReferenceSurfaces(project.terrain), [project.terrain])
  const analysisCache = useRef<AnalysisCache<Alignment, RoadAnalysis> | null>(null)
  const analyses = useMemo(() => {
    // The stand-in shown while startup decides is never analysed (`opening`), and never cached.
    if (opening) return new Map(project.alignments.map((a) => [a.id, investigationAnalysis()]))
    const shared = [
      lastValidInputs,
      investigation,
      project.designPlaceholderId,
      project.settings,
      project.context,
      source,
      referenceSurfaces,
      project.terrain.verticalReference,
      project.terrain.resolutionM,
      project.drainage?.settings,
      project.sharedCrossingCosts,
      project.standards,
    ]
    const next = reuseAnalyses(analysisCache.current, shared, project.alignments, (a) =>
      investigation || a.id === project.designPlaceholderId
        ? investigationAnalysis()
        : safeAnalyzeRoad(
            a,
            source,
            project.settings,
            project.context,
            {
              referenceSurfaces,
              verticalReference: project.terrain.verticalReference,
              watershed: { resolutionM: project.terrain.resolutionM, settings: project.drainage?.settings },
              sharedCrossingCosts: project.sharedCrossingCosts,
              gradeStandards: project.standards,
            },
            lastValidInputs.get(a.id),
          ),
    )
    analysisCache.current = next.cache
    return next.analyses
  }, [
    opening,
    lastValidInputs,
    project.alignments,
    investigation,
    project.designPlaceholderId,
    project.settings,
    project.context,
    source,
    referenceSurfaces,
    project.terrain.verticalReference,
    project.terrain.resolutionM,
    project.drainage?.settings,
    project.sharedCrossingCosts,
    project.standards,
  ])
  // Remember what calculated, after the render that calculated it, for the next invalid edit. While
  // an input is invalid that is the set the results used: the valid edits made since are in it, so
  // a second invalid edit falls back to them and not to an older state.
  useEffect(() => {
    for (const a of project.alignments) {
      const result = analyses.get(a.id)
      if (result?.stations.length) lastValidInputs.set(a.id, result.calculatedInputs ?? designInputsOf(a))
    }
  }, [analyses, project.alignments, lastValidInputs])
  const alignment = project.alignments.find((a) => a.id === project.activeAlignmentId) ?? project.alignments[0]
  const analysis = analyses.get(alignment.id)!
  // While an edit is invalid the analysis is of the last inputs that calculated, not of `alignment`.
  const calculatedAlignment = useMemo(() => calculatedRoad(alignment, analysis), [alignment, analysis])
  /** Undoes (negative) or redoes (positive) `steps` steps at once: the history list's jump. */
  const goToHistory = (steps: number) => {
    const now = timeline()
    const landing = travelTimeline(now, steps)
    const terrain = landing && terrainFromMetadata(landing.project.terrain)
    if (!landing || !terrain) {
      // A jump that does not happen still ends any drag, as it always has.
      if (now.gesture) registry.set(roadTimelineAtom, { ...now, gesture: null })
      if (landing && steps < 0) setError('Reload this terrain before undoing the source change.')
      return
    }
    setSource(terrain)
    registry.set(roadTimelineAtom, landing)
  }
  /**
   * Brackets a drag: 'start' before its first edit, then 'end' to keep it as one undo step, or
   * 'cancel' (Escape) to put the project back as it was before the drag, leaving no step behind and
   * the redo list as it stood.
   */
  const editGesture = useCallback(
    (phase: 'start' | 'end' | 'cancel') =>
      writeTimeline(phase === 'start' ? startGesture : phase === 'end' ? endGesture : cancelGesture),
    [writeTimeline],
  )
  const undo = () => goToHistory(-1)
  const redo = () => goToHistory(1)
  /** Names the open project's state, to return to later in the session. */
  const saveCheckpoint = (name: string) => {
    const checkpoint = {
      id: crypto.randomUUID(),
      name: checkpointName(name, timeline().checkpoints),
      state: currentProject(),
      at: Date.now(),
    }
    writeTimeline((t) => withCheckpoint(t, checkpoint))
    return checkpoint.name
  }
  /** Returns to a checkpoint as one undoable step, so Undo goes back to where you were. */
  const restoreCheckpoint = (id: string) => {
    const checkpoint = timeline().checkpoints.find((entry) => entry.id === id)
    if (!checkpoint || checkpoint.state === currentProject()) return
    const terrain = terrainFromMetadata(checkpoint.state.terrain)
    if (!terrain) {
      setError('Reload this terrain before returning to that checkpoint.')
      return
    }
    setSource(terrain)
    // One step of its own, which a following edit does not merge into.
    writeTimeline((t) =>
      returnToCheckpoint(t, checkpoint.state, `Returned to checkpoint ${checkpoint.name}`, Date.now()),
    )
  }
  return {
    /** The open project is the synthetic training example (`?example=training`). */
    training: trainingSession,
    /**
     * Startup has not yet decided which project opens: `project` is a stand-in with empty analyses.
     * Draw no plan, chart or terrain for it, and fetch nothing for it.
     */
    opening,
    skipExampleLoad,
    loadingExample,
    project,
    /** The ground the roads are analysed on: the terrain, the regional DEM or both (`groundLayers.ts`). */
    source,
    /** The terrain's own source, for work on the terrain itself (filling it, tracing roads on it). */
    terrainSource,
    /** The ground the project reads, its reading order and the regional DEM's state. */
    ground,
    referenceSurfaces,
    alignment,
    analysis,
    /** The active road with the inputs `analysis` was calculated from; `alignment` unless an input is invalid. */
    calculatedAlignment,
    analyses,
    /** The selected station: subscribe (`useStoredStation`, a page's station scope) or `get()` it in a handler. */
    stationStore,
    setStation,
    featureSelection,
    setFeatureSelection,
    /** The last profile search's band, never saved; `shownSearchBand` says whether it still fits the road. */
    profileSearchBand,
    setProfileSearchBand,
    commit,
    commitParsed,
    update,
    updateAlignment,
    restore,
    startProject,
    projectId,
    /** Changes whenever a project is opened, started or restored: what was held for the last one is stale. */
    openedCount,
    library,
    flush,
    openProject,
    duplicateProject,
    removeProject,
    enablePersistence: () => {
      leaveTraining()
      setBrowserSave({ kind: 'pending' })
      setCanPersist(true)
    },
    ready,
    setSource,
    busy,
    busyId: busyState.id,
    busyCancel,
    setBusyCancel,
    busyProgress,
    setBusyProgress,
    setBusy,
    notice,
    setNotice,
    error,
    setError,
    saving,
    browserSave,
    /** Null until a project file is saved or opened in this session. */
    fileSave: fileSaved ? { at: fileSaved.at, current: fileSaved.revision === revision } : null,
    markFileSaved,
    sessionRestored,
    dismissSessionRestored: () => setSessionRestored(null),
    exampleStart,
    dismissExampleStart: () => setExampleStart(false),
    undo,
    redo,
    canUndo: shown.canUndo,
    canRedo: shown.canRedo,
    /** The undo history, oldest first, each state named by the step that made it; read when shown. */
    historyRows: () => {
      const { history, project } = timeline()
      return historyRows(history, project, describeProjectChange)
    },
    goToHistory,
    editGesture,
    checkpoints,
    saveCheckpoint,
    restoreCheckpoint,
    deleteCheckpoint: (id: string) => writeTimeline((t) => withoutCheckpoint(t, id)),
  }
}
export type RoadWorkspace = ReturnType<typeof useRoadWorkspace>
