# Upgrading to React 19

Status: tried on 9 December 2026 and not yet done. The application still pins React 18.3. This
file says what the trial found, what has already landed so that both versions compile and behave
the same, and what is left, in order. When the upgrade lands, move its lasting rules into
`AGENTS.md` (`docs/shared-ui.md` for the `inert` rule) and delete this file.

## Why

The road designer's memory per edit (`docs/forestry-road-design/known-issues.md`, **Open:
memory per edit on large projects**) is held mostly by React 18. A host node's props are
refreshed only when a DOM attribute changes (`commitUpdate`), so a wrapper whose only changing
prop is its children keeps each old render alive. React 19 refreshes them on every commit.
Tourkit already asks for React 19: its `overrides` entry in `package.json` holds it on 18.

## The trial

React, React DOM and the test renderer were installed at 19.3.1, with `@types/react` 19.3.3,
`@types/react-dom` 19.3.0 and `@types/react-test-renderer` 19.3.1, and Tourkit's `overrides`
removed. Every other dependency's peer range already admits 19: Radix, TanStack, lucide,
recharts, next-themes, react-router-dom 6, legalkit, geo-toolkit and spinnerwheel. Vite
dedupes `react`, so legalkit's own React 18 dev copy in `vendor/legalkit/node_modules` is not
loaded. No code used an API React 19 removes: `findDOMNode`, `ReactDOM.render`, `defaultProps`
on functions, `propTypes`, the global `JSX` namespace, `react-dom/test-utils`.

| Check                       | React 19 before the fixes below            | After them                       |
| --------------------------- | ------------------------------------------ | -------------------------------- |
| `tsc -b`                    | 59 errors                                  | clean, with step 1's toolkit fix² |
| Unit tests (12,480)         | 79 failed; 26 of them fail on 18 too¹      | 21 files left, all test-only     |
| `inert` on three panels     | silently dropped (a runtime change)        | kept                             |

¹ The 26 that fail on 18 too read `vendor/bcdatamapper` and other data submodules this
checkout did not have. They are not React failures.

² Checked with the ref props typed `RefObject<T | null>`. They have since moved to
`ReadonlyRef<T>` so that React 18 also compiles, and that has been checked on 18 only.

## Landed already (both versions)

- **`inert`.** React 18 writes `inert` only as a string (`inert: ''`); React 19 knows it as a
  boolean and drops the empty string, with only a console warning. The hidden popover, info tip
  and layer row panels would have stayed focusable. `inertProps` (`src/lib/inertProps.ts`) gives
  the right form for the installed version, and its test checks the attribute is written. Setting
  the DOM property (`node.inert = …`) behaves the same in both and is unchanged.
- **Ref types.** A component prop typed `RefObject<T>` is now `ReadonlyRef<T>`
  (`src/lib/readonlyRef.ts`, `{ readonly current: T | null }`). It takes what `useRef<T>(null)`
  returns under either version's types and still passes as a JSX `ref`. `RefObject<T | null>` does
  not: React 18's types reject it as a `ref`.
  `useRef<T>()` with no argument is now `useRef<T | undefined>(undefined)`.
- **Test casts.** Four tests that read `element.props` in `createNodeMock` cast it, because
  React 19's types make it `unknown`.
- **The road library list.** `useRoadWorkspace`'s `setLibrary` now moves `libraryRef` with the
  state. `openProject` saved the open project and then wrote the switch from the list before
  that save, so the project just saved left the library. React 18's synchronous test root hid
  this. The app already batches updates under `createRoot`, so it could happen there too,
  depending on timing.

## Left to do, in order

1. **The toolkit (`ahzs645/geo-toolkit`), first, in its own repository:**
   - `ui/dialog-shell.tsx` spreads `inert: ''`. Give the toolkit its own `ui/inert-props.ts`
     (the same rule as `src/lib/inertProps.ts`), then have the app import it and delete its copy.
   - `ui/use-pointer-drag.ts` returns `RefObject<T>`, and `ui/overlay-scrollbar.tsx`
     (`useOverlayScrollbar`) and `workspace/visible-map-panels.ts` (`useVisibleMapPanel`) take
     `RefObject<HTMLElement>`. Move all three to the structural ref type its stories already
     use (`stories/domRef.ts`, `DomRef`, best moved to `ui/`). The package supports both
     versions, so `RefObject<T | null>` would break its React 18 consumers.
   - `ui/panel-window-workspace.tsx` has `useRef<string>()`, which needs an argument.

   The trial checked these changes with `RefObject<T | null>` against React 19 (`tsc -b` clean);
   check them again with `DomRef` against both versions. Confirm the toolkit's CI, then move the
   pointer.
2. **The unit test environment.** Add a setup file that sets
   `globalThis.IS_REACT_ACT_ENVIRONMENT = true` (React 19 otherwise refuses `act` with "not
   configured to support act(...)"). Then fix the 21 files whose failures are test-only:
   - 19 files mount Radix Select (or another component with a timer) with no `window`, or a
     stub without `clearTimeout`, and unmount it. React 18 swallowed the error thrown in the
     unmount effect; React 19 reports it. Stub `window`'s timers in those files, or share one
     helper: `form-field`, the Portal
     administration and local workbench tests, the road designer's cable, drainage, joint
     optimizer, max reach and vehicle panels, the LiDAR comparison, inventory, transect,
     benchmark and inspector interaction tests, and `SourceImageViewer`.
   - `PersonInput.test.tsx` calls `create()` outside `act`. React 19's test root renders
     concurrently, so `.root` is not there yet.
   - `BackgroundRenders.test.tsx` advances 93 s inside one `act`. Each engine restart needs a
     render to set its next timer, and React 19 holds renders until the `act` ends. Advance
     31 s per `act`.
3. **Bump the packages and remove Tourkit's `overrides` in one commit**, with `tsc -b`, the full
   unit suite and `tests/e2e/forestry-road-lessons*.spec.ts` passing. Tourkit's pin moves only
   after those lessons pass (`AGENTS.md`).
4. **Measure the memory.** Re-run the known issue's case in headless Chromium with forced
   garbage collection: the seven-road, 9.7 km project, adding culverts to the 2.9 km road. On
   React 18 each culvert kept about 23 MB. Record the React 19 figure in the known issue, and
   close it or say what still holds memory.

`react-test-renderer` is deprecated in 19 and prints a warning when first used. 124 test files
use it. Moving them to `@testing-library/react` is a separate job and is not needed for the
upgrade.
