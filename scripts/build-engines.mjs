// Build same-origin road-view workers from pinned submodules. SmartImposter composes
// a pinned upstream with its owned patches/overlay and supplies a verified bundle.
//   --engine=smartimposter     build only this engine (repeatable)
//   --require=smartimposter    never skip this engine, including with --if-ready
//   --if-ready                skip unavailable optional submodules/toolchains
//   --force                   rebuild even when the validated output is current
//   --allow-dirty             explicitly allow a local SmartImposter development build
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const projectRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
const ENGINES = [
  { id: 'nanite', label: 'Nanite Forest', submodule: 'vendor/threejs-nanites' },
  {
    id: 'worldgen',
    label: 'threejs-worldgen',
    submodule: 'vendor/threejs-worldgen',
    checkout: 'npm run worldgen:checkout',
  },
  {
    id: 'smartimposter',
    label: 'SmartImposter',
    submodule: 'vendor/smartimposter-webgpu',
    modelSource: 'scripts/forestry/smartimposter-models.ts',
  },
]
const entry = 'pgmaps-engine.js'

export function parseBuildOptions(args, requiredEnvironment = '') {
  const options = { force: false, ifReady: false, allowDirty: false, selected: new Set(), required: new Set() }
  const addEngine = (set, id) => {
    if (!ENGINES.some((engine) => engine.id === id)) throw new Error(`Unknown engine: ${id}`)
    set.add(id)
  }
  for (const id of requiredEnvironment
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean))
    addEngine(options.required, id)
  for (const arg of args) {
    if (arg === '--force') options.force = true
    else if (arg === '--if-ready') options.ifReady = true
    else if (arg === '--allow-dirty') options.allowDirty = true
    else if (arg.startsWith('--engine=')) addEngine(options.selected, arg.slice('--engine='.length))
    else if (arg.startsWith('--require=')) addEngine(options.required, arg.slice('--require='.length))
    else throw new Error(`Unknown engine build option: ${arg}`)
  }
  for (const id of options.required) {
    if (options.selected.size && !options.selected.has(id))
      throw new Error(`Required engine ${id} is excluded by --engine`)
  }
  if (options.allowDirty && options.required.size)
    throw new Error('Required engine builds must use clean source; remove --allow-dirty')
  return options
}

function readStamp(file) {
  try {
    return JSON.parse(readFileSync(file, 'utf8'))
  } catch (error) {
    if (error.code === 'ENOENT' || error instanceof SyntaxError) return null
    throw error
  }
}

export async function buildEngines({
  root = projectRoot,
  args = process.argv.slice(2),
  requiredEnvironment = process.env.PGMAPS_REQUIRED_ENGINES ?? '',
  run = execFileSync,
  log = console.log,
} = {}) {
  const options = parseBuildOptions(args, requiredEnvironment)
  const git = (cwd, ...rest) => run('git', rest, { cwd, encoding: 'utf8' }).trim()
  const failures = []
  for (const engine of ENGINES.filter((engine) => !options.selected.size || options.selected.has(engine.id))) {
    const source = join(root, engine.submodule)
    const target = join(root, 'public', 'engines', engine.id)
    const optional = options.ifReady && !options.required.has(engine.id)
    try {
      if (!existsSync(join(source, 'package.json'))) {
        const checkout = engine.checkout ?? `git submodule update --init ${engine.submodule}`
        const note = `${engine.label}: ${engine.submodule} is not checked out (${checkout}).`
        if (optional) {
          log(`${note} Skipped; the road view will say it is not built.`)
          continue
        }
        throw new Error(note)
      }
      const commit = git(source, 'rev-parse', 'HEAD')
      const dirty = git(source, 'status', '--porcelain', '--untracked-files=normal') !== ''
      if (engine.modelSource && dirty && !options.allowDirty) {
        throw new Error(
          'SmartImposter integration has uncommitted changes. Commit them or use --allow-dirty for a local preview.',
        )
      }
      const models =
        engine.modelSource &&
        run(process.execPath, ['--import', 'tsx', engine.modelSource], {
          cwd: root,
          maxBuffer: 64 * 1024 * 1024,
        })
      const modelHash = models && createHash('sha256').update(models).digest('hex')
      let artifact, expected
      if (engine.modelSource) {
        artifact = await import(pathToFileURL(join(source, 'scripts/worker-artifact.mjs')).href)
        const lock = JSON.parse(readFileSync(join(source, 'upstream.lock.json'), 'utf8'))
        run(process.env.SMARTIMPOSTER_PYTHON ?? 'python3', ['scripts/compose.py', 'verify-inputs'], {
          cwd: source,
          stdio: 'pipe',
        })
        expected = {
          expectedProfile: 'pgmaps',
          expectedModelHash: modelHash,
          expectedIntegrationCommit: commit,
          expectedInputsSha256: lock.composition.inputsSha256,
          expectedCompositionTree: lock.composition.expectedTree,
          expectedUpstreamRevision: lock.upstream.revision,
          allowDirtySource: options.allowDirty,
        }
      }
      const stamp = join(target, 'engine.json')
      const built = readStamp(stamp)
      if (
        !options.force &&
        !dirty &&
        !built?.dirty &&
        built?.commit === commit &&
        built?.modelHash === modelHash &&
        existsSync(join(target, entry))
      ) {
        try {
          if (artifact)
            await artifact.validateWorkerBundle(target, {
              ...expected,
              allowedExtraFiles: ['engine.json', 'LICENSE-PGMAPS'],
            })
          log(`${engine.label}: up to date (${commit.slice(0, 7)}${artifact ? ', bundle verified' : ''}).`)
          continue
        } catch (error) {
          log(`${engine.label}: cached bundle failed validation (${error.message}); rebuilding.`)
        }
      }
      let buildArgs = []
      if (engine.modelSource) {
        if (optional) {
          let found
          try {
            const cargo = process.env.SMARTIMPOSTER_CARGO ?? 'cargo'
            found = run(cargo, ['--version'], { cwd: source, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
          } catch {
            log(
              `${engine.label}: Rust is unavailable. Install the toolchain in ${engine.submodule}/toolchain.json. Skipped.`,
            )
            continue
          }
          // Its build accepts one release only. Another one must not stop `npm run dev`.
          const version = /^cargo (\d+\.\d+\.\d+)/.exec(found)?.[1]
          const required = readStamp(join(source, 'toolchain.json'))?.rust
          if (version && required && version !== required) {
            log(`${engine.label}: Rust ${required} is required; found ${version}. Skipped.`)
            continue
          }
        }
        const modelFile = join(source, 'target', 'pgmaps-models.json')
        mkdirSync(dirname(modelFile), { recursive: true })
        writeFileSync(modelFile, models)
        buildArgs = [
          '--',
          `--models=${modelFile}`,
          ...(options.force ? ['--force'] : []),
          ...(options.allowDirty ? ['--allow-dirty'] : []),
        ]
      } else if (!existsSync(join(source, 'node_modules'))) {
        log(`${engine.label}: installing its dependencies…`)
        run('npm', ['ci', '--no-audit', '--no-fund'], { cwd: source, stdio: 'inherit' })
      }
      log(`${engine.label}: building its worker (${commit.slice(0, 7)}${dirty ? ', with uncommitted changes' : ''})…`)
      run('npm', ['run', 'build:pgmaps-worker', ...buildArgs], { cwd: source, stdio: 'inherit' })
      const output = join(source, 'dist-pgmaps-worker')
      if (!existsSync(join(output, entry)))
        throw new Error(`${engine.label}: its build made no dist-pgmaps-worker/${entry}.`)
      if (artifact) {
        await artifact.stageWorkerBundle(output, target, expected)
        cpSync(join(root, 'LICENSE'), join(target, 'LICENSE-PGMAPS'))
      } else {
        rmSync(target, { recursive: true, force: true })
        mkdirSync(dirname(target), { recursive: true })
        cpSync(output, target, { recursive: true })
      }
      writeFileSync(
        stamp,
        `${JSON.stringify({ id: engine.id, commit, dirty, modelHash, entry, built: new Date().toISOString() }, null, 2)}\n`,
      )
      log(`${engine.label}: public/engines/${engine.id}/${entry}`)
    } catch (error) {
      failures.push(`${engine.label}: ${error.message}`)
    }
  }
  if (failures.length) throw new Error(failures.join('\n'))
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  buildEngines().catch((error) => {
    console.error(error.message)
    process.exitCode = 1
  })
}
