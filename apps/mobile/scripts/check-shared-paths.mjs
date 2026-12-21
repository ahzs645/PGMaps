// Holds the two files that cannot read shared-paths.json to it: tsconfig.json's `paths`, and the
// repository's .easignore, which decides what an EAS build is sent. Metro and Vitest read the list
// itself. A path added to one and not the other bundles on this machine and fails on Expo's, or
// type-checks and does not resolve, so `npm run paths:check` and test/sharedPaths.test.ts fail,
// naming the entry.
import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import ignore from 'ignore'

const mobile = resolve(import.meta.dirname, '..')
const repo = resolve(mobile, '../..')

/** Every way the list, tsconfig.json and .easignore disagree, one sentence each; empty when they agree. */
export function sharedPathProblems({
  shared = JSON.parse(readFileSync(join(mobile, 'shared-paths.json'), 'utf8')),
  tsconfig = JSON.parse(readFileSync(join(mobile, 'tsconfig.json'), 'utf8')),
  easignore = readFileSync(join(repo, '.easignore'), 'utf8'),
  exists = (file) => existsSync(join(repo, file)),
} = {}) {
  const problems = []
  for (const m of shared.modules)
    if (!exists(m.file)) problems.push(`shared-paths.json: ${m.id} names ${m.file}, which does not exist.`)
  for (const dir of [...shared.watch, ...shared.packagesFromApp, ...shared.prefixes.map((p) => p.dir)])
    if (!exists(dir)) problems.push(`shared-paths.json: the folder ${dir} does not exist.`)

  // tsconfig.json: a path for every module TypeScript resolves, and for every prefix; nothing else.
  const expected = new Map([
    ...shared.modules.filter((m) => m.only !== 'runtime').map((m) => [m.id, '../../' + m.file]),
    ...shared.prefixes.map((p) => [p.id + '*', '../../' + p.dir + '/*']),
  ])
  const paths = tsconfig.compilerOptions?.paths ?? {}
  for (const [id, target] of expected) {
    const have = paths[id]
    if (!have) problems.push(`tsconfig.json: paths has no "${id}" (shared-paths.json resolves it to ${target}).`)
    else if (have.length !== 1 || have[0] !== target)
      problems.push(
        `tsconfig.json: paths["${id}"] is ${JSON.stringify(have)}; shared-paths.json resolves it to ${target}.`,
      )
  }
  for (const id of Object.keys(paths))
    if (!expected.has(id))
      problems.push(`tsconfig.json: paths["${id}"] is not in shared-paths.json (add it there, or remove it).`)

  // .easignore: the list itself, each module's file and each watched folder reach Expo's builders.
  const filter = ignore().add(easignore)
  const sent = new Map([
    ['apps/mobile/shared-paths.json', 'metro.config.js reads it'],
    ...shared.modules.filter((m) => m.only !== 'types').map((m) => [m.file, m.id]),
    ...shared.watch.map((dir) => [dir, 'a folder Metro watches']),
  ])
  for (const [file, what] of sent)
    if (filter.ignores(file)) problems.push(`.easignore leaves out ${file} (${what}): an EAS build would not bundle.`)
  return problems
}

if (import.meta.filename === resolve(process.argv[1] ?? '')) {
  const problems = sharedPathProblems()
  if (problems.length) {
    for (const problem of problems) console.error(problem)
    process.exit(1)
  }
  console.log('shared-paths.json, tsconfig.json and .easignore agree.')
}
