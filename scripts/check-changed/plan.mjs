/**
 * Which checks a set of changed files needs (`npm run check:changed`, scripts/check-changed.mjs).
 * Pure: the runner passes in the changed paths and what it found on disk, and gets back the steps
 * to run, each with why, and the steps left out, each with why. Paths are repository-relative with
 * forward slashes.
 */

/**
 * Tests that read the source tree (or git) to enforce a rule over every file, so `vitest related`,
 * which follows imports, never finds them. They run whatever changed.
 */
export const SOURCE_SCANS = [
  {
    test: 'src/lib/storage/siteStorage.test.ts',
    why: 'every Cache Storage cache and IndexedDB database the source opens is in STORE_CATALOGUE',
  },
  {
    test: 'src/lib/state/runtimeAtoms.test.ts',
    why: 'an atom that reads the clock or a service is built through toolRuntime',
  },
  {
    test: 'src/pages/dev-forestry/runFigures.test.ts',
    why: 'no raw alteration read outside the runFigures allowlist',
  },
  {
    test: 'src/spaRoutes.test.ts',
    why: 'every route in App.tsx has an entry page in scripts/write-spa-fallback.mjs',
  },
  {
    test: 'src/lib/geo/streetRasterStyle.test.ts',
    why: 'no source file reads OpenStreetMap or key-gated CARTO raster tiles',
  },
  {
    test: 'src/lib/mapApps/clusters.test.ts',
    why: 'every map groups its points at the shared distance, so numbered circles stay apart',
  },
  {
    test: 'src/importCase.test.ts',
    why: 'an import that a disk ignoring letter case would resolve to another file names its extension',
  },
]

/**
 * Tests that read a particular file by path rather than importing it: run when that file changes.
 * `match` is a path prefix (ending in `/`) or an exact path.
 */
export const READ_BY_PATH = [
  {
    match: [
      'scripts/ski-hills/',
      'vendor/hart-ski-hill',
      'src/pages/dev-ski-hills/',
      'src/pages/DevSkiHills.tsx',
      'apps/mobile/src/ski/',
      'apps/mobile/assets/ski/',
      'apps/mobile/scripts/ski-packages.mjs',
      'src/lib/share/skiRoute.ts',
    ],
    test: 'src/pages/dev-ski-hills/catalogue.test.ts',
    why: 'compares every ski map, ride package and Field route against the catalogue',
  },
  {
    match: ['src/pages/dev-weather-studio/', 'public/weather-studio/', 'src/lib/weather/'],
    test: 'src/pages/dev-weather-studio/sharedSources.test.ts',
    why: 'reads the studio for private copies of shared weather services, and adds up the files it keeps',
  },
  { match: ['public/sw.js'], test: 'src/lib/serviceWorker.test.ts', why: 'reads public/sw.js as text' },
  {
    match: ['src/index.css', 'packages/geo-toolkit/src/styles.css', 'src/main.tsx'],
    test: 'src/designTokens.test.ts',
    why: 'reads the stylesheets and main.tsx as text',
  },
  {
    match: ['public/data/', 'scripts/sync-bcdatamapper-data.mjs'],
    test: 'src/lib/appOwnedData.test.ts',
    why: 'checks the committed public/data files against the sync script',
  },
]

// `npm run lint` lints these folders; `npm run format:check` checks these globs.
const LINT_ROOTS = ['src/', 'packages/geo-toolkit/src/']
const LINT_EXTENSIONS = /\.(ts|tsx|js|jsx|mjs|cjs)$/
const FORMAT_RULES = [
  { root: 'src/', ext: /\.(ts|tsx|css)$/ },
  { root: 'packages/map-apps/', ext: /\.ts$/ },
  { root: 'packages/geo-toolkit/src/', ext: /\.(ts|tsx|css|mjs)$/ },
  { root: 'packages/geo-toolkit/scripts/', ext: /\.(ts|tsx|css|mjs)$/ },
  { root: 'packages/geo-toolkit/tests/', ext: /\.(ts|tsx|css|mjs)$/ },
]
// What vitest's `include` (vitest.config.ts) and its module graph start from.
const VITEST_ROOTS = ['src/', 'packages/geo-toolkit/src/', 'packages/legal-rules/', 'packages/map-apps/']
// Script folders whose `.test.mjs` files vitest runs (vitest.config.ts `include`), so `node --test` must not:
// they import vitest and stop at their first `describe` under node's own runner.
const VITEST_SCRIPT_ROOTS = ['scripts/eslint-plugin-pgmaps/', 'scripts/photo-library-server/']
const VITEST_INPUTS = /\.(ts|tsx|js|jsx|mjs|json|css)$/

// Whether the core type check (scripts/core-typecheck) may be affected. Which files it reaches is
// known only by compiling them, which is the check itself (about 20 s), so any TypeScript source it
// could import runs it: never fewer files than it reaches, sometimes more.
const CORE_INPUTS = ['scripts/core-typecheck/', 'tsconfig.core.json']
const CORE_SOURCE_ROOTS = ['src/', 'packages/geo-toolkit/src/', 'packages/legal-rules/', 'packages/map-apps/']

const under = (file, roots) => roots.some((root) => (root.endsWith('/') ? file.startsWith(root) : file === root))
const isTest = (file) => /\.test\.(ts|tsx|mjs|js)$/.test(file)

/**
 * @param {readonly string[]} changed repository-relative paths that exist (added, changed, untracked)
 * @param {{
 *   roadDesign: readonly string[],      // the designer's own and shared prefixes (scripts/road-design/manifest.mjs)
 *   mobileImports: readonly string[],   // repository paths of the src modules apps/mobile imports
 *   mobileInstalled: boolean,           // apps/mobile/node_modules exists
 *   nodeTests: readonly string[],       // scripts/**\/*.test.mjs files that exist
 * }} context
 */
export function planChecks(changed, context) {
  const files = [...new Set(changed)].sort()
  const steps = []
  const skipped = []

  const lintFiles = files.filter((file) => under(file, LINT_ROOTS) && LINT_EXTENSIONS.test(file))
  if (lintFiles.length > 0) {
    steps.push({
      name: 'eslint',
      command: 'npx',
      args: ['eslint', '--max-warnings=0', '--no-warn-ignored', ...lintFiles],
      why: `${lintFiles.length} changed file(s) under the folders npm run lint covers`,
    })
  } else skipped.push({ name: 'eslint', why: 'no changed file under src/ or packages/geo-toolkit/src/' })

  const formatFiles = files.filter((file) =>
    FORMAT_RULES.some((rule) => file.startsWith(rule.root) && rule.ext.test(file)),
  )
  if (formatFiles.length > 0) {
    steps.push({
      name: 'prettier',
      command: 'npx',
      args: ['prettier', '--check', ...formatFiles],
      why: `${formatFiles.length} changed file(s) matching npm run format:check's globs (never markdown)`,
    })
  } else skipped.push({ name: 'prettier', why: "no changed file matches npm run format:check's globs" })

  const coreChanged = files.filter(
    (file) => under(file, CORE_INPUTS) || (under(file, CORE_SOURCE_ROOTS) && /\.(ts|tsx)$/.test(file) && !isTest(file)),
  )
  if (coreChanged.length > 0) {
    steps.push({
      name: 'typecheck:core',
      command: 'npm',
      args: ['run', 'typecheck:core'],
      why: `${coreChanged.length} changed TypeScript source(s) the core check may list or reach`,
    })
  } else skipped.push({ name: 'typecheck:core', why: 'no changed TypeScript source or core-check input' })

  const roadChanged = files.filter((file) => under(file, [...context.roadDesign, 'scripts/road-design/']))
  if (roadChanged.length > 0) {
    steps.push({
      name: 'road-design:check-boundary',
      command: 'npm',
      args: ['run', 'road-design:check-boundary'],
      why: `${roadChanged.length} changed file(s) in the road designer or the shared code it may use`,
    })
  } else
    skipped.push({ name: 'road-design:check-boundary', why: 'nothing changed in the road designer or its shared code' })

  const related = files.filter(
    (file) => under(file, [...VITEST_ROOTS, ...VITEST_SCRIPT_ROOTS]) && VITEST_INPUTS.test(file),
  )
  const extra = new Map(SOURCE_SCANS.map((scan) => [scan.test, `scans the source: ${scan.why}`]))
  for (const rule of READ_BY_PATH) {
    if (files.some((file) => under(file, rule.match))) extra.set(rule.test, rule.why)
  }
  steps.push({
    name: 'vitest',
    command: 'npx',
    args: ['vitest', 'related', '--run', ...related, ...extra.keys()],
    why:
      `${related.length} changed file(s) and the tests that import them, plus ` +
      [...extra].map(([test, why]) => `${test} (${why})`).join('; '),
  })

  const nodeTests = context.nodeTests.filter((test) => {
    if (under(test, VITEST_SCRIPT_ROOTS)) return false
    const subject = test.replace(/\.test\.mjs$/, '.mjs')
    return files.includes(test) || files.includes(subject)
  })
  if (nodeTests.length > 0) {
    steps.push({
      name: 'node --test',
      command: 'node',
      args: ['--test', ...nodeTests],
      why: 'a changed script, or its test, has a node:test file beside it',
    })
  } else skipped.push({ name: 'node --test', why: 'no changed script under scripts/ has a .test.mjs beside it' })

  const mobileChanged = files.filter(
    (file) =>
      file.startsWith('apps/mobile/') || file.startsWith('packages/map-apps/') || context.mobileImports.includes(file),
  )
  if (mobileChanged.length === 0) {
    skipped.push({
      name: 'apps/mobile tests',
      why: 'nothing changed in apps/mobile or the designer modules it imports',
    })
  } else if (!context.mobileInstalled) {
    skipped.push({
      name: 'apps/mobile tests',
      why: `${mobileChanged.length} relevant change(s), but apps/mobile has no node_modules (npm --prefix apps/mobile install)`,
      needed: true,
    })
  } else {
    steps.push({
      name: 'apps/mobile tests',
      command: 'npm',
      args: ['--prefix', 'apps/mobile', 'test'],
      why: `${mobileChanged.length} change(s) in apps/mobile or the designer modules it imports`,
    })
  }

  return { files, steps, skipped }
}

/** The repository paths of the `@/…` modules a source imports, for each candidate extension. */
export function aliasImports(source, exists) {
  const paths = new Set()
  for (const [, spec] of source.matchAll(/from\s+'@\/([^']+)'/g)) {
    const base = `src/${spec}`
    const found = ['', '.ts', '.tsx', '/index.ts'].map((ext) => base + ext).find((candidate) => exists(candidate))
    if (found) paths.add(found)
  }
  return [...paths]
}
