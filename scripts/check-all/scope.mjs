/**
 * What a commit must pass before it goes to `main`, by what it changes (`npm run check:merge`,
 * scripts/check-all.mjs). A change that stays in its own part of the site gets the whole type check
 * and the checks of what it touches; one that reaches every part gets everything `check:all` runs.
 * Pure: changed paths in (added, changed or deleted), steps out.
 */
import { CHECKS, stepsFor } from './steps.mjs'

/**
 * A change to one of these is checked in full. Dependencies show in `package-lock.json`, so a new
 * script in `package.json` alone is not one. The check scripts have tests of their own, which always
 * run (`check scripts`). An entry ending in `/` is a folder, the rest are files.
 */
export const WIDE = [
  {
    match: [
      'package-lock.json',
      '.nvmrc',
      '.prettierrc',
      '.prettierignore',
      'tsconfig.json',
      'tsconfig.node.json',
      'vite.config.ts',
      'vitest.config.ts',
      'eslint.config.js',
      'postcss.config.js',
      'tailwind.config.js',
    ],
    why: 'the whole site is installed, built or checked with it',
  },
  { match: ['.gitmodules', 'vendor/', 'packages/'], why: 'a package or submodule that many pages use' },
  {
    match: [
      'src/main.tsx',
      'src/index.css',
      'src/components/interfaces/',
      'src/components/layout/',
      'src/components/map/',
      'src/components/map-layers/',
      'src/components/ui/',
      'src/lib/state/',
      'src/lib/storage/',
    ],
    why: 'most pages are built from it',
  },
  { match: ['scripts/eslint-plugin-pgmaps/'], why: 'every source file is linted with it' },
]

/** More source files than this is a change to the site, whichever folders they are in. */
export const MANY_FILES = 150

/** Steps that take longer than a few seconds and that the changed-files check, or the deploy, does instead. */
const LEFT_OUT = ['core types', 'lint', 'format', 'unit tests', 'app build']
/** `legal rules` takes half a minute: run when something it reads changed. */
const LEGAL = [
  'scripts/legal-rules/',
  'src/lib/legal/',
  'src/pages/block-planning/',
  'docs/legal-',
  'docs/research/forestry-rule',
]

const reaches = (file, match) => match.some((start) => (start.endsWith('/') ? file.startsWith(start) : file === start))

/** Why a change is checked in full, or null when it is not. */
export function wideReason(files) {
  for (const { match, why } of WIDE) {
    const file = files.find((name) => reaches(name, match))
    if (file) return `${file} changed: ${why}`
  }
  const sources = files.filter((file) => file.startsWith('src/')).length
  return sources > MANY_FILES ? `${sources} files under src/ changed, more than ${MANY_FILES}` : null
}

/**
 * @param {readonly string[]} files paths the commit changes against `main`
 * @param {string} main the commit of `main` it is compared with
 */
export function mergeSteps(files, main) {
  const wide = wideReason(files)
  if (wide) return { wide, steps: stepsFor(files) }
  const left = new Set(LEFT_OUT)
  if (!files.some((file) => LEGAL.some((start) => file.startsWith(start)))) left.add('legal rules')
  const changed = {
    name: 'changed files',
    run: `node scripts/check-changed.mjs --base ${main}`,
    heavy: 5,
  }
  const kept = stepsFor(files).filter(({ name }) => !left.has(name))
  return {
    wide: null,
    steps: [changed, ...kept],
    leftOut: CHECKS.map(({ name }) => name).filter((name) => left.has(name)),
  }
}
