import { GRAPH_KIT_REPORT_FILES } from '../standalone/graph-kit.mjs'

/**
 * What Trace is, as files: one list that the boundary check (`check-boundary.mjs`), the standalone
 * build (`vite.trace.config.ts`) and the export (`export.mjs`) all read, so the three cannot drift
 * apart. Guide: docs/trace.md#standalone-build-and-export.
 */

/** Trace's own code. It may import itself and `shared`, never another page. */
export const OWN = ['src/pages/dev-trace/', 'src/pages/DevTrace.tsx', 'standalone/trace/']

/** The standalone build's entries: everything Trace reaches starts here. */
export const ENTRIES = [
  'standalone/trace/main.tsx',
  // What `vite.trace.config.ts` aliases bare `maplibre-gl` to: no import names it.
  'src/lib/maplibre-gl-entry.ts',
]

/**
 * Code shared across PGMaps that Trace may use. A file reached here must itself stay out of every page
 * (`src/pages`, `src/maps`, `src/features`, the app shell), or Trace cannot leave PGMaps.
 */
export const SHARED = [
  'src/lib/',
  'src/components/',
  'src/hooks/',
  'src/branding/',
  'src/config/',
  'src/types/',
  'src/index.css',
  'src/vite-env.d.ts',
  ...GRAPH_KIT_REPORT_FILES,
]

/** Folders and files from `public/` Trace loads at run time, copied into its build as they are. */
export const PUBLIC = ['brand', 'interface-previews', 'favicon.svg']

/** Packages resolved by Vite aliases rather than `node_modules` (`vite.trace.config.ts`). */
export const ALIASED_PACKAGES = ['brandkit']

/** The files those aliases point to, inside submodules: walked only for the npm packages they import. */
export const ALIAS_ENTRIES = [
  'vendor/brandkit/src/engine/consumer.js',
  'vendor/brandkit/src/engine/artwork.js',
  'vendor/brandkit/src/fonts/provider.js',
  'vendor/brandkit/src/pack/host.js',
]

/** Submodules Trace builds against, recorded by the export at PGMaps' pinned commits. */
export const SUBMODULES = ['packages/geo-toolkit', 'vendor/brandkit', 'vendor/graph-kit']

/** Everything else Trace owns that no import reaches: its scripts, guides and configs. */
export const EXTRAS = [
  'scripts/trace/',
  'scripts/standalone/',
  'scripts/postcss/',
  // The unit tests' setup (`vitest.config.ts`): no test imports it, so the graph never reaches it.
  'src/lib/testing/reactAct.setup.ts',
  'docs/trace.md',
  'docs/shared-ui.md',
  'vite.trace.config.ts',
  // Ambient types (`import.meta.env`, module shims) that no import reaches.
  'src/vite-env.d.ts',
  'src/types/',
  'tailwind.config.js',
  'postcss.config.js',
  'tsconfig.node.json',
  '.nvmrc',
  '.prettierrc',
  'LICENSE',
]

/** Shared tests the export leaves out although their imports could go: each reads a PGMaps file that does not. */
export const SHARED_TESTS_LEFT_OUT = {
  'src/lib/dataHosts.test.ts': 'reads vendor/bcdatamapper/pages/site.json, which stays in PGMaps',
}

/** Folders beside a test that hold the files it reads by path rather than by import. */
export const TEST_DATA_FOLDERS = ['testdata', 'fixtures', '__fixtures__']

/** `package.json` scripts the export keeps, by name. */
export const PACKAGE_SCRIPTS = ['toolkit:build']

/** Development packages the standalone build, type check and unit tests need. */
export const DEV_PACKAGES = [
  '@types/node',
  '@types/react',
  '@types/react-dom',
  '@types/react-test-renderer',
  '@vitejs/plugin-react',
  'autoprefixer',
  'postcss',
  'prettier',
  'react-test-renderer',
  'tailwindcss',
  'tsx',
  'typescript',
  'vite',
  'vitest',
]

/** The agent rule sections that hold for Trace on its own (by `##` heading, in `AGENTS.md` or `docs/agent-rules/`). */
export const AGENT_SECTIONS = ['MapLibre 6', 'Shared UI', 'Licences and private data']

/**
 * Cloudflare deployment of an export (Workers static assets, `wrangler.jsonc`). The compatibility date
 * moves only on purpose; wrangler runs by `npx` at this version, so it never enters the lockfile.
 */
export const CLOUDFLARE = { compatibilityDate: '2026-11-01', wrangler: '4.163.0' }
