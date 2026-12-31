/**
 * The score builder's own reads as atoms (`docs/state-atoms.md`, **Async reads**): the BC
 * EnviroScreen release, read while its source is on, and the title of the project a deep link
 * names. Portable: the files are read by readers the browser's bindings give (`state/web.ts`),
 * because they resolve data addresses through the build (`withBase`) and the browser's storage;
 * checking a release stays `validateBcEnviroScreenRelease`, unchanged.
 */
import * as Data from 'effect/Data'
import * as Effect from 'effect/Effect'
import { Atom } from 'effect/reactivity'
import type { BcEnviroScreenLhaRow, BcEnviroScreenManifest } from '../lib/bcEnviroScreenRelease'

export interface BcEnviroScreenRelease {
  readonly releaseId: string
  readonly manifest: BcEnviroScreenManifest
  readonly rowsByLhaCode: Map<string, BcEnviroScreenLhaRow>
}

/** Reads the latest valid release: the remote release first, else the local copy. */
export interface BcEnviroScreenReader {
  readonly read: (signal: AbortSignal) => Promise<BcEnviroScreenRelease>
}

export class BcEnviroScreenReadFailure extends Data.TaggedError('BcEnviroScreenReadFailure')<{
  readonly message: string
}> {}

export const bcEnviroScreenReaderAtom = Atom.make<BcEnviroScreenReader>({
  read: () =>
    Promise.reject(Error('No BC EnviroScreen reader was given: mount the page in ToolState with its bindings.')),
}).pipe(Atom.keepAlive, Atom.withLabel('scorebuilder:bc-enviro-screen-reader'))

/**
 * The last valid release, shown while the next is read and when a read fails. The bindings start
 * it from the last release this visit read, so a lab opened after another shows it at once.
 */
export const keptBcEnviroScreenReleaseAtom = Atom.make<BcEnviroScreenRelease | null>(null).pipe(
  Atom.keepAlive,
  Atom.withLabel('scorebuilder:kept-bc-enviro-screen-release'),
)

/**
 * The read, started when a page first reads it (only while the source is on). Not `keepAlive`:
 * turning the source off and on again reads again, as the page's effect did, and turning it off
 * while a read is going aborts the read.
 */
export const bcEnviroScreenReadAtom = Atom.make((get) => {
  const reader = get(bcEnviroScreenReaderAtom)
  return Effect.tryPromise({
    try: (signal) => reader.read(signal),
    catch: (e) =>
      new BcEnviroScreenReadFailure({
        message: e instanceof Error ? e.message : 'Unable to load BC EnviroScreen release.',
      }),
  }).pipe(Effect.tap((release) => Effect.sync(() => get.set(keptBcEnviroScreenReleaseAtom, release))))
}).pipe(Atom.withLabel('scorebuilder:bc-enviro-screen-read'))

/** Finds a project package by its slug and gives its title (`findProjectPackageBySlug`). */
export interface ProjectLookup {
  readonly titleOf: (slug: string) => Promise<string | null>
}

export const projectLookupAtom = Atom.make<ProjectLookup>({
  titleOf: () => Promise.reject(Error('No project lookup was given: mount the page in ToolState with its bindings.')),
}).pipe(Atom.keepAlive, Atom.withLabel('scorebuilder:project-lookup'))

/** The project a deep link names (`project`), read once, at mount. */
export const projectSlugAtom = Atom.make<string | null>(null).pipe(
  Atom.keepAlive,
  Atom.withLabel('scorebuilder:project-slug'),
)

/**
 * The linked project's title: its package's title, else the slug itself; `null` with no link. A
 * lookup that fails leaves it `null`, so no baseline is pinned, as before.
 */
export const projectTitleAtom = Atom.make((get) => {
  const slug = get(projectSlugAtom)
  if (!slug) return Effect.succeed<string | null>(null)
  const lookup = get(projectLookupAtom)
  return Effect.tryPromise(() => lookup.titleOf(slug)).pipe(
    Effect.map((title): string | null => title ?? slug),
    Effect.orElseSucceed(() => null),
  )
}).pipe(Atom.keepAlive, Atom.withLabel('scorebuilder:project-title'))
