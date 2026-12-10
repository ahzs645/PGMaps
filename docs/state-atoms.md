# State atoms

PGMaps is moving its state and asynchronous code to Effect atoms, as T3 Code does. This file is the contract for that move: what goes where, what each kind of existing code becomes, and what must not change while it does. The block planner (`/dev/forestry/block-planning`) is the pilot; every example below is from its code or the shared runtime in `src/lib/state/`. `docs/state-atoms-migration.md` lists what is left and how it is split up.

The owner chose Effect (10 December 2026). This file does not reopen that choice; it says how to use it.

## Versions

- `effect` **4.2.0** and `@effect/atom-react` **4.2.0**, pinned exactly in `package.json` (no `^`). Atoms are `effect/reactivity` (`Atom`, `AtomRegistry`, `AsyncResult`), which Effect marks `@stability unstable`; T3 Code pins the same two versions. Move them only together, only on purpose, and only with `src/lib/state/`'s tests passing (`state.test.ts`, `connection.test.ts`, `services.test.ts`, `web/appStores.test.ts`): they pin every behaviour this contract leans on (supersession aborts, equality stops reruns, a worker is terminated on every path, a shared worker's stop ends every ask).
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
- **What stays plain.** Pure synchronous calculations stay plain functions in plain modules: `analyzePlan`, `edits.ts`, `planAnalysis.ts`, `tenureSignals.ts`, every module AGENTS.md says to keep free of DOM and network access. An atom calls them; they never import an atom or Effect. A component's own UI state (a fold, a hover, a field being typed, a dialog's open tab) stays `useState`: in the pilot the selected block, the drawing in hand, the dialogs' open state, the hidden map layers and the save notice stayed `useState` in `BlockPlanner.tsx`, as did the state of the twenty other components that hold some. Move state to an atom only when something outside the component reads or writes it, when it outlives the component, or when it starts asynchronous work.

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

- `web/ToolState.tsx` (the registry in React, given the browser's services), `web/hooks.ts` (`useOwnedRun`), `web/services.ts` (`webServices`), `web/indexedDbStore.ts`, `web/appRegistry.ts` (the web app's registry and its hooks);
- a tool's `state/web.ts`: its workers, each `new Worker(new URL('…', import.meta.url))` written out (Vite finds workers only by that literal), given to the portable factory atoms as `ToolState` initial values (`plannerWorkers`), and the hooks its components read atoms through (`useOldForestRun`). One file is enough for a tool; a tool with more bindings makes `state/web/`.
- A shared store kept in `localStorage` or holding `Blob`s (**`useSyncExternalStore` stores**) is a web binding where it is, never moved into `src/lib/state/`.

A phone gives the same portable atoms its own bindings: its services layer (a `fetch`, its own `LocalStore`), its worker factories or none, and its own React provider. Nothing in a portable module changes for it.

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
| `GeoTiff` | `open`: the `geotiff` module with PGMaps' decoders registered | `openGeoTiffModule()` (AGENTS.md, **Raster file formats**) | fails (`{ geoTiff: () => import('geotiff') }` gives one) |
| `LocalStore` | `open(place)`: one object store's records, by key | IndexedDB (`web/indexedDbStore.ts`) | `memoryStore()`, one per registry (`{ store }` gives another) |
| Effect's `Clock` | the time (`localDay`, `isoNow` in `clock.ts`) | the real clock | the real clock (`{ now }` fixes it) |

- `LocalStore` opens the tool's own database at the tool's own version (`StorePlace`: `database`, `version`, `store`, and every `stores` the database has, created on an upgrade if missing), so what it reads and writes is the record the tool kept before. A database `STORE_CATALOGUE` does not list is refused before anything is opened (the catalogue's source scan cannot see a name passed in a variable). A database whose stores need key paths or indexes keeps its own opener for now. Values are kept as given: structured clone in the browser, the same object in memory.
- An atom that stamps a date reads the clock (`yield* localDay`), never `new Date()`, so a test fixes the day.
- A registry made with no services (`AtomRegistry.make()`) has `missingServices`: each read fails with a message naming the service missing, never reaching a network.

A module that reads the network keeps taking `fetch` as an argument. AGENTS.md's "free of DOM and network access (`fetch` passed in)" rules stay true word for word: the module imports no Effect and no atom, and its tests call it as before.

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

- `workerCall(start, message, options)`: one question, one answer. An `Effect` that needs a `Scope`; inside an atom the atom's run is the scope, elsewhere wrap it in `Effect.scoped`. The worker is terminated when the answer comes, on failure, when a newer input supersedes it, and when the registry is disposed.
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
- `stop(reason = 'Stopped.')` is Cancel: it terminates the worker and fails every waiting ask with `WorkerStopped(reason)`; the next ask starts another worker. A worker error outside an answer fails every waiting ask with `WorkerFailure` and drops the worker the same way. The atom's finalizer stops it, so leaving the page (the registry disposed) stops the worker and every ask.
- Interrupting one ask drops its replies and nothing else: the worker keeps running for the others, as the old client's dropped promise did. Where a worker can skip work nobody waits for, it does so itself (the old forest worker answers an older draw `superseded`).
- Each use is an atom over `get(connectionAtom).ask(…)`. A run whose result must outlive its panel is a `keepAlive` function atom that writes its record into the plan (`oldForestCalculationAtom`: a reviewer who leaves the step still gets the record, as before). A read that should happen only while something is shown is an `Atom.family` by what is wanted, read only while shown (`oldForestDrawAtom(drawWanted(key, schedule, year))`, read by the map hook only while the layer is on and the record current, so nothing is drawn otherwise; the last drawing is a separate `keepAlive` atom, kept up while the next is drawn). It takes the plan with `get.once(planAtom)`, which reads without depending.
- Cancel in a panel is `connection.stop()` and `set(Atom.Reset)` on its run atom (`useOldForestRun` in `state/web.ts`); a stop with the default reason reads as idle, any other as a failure.
- The road designer's point-cloud and cable workers take the same shape.

## `useSyncExternalStore` stores

A module-level store with `subscribe`/`getSnapshot` (and usually a `set` that other modules call) becomes an atom; its readers become `useAtomValue`, its writers `useAtomSet` or, outside React, `registry.set`. A store several tools share becomes an atom of the web app's registry, read with `useAppAtomValue`.

- Storage stays where and as it was: a store kept in `localStorage` under `pgmaps-<storage>-…` keeps that key and that format. Read it in the atom's initial value and write it in the setter (`Atom.writable`), or keep the old `read`/`write` helpers and call them; never rename a key or change what it holds.
- A store that any page reads before its tool loads (Appearance, colour-vision preview, pane sizes, the coordinate format, branding) stays a `useSyncExternalStore` store for now: moving it would put Effect in the shell (**Bundle cost**). That is the owner's call, listed in `docs/state-atoms-migration.md`.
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
- The road designer's station store and the road view's `drivePoseRef` are the two places this matters most; both are listed as risky in `docs/state-atoms-migration.md` and are moved only with the station scrub measured again as in `docs/forestry-road-design/station-scrub-2026-12-09.md` (about 107 components re-rendered a step, no long frames), and the frame loops of `DriveCamera.tsx` left alone.

## Tests

The unit tests are the oracle: a migration adapts how a test supplies capabilities, never what it asserts.

- `testRegistry({ fetch, geoTiff, store, now, initialValues })` gives a registry with the given services (or `services` for a whole layer); `settled(registry, atom)` waits for an effect atom's answer, keeping it mounted meanwhile; `settledValue` returns it or throws its error.
- A worker is replaced by giving its factory atom a fake in `initialValues` or by `registry.set(planWorkerAtom, { start: () => fakeWorker })`, with a fake that calls the same calculation in-process (`state/analysis.test.ts`) or replays scripted replies (`state/baseline.test.ts`), and records `terminate`.
- What the pilot's tests pin, and every later migration should pin for its tool: what starts a run and what does not; that a superseded read's signal aborts; that the last value stays while the next is computed; that a worker is terminated on answer, failure, supersession, reset and registry dispose; for a shared worker, that asks share one worker, a read wanted only while shown is asked only then, a stop ends every ask, and the registry going stops the worker (`state/oldForest.test.ts`).
- An app atom is tested through `appRegistry` after stubbing `window` and `localStorage` and `vi.resetModules()`, so each test gets a fresh registry (`web/appStores.test.ts`).

## What must not change

- File formats, project and plan files (`pgmaps-block-plan/v2` and every other version), Save & export's output, storage keys (`localStorage`, IndexedDB database and store names, Cache Storage families) and what they hold. `STORE_CATALOGUE` needs no entry for a registry: it holds nothing durable. `LocalStore` opens only databases the catalogue lists.
- Calculation results: every figure is computed by the same plain function with the same input. A migration that changes a number is wrong.
- Every rule in AGENTS.md. In particular: what may start a run (the planner's patch run starts only on a schedule change; `usePlanAnalysis` still ignores reviews, the rationale, checks and records); records stay keyed to their inputs; a candidate is used only on the reviewer's click; "free of DOM and network access (`fetch` passed in)" modules stay so; workers stay off the page's thread.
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

## Migrating a tool

1. Wrap the tool's lazy page component in `ToolState`, with starting values from its props.
2. Move the state children read or set into `state/<topic>.ts` as `keepAlive` atoms; leave component-local UI state alone.
3. Turn each `useEffect` that starts a read into an effect atom over a derived input with `withEquality`, or a function atom for a click; delete its guards.
4. Give each worker a factory atom (default `noWorker`, the browser's in `state/web.ts`) and `workerCall` / `workerReplies`, or `workerConnection` for a long-lived shared one.
5. Change each test's capabilities to `testRegistry` and fakes, keeping its assertions; add the run, supersession and termination tests above.
6. List the tool's portable state modules in `scripts/core-typecheck/files.txt`. Run `npx tsc -b`, `npm run lint -- --max-warnings=0`, `npm run typecheck:core`, the tool's unit tests, `npm run road-design:check-boundary` when shared code was touched, `npm run build`, and the tool's e2e spec.
