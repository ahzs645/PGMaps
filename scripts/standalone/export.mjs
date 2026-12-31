/**
 * The parts of a standalone tool's export that do not depend on which tool it is: choosing the files
 * (its own, the shared code it reaches, their tests, its public files and extras), the package
 * versions, the submodule pins, and writing the snapshot into another git working tree with its
 * `EXPORTED-FROM.json`, pruned lockfile, commit and push. Each tool's `export.mjs`
 * (`scripts/road-design/export.mjs`, `scripts/trace/export.mjs`) adds its own generated files.
 * Guide: docs/forestry-road-design/standalone-build.md.
 */
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { parseArgs } from 'node:util'
import { installedVersion, packageDependencies, trackedFiles } from './graph.mjs'

export const RECORD = 'EXPORTED-FROM.json'

export const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim()
export const fail = (message) => {
  console.error(message)
  process.exit(1)
}

/**
 * The command line every export shares. `envPrefix` names the environment variables that stand in for
 * the options (`ROAD_DESIGN_EXPORT` reads `ROAD_DESIGN_EXPORT_DIR`, `_REMOTE`, `_BRANCH`, `_NAME`).
 */
export function exportOptions(root, { envPrefix, defaultName }) {
  const env = (suffix) => process.env[`${envPrefix}_${suffix}`]
  const { values: options } = parseArgs({
    options: {
      out: { type: 'string', default: env('DIR') },
      commit: { type: 'boolean', default: false },
      push: { type: 'string', default: env('REMOTE') },
      branch: { type: 'string', default: env('BRANCH') ?? 'main' },
      'allow-dirty': { type: 'boolean', default: false },
      'dry-run': { type: 'boolean', default: false },
      lock: { type: 'boolean', default: true },
      name: { type: 'string', default: env('NAME') ?? defaultName },
    },
    allowNegative: true,
  })
  if (!options.out) fail(`Name the export folder: --out <dir> (or ${envPrefix}_DIR).`)
  if (!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(options.name))
    fail('--name must be lower-case letters, digits and hyphens (a package and a Cloudflare Worker name).')
  if (options.push && !options.commit) fail('--push sends a commit: add --commit.')
  const out = path.resolve(options.out)
  if (out === root || out.startsWith(root + path.sep)) fail('Export outside the PGMaps checkout, not into it.')
  return { ...options, out }
}

/** The PGMaps commit the export names, refusing uncommitted changes unless `allowDirty`. */
export function sourceRevision(root, allowDirty) {
  const revision = git(root, 'rev-parse', 'HEAD')
  const dirty = !!git(root, 'status', '--porcelain', '--untracked-files=normal', '--ignore-submodules=dirty')
  if (dirty && !allowDirty)
    fail(
      'PGMaps has uncommitted changes. Commit them first, so the export names the commit it came from (or pass --allow-dirty).',
    )
  return { revision, dirty }
}

/**
 * Every file the tool takes from PGMaps and the packages they import. `graph` is the tool's bound graph
 * (`toolGraph(manifest)`); `checkCommand` is the script that explains a broken boundary.
 */
export function selectFiles(root, manifest, graph, { name, checkCommand }) {
  const { OWN, EXTRAS, PUBLIC, ALIAS_ENTRIES = [], SHARED_TESTS_LEFT_OUT = {}, TEST_DATA_FOLDERS = [] } = manifest
  const { walk, toolStarts, boundaryProblems, isShared } = graph
  const dependencies = packageDependencies(root)
  const reached = walk(root, toolStarts(root))
  const problems = boundaryProblems(root, reached, dependencies)
  if (problems.length) fail(`${name}'s boundary is broken; run ${checkCommand}.\n- ${problems.join('\n- ')}`)

  const tracked = new Set(trackedFiles(root, ['.']))
  const files = new Set()
  const packages = new Map(reached.packages)
  // Packages the aliased submodule files import (brandkit's fonts read opentype.js) are the build's too.
  if (ALIAS_ENTRIES.length)
    for (const [pkg, from] of walk(root, ALIAS_ENTRIES).packages) if (!packages.has(pkg)) packages.set(pkg, from)
  const add = (rel) => tracked.has(rel) && files.add(rel)

  for (const rel of trackedFiles(root, OWN)) add(rel)
  for (const rel of reached.reached.keys()) add(rel)
  for (const rel of trackedFiles(root, EXTRAS)) add(rel)
  for (const rel of trackedFiles(
    root,
    PUBLIC.map((entry) => `public/${entry}`),
  ))
    add(rel)

  // Ambient declarations (`declare module 'brandkit/consumer'`) are never imported: take those beside the files that go.
  const folders = new Set([...files].map((rel) => path.posix.dirname(rel)))
  for (const rel of tracked) if (rel.endsWith('.d.ts') && folders.has(path.posix.dirname(rel))) files.add(rel)

  // A shared file's own tests go too, when everything they reach can go as well.
  let sharedTests = 0
  for (const rel of [...reached.reached.keys()].filter(isShared)) {
    for (const ext of ['.test.ts', '.test.tsx', '.test.mjs']) {
      const test = rel.replace(/\.(tsx?|m?js)$/, ext)
      if (test === rel || !tracked.has(test) || files.has(test) || test in SHARED_TESTS_LEFT_OUT) continue
      const testGraph = walk(root, [test])
      if (boundaryProblems(root, testGraph, dependencies).length) continue
      for (const reachedFile of testGraph.reached.keys()) add(reachedFile)
      for (const [pkg, from] of testGraph.packages) if (!packages.has(pkg)) packages.set(pkg, from)
      sharedTests++
    }
  }

  // Files a test reads by path (`testdata/`, `fixtures/` beside it) rather than by import.
  const testFolders = new Set(
    [...files]
      .filter((rel) => /\.test\.(tsx?|m?js)$/.test(rel))
      .flatMap((rel) => TEST_DATA_FOLDERS.map((folder) => `${path.posix.dirname(rel)}/${folder}/`)),
  )
  for (const rel of tracked) if ([...testFolders].some((folder) => rel.startsWith(folder))) files.add(rel)

  return { files, packages, sharedTests, dependencies }
}

/** The runtime and development packages the exported package.json lists, at PGMaps' versions. */
export function packageVersions(root, packages, dependencies, { ALIASED_PACKAGES = [], DEV_PACKAGES }) {
  const builtin = (pkg) => pkg.startsWith('node:') || (!installedVersion(root, pkg) && !dependencies.has(pkg))
  const versionOf = (pkg) => dependencies.get(pkg) ?? `^${installedVersion(root, pkg)}`
  const runtime = {}
  for (const pkg of [...packages.keys()].sort()) {
    if (ALIASED_PACKAGES.includes(pkg) || builtin(pkg) || DEV_PACKAGES.includes(pkg)) continue
    runtime[pkg] = versionOf(pkg)
  }
  const development = Object.fromEntries(DEV_PACKAGES.map((pkg) => [pkg, versionOf(pkg)]))
  for (const pkg of Object.keys(development)) delete runtime[pkg]
  return { runtime, development }
}

/** Each submodule at PGMaps' pinned commit, and the `.gitmodules` that names them. */
export function submodulePins(root, submodules) {
  const pins = submodules.map((sub) => {
    const [, , sha] = git(root, 'ls-tree', 'HEAD', sub).split(/\s+/)
    const url = git(root, 'config', '-f', '.gitmodules', `submodule.${sub}.url`)
    return { path: sub, url, sha }
  })
  const gitmodules = pins.map((pin) => `[submodule "${pin.path}"]\n\tpath = ${pin.path}\n\turl = ${pin.url}\n`).join('')
  return { pins, gitmodules }
}

/** The `##` sections of AGENTS.md and docs/agent-rules/ the export carries, by heading, in order. */
export function agentSections(root, headings) {
  const agentFiles = [
    'AGENTS.md',
    ...fs
      .readdirSync(path.join(root, 'docs/agent-rules'))
      .filter((name) => name.endsWith('.md'))
      .sort()
      .map((name) => `docs/agent-rules/${name}`),
  ]
  const all = agentFiles.flatMap((file) => fs.readFileSync(path.join(root, file), 'utf8').split(/^(?=## )/m))
  const sections = headings
    .map((heading) => all.find((part) => part.startsWith(`## ${heading}\n`)))
    .filter(Boolean)
    .map((part) => `${part.replace(/\n+$/, '')}\n\n`)
  if (sections.length !== headings.length)
    fail(`AGENTS.md and docs/agent-rules/ are missing one of the sections the export carries: ${headings.join(', ')}.`)
  return sections.join('').trim()
}

/**
 * Writes the snapshot into `options.out`: the files from PGMaps, the generated ones, `EXPORTED-FROM.json`,
 * the submodules as gitlinks and PGMaps' lockfile pruned to the exported package.json. Deletes what the
 * previous export wrote and this one does not; leaves every other file alone. Commits and pushes when asked.
 */
export function writeExport({
  root,
  options,
  schema,
  source,
  files,
  generated,
  pins,
  lockSubmodules,
  sharedTests,
  packageCount,
  message,
}) {
  const { out } = options
  const written = new Map()
  for (const rel of [...files].sort()) written.set(rel, fs.readFileSync(path.join(root, rel)))
  for (const [rel, text] of generated) written.set(rel, Buffer.from(text))
  const record = {
    schema,
    source: { repository: 'https://github.com/ahzs645/PGMaps', ...source },
    submodules: pins,
    files: [...written.keys(), RECORD, ...(options.lock ? ['package-lock.json'] : [])].sort(),
  }
  written.set(RECORD, Buffer.from(`${JSON.stringify(record, null, 2)}\n`))

  const described = `${written.size} files (${files.size} from PGMaps, ${sharedTests} shared tests, ${generated.size + 1} generated), ${packageCount} packages, submodules ${pins.map((pin) => `${pin.path}@${pin.sha.slice(0, 7)}`).join(', ')}`
  if (options['dry-run']) {
    console.log(`Would export ${described} to ${out}.`)
    return
  }

  fs.mkdirSync(out, { recursive: true })
  if (!fs.existsSync(path.join(out, '.git'))) {
    if (fs.readdirSync(out).length) fail(`${out} is not a git repository and is not empty.`)
    git(out, 'init', '--quiet', '--initial-branch', options.branch)
  }

  const previous = (() => {
    try {
      const old = JSON.parse(fs.readFileSync(path.join(out, RECORD), 'utf8'))
      return old.schema === schema ? old : null
    } catch {
      return null
    }
  })()

  const removed = []
  for (const rel of previous?.files ?? []) {
    if (written.has(rel) || (options.lock && rel === 'package-lock.json')) continue
    const abs = path.join(out, rel)
    if (fs.existsSync(abs)) {
      fs.rmSync(abs)
      removed.push(rel)
      // Drop folders the removal emptied, up to the target's root.
      for (let dir = path.dirname(abs); dir !== out && fs.readdirSync(dir).length === 0; dir = path.dirname(dir))
        fs.rmdirSync(dir)
    }
  }
  let changed = 0
  for (const [rel, bytes] of written) {
    const abs = path.join(out, rel)
    if (fs.existsSync(abs) && fs.readFileSync(abs).equals(bytes)) continue
    fs.mkdirSync(path.dirname(abs), { recursive: true })
    fs.writeFileSync(abs, bytes)
    // Keep scripts runnable as they are in PGMaps.
    if (fs.statSync(path.join(root, rel), { throwIfNoEntry: false })?.mode & 0o111) fs.chmodSync(abs, 0o755)
    changed++
  }
  // Submodules are recorded at PGMaps' pinned commits, as gitlinks: the other repository builds what PGMaps tested.
  for (const pin of pins) {
    const abs = path.join(out, pin.path)
    if (fs.existsSync(abs) && !fs.existsSync(path.join(abs, '.git')) && fs.readdirSync(abs).length)
      fail(`${pin.path} in ${out} holds files but is not a submodule checkout; remove it and export again.`)
    git(out, 'update-index', '--add', '--cacheinfo', `160000,${pin.sha},${pin.path}`)
  }

  // PGMaps' lockfile, pruned by npm to what the exported package.json names: the same tested versions.
  if (options.lock) {
    const missing = lockSubmodules.filter((dir) => !fs.existsSync(path.join(out, dir, 'package.json')))
    if (missing.length)
      execFileSync('git', ['submodule', 'update', '--init', ...missing], { cwd: out, stdio: 'inherit' })
    fs.copyFileSync(path.join(root, 'package-lock.json'), path.join(out, 'package-lock.json'))
    execFileSync('npm', ['install', '--package-lock-only', '--ignore-scripts', '--no-audit', '--no-fund'], {
      cwd: out,
      stdio: 'inherit',
    })
    written.set('package-lock.json', fs.readFileSync(path.join(out, 'package-lock.json')))
  }

  console.log(`Exported ${described} to ${out}: ${changed} written, ${removed.length} removed.`)

  if (options.commit) {
    git(out, 'add', '--', ...written.keys())
    if (removed.length) git(out, 'rm', '--cached', '--quiet', '--ignore-unmatch', '--', ...removed)
    const staged = git(out, 'diff', '--cached', '--name-only')
    if (!staged) console.log('Nothing changed since the last export; no commit made.')
    else {
      git(
        out,
        'commit',
        '--quiet',
        '-m',
        `${message} ${source.revision.slice(0, 12)}${source.dirty ? ' (dirty)' : ''}`,
        '-m',
        `Source: https://github.com/ahzs645/PGMaps/commit/${source.revision}`,
      )
      console.log(`Committed ${git(out, 'rev-parse', '--short', 'HEAD')} in ${out}.`)
    }
    if (options.push) {
      execFileSync('git', ['push', options.push, `HEAD:${options.branch}`], { cwd: out, stdio: 'inherit' })
      console.log(`Pushed to ${options.push} ${options.branch}.`)
    }
  }
}
