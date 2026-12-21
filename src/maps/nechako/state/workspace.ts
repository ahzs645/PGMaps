/**
 * The portal workspace both Nechako routes share between their panels (`docs/state-atoms.md`, **A
 * page hook's `useState` cluster**). Portable.
 *
 * `workspaceAtom` is the map's workspace: vectors, layers and camera, set by the map, the imports, the
 * workbench and the searches. The pages still hand it to panels as props; what moved is where it
 * lives, its connection guard and the native portal's first read.
 *
 * - `workspaceGuardAtom` clears session-bound source data on each connection change, in the change
 *   event itself, as the page hook's callback did; an explicitly loaded workspace stays.
 * - `portalStartAtom` reads the bundled project the native portal opens on, with the research workspace
 *   and the Nechako outline. A retry supersedes a read still going (its requests aborted), leaving the page aborts
 *   it, and a read over `PORTAL_START_TIMEOUT_MS` fails with the message the page printed before.
 *
 * The data files are read by the web bindings (`state/web.tsx`): `fetchJson` and the boundary loader
 * name browser globals.
 */
import * as Data from 'effect/Data'
import * as Effect from 'effect/Effect'
import { Atom } from 'effect/reactivity'
import type { PortalSource, WmsCapabilities } from '../data/portalTypes'
import { EMPTY_WORKSPACE, importWorkspace, type VectorData, type Workspace } from '../data/workspace'
import { portalConnectionAtom } from './portalSession'

export const workspaceAtom = Atom.make<Workspace>(EMPTY_WORKSPACE).pipe(
  Atom.keepAlive,
  Atom.withLabel('nechako:workspace'),
)

export const SESSION_CHANGED_WARNING =
  'The portal connection changed; unsaved source-session map data was cleared. Explicit browser saves remain available.'

/** The workspace once the connection changes: session-bound source data goes, the camera stays. */
export function withoutSessionData(current: Workspace): Workspace {
  return current.sessionBound
    ? { ...EMPTY_WORKSPACE, camera: current.camera, warnings: [SESSION_CHANGED_WARNING] }
    : current
}

/** Listens while the page holds it: each connection change clears session-bound data at once. */
export const workspaceGuardAtom = Atom.make((get) => {
  get.addFinalizer(get(portalConnectionAtom).onChange(() => get.registry.update(workspaceAtom, withoutSessionData)))
}).pipe(Atom.withLabel('nechako:workspace-guard'))

/** How Nechako reads its bundled files (given by `state/web.tsx`). */
export interface NechakoReads {
  /** Where the bundled public snapshot is (`SHOWCASE_BASE`). */
  readonly showcaseBase: string
  /** A bundled data file's JSON (`fetchJson`). */
  readonly json: (path: string, signal: AbortSignal) => Promise<unknown>
  /** The Nechako outline as a vector, with its bounds (`loadNechakoBoundary`). */
  readonly boundary: (signal: AbortSignal) => Promise<{ vector: VectorData; bounds: [number, number, number, number] }>
  /** A snapshot service's WMS capabilities (`loadSnapshotCapabilities`). */
  readonly capabilities: (source: PortalSource, signal: AbortSignal) => Promise<WmsCapabilities>
}

const refuse = () => Promise.reject(Error('No reader was given: mount Nechako in NechakoState.'))

export const nechakoReadsAtom = Atom.make<NechakoReads>({
  showcaseBase: '',
  json: refuse,
  boundary: refuse,
  capabilities: refuse,
}).pipe(Atom.keepAlive, Atom.withLabel('nechako:reads'))

export const PORTAL_START_TIMEOUT_MS = 30000

export class PortalStartFailure extends Data.TaggedError('PortalStartFailure')<{ readonly message: string }> {}

/** Where the native portal's map opens, kept until another workspace is loaded. */
export const initialBoundsAtom = Atom.make<[number, number, number, number] | undefined>(undefined).pipe(
  Atom.keepAlive,
  Atom.withLabel('nechako:initial-bounds'),
)

/** The bundled public projects' catalogue (`public-projects/index.json`), as far as the start reads it. */
type PublicProjectCatalogue = { projects?: { id: number; file: string; default?: boolean }[] }

/**
 * The native portal's first read. Written to (`undefined`) on mount and on Retry. It opens the map the portal opens
 * for a visitor: the bundled project marked `default` in `public-projects/index.json` (project 30, the eDNA map, since
 * November 2026), at its camera and on its basemap, with the research locations (hidden) and the Nechako outline
 * added. With no default project it opens the research workspace and keeps the outline's bounds for the map.
 */
export const portalStartAtom = Atom.fn((_: void, get) => {
  const reads = get(nechakoReadsAtom)
  const path = `${reads.showcaseBase}research-workspace.json`
  return Effect.tryPromise({
    try: async (signal) => {
      const [catalogue, saved, boundary] = await Promise.all([
        reads.json(`${reads.showcaseBase}public-projects/index.json`, signal) as Promise<PublicProjectCatalogue>,
        reads.json(path, signal),
        reads.boundary(signal),
      ])
      const entry = catalogue.projects?.find((project) => project.default === true)
      const project = entry ? await reads.json(`${reads.showcaseBase}${entry.file}`, signal) : undefined
      return { saved, boundary, project }
    },
    catch: (reason) =>
      // As `errorText` prints it.
      new PortalStartFailure({ message: reason instanceof Error ? reason.message : String(reason) }),
  }).pipe(
    Effect.timeoutOrElse({
      duration: PORTAL_START_TIMEOUT_MS,
      orElse: () =>
        Effect.fail(
          new PortalStartFailure({
            message: 'The bundled map data took too long to load. Retry to open the preview.',
          }),
        ),
    }),
    Effect.map(({ saved, boundary, project }) => {
      const research = importWorkspace(saved)
      const initial = project === undefined ? research : importWorkspace(project)
      const researchLocations = research.vectors.find((vector) => vector.id === 'nechako-research-locations')
      if (researchLocations) {
        researchLocations.visible = false
        if (initial !== research) initial.vectors.push(researchLocations)
      }
      initial.vectors.push(boundary.vector)
      get.set(initialBoundsAtom, project === undefined ? boundary.bounds : undefined)
      get.set(workspaceAtom, initial)
    }),
  )
}).pipe(Atom.withLabel('nechako:portal-start'))
