/**
 * A standalone tool's import graph, walked from its own files through everything they reach. Reads
 * files only. `toolGraph(manifest)` binds it to one tool's manifest (`scripts/road-design/manifest.mjs`,
 * `scripts/trace/manifest.mjs`): its own folders, entries, shared folders, public files and submodules.
 * Each tool's `graph.mjs`, `check-boundary.mjs` and `export.mjs` read it through that binding.
 */
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import ts from 'typescript'

const CODE = /\.(tsx?|m?js)$/
const EXTENSIONS = ['', '.ts', '.tsx', '.js', '.mjs', '/index.ts', '/index.tsx', '/index.js']
/** Imports TypeScript's pre-processor does not list: workers, wasm and test mocks. */
const EXTRA_IMPORTS =
  /new URL\(\s*['"]([^'"]+)['"]\s*,\s*import\.meta\.url|vi\.(?:mock|doMock|importActual)\(\s*['"]([^'"]+)['"]/g
const CSS_IMPORT = /@import\s+(?:url\()?['"]([^'"]+)['"]/g

const asPosix = (filename) => filename.split(path.sep).join('/')
const under = (rel, roots) => roots.some((root) => (root.endsWith('/') ? rel.startsWith(root) : rel === root))
export const isTest = (rel) => /\.test\.(tsx?|m?js)$/.test(rel)

/** The package name of a bare specifier, or null for a path. */
export function packageName(spec) {
  if (spec.startsWith('.') || spec.startsWith('/') || spec.startsWith('@/') || /^[a-z]+:/.test(spec)) return null
  const parts = spec.split('/')
  return spec.startsWith('@') ? parts.slice(0, 2).join('/') : parts[0]
}

function specifiers(file, text) {
  if (file.endsWith('.css')) return [...text.matchAll(CSS_IMPORT)].map((m) => m[1])
  if (!CODE.test(file)) return []
  const info = ts.preProcessFile(text, true, true)
  // Comments often quote these patterns (`new URL('./x.mjs', import.meta.url)`) without meaning them.
  const code = text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
  return [...info.importedFiles.map((f) => f.fileName), ...[...code.matchAll(EXTRA_IMPORTS)].map((m) => m[1] ?? m[2])]
}

/** Read real Vite glob calls, not strings or comments. The graph supports the literal star patterns
 * used by this tool. Anything that could change matching semantics outside this subset fails visibly.
 */
function globCalls(file, text) {
  if (!CODE.test(file) || !text.includes('glob')) return []
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true)
  const calls = []
  function visit(node) {
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      node.expression.name.text === 'glob' &&
      ts.isMetaProperty(node.expression.expression) &&
      node.expression.expression.keywordToken === ts.SyntaxKind.ImportKeyword
    ) {
      const [arg, options] = node.arguments
      const patterns = arg && (ts.isArrayLiteralExpression(arg) ? arg.elements : [arg])
      const literal = (value) => ts.isStringLiteral(value) || ts.isNoSubstitutionTemplateLiteral(value)
      if (!patterns?.length || !patterns.every(literal) || node.arguments.length > 2) {
        throw new Error('import.meta.glob requires literal file patterns')
      }
      if (
        options &&
        (!ts.isObjectLiteralExpression(options) ||
          options.properties.some((prop) => {
            if (!ts.isPropertyAssignment(prop)) return true
            const { name } = prop
            return (
              !(ts.isIdentifier(name) || ts.isStringLiteral(name)) || !['eager', 'import', 'query'].includes(name.text)
            )
          }))
      ) {
        throw new Error('unsupported import.meta.glob options; the export supports eager, import and query only')
      }
      calls.push(patterns.map((pattern) => pattern.text))
    }
    ts.forEachChild(node, visit)
  }
  visit(source)
  return calls
}

function globFiles(root, from, patterns) {
  const include = []
  const exclude = []
  for (const spec of patterns) {
    const negative = spec.startsWith('!')
    const clean = negative ? spec.slice(1) : spec
    // Vite's default globs do not visit hidden directories or node_modules. Keep matching semantics
    // explicit: new pattern syntax needs a test instead of silently shipping the wrong files.
    if (
      !/^[\w./*-]+$/.test(clean) ||
      clean.split('/').some((part) => part.startsWith('.') && !['.', '..'].includes(part))
    ) {
      throw new Error(`unsupported import.meta.glob pattern "${spec}"`)
    }
    let target
    if (clean.startsWith('/')) target = path.resolve(root, '.' + clean)
    else if (clean.startsWith('./') || clean.startsWith('../')) target = path.resolve(path.dirname(from), clean)
    else throw new Error(`import.meta.glob pattern "${spec}" must be relative to its file or the repository root`)
    const normalized = asPosix(path.relative(root, target))
    if (!normalized || normalized === '..' || normalized.startsWith('../') || path.isAbsolute(normalized)) {
      throw new Error(`import.meta.glob pattern "${spec}" must stay inside the repository`)
    }
    const selected = negative ? exclude : include
    selected.push(normalized)
  }
  if (!include.length) throw new Error('import.meta.glob has no positive pattern')
  const options = { cwd: root, exclude: (name) => name === 'node_modules' || name.startsWith('.') }
  const excluded = new Set(exclude.flatMap((pattern) => fs.globSync(pattern, options)))
  return fs
    .globSync(include, options)
    .filter(
      (name) =>
        !excluded.has(name) &&
        !name.split(path.sep).some((part) => part.startsWith('.') || part === 'node_modules') &&
        fs.statSync(path.join(root, name), { throwIfNoEntry: false })?.isFile(),
    )
    .map(asPosix)
    .sort()
}

function resolveSpec(root, from, spec) {
  const clean = spec.replace(/[?#].*$/, '')
  let base
  if (clean.startsWith('@/')) base = path.join(root, 'src', clean.slice(2))
  else if (clean.startsWith('.')) base = path.resolve(path.dirname(from), clean)
  else return null
  for (const ext of EXTENSIONS) {
    const candidate = base + ext
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) return candidate
  }
  // TS packages written for Node ESM specify the emitted .js suffix even when Vite
  // reads the .ts source directly. Keep following these edges through the same boundary checks.
  if (base.endsWith('.js') && /\.tsx?$/.test(from)) {
    for (const ext of ['.ts', '.tsx']) {
      const source = base.slice(0, -3) + ext
      if (fs.existsSync(source) && fs.statSync(source).isFile()) return source
    }
  }
  return { missing: path.relative(root, base) }
}

/** Files in the working tree under a root or list of roots that git tracks or would (not ignored), repository-relative. */
export function trackedFiles(root, roots) {
  const out = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard', '--', ...roots], {
    cwd: root,
    encoding: 'utf8',
  })
  return out.split('\0').filter(Boolean)
}

/** The chain of importers from a start file to `rel`. */
export function chain(reached, rel) {
  const out = [rel]
  for (let at = reached.get(rel); at; at = reached.get(at)) out.unshift(at)
  return out
}

/**
 * The graph bound to one tool's manifest (`OWN`, `ENTRIES`, `SHARED`, `PUBLIC`, `SUBMODULES`,
 * `ALIASED_PACKAGES`); `name` reads in its problems ("the road designer", "Trace").
 */
export function toolGraph(manifest, { name = 'the tool' } = {}) {
  const { OWN, ENTRIES, SHARED, PUBLIC, SUBMODULES, ALIASED_PACKAGES } = manifest
  const isOwn = (rel) => under(rel, OWN)
  const isShared = (rel) => under(rel, SHARED)
  const isSubmoduleFile = (rel) =>
    under(
      rel,
      SUBMODULES.map((dir) => dir + '/'),
    )
  /** A file from `public/` the build copies (`PUBLIC`): tests read lesson samples from there. */
  const isPublic = (rel) =>
    under(
      rel,
      PUBLIC.map((entry) => `public/${entry}${entry.includes('.') ? '' : '/'}`),
    )

  /**
   * Walks from `starts` (repository-relative), returning every reached file, the packages imported, and
   * each file's importer so a violation can print the chain that reached it.
   */
  function walk(root, starts) {
    const reached = new Map()
    const packages = new Map()
    const missing = []
    const globbed = new Map()
    const queue = starts.map((rel) => [path.resolve(root, rel), null])
    while (queue.length) {
      const [file, by] = queue.pop()
      const rel = asPosix(path.relative(root, file))
      if (reached.has(rel)) continue
      reached.set(rel, by)
      if (!fs.existsSync(file)) continue
      const text = fs.readFileSync(file, 'utf8')
      try {
        for (const patterns of globCalls(file, text)) {
          for (const target of globFiles(root, file, patterns)) {
            // The export already gets these files from the pinned submodule, not as loose copies.
            if (isSubmoduleFile(target)) continue
            globbed.set(target, rel)
            queue.push([path.join(root, target), rel])
          }
        }
      } catch (error) {
        missing.push({ from: rel, globError: error.message })
      }
      for (const spec of specifiers(file, text)) {
        const pkg = packageName(spec)
        if (pkg) {
          if (!packages.has(pkg)) packages.set(pkg, rel)
          continue
        }
        const target = resolveSpec(root, file, spec)
        if (target && typeof target === 'object') missing.push({ from: rel, spec })
        else if (target) queue.push([target, rel])
      }
    }
    return { reached, packages, missing, globbed }
  }

  /** The tool's starts: its entries and every file it owns, tests included. */
  function toolStarts(root) {
    return [
      ...new Set([...ENTRIES, ...trackedFiles(root, OWN).filter((rel) => CODE.test(rel) || rel.endsWith('.css'))]),
    ]
  }

  /** Problems with the tool's graph: another page reached, an unknown package, an import that resolves nowhere. */
  function boundaryProblems(root, graph, dependencies) {
    const problems = []
    for (const [rel] of graph.reached) {
      if (isOwn(rel) || isShared(rel) || isPublic(rel)) continue
      problems.push(
        `${rel} is outside ${name} and the shared code:\n    ${chain(graph.reached, rel).join('\n      → ')}`,
      )
    }
    for (const [pkg, from] of graph.packages) {
      if (
        (ALIASED_PACKAGES ?? []).includes(pkg) ||
        dependencies.has(pkg) ||
        isNodeBuiltin(pkg) ||
        installedVersion(root, pkg)
      )
        continue
      problems.push(`${from} imports "${pkg}", which package.json does not list and npm has not installed.`)
    }
    for (const { from, spec, globError } of graph.missing)
      problems.push(globError ? `${from}: ${globError}.` : `${from} imports "${spec}", which resolves to no file.`)
    if (graph.globbed.size) {
      const tracked = new Set(
        trackedFiles(root, [...new Set([...graph.globbed.keys()].map((rel) => path.dirname(rel)))]),
      )
      for (const [rel, from] of graph.globbed)
        if (!tracked.has(rel))
          problems.push(`${from} matches "${rel}" by glob, but the export cannot copy an ignored file.`)
    }
    return problems
  }

  return { isOwn, isShared, isPublic, walk, toolStarts, boundaryProblems }
}

function isNodeBuiltin(pkg) {
  return (
    pkg.startsWith('node:') ||
    [
      'fs',
      'path',
      'url',
      'crypto',
      'child_process',
      'os',
      'zlib',
      'stream',
      'util',
      'module',
      'worker_threads',
      'assert',
      'buffer',
      'events',
      'http',
      'https',
      'process',
      'readline',
      'perf_hooks',
      'v8',
      'vm',
    ].includes(pkg)
  )
}

/**
 * The installed version of a package, or null. A package another one brings in (`@turf/buffer` under
 * `@turf/turf`) is used at the version npm installed, which the export then lists by name.
 */
export function installedVersion(root, pkg) {
  try {
    return JSON.parse(fs.readFileSync(path.join(root, 'node_modules', pkg, 'package.json'), 'utf8')).version
  } catch {
    return null
  }
}

export function packageDependencies(root) {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'))
  return new Map(Object.entries({ ...pkg.devDependencies, ...pkg.dependencies }))
}
