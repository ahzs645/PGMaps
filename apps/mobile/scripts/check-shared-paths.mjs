// Holds the two files that cannot read shared-paths.json to it: tsconfig.json's `paths`, and the
// repository's .easignore, which controls the copy sent to ios-mini. Metro and Vitest read the list
// itself. A path added to one and not the other bundles on this machine and fails on the mini, or
// type-checks and does not resolve, so `npm run paths:check` and test/sharedPaths.test.ts fail,
// naming the entry. `unlistedImports` finds the other half: a package module the app reaches through
// a shared file, or a file taken as text (`?raw`), that no list names. Nothing else notices until Metro cannot bundle the app.
import { existsSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import ts from 'typescript'
import rawFiles from '../plugins/rawFiles.js'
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

  // .easignore: the list itself, each module's file and each watched folder reach the mini.
  const filter = ignore().add(easignore)
  const sent = new Map([
    ['apps/mobile/shared-paths.json', 'metro.config.js reads it'],
    ...shared.modules.filter((m) => m.only !== 'types').map((m) => [m.file, m.id]),
    ...shared.watch.map((dir) => [dir, 'a folder Metro watches']),
    ...rawFiles.map(({ file }) => [file, 'plugins/rawFiles.js']),
  ])
  for (const [file, what] of sent)
    if (filter.ignores(file)) problems.push(`.easignore leaves out ${file} (${what}): the mini would lack this input.`)
  return problems
}

const ENDINGS = [
  '',
  '.ios.tsx',
  '.ios.ts',
  '.native.tsx',
  '.native.ts',
  '.tsx',
  '.ts',
  '.mjs',
  '.js',
  '.jsx',
  '/index.tsx',
  '/index.ts',
  '/index.js',
]
const found = (base) => ENDINGS.map((end) => base + end).find((file) => existsSync(file) && statSync(file).isFile())

/** What a file loads when it runs: imports, exports and calls of `import()` and `require()`, not types. */
function loads(file) {
  const ids = []
  const typesOnly = (clause) =>
    clause?.isTypeOnly ||
    (clause &&
      !clause.name &&
      clause.namedBindings &&
      ts.isNamedImports(clause.namedBindings) &&
      clause.namedBindings.elements.length > 0 &&
      clause.namedBindings.elements.every((name) => name.isTypeOnly))
  const visit = (node) => {
    if (ts.isImportDeclaration(node) && !typesOnly(node.importClause)) ids.push(node.moduleSpecifier.text)
    else if (ts.isExportDeclaration(node) && node.moduleSpecifier && !node.isTypeOnly)
      ids.push(node.moduleSpecifier.text)
    else if (ts.isCallExpression(node) && node.arguments[0] && ts.isStringLiteral(node.arguments[0])) {
      const load = node.expression.kind === ts.SyntaxKind.ImportKeyword || node.expression.getText() === 'require'
      if (load) ids.push(node.arguments[0].text)
    }
    ts.forEachChild(node, visit)
  }
  visit(ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true))
  return ids
}

/** Every package module and `?raw` file the app loads that Metro's lists do not resolve, one sentence each. */
export function unlistedImports({
  shared = JSON.parse(readFileSync(join(mobile, 'shared-paths.json'), 'utf8')),
  raw = rawFiles.map(({ file }) => file),
} = {}) {
  const listed = new Map(shared.modules.filter((m) => m.only !== 'types').map((m) => [m.id, join(repo, m.file)]))
  const texts = new Set(raw)
  const missing = new Map()
  const seen = new Set()
  const waiting = [join(mobile, 'index.ts')]
  while (waiting.length) {
    const file = waiting.pop()
    if (seen.has(file)) continue
    seen.add(file)
    if (!/\.(tsx?|jsx?|mjs)$/.test(file) || file.includes('node_modules')) continue
    for (const id of loads(file)) {
      let next
      const prefix = shared.prefixes.find((p) => id.startsWith(p.id))
      if (id.endsWith('?raw')) {
        const named = prefix ? join(repo, prefix.dir, id.slice(prefix.id.length)) : resolve(dirname(file), id)
        const text = relative(repo, named).slice(0, -'?raw'.length)
        if (!texts.has(text)) missing.set(text, { list: 'plugins/rawFiles.js', file })
        continue
      }
      if (listed.has(id)) next = listed.get(id)
      else if (id.startsWith('.'))
        next = found(resolve(dirname(file), id)) ?? found(resolve(dirname(file), id.replace(/\.js$/, '')))
      else if (prefix) next = found(join(repo, prefix.dir, id.slice(prefix.id.length)))
      else if (/^@(pgmaps|hart-ski-hill)\b/.test(id)) {
        if (!missing.has(id)) missing.set(id, { list: 'shared-paths.json', file })
        // Read on into the toolkit, so one run names everything to add.
        next = found(join(repo, 'packages/geo-toolkit/src', id.replace('@pgmaps/geo-toolkit/', '')))
      }
      if (next) waiting.push(next)
    }
  }
  return [...missing].map(
    ([id, { list, file }]) =>
      `${list} has no "${id}", which ${relative(repo, file)} imports: Metro could not bundle the app.`,
  )
}

if (import.meta.filename === resolve(process.argv[1] ?? '')) {
  const problems = [...sharedPathProblems(), ...unlistedImports()]
  if (problems.length) {
    for (const problem of problems) console.error(problem)
    process.exit(1)
  }
  console.log('shared-paths.json, tsconfig.json and .easignore agree, and name every module the app imports.')
}
