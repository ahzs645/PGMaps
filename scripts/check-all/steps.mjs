/**
 * Everything a commit must pass before it goes to `main`. `scripts/check-all.mjs` runs it; the
 * `types`, `lint` and `unit` jobs of `.github/workflows/checks.yml` run the same commands when the
 * workflow is started by hand (`steps.test.mjs` compares the two).
 *
 * `heavy` is the memory in GB a step needs; only one such step runs at a time.
 */

/** Run in order before the checks: they read what these build. */
export const PREPARE = [
  { name: 'toolkit and linked packages', run: 'npm run ci:prepare' },
  { name: 'scraper data', run: 'node scripts/sync-bcdatamapper-data.mjs' },
]

export const CHECKS = [
  // `--incremental` keeps the result in the kept checkout: the next run checks again only what a change reaches.
  { name: 'types', run: 'npx tsc -b --incremental', heavy: 10, env: { NODE_OPTIONS: '--max-old-space-size=10240' } },
  { name: 'core types', run: 'npm run typecheck:core' },
  { name: 'lint', run: 'npm run lint -- --max-warnings=0', heavy: 5 },
  { name: 'format', run: 'npm run format:check' },
  // Unit tests get 30 s each: under load, some pass Vitest's 5 s without being stuck.
  { name: 'unit tests', run: 'npx vitest run --testTimeout=30000', heavy: 5 },
  { name: 'municipal rules', run: 'npm run municipal:verify' },
  { name: 'source readers', run: "python3 -m unittest discover -s scripts/legal-rules -p 'test_import*.py'" },
  { name: 'legal rules', run: 'npm run legal:verify' },
  { name: 'legal dates', run: 'npm run legal:date -- --report' },
  { name: 'road designer boundary', run: 'npm run road-design:check-boundary' },
  { name: 'Trace boundary', run: 'npm run trace:check-boundary' },
  { name: 'desktop', run: 'node --experimental-strip-types --test "apps/desktop/src/**/*.test.ts"' },
  { name: 'check scripts', run: 'node --test scripts/check-all/*.test.mjs scripts/check-changed/*.test.mjs' },
  { name: 'engine staging', run: 'node --test scripts/build-engines.test.mjs' },
  { name: 'transit routing', run: 'python3 vendor/bcdatamapper/datascrapers/transit/test-travel-time.py' },
  {
    name: 'transit coverage',
    run: 'python3 vendor/bcdatamapper/datascrapers/transit/audit-travel-time.py --strict --report "$PGMAPS_CHECK_LOGS/transit-coverage-audit.json"',
  },
  // The app bundles. Public files are copied by the Pages build, which is the only one that needs them.
  { name: 'app build', run: 'node scripts/check-all/build-app.mjs', heavy: 5 },
]

/** Rust compiled to a committed .wasm: checked only when one of these files changed. */
export const WASM = [
  {
    name: 'cable layout wasm',
    paths: [
      'crates/cable-layout/',
      'scripts/build-cable-wasm.mjs',
      'src/pages/dev-forestry-roads/cableLayout/cable_layout.wasm',
    ],
    run: '(cd crates/cable-layout && cargo test --release --locked) && npm run wasm:cable -- --check',
  },
  {
    name: 'HEIC decoder wasm',
    paths: [
      'crates/heic-decode/',
      'scripts/build-heic-wasm.mjs',
      'src/lib/heic/heic_decode.wasm',
      'src/lib/heic/fixtures/',
    ],
    run: '(cd crates/heic-decode && cargo test --release --locked) && npm run wasm:heic -- --check',
  },
  {
    name: 'LiDAR occlusion wasm',
    paths: ['crates/lidar-occlusion/'],
    run: '(cd crates/lidar-occlusion && cargo test --locked --all-features) && npm run wasm:occlusion -- --check && node crates/lidar-occlusion/tests/wasm.mjs',
  },
  {
    name: 'LiDAR LAZ decoder wasm',
    paths: ['scripts/lidar/laz-batch/', 'src/lib/lidar/laz_batch.wasm'],
    run: 'node scripts/lidar/laz-batch/build.mjs --check',
  },
  {
    name: 'LiDAR canopy heights wasm',
    paths: [
      'scripts/lidar/height-bench/walk.rs',
      'scripts/lidar/height-bench/build.mjs',
      'src/lib/lidar/canopy_height.wasm',
    ],
    run: 'node scripts/lidar/height-bench/build.mjs --check',
  },
]

export function stepsFor(changedFiles) {
  const wasm = WASM.filter(({ paths }) => changedFiles.some((file) => paths.some((start) => file.startsWith(start))))
  return [...CHECKS, ...wasm.map(({ name, run }) => ({ name, run, heavy: 2 }))]
}
