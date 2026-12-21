# State atoms

PGMaps keeps the shared state and asynchronous code of its tools in Effect atoms, as T3 Code does. This file is the contract: what goes where, what each kind of code becomes, and what must not change. The block planner (`/dev/forestry/block-planning`) was the pilot; the examples below are from it, the other migrated tools and the shared runtime in `src/lib/state/`. `docs/state-atoms-migration.md` records what moved, what it cost and what was left on purpose, and ends with how to add state to a migrated tool.

The owner chose Effect (10 December 2026). This file does not reopen that choice; it says how to use it.

## Versions

- `effect` **4.2.0** and `@effect/atom-react` **4.2.0**, pinned exactly in `package.json` (no `^`). Atoms are `effect/reactivity` (`Atom`, `AtomRegistry`, `AsyncResult`), which Effect marks `@stability unstable`; T3 Code pins the same two versions. Move them only together, only on purpose, and only with `src/lib/state/`'s tests passing (`state.test.ts`, `connection.test.ts`, `services.test.ts`, `reads.test.ts`, `helpers.test.ts`, `runtimeAtoms.test.ts`, `web/appStores.test.ts`, `web/hooks.test.tsx`): they pin every behaviour this contract leans on (supersession aborts, equality stops reruns, a worker is terminated on every path, a shared worker's stop ends every ask and an interrupted ask posts its cancel, a refresh does not start an atom nobody reads).
- `@effect/atom-react` needs React 19. PGMaps runs React 19; the toolkit's consumers may not, which is one reason the toolkit stays free of it (below).

## What T3 Code does, and what was taken

T3 Code (`pingdotgg/t3code`, MIT) was read for its pattern, not copied: no file or function of it is in PGMaps.

- Atoms are modules of their own: `packages/client-runtime/src/state/*.ts` for what web and mobile share, `apps/web/src/state/*.ts` for the web app's. Components import atoms; atoms never import components.
- One registry per app, made once (`apps/web/src/rpc/atomRegistry.ts`: `AtomRegistry.make()`, put in React through `RegistryContext.Provider`), so code outside React reads and writes the same atoms through it.
- Services reach effects through a runtime built from a `Layer` (web: a `ManagedRuntime`; mobile: `Atom.runtime((get) => get(layerAtom))`, so the layer itself is an atom a test or another platform swaps).
- Keyed state is `Atom.family`; components keep their own `useState` for what only they show.

PGMaps takes all four, with one difference: the registry is per **tool** (one per mount of a tool's page), not per app, because PGMaps is many tools behind one shell and Effect must stay out of the shell (**Bundle cost**). The mobile pattern (the layer as an atom) is the one used here, because it is what lets a test give a fetch without React.

## Vocabulary

- **Atom**: a value with an identity, read with `get(atom)` inside another atom or `useAtomValue(atom)` in a component.
- **Registry**: where atoms' current values live. The same atom has a separate value in each registry, which is what makes a test's registry independent of the page's.
- **Effect atom**: an atom whose value is an `AsyncResult` (`Initial`, `Success`, `Failure`, each with `waiting`), computed by an `Effect` or a `Stream`.
- **Function atom** (`Atom.fn`, `toolRuntime.fn`): an effect atom that runs when written to, with the written value as its argument.
- **Service**: a capability an effect asks for (`yield* Fetch`), supplied by a `Layer`. The browser's layer and a test's differ; the code does not.

## Where atoms live and how they are named

- A tool's atoms live in a `state/` folder beside its page, one module a topic: `src/pages/block-planning/state/plan.ts`, `shown.ts`, `analysis.ts`, `tenure.ts`, `baseline.ts`, `oldForest.ts`, and its web bindings in `state/web.ts` (**Portable atoms and their bindings**). Shared runtime pieces live in `src/lib/state/`. A store shared by several tools is an atom of the web app's registry, beside the shared code it serves (`components/raster-data/myRasterSources.ts`; **`useSyncExternalStore` stores**).
- Names end in `Atom` (`planAtom`, `analysisRunAtom`) and every atom gets `Atom.withLabel('<tool>:<name>')` (`'block-planning:analysis-run'`), which is what the registry's debugging and an error name.
- Every writable state atom is `Atom.keepAlive`. Without it a writable atom is reset `IDLE_TTL_MS` (400 ms) after its last reader unmounts, with nothing reported; a hidden step or a closed dialog is enough.
- **What stays plain.** Pure synchronous calculations stay plain functions in plain modules: `analyzePlan`, `edits.ts`, `planAnalysis.ts`, `tenureSignals.ts`, every module AGENTS.md or its rules files (`docs/agent-rules/`) say to keep free of DOM and network access. An atom calls them; they never import an atom or Effect. A component's own UI state (a fold, a hover, a field being typed, a dialog's open tab) stays `useState`: in the pilot the selected block, the drawing in hand, the dialogs' open state, the hidden map layers and the save notice stayed `useState` in `BlockPlanner.tsx`, as did the state of the twenty other components that hold some. Move state to an atom only when something outside the component reads or writes it, when it outlives the component, or when it starts asynchronous work.

Example (`state/plan.ts`):

```ts
export const planAtom = Atom.make<Plan>(emptyPlan()).pipe(
  Atom.keepAlive,
  Atom.withLabel('block-planning:plan'),
)
```

The plan's edits stay the plain functions in `edits.ts`; the page applies them with `setPlan((p) => updateSchedule(p, …))`.

## Portable atoms and their bindings

The phone app (`apps/mobile`) is to share state with the web app, as T3 Code's `client-runtime` is shared by its web and mobile apps. What can be shared is decided by what a module imports, so every module in a `state/` folder, and in `src/lib/state/`, is one of two kinds.

**Portable** (`src/lib/state/*.ts`; a tool's `state/<topic>.ts`):

- imports `effect` (and `effect/reactivity`), the tool's plain modules, other portable state modules and types: nothing else;
- never imports React, `@effect/atom-react`, a `.tsx` module (even for a type or a helper: `tenure.ts` stamps its day from the clock service, not from `RecordsSection.tsx`'s `localToday`), a worker file, or a module that names a browser global;
- names no browser global: no `window`, `document`, `localStorage`, `indexedDB`, `Worker`, `new URL(…, import.meta.url)`, `Blob` or `structuredClone`. The capabilities it needs come from services (`yield* Fetch`, `GeoTiff`, `LocalStore`, Effect's `Clock`) and its workers from a factory atom;
- is listed in the core type check (`scripts/core-typecheck/files.txt`, AGENTS.md **Core type check**), so the compiler holds the rule: `src/lib/state/*.ts` by glob, a tool's state modules file by file. A type a portable module needs from a worker goes in a module both import (`oldForest/protocol.ts`), and a type it needs from a hook module moves into the state module (`AnalysisState`, now `state/analysis.ts`, re-exported by `usePlanAnalysis.ts`).

**Web bindings** (`src/lib/state/web/`; a tool's `state/web.ts`):

- `web/ToolState.tsx` (the registry in React, given the browser's services), `web/hooks.ts` (`useOwnedRun`, `usePanelRead`, `useRefresh`), `web/services.ts` (`webServices`), `web/indexedDbStore.ts`, `web/appRegistry.ts` (the web app's registry and its hooks);
- a tool's `state/web.ts`: its workers, each `new Worker(new URL('…', import.meta.url))` written out (Vite finds workers only by that literal), given to the portable factory atoms as `ToolState` initial values (`plannerWorkers`), and the hooks its components read atoms through (`useOldForestRun`). One file is enough for a tool; a tool with more bindings makes `state/web/`.
- A shared store kept in `localStorage` or holding `Blob`s (**`useSyncExternalStore` stores**) is a web binding where it is, never moved into `src/lib/state/`.

A phone gives the same portable atoms its own bindings: its services layer (a `fetch`, its own `LocalStore`), its worker factories or none, and its own React provider. Nothing in a portable module changes for it.

## The shared runtime

What `src/lib/state/` offers, module by module. Every module outside `web/` is portable.

| Module | What it gives |
| --- | --- |
| `runtime.ts` | `servicesAtom`, `toolRuntime`, `missingServices` |
| `services.ts` | `Fetch`, `GeoTiff`, `LocalStore`, `DataFiles`, `LocalFiles` and their failures, `ToolServices`, `dataFileStatus` |
| `clock.ts` | `localDay`, `isoNow`, `localDayOf`, `fixedClock` |
| `worker.ts` | `workerCall`, `workerReplies`, `workerConnection`, `exclusiveAsks`, `withErrorText`, `noWorker`, `WorkerFailure`, `WorkerStopped` |
| `reads.ts` | `readWithProgress`, `readStates`, `progressStream`, `readFamily`, `requestAtoms`, `notAsked`, `loaded`, `readFailure` |
| `results.ts` | `causeMessage`, `failureText`, `settledSuccess`, `readStatus`, `shownRead`, `lastRead` |
| `numberedReads.ts` | `numberedReads`, `answeredSince` |
| `undo.ts` | `undoStatusOf`, `undoStatusAtom`, `sameUndoStatus` |
| `capability.ts` | `capabilityAtom`, `refusing` |
| `atomStore.ts` | `atomStore`, `sameFields` |
| `quiet.ts` | `afterQuiet` |
| `memoryStore.ts`, `testing.ts` | the in-memory `LocalStore`; `testRegistry`, `settled`, `settledValue`, `fakeWorkers`, `tick` |
| `web/ToolState.tsx` | `ToolState`, `useToolRegistry`, `IDLE_TTL_MS` |
| `web/hooks.ts` | `useOwnedRun`, `usePanelRead`, `useRefresh`, `useRead`, `useJoinedRead` |
| `web/appRegistry.ts`, `web/services.ts`, `web/indexedDbStore.ts` | the web app's registry and its hooks; `webServices`; `LocalStore` over IndexedDB |

## Registries

- A tool's page is wrapped in `ToolState` (`src/lib/state/web/ToolState.tsx`), which makes one registry for that mount, gives it the browser's services (`webServices`) and its starting values (the page's props and its web bindings' worker factories). `ToolState` is imported only from the tool's lazy chunk, never from `src/main.tsx`, the shell or a route table.

  ```tsx
  // BlockPlanner.tsx: the route's lazy component
  export default function BlockPlanner(props: BlockPlannerProps) {
    return (
      <ToolState initialValues={[[planAtom, props.initialPlan], [shownChoiceAtom, shownFor(props.initialPlan)], ...plannerWorkers]}>
        <BlockPlannerPage {...props} />
      </ToolState>
    )
  }
  ```

- A remount (another plan opened, the route left and entered again) is a new registry: nothing leaks between mounts, as nothing leaked between `useState`s before. The registry is disposed 500 ms after unmount (`RegistryProvider`'s deferred dispose, which StrictMode's double mount relies on), and disposing it interrupts every running effect: a worker it started is terminated.
- Code outside React that must read or write a tool's state is handed the registry (`useToolRegistry()`), never a module-level one.
- **The web app's registry** (`src/lib/state/web/appRegistry.ts`) is the one module-level registry, for state no single tool owns: the person's own raster sources, saved contents presets, the copied look. Every tool reads the same value from it, migrated or not. Read and write its atoms only through `useAppAtomValue`, `useAppAtomSet`, `appStore` or `appRegistry`: `@effect/atom-react`'s `useAtomValue` reads the tool's own registry, which holds a separate, stale copy. It is given `webServices` when made. Like every state module it is never imported by the shell.

## Services: a module that takes `fetch`

The services (`src/lib/state/services.ts`):

| Service | What it gives | Browser (`web/services.ts`) | Test default (`testRegistry`) |
| --- | --- | --- | --- |
| `Fetch` | `fetch` | `globalThis.fetch`, called through an arrow | fails: "This test gave no fetch." (`{ fetch }` gives one) |
| `GeoTiff` | `open`: the `geotiff` module with PGMaps' decoders registered | `openGeoTiffModule()` (`docs/agent-rules/raster-file-formats.md`) | fails (`{ geoTiff: () => import('geotiff') }` gives one) |
| `LocalStore` | `open(place)`: one object store's records, by key | IndexedDB (`web/indexedDbStore.ts`) | `memoryStore()`, one per registry (`{ store }` gives another) |
| `DataFiles` | PGMaps' data files: `url` (`withBase`), `json` (`fetchJson`), `bytes` (`fetchBytes`) | those functions | `url` is the path; each read fails: "This test gave no data files." (`{ dataFiles }` gives some or all) |
| `LocalFiles` | a file the person chose, held as a `LocalFile` (a `File` or `Blob` the portable module never names): `bytes(file, range?)`, `geoTiff(file)` | `Blob.slice(…).arrayBuffer()`; `openGeoTiffModule()` then `fromBlob`, read in slices | the runtime's own `Blob`s; `geoTiff` opens the bytes with the test's GeoTIFF module, else fails |
| Effect's `Clock` | the time (`localDay`, `isoNow` in `clock.ts`) | the real clock | the real clock (`{ now }` fixes it, for atoms built through `toolRuntime` only: **Pitfalls**) |

- `LocalStore` opens the tool's own database at the tool's own version (`StorePlace`: `database`, `version`, `store`, and every `stores` the database has, created on an upgrade if missing), so what it reads and writes is the record the tool kept before. A database `STORE_CATALOGUE` does not list is refused before anything is opened (the catalogue's source scan cannot see a name passed in a variable). A database whose stores need key paths or indexes keeps its own opener for now. Values are kept as given: structured clone in the browser, the same object in memory.
- An atom that stamps a date reads the clock (`yield* localDay`), never `new Date()`, so a test fixes the day, and is built through `toolRuntime`: a plain `Atom.make` or `Atom.fn` reads the real clock whatever the registry was given (**Pitfalls**). A run that hands a plain function a time takes it from the runtime's clock (`Effect.clockWith`), as LiDAR's tile canopy run stamps each record's `made` (`dev-lidar/state/web/tileChm.ts`).
- A data file an atom reads goes through `DataFiles`, whose browser layer is `withBase` and the `fetchJson` family (AGENTS.md, **Traps anywhere**): never a bare `'/data/…'` handed to `Fetch`. A missing file rejects with `status` 404, read with `dataFileStatus(error)`. The study-area loaders are not part of it: `@/lib/studyArea` reaches `src/maps/airquality/types.ts`, and the browser's services are in every tool's graph, the road designer's included, whose boundary refuses another page's module; a tool that reads a study area keeps it as a capability atom (PG Data's `floodBasins`). The shared fetch hooks (`useFetchData`, `useJsonManifest`, `useFetchAll`) stay hooks while unmigrated maps call them; a migrated tool's atom reads the same files through this service. CCISS's hosted GeoTIFFs are the first (`src/pages/cciss/state/raster.ts`); PG Data's `pgDataReadsAtom` (below, **A capability atom**) predates the service and can move to it.
- A file the person chose is a `LocalFile` in a portable module and is read only through `LocalFiles`: CCISS's own GeoTIFF (`fileRasterAtom`, keyed by the file with `requestAtoms`), opened with PGMaps' decoders and closed when its atom is let go.
- A registry made with no services (`AtomRegistry.make()`) has `missingServices`: each read fails with a message naming the service missing, never reaching a network.

A module that reads the network keeps taking `fetch` as an argument. The agent rules' "free of DOM and network access (`fetch` passed in)" rules stay true word for word: the module imports no Effect and no atom, and its tests call it as before.

The atom that calls it is where `fetch` comes from: it asks for the `Fetch` service and passes it in.

```ts
// src/lib/state/services.ts
export class Fetch extends Context.Service<Fetch, { readonly fetch: FetchFn }>()('pgmaps/Fetch') {}

// state/tenure.ts
export const tenureReadAtom = toolRuntime.fn((request: { plan: Plan; block: Block; schedule: string }, get) =>
  Effect.gen(function* () {
    const { fetch } = yield* Fetch
    const { shape, signature } = groundFootprint(request.plan, request.block, request.schedule)
    const read = yield* Effect.tryPromise({
      try: (signal) => readTenureSignals({ footprint: shape.geometry, fetch, signal, /* … */ }),
      catch: (e) => new TenureReadFailure({ message: e instanceof Error ? e.message : 'The read failed.' }),
    })
    // …
  }),
)
```

- `toolRuntime` (`src/lib/state/runtime.ts`) is `Atom.runtime((get) => get(servicesAtom))`: the services are themselves an atom holding a `Layer`, `missingServices` until a platform gives its own (`ToolState` and the app registry give `webServices`).
- A test gives its own: `testRegistry({ fetch })` puts `Layer.succeed(Fetch, { fetch })` in `servicesAtom`. With no `fetch` given, a read fails the test ("This test gave no fetch.") rather than reaching the network.
- A new capability is a new `Context.Service` in `services.ts`, added to `ToolServices`, `missingServices`, `webServices` and `testRegistry`'s defaults. Keep services to capabilities a platform provides; a calculation is never a service.

## Async reads: loading, failure and value

An effect atom's value is an `AsyncResult`: `Initial` before its first answer; `Success` or `Failure` after; any of them `waiting` while a newer run is going. A failure keeps the last success (`AsyncResult.value` reads it), so a page shows the last figures while the next are computed, as the hand-written `previous` did.

What replaces the hand-written guards:

| Before | Now |
| --- | --- |
| a request id or generation counter checked after each `await` | the atom re-runs when an input it read changes, and the older run is **interrupted**: its `AbortSignal` (from `Effect.tryPromise`) aborts and anything it acquired is released |
| `let cancelled = false` in a `useEffect` cleanup | the same interruption when the last reader goes or the registry is disposed |
| `workerRef.current?.terminate()` before starting another | `acquireRelease` in `workerCall`: the worker is terminated when its run ends, whichever way |
| `setState` after unmount warnings | none: a disposed registry writes nothing |

Interruption is not the same as an `await` check: code between two awaits still runs, but nothing after the interrupted step does, and the step's `signal` is aborted. A plain-function read that ignores its `signal` keeps running to its end, and its answer is dropped.

Example (`state/analysis.ts`): the patch run reads `calculationInputAtom`; a schedule change gives a new input, the run atom is rebuilt and the previous worker is terminated.

```ts
export const analysisRunAtom = Atom.make((get) => {
  const { input, reason } = get(calculationInputAtom)
  if (reason) return Effect.succeed<PlanAnalysis | undefined>(undefined)
  return workerCall<{ result?: PlanAnalysis; error?: string }>(get(planWorkerAtom).start, input, {
    startFailure: 'The patch calculation could not start.',
  }).pipe(/* … keep the result in lastAnalysisAtom … */)
})
```

A page that already had a state type keeps it: `analysisAtom` maps the `AsyncResult` to the planner's `AnalysisState` (`not-ready`, `running` with `previous`, `failed`, `ready`), so no component changed what it reads. Prefer that to spreading `AsyncResult` checks through a page.

Errors arrive as a `Cause`. Read one with `AsyncResult.error(result)` (the typed failure) or `Cause.squash(cause)` (anything, defects included); give each failure a `Data.TaggedError` whose `message` is what the page prints.

### Showing a read

`src/lib/state/results.ts` is how a panel prints an `AsyncResult`; use it rather than a `Cause.squash` of the tool's own. Two tools printed a failure differently, and both ways are kept:

| Helper | What it gives | Used by |
| --- | --- | --- |
| `causeMessage(cause)` | an `Error`'s message (even empty), else `String(error)` | Food, Air Quality, PG Data (through `readStatus`), AVAST's candidates, CCISS's rasters |
| `causeMessage(cause, fallback)` | an `Error`'s message when it has one, a thrown string as it is, else `fallback` | the block planner (through `failureText`) |
| `failureText(result, fallback)` | a settled failure's `causeMessage(…, fallback)`, else `undefined` | the planner's Board check and FSP panels |
| `settledSuccess(result)` | a settled success's value, else `undefined` (a failure's earlier success is not shown) | the planner's Board check |
| `readStatus(result)` | `{ result, loading, error }`: loading before the first answer and while waiting, `error` a settled failure's `causeMessage` or `null` | PG Data's sections and its winter range |
| `shownRead(result)` | `{ data, error }`: the value kept while the next is read, the typed failure's `message` (else `String` of the defect) once nothing newer runs, `''` otherwise | the LiDAR tools |

`notAsked(label)` (`reads.ts`) is the atom a hook reads in place of a read it has switched off (Food's and Air Quality's `enabled`, LiDAR's `noRead`, CCISS's `noRasterAtom`): always `Initial`, so nothing starts.

### Progress from a callback

A plain function that reports progress through an `onProgress` callback and takes a `signal` stays as it is (it is a "free of DOM and network access" module); `readWithProgress(read, failure)` (`src/lib/state/reads.ts`) turns it into a stream of `{ progress }` steps and a last `{ done }`, and interrupting the stream aborts its `signal`. Two shapes consume it:

- `readStates({ first, read, progress, done, failed })`: the panel's own state type, `first` at once, a failure a state (the stream never fails). `done` is where a record is written. The block planner's DataBC panels (`state/ground.ts`, `grazing.ts`, `crossingReads.ts`, `fsp.ts`) and the legal review's ground read (`legal-review/state/ground.ts`) are built this way, the panel reading it through `usePanelRead(atom, idle)`.
- `progressStream(run, last)`: a stream of progress that **fails** with the read's error, so the atom keeps the last progress as its previous value (`shownRead` prints both). The LiDAR tree inspector's crown crop and pin restore (`dev-lidar/state/trees.ts`).

Choose by what the panel shows on failure: its own failed state (`readStates`), or the last value with an error beside it (`progressStream`).

### Read families

`readFamily(label, read)` is an effect atom per request, keyed by `JSON.stringify(request)`, so equal requests share one read in a registry (the LiDAR products, `dev-lidar/state/products.ts`). `requestAtoms(make)` keys atoms by a request object's identity for a request JSON cannot key (a crown, a chosen file; LiDAR's trees, CCISS's `fileRasterAtom`). A request nobody reads is interrupted when its atom is let go, about 400 ms after its last reader (**Pitfalls**).

## What starts a run

An effect atom re-runs when anything it `get`s changes, by identity. That is stricter than a `useEffect` dependency list and easy to break: `get(planAtom)` inside a run makes every plan edit start one.

- Derive the run's input in its own atom and give it `Atom.withEquality` saying what counts as the same calculation. When the derived value is equal the registry keeps the old one and nothing downstream re-runs. `calculationInputAtom` compares the area, the baseline, the blocks, the schedules (by identity, as `edits.ts` replaces only what it changes) and the map's schedule and year; reviews, crossings, records and ground reads change none of them, so they start no run. `state/analysis.test.ts` pins this.
- Inside a function atom, values the click knows are its **argument**, not a `get`: `tenureReadAtom` takes the plan as it stood when clicked. A `get` there would re-run the read on every later plan edit.
- `get.set(otherAtom, value)` (or `get.registry.update`) writes without reading.

## A read started by a click

A read that only a reviewer's click starts (a candidate, used only on the reviewer's click) is a function atom owned by the component that offers the click. `useOwnedRun` (`src/lib/state/web/hooks.ts`) gives its result and its setter, and resets it when the component unmounts, which interrupts a read still going, as the component's abort-on-unmount did.

```tsx
// review/TenureRecords.tsx
const kept = useAtomValue(keptTenureReadAtom)
const [run, read] = useOwnedRun(tenureReadAtom)
const reading = AsyncResult.isWaiting(run)
// <Button onClick={() => read({ plan, block, schedule })}>Read tenure records</Button>
```

- What a read found is written to a separate `keepAlive` atom (`keptTenureReadAtom`) with what it was read for (block, schedule, footprint signature), and shown only while that still matches (`currentTenureRead`, unchanged). Records stay keyed to their inputs.
- A read writes nothing into the plan by itself unless the click was for that (the DataBC baseline, which `replaceBaseline` takes in on its final reply, as before). A candidate becomes part of the plan only through the reviewer's **Use**, which stays an ordinary `edit` call.
- Cancel is `set(Atom.Reset)` (back to `Initial`) or `set(Atom.Interrupt)` (keep the last value).

## Workers

`src/lib/state/worker.ts` holds three shapes. It is portable: a `WorkerHandle` is anything shaped like the browser's `Worker` (which is one), so it names no browser global.

- `workerCall(start, message, options)`: one question, one answer. The call is its own scope (`Effect.scoped` inside it): the worker is terminated when the answer comes, on failure, when a newer input supersedes it, when nobody reads its atom, and when the registry is disposed. Until 10 December 2026 it needed the caller's scope, and in a run atom (`Atom.make`) that scope is the atom's whole life, so the planner's `analysisRunAtom` kept its worker after the answer until the input changed; `state.test.ts` and `state/analysis.test.ts` now pin the answer terminating it. A caller that acquires something else in the same scope (BC Assessment's `parcelReviewAtom`, which starts the worker itself to tell a refused start apart) still wraps its own effect in `Effect.scoped`.
- `workerReplies(start, message, { last })`: a worker that reports progress then answers. A `Stream` of its replies that ends after the one `last` accepts; the worker is terminated when the stream ends, fails or is interrupted.

How a worker is started is a value atom, so a test can replace it with an in-process fake. The portable module declares it with a default that refuses; the tool's web bindings give the browser's through `ToolState`:

```ts
// state/analysis.ts (portable)
export const planWorkerAtom = Atom.make<WorkerStarter>(noWorker('the patch calculation')).pipe(
  Atom.keepAlive,
  Atom.withLabel('block-planning:plan-worker'),
)

// state/web.ts (web bindings)
const planWorker: WorkerStarter = {
  start: () => new Worker(new URL('../plan.worker.ts', import.meta.url), { type: 'module' }),
}
export const plannerWorkers = [[planWorkerAtom, planWorker], /* … */] as const
```

Keep `new Worker(new URL('…', import.meta.url))` written out in the tool's web bindings, never behind a shared helper: Vite finds workers only by that literal, and the offline precache finds them only as a URL in the chunk's text.

A progress read is a function atom whose value is the read's own state type, built as a stream (`state/baseline.ts`):

```ts
export const baselineReadAtom = Atom.fn((ask: BaselineAsk, get) => {
  const first: BaselineReadState = /* 'Asking DataBC…' */
  const replies = workerReplies<WorkerReply>(get(baselineWorkerAtom).start, ask, {
    last: (reply) => !reply.progress,
    startFailure: 'The read could not start.',
  }).pipe(Stream.mapEffect(/* progress, or the final state, writing the plan on success */))
  return Stream.concat(Stream.succeed(first), replies)
})
```

A stream atom announces its last element twice (once `waiting`, once settled). A component that renders the value does not notice; code that counts updates must compare values.

**A long-lived shared worker** that many components ask, with requests multiplexed by id and a stop that rejects them all, is `workerConnection(start, { idOf, last, failure, startFailure })`, held in a `keepAlive` atom (`state/oldForest.ts`, the planner's old forest worker, shared by the calculation, the Mackenzie calculation and the map's drawing):

```ts
export const oldForestConnectionAtom = Atom.make((get): WorkerConnection<Ask, OldForestReply> => {
  const connection = workerConnection<Ask, OldForestReply>(get(oldForestWorkerAtom).start, {
    idOf: (reply) => reply.id,
    last: (reply) => !reply.progress,
    failure: (reply) => reply.error,
    startFailure: 'The calculation could not start.',
  })
  get.addFinalizer(() => connection.stop())
  return connection
}).pipe(Atom.keepAlive, Atom.withLabel('block-planning:old-forest-connection'))
```

- The connection is a plain object made synchronously; nothing starts until the first `ask`, and the worker is kept for the next (it keeps the session's reads). Each `ask(message)` posts `{ ...message, id }` and is a `Stream` of that ask's replies, to the one `last` accepts; a last reply whose `failure` is set fails it with `WorkerFailure`.
- **The worker must echo the ask's id on every reply**, read back by `idOf`; a reply without it, or with an id nobody waits for, is dropped. A worker whose protocol names the id otherwise says so with `post: (message, id) => …` (AVAST's worker reads `runId`: `post: (ask, runId) => ({ ...ask, runId })`, `idOf: (reply) => reply.runId`), and its message types live in a protocol file of their own (`dev-avast/workerProtocol.ts`, `pgdata/warsWinterRangeProtocol.ts`, `block-planning/oldForest/protocol.ts`).
- `cancel: (id) => message` is posted when an ask is interrupted before its last reply (Cancel, a newer run, its atom let go), so a worker that can stop work nobody waits for is told, and the worker is kept. Nothing is posted for an ask that ended, failed or was stopped. AVAST's run and VRI fill (`dev-avast/state/run.ts`, `vriFill.ts`): `cancel: (runId) => ({ type: 'cancel', runId })`, which its worker answers `cancelled`.
- `stop(reason = 'Stopped.')` is Cancel: it terminates the worker and fails every waiting ask with `WorkerStopped(reason)`; the next ask starts another worker. A worker error outside an answer fails every waiting ask with `WorkerFailure` and drops the worker the same way. The atom's finalizer stops it, so leaving the page (the registry disposed) stops the worker and every ask.
- Interrupting one ask drops its replies and nothing else: the worker keeps running for the others, as the old client's dropped promise did, unless `cancel` tells it. Where a worker can skip work nobody waits for and takes no cancel, it does so itself (the old forest worker answers an older draw `superseded`).
- Each use is an atom over `get(connectionAtom).ask(…)`. A run whose result must outlive its panel is a `keepAlive` function atom that writes its record into the plan (`oldForestCalculationAtom`: a reviewer who leaves the step still gets the record, as before). A read that should happen only while something is shown is an `Atom.family` by what is wanted, read only while shown (`oldForestDrawAtom(drawWanted(key, schedule, year))`, read by the map hook only while the layer is on and the record current, so nothing is drawn otherwise; the last drawing is a separate `keepAlive` atom, kept up while the next is drawn). It takes the plan with `get.once(planAtom)`, which reads without depending.
- Cancel in a panel is `connection.stop()` and `set(Atom.Reset)` on its run atom (`useOldForestRun` in `state/web.ts`); a stop with the default reason reads as idle, any other as a failure.
- The road designer's point-cloud and cable workers take the same shape.

## Patterns from wave 2

Each of these came up in more than one tool while P2 to P7 were moved; each names the code that does it.

### A capability atom for what a portable module cannot import

A dependency that names a browser global or a Vite-only import (gdal3.js, a GeoTIFF window reader, gzip in the browser, a Dexie database) is a value atom in the portable module with a default that refuses by name, and the browser's is given in `state/web.ts` through `ToolState`'s initial values, as a worker factory is. A test sets its own.

- Timber volume's `windowReaderAtom` (`dev-forestry-volume/state/reads.ts`, `readSourceWindows` with `rasterDeps` given by `state/web.ts`); AVAST's `avastLayerReaderAtom` (gdal.ts's queue); Air Quality's monitor reader; PG Data's `pgDataReadsAtom` (`withBase`, `fetchJson`, the study-area loader).
- When the capability is one every platform has a version of (the network, data files, a chosen file, the clock), it is a service in `src/lib/state/services.ts` instead. PG Data's reader predates `DataFiles`, which now gives its `url` and `json`; its study-area loader and `rfcRoot` stay its own.
- Build it with `capabilityAtom(label, refusal)` (`src/lib/state/capability.ts`: `keepAlive`, labelled), its methods defaulting to `refusing(message)`, a call that rejects with the message. The road designer's four (`cableLayoutClientAtom`, `canopyReaderAtom`, `regionalLoaderAtom`, `preferenceStorageAtom`, given by `dev-forestry-roads/state/web.ts`'s `roadDesignerBindings`):

  ```ts
  // state/canopy.ts (portable)
  const noReader = refusing('No canopy height reader was given.')
  export const canopyReaderAtom = capabilityAtom<CanopyReader>('road-design:canopy-reader', {
    dates: noReader,
    corridor: noReader,
  })
  ```

- Make the refusal say what is wrong where it shows. A component that needs a capability can be rendered where no tool gave it (**A component rendered outside its tool's `ToolState`**, below); the road designer's cable client refuses with `OUTSIDE_DESIGNER` (`state/cableLayout.ts`), which names the component, the designer's `ToolState` and the atom a test gives, rather than "No cable-layout worker was given".

### A store factory atom over a database the tool already opens

`LocalStore` cannot open a Dexie database (Dexie opens at ten times its version, and its stores have key paths). A tool that keeps such a database gives a store as a capability atom over the opener it already has: the legal review's `reviewStoreAtom` (`legal-review/state/review.ts`, `{ keep(file) }`; the browser's is `store.ts`'s Dexie database, bound in `state/web.ts`). The 400 ms save is an effect atom over the file and that store (`reviewSaveAtom`), so a newer edit interrupts the wait as the cleared timer did. The rules workbench's library factory atom is the same shape.

### A panel keyed by its subject

A click-started read belongs to the panel that offers the click (`useOwnedRun`, or `usePanelRead` for a read whose value is its own state). Give the panel a `key` naming its subject, so choosing another subject remounts it, which resets the run and aborts the read: the legal review's `<CaseGround key={`ground:${legalCase.id}`} …>` (`steps/CaseReviewStep.tsx`). Without the key, the read for the case left keeps running and its state is shown under the next case.

### A component used on many tools' maps

A shared component with state of its own, and any lazily loaded preview or component used on several tools' maps, mounts its own `ToolState`: `<MapVolumeTool />` (`components/forestry-volume/MapVolumeTool.tsx`), on the road designer, the legal review and others, some of which have a registry and some none. Without one it would read whichever registry is above it, or the default registry where none is (**A component rendered outside its tool's `ToolState`**). **A nested `ToolState` shadows the page's registry** for everything rendered inside it: a child passed into the component (a render prop, `children`) that reads the page's atoms with `useAtomValue` reads a fresh copy in the component's registry, which never changes, with nothing reported. Pass such values in as props from outside the component's `ToolState`, or read them before it.

A function atom has one value per registry, so two panels of one kind mounted together in one registry share one run: a click in one interrupts the other's read. Where two can be mounted at once, make the atom per reader with a factory (`vriAreaReadAtom()` in `components/forestry-volume/state/areaVolume.ts`, one per `useAreaVolume`), or key a family by the panel.

### Protocol types in a file of their own

A type a portable module needs from a worker, or from a module with Vite-only imports (`?url`, `import.meta.glob`, bundled boundary files), goes in a `.ts` both import: importing even a type from such a module takes it into the core check, which fails. `oldForest/protocol.ts`, `pgdata/warsWinterRangeProtocol.ts`, `bcassessment/parcelProtocol.ts`, `dev-avast/workerProtocol.ts` (with `AvastAsk`, the ask without its `runId`).

### Mirroring a URL or a prop into an atom

The address (and a page's props) stays the source; an atom that starts a read follows it. Write it in a layout effect so the read starts in the same frame: PG Data's `/misc` tab (`MiscDataSection.tsx`: `useLayoutEffect(() => setMiscTab(activeTab), [activeTab, setMiscTab])`), the winter range's arguments (`warsWinterRange.ts`, `warsWinterRangeAskAtom`). Give the atom `withEquality` over what the read uses, so a re-render with equal values starts nothing. Never write the atom back to the address: delayed URL writes follow the `window.location.search` rule (`docs/agent-rules/shared-ui.md`).

### A run that writes per item

A stream atom that reports each item as it ends (timber volume's `rasterReadsAtom`, AVAST's run and VRI fill) offers into its queue from callbacks. Once the run is interrupted its queue is shut and every later offer is dropped, so a slow item that ends after Cancel writes nothing on screen. A run that also writes to another atom or a kept object per item (AVAST's `avastResultsAtom`, `vriStoreAtom`) must check that it was not interrupted first (`if (!signal.aborted) emit(…)` in `vriFill.ts`), or give each run its own object, as both do, so a late write lands in an object nobody shows.

### Starting an atom from the address

A tool's starting values (its props, the address it opened on) go into `ToolState`'s `initialValues`, read once at mount, so the first render already holds them and no effect writes them after. The Score Builder's labs (`maps/scorebuilder/state/web.ts`, `labBindings(searchParams, lab)`): the control state and its empty history from the address, the share link's token (`s`) and the project a deep link names. Each mount reads its own address, so a lab never sees another's state. The address stays the source after that; an atom is never written back to it except through the delayed write `docs/agent-rules/shared-ui.md` describes (`window.location.search`), which `useScoreBuilderState` keeps.

### A one-shot effect on load

Work a tool does once when it opens (apply a share link, read a stored copy, start saving) is an effect atom the page mounts with `useAtomMount`, never one any reader starts by reading it. The Score Builder's share link (`shareLinkAppliedAtom`, mounted in `useScoreBuilderState`) decodes the token from `shareTokenAtom` and applies it over the state with no undo step; it is `keepAlive`, so StrictMode's second mount does not apply it twice. Visual quality's scene (`usePersistentScene`) mounts `sceneLoadAtom` (the IndexedDB copy, read once) and `sceneSaveAtom` (each scene change written to `localStorage` and IndexedDB, queued behind the last write).

- **An atom must never write to storage as a side effect of being read.** A save is an effect atom mounted in the one place that owns it, never read by a panel, a preview or a test that only wants a value: each new reader would keep it mounted, and a reader in another registry would start a second writer. What a panel shows of a save (its warning, its outcome) is a separate atom the save writes (`sceneWarningAtom`, the legal review's `saveErrorAtom`).
- The same holds for a guard that watches something for as long as the page is open (Nechako's `workspaceGuardAtom`, mounted in `usePortalWorkspace`).

### A read a panel joins

A read that many panels share, that reads again on its own (on focus, a change, a poll), and whose panels each did their own read on mount before, numbers its reads (`numberedReads`, `src/lib/state/numberedReads.ts`): `next()` aborts the read still going and gives the next number and signal, and the state records which read its answer came from (`answerOf`). A panel joins it through `useJoinedRead(atom, { asked, peek })` (`web/hooks.ts`): the first panel's mount is the read's own, a panel that mounts while another holds it asks one fresh read through `peek`, in its own registry only, and the hook returns the first read whose answer this panel may show, tested with `answeredSince(state, first)`. Nechako's portal status (`maps/nechako/state/portalSession.ts`, `state/web.tsx`'s `usePortalStatus`): a new panel never shows an answer asked before it mounted, as its own read on mount did.

```ts
// maps/nechako/state/web.tsx
const useJoinedStatus = () =>
  useJoinedRead(portalStatusAtom, { asked: (state) => state.asked, peek: (state) => void state.check() })
```

A read a panel shows and can retry, with its last value kept through a failure, is `useRead(atom)` (`web/hooks.ts`, over `lastRead` in `results.ts`): `{ data, loading, failure, error, retry }`. Nechako's bundled snapshot files and layers.

### An undoable state as one atom

A state with undo is one `keepAlive` atom holding the present, the past (oldest first) and the future (next redo last), changed only through the tool's pure step functions, so an edit, an undo or a drag is one write no other write can split. The Score Builder's `controlHistoryAtom` (`maps/scorebuilder/state/controls.ts`, steps in `lib/controlHistory.ts`) and the road designer's `roadTimelineAtom` (`dev-forestry-roads/state/workspace.ts`, over `undoHistory.ts`). What the buttons read is shared (`src/lib/state/undo.ts`): `undoStatusOf(history)`, and `undoStatusAtom(historyAtom, stacks, label)`, which changes only when Undo or Redo gains or loses its step (the Score Builder's `historyStatusAtom`; the road designer folds `undoStatusOf` into its `shownTimelineAtom`).

What makes a step is **not** shared, because the two differ and each is pinned by its own tests: the Score Builder records a step only for actions that change the index (`HISTORY_ACTION_TYPES`), merges a slider drag on one metric within `WEIGHT_COALESCE_MS`, keeps 50 plain states and restores through its reducer's `restoreState`; the road designer merges edits within `UNDO_MERGE_MS` unless `ownStep`, keeps 30 labelled entries, makes a drag one step through a gesture that Escape cancels with no step, names steps by comparing projects, and keeps checkpoints. A third tool writes its own step functions and shares only the status.

### An atom as a store

Code that expects a store rather than a registry (a live lesson's actions, a handler outside React, a hook on `useSyncExternalStore`) is handed `atomStore(registry, atom, same)` (`src/lib/state/atomStore.ts`): `get` reads when called, `subscribe` tells of each change, and `set` changes nothing and tells nobody when `same` says the value is what is held (`sameFields` for an object state). Made from the tool's registry (`useToolRegistry()`), never a module-level one. The road designer's files dialog (`filesDialogStore`, `dev-forestry-roads/state/session.ts`) adds its commands over it:

```ts
export function filesDialogStore(registry: AtomRegistry.AtomRegistry): FilesDialogStore {
  const store = atomStore(registry, filesDialogAtom, sameFields)
  const set = (next: Partial<FilesDialogState>) => store.set({ ...store.get(), ...next })
  return { get: store.get, subscribe: store.subscribe, open: …, select: …, close: () => set({ output: null }) }
}
```

### A run that waits for quiet

A check or a save that should run only once edits stop is `afterQuiet(ms, run, waited?)` (`src/lib/state/quiet.ts`) in a function atom or an effect atom: a newer write (or a change to what the effect atom reads) interrupts the wait or the run still going, aborting its signal and terminating its worker, which is the hand-written debounce's cleared timer and aborted request. `waited` runs between the two (a "checking" state). The road designer's edited-layout check (`editCheckRunAtom`, `state/cableLayout.ts`, `EDIT_CHECK_DELAY_MS`: pending, then running in the worker) and the legal review's save (`reviewSaveAtom`, `SAVE_DELAY_MS`).

### A worker that works on one ask at a time

A shared worker with no safe point to stop from inside (a sightline loop) and no `cancel` is wrapped with `exclusiveAsks(connection, { last })` (`src/lib/state/worker.ts`): each ask takes a token; a newer ask stops a busy worker (the older ask fails with `WorkerStopped('Superseded.')`) and keeps an idle one with what it has read. An ask interrupted before its last reply leaves the worker busy, because it is still working, so the next ask stops it. Visual quality's forward and reverse runs share one analysis worker this way (`analysisChannelAtom`, `dev-forestry/state/analysis.ts`), its handle wrapped by `withErrorText(worker, WORKER_STOPPED)` so an error event with no message reads "The analysis worker stopped unexpectedly", as the page said before.

### A component rendered outside its tool's `ToolState`

`@effect/atom-react` falls back to a default registry when no `RegistryProvider` is above a component. A component of one tool rendered outside that tool's `ToolState` (a test that mounts it alone, a lesson's preview, another page reusing it) therefore reads fresh atoms with no services and no capabilities, with nothing reported: a value atom shows its default, and a capability or a service refuses. Make that refusal say where the component is, as the road designer's cable components do (`OUTSIDE_DESIGNER`, above): its search or check fails with a message naming the designer's `ToolState`, pinned by `state/cableLayout.test.ts`. A component meant for several tools' maps mounts its own `ToolState` instead (next section).

## `useSyncExternalStore` stores

A module-level store with `subscribe`/`getSnapshot` (and usually a `set` that other modules call) becomes an atom; its readers become `useAtomValue`, its writers `useAtomSet` or, outside React, `registry.set`. A store several tools share becomes an atom of the web app's registry, read with `useAppAtomValue`.

- Storage stays where and as it was: a store kept in `localStorage` under `pgmaps-<storage>-…` keeps that key and that format. Read it in the atom's initial value and write it in the setter (`Atom.writable`), or keep the old `read`/`write` helpers and call them; never rename a key or change what it holds.
- A store that any page reads before its tool loads (Appearance, colour-vision preview, pane sizes, the coordinate format, branding) stays a `useSyncExternalStore` store: moving it would put Effect in the shell (**Bundle cost**). That is settled, not pending (`docs/state-atoms-migration.md`, **Left on purpose**).
- A store several tools share is an atom of the web app's registry, defined beside the code it serves, with its old API kept as an adapter over it until every reader has moved: `myRasterSources` keeps `get`, `subscribe`, `keep`, `addFiles` and `remove` (`appStore(myRasterSourcesAtom)` gives the first two), `useMyRasterSources` and `useSavedContents` keep their shapes, and the copied look keeps `copySymbolStyle` (`components/ui/copied-symbol-style.ts`). Storage stays where it was: the atom reads it in its read function on first use (`Atom.writable((get) => …, (ctx, next) => { persist(next); ctx.setSelf(next) })`), and a list of stores keyed by name is an `Atom.family` (`savedContentsAtom(listId)`, which also follows another tab's writes through a `storage` listener removed in its finalizer). Every such atom is `keepAlive`: a write the browser refused lasts the visit, as before.
- A tool atom that must follow an app atom (rare) mirrors it: `Atom.make((get) => { get.addFinalizer(appRegistry.subscribe(appAtom, (v) => get.setSelf(v))); return appRegistry.get(appAtom) })`.

## State-carrying contexts

A context whose value is state (as opposed to a fixed configuration such as a kit, a theme or a brand) becomes atoms: the provider becomes `ToolState`'s initial values, and each consumer reads only the atom it needs, so a change re-renders only those consumers rather than every child of the provider. A context that carries a handle or configuration (the interface kit, `RibbonTaskPane`'s portal, a story's basemap) stays a context. Two the inventory listed were assessed in P1 and stay contexts:

- `components/ui/section-open-reporter.ts` carries a callback (`(label, open) => void`) the road designer gives the shared sidebar sections, a handle, not state.
- `branding/PreparerProfile.tsx`'s `PreparerProfileHostContext` carries the Save & export dialog's handle to its own pane (`open`) and whether that pane is shown, set by the one dialog that provides it; its form's draft is the form's own `useState`, and the profile itself is the branding store, a shell store (**`useSyncExternalStore` stores**).

## A page hook's `useState` cluster

A page's top-level `useState`s that its children read or set become `keepAlive` atoms, started from the page's props through `ToolState`'s initial values, read where they are shown. The page component keeps what only it shows. In the planner the plan and the map's schedule and year moved; playback (`playing`), the selected block, the drawing and the dialogs stayed `useState`, because nothing outside the page reads them.

Derived values become derived atoms (`shownAtom` checks the chosen schedule and year against the plan, as the page's `useMemo` did); give them `withEquality` when a consumer starts work from them.

A setter that existing code calls as `setX((p) => …)` keeps working with `useAtomSet`. One difference: the atom's functional update runs at once against the registry's current value, not queued until React renders. Two updates in one handler see each other, as with React; a handler that reads the atom after setting it sees the new value, which React's `useState` did not.

## Per-frame values

A value that changes every frame (the road designer's station on a scrub, the road view's pose while driving, a hover) must not re-render a page:

- Only the smallest component that shows it subscribes. The page holds the atom, never its value; a handler reads it at the time it runs (`registry.get(atom)`), as `useStationReader` reads the station store now.
- A consumer that needs something coarser (the section shown, a pose rounded to 10 m) reads a derived atom with `withEquality` on the coarse value, so it re-renders only when that changes.
- Never put a raw per-frame value in an effect atom's `get`: it would start and interrupt the effect every frame.
- The road designer's station store and the road view's `drivePoseRef` are the two places this matters most, and both stay as they are: the station is a plain store (`stationStore.ts`; about 108 components re-rendered a scrub step, as `docs/forestry-road-design/station-scrub-2026-12-09.md` measured, no long frames), the pose a ref, and the frame loops of `DriveCamera.tsx` are not touched (`docs/state-atoms-migration.md`, **Left on purpose**).

## Tests

The unit tests are the oracle: a migration adapts how a test supplies capabilities, never what it asserts.

- `testRegistry({ fetch, geoTiff, store, now, initialValues })` gives a registry with the given services (or `services` for a whole layer); `settled(registry, atom)` waits for an effect atom's answer, keeping it mounted meanwhile; `settledValue` returns it or throws its error.
- A worker is replaced by giving its factory atom a fake in `initialValues` or by `registry.set(planWorkerAtom, { start: () => fakeWorker })`, with a fake that calls the same calculation in-process (`state/analysis.test.ts`) or replays scripted replies (`state/baseline.test.ts`), and records `terminate`. `fakeWorkers()` (`testing.ts`) makes such fakes, each recording what it was sent and whether it was terminated and answering only when the test says; `tick(ms)` lets effects and timers run.
- Data files and chosen files: `testRegistry({ dataFiles: { bytes, json } })`; a chosen file is a `Blob` (`cciss/state/raster.test.ts`).
- What the pilot's tests pin, and every later migration should pin for its tool: what starts a run and what does not; that a superseded read's signal aborts; that the last value stays while the next is computed; that a worker is terminated on answer, failure, supersession, reset and registry dispose; for a shared worker, that asks share one worker, a read wanted only while shown is asked only then, a stop ends every ask, and the registry going stops the worker (`state/oldForest.test.ts`).
- An app atom is tested through `appRegistry` after stubbing `window` and `localStorage` and `vi.resetModules()`, so each test gets a fresh registry (`web/appStores.test.ts`).

## What must not change

- File formats, project and plan files (`pgmaps-block-plan/v2` and every other version), Save & export's output, storage keys (`localStorage`, IndexedDB database and store names, Cache Storage families) and what they hold. `STORE_CATALOGUE` needs no entry for a registry: it holds nothing durable. `LocalStore` opens only databases the catalogue lists.
- Calculation results: every figure is computed by the same plain function with the same input. A migration that changes a number is wrong.
- Every rule in AGENTS.md and the rules files it routes to (`docs/agent-rules/`). In particular: what may start a run (the planner's patch run starts only on a schedule change; `usePlanAnalysis` still ignores reviews, the rationale, checks and records); records stay keyed to their inputs; a candidate is used only on the reviewer's click; "free of DOM and network access (`fetch` passed in)" modules stay so; workers stay off the page's thread.
- The standalone road designer: its code may import `src/lib/state/` (shared code), which adds `effect` and `@effect/atom-react` to its packages (since P1 it reaches `effect` through the shared stores: 51 packages); `npm run road-design:check-boundary` must pass and the export (`scripts/road-design/export.mjs`) adds them from its import graph at `package.json`'s pinned versions.
- Routes, URLs and the shell: nothing in `src/main.tsx` or the route table imports a state module.

## The toolkit stays free of Effect

`packages/geo-toolkit` imports no `effect` and no `@effect/*`. Its consumers include React 18 apps, `@effect/atom-react` needs React 19, and the toolkit's hooks are used by tools that are not migrated. A toolkit component takes values and callbacks; a migrated tool passes it atom values from its own components. If a toolkit piece holds state a tool wants as an atom, the tool owns the atom and passes the value in.

## Bundle cost

Measured on this branch with `vite build` (10 December 2026):

| | Before | After |
| --- | --- | --- |
| Shell (every page) | 41 files, 1,167,509 B, 301,095 B gzipped | 42 files, 1,167,598 B, 301,380 B gzipped |
| Block planner's chunk | 413,879 B, 124,014 B gzipped | 568,792 B, 175,166 B gzipped |
| Block planning's offline precache | 34.55 MB | 34.71 MB |

- The shell grew 89 bytes (285 gzipped): React's `scheduler` now sits in a chunk of its own. No Effect code is in the shell. `SHELL_BUDGET` is 1.5 MB and 420 KB gzipped.
- Since P1 (below) Effect is a chunk of its own that tools share.
- Effect's share of a tool's chunk is about **160 KB, 54 KB gzipped** (esbuild of `src/lib/state/` alone; atoms, registry and React bindings are 53.7 KB of it). It is paid once per tool chunk that imports it; Vite shares one copy between tools that load in one visit.
- That fits under the shell budget, so the budget would not catch Effect leaking into the shell. `scripts/offline-precache-plugin.ts` therefore fails the build when a shell file carries Effect's atom module (it looks for the `~effect/reactivity/Atom` type id, which minification keeps).

After P1 (`vite build`, 10 December 2026, against `t3-unification` at `d5938ff6`):

| | Before P1 | After P1 |
| --- | --- | --- |
| Shell | 42 files, 1.08 MB, 0.28 MB gzipped | unchanged |
| Effect's shared chunk (named after its first module, `designerCrossings-*.js`) | in the planner's chunk | 159,356 B, 52,838 B gzipped, loaded by the planner and the road designer |
| Block planner's chunk | 568,792 B, 175,147 B gzipped | 419,497 B, 126,380 B gzipped (plus the shared chunk: about 4 KB gzipped more in all) |
| Road designer's chunk | 3,288,705 B, 1,025,240 B gzipped | 3,288,843 B, 1,025,517 B gzipped, **plus the shared chunk on its first visit (52.8 KB gzipped)** |
| Visual quality's chunk | 530,961 B gzipped | unchanged (it reads none of the moved stores) |
| Offline precache | road design 48.20 MB, block planning 35.89 MB | road design 48.35 MB, block planning 36.20 MB |

The road designer pays for Effect now because it reads the shared stores (my raster sources, saved contents, the copied look) from the web app's registry; P8 adds its own atoms at no further library cost.

## Pitfalls

- A writable atom without `keepAlive` resets 400 ms after its last reader goes.
- `get(atom)` inside an effect or function atom is a dependency: the effect re-runs, and interrupts itself, whenever that atom changes.
- `Atom.withEquality` must compare what the calculation reads, and only that. Too loose and a needed run is skipped; too strict and every edit starts one.
- The functional setter applies at once, not on React's next render.
- A stream atom repeats its last element.
- An effect's error is a `Cause`; `String(cause)` prints Effect's own rendering, not the message a page should show.
- Never import a state module from the shell or the route table.
- An app atom read with `useAtomValue` reads the tool's registry, not the app's: a separate copy that never changes. Use `useAppAtomValue`.
- A portable module that imports a `.tsx` (even for a type or a small helper) or a worker file drags React or `self` into the core type check: move the type or helper to a `.ts` both import.
- Stack traces through effects are deeper; label every atom so a failure names its atom.
- A superseded read in a family (a request nobody reads any more) is interrupted only when its atom is let go: the registry's idle time after its last reader, `IDLE_TTL_MS` (400 ms). Its signal aborts about 400 ms after the newer read starts, not at once. Where that matters (a costly request), make the input one atom the run `get`s, so a change interrupts at once (`publishedTilesAskAtom`), rather than a family keyed by the input.
- `Atom.withEquality` inside `pipe` cannot infer its parameters from the atom before it: write the types out, `Atom.withEquality((a: Ask | null, b: Ask | null) => …)` (`cciss/state/publishedTiles.ts`, AVAST's candidate input).
- `@effect/atom-react`'s `useAtomRefresh` mounts its atom, so it starts a read the page has switched off. Use `useRefresh(atom)` (`web/hooks.ts`), which refreshes without mounting: an atom nobody reads is left alone (Food's Reload).
- A nested `ToolState` shadows the page's registry (**A component used on many tools' maps**).
- A function atom is one per registry: two panels of one kind share its run.
- **An atom that reads the clock or a service is built through a runtime** (`toolRuntime.fn`, `toolRuntime.atom`), never plain `Atom.make` or `Atom.fn`. The type checker refuses `yield* Fetch` and the other services in a plain atom, but Effect's `Clock` is a default service, so `isoNow`, `localDay` and `Clock.currentTimeMillis` compile anywhere and, in a plain atom, read the real clock whatever `testRegistry({ now })` gave. The block planner's Board check and old forest atoms did that until `65e254d1`; their tests fixed the day to 10 December 2026 and passed only on that day. `src/lib/state/runtimeAtoms.test.ts` scans the source and fails on a plain atom whose code reads the clock or a service, directly, through a function in its file or through one it imports, and on `new Date()` or `Date.now()` written in an atom's own code. A plain function that stamps a date with the machine's clock (a new plan's `created`) is not followed: give it a time from the runtime's clock where a test must fix it.
- A test that fixes a date passes only on that date unless every date it checks comes from what it fixed. Fix the clock with `testRegistry({ now })` and compare against the fixed instant, never against today's date computed in the test.

## Migrating a tool

1. Wrap the tool's lazy page component in `ToolState`, with starting values from its props.
2. Move the state children read or set into `state/<topic>.ts` as `keepAlive` atoms; leave component-local UI state alone.
3. Turn each `useEffect` that starts a read into an effect atom over a derived input with `withEquality`, or a function atom for a click; delete its guards.
4. Give each worker a factory atom (default `noWorker`, the browser's in `state/web.ts`) and `workerCall` / `workerReplies`, or `workerConnection` for a long-lived shared one (its worker echoing the ask's id, and a `cancel` if it can stop work).
5. Use the shared helpers before writing one: `results.ts` to show a read, `reads.ts` for progress, families and `notAsked`, `web/hooks.ts` for owned runs, panel reads, `useRead`, `useJoinedRead` and refresh, `capability.ts`, `atomStore.ts`, `quiet.ts`, `undo.ts`, `numberedReads.ts`, `worker.ts` (`withErrorText`, `exclusiveAsks`), the services for data files and chosen files. A helper a second tool needs goes in `src/lib/state/`.
6. Change each test's capabilities to `testRegistry` and fakes, keeping its assertions; add the run, supersession and termination tests above.
7. List the tool's portable state modules in `scripts/core-typecheck/files.txt`. Run `npx tsc -b`, `npm run lint -- --max-warnings=0`, `npm run typecheck:core`, the tool's unit tests, `npm run road-design:check-boundary` when shared code was touched, `npm run build`, and the tool's e2e spec.
