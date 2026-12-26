import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { copyFile, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { brotliCompressSync } from 'node:zlib'
import { test } from 'node:test'
import { buildEngines, parseBuildOptions } from './build-engines.mjs'

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const integrationSource = process.env.SMARTIMPOSTER_INTEGRATION_TEST_SOURCE
  ? resolve(process.env.SMARTIMPOSTER_INTEGRATION_TEST_SOURCE)
  : join(projectRoot, 'vendor', 'smartimposter-webgpu')
const validatorSource = join(integrationSource, 'scripts', 'worker-artifact.mjs')
if (!existsSync(validatorSource)) {
  throw new Error(
    'Initialize vendor/smartimposter-webgpu, or set SMARTIMPOSTER_INTEGRATION_TEST_SOURCE to its local integration checkout before running these tests.',
  )
}

const hash = (bytes) => createHash('sha256').update(bytes).digest('hex')
const COMMIT = 'a'.repeat(40)
const COMPOSITION_COMMIT = 'b'.repeat(40)
const COMPOSITION_TREE = 'c'.repeat(40)
const UPSTREAM = 'd'.repeat(40)
const INPUTS_HASH = 'e'.repeat(64)
const VALID_WASM = Buffer.from([0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00])
const assetBytes = (magic) => Buffer.concat([Buffer.from(magic), Buffer.alloc(12)])
const args = ['--engine=smartimposter']

async function snapshot(directory, prefix = '') {
  const result = {}
  for (const item of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, item.name),
      name = prefix + item.name
    if (item.isDirectory()) Object.assign(result, await snapshot(path, name + '/'))
    else result[name] = hash(await readFile(path))
  }
  return result
}

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'pgmaps-engine-consumer-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const source = join(root, 'vendor', 'smartimposter-webgpu')
  const target = join(root, 'public', 'engines', 'smartimposter')
  await mkdir(join(source, 'scripts'), { recursive: true })
  await copyFile(validatorSource, join(source, 'scripts', 'worker-artifact.mjs'))
  await writeFile(join(source, 'package.json'), '{"name":"integration-fixture","type":"module"}\n')
  await writeFile(join(root, 'LICENSE'), 'PGMaps fixture notice\n')
  const lock = {
    composition: { inputsSha256: INPUTS_HASH, expectedTree: COMPOSITION_TREE },
    upstream: { repository: 'https://example.invalid/upstream.git', revision: UPSTREAM, tree: 'f'.repeat(40) },
    submodules: [],
  }
  await writeFile(join(source, 'upstream.lock.json'), JSON.stringify(lock))
  const artifact = await import(pathToFileURL(join(source, 'scripts', 'worker-artifact.mjs')).href)
  const state = {
    commit: COMMIT,
    dirty: false,
    cargoAvailable: true,
    cargoVersion: 'cargo fixture',
    buildCalls: 0,
    verifyCalls: 0,
    models: Buffer.from('{"models":[{"id":"spruce","height":16}]}\n'),
    logs: [],
    nextBuild: null,
    afterBuild: null,
    verifyError: null,
    modelFileBytes: null,
  }
  let bundleNumber = 0

  async function prepareBundle({ dirty = state.dirty, profile = 'pgmaps', models = state.models } = {}) {
    const directory = join(root, 'prepared', String(++bundleNumber))
    const assetVersion = COMPOSITION_COMMIT.slice(0, 12)
    const assetKey = hash(Buffer.concat([models, Buffer.from(assetVersion)]))
    const files = {
      'pgmaps-engine.js': "const CAPABILITIES = ['camera-v1', 'scene-v1'];\nexport {};\n",
      'pipelines.mjs': 'export const fixturePipelines = true\n',
      'scene.mjs': 'export const fixtureScene = true\n',
      'pkg/si_web_harness.js': 'export default async function init() {}\n',
      'pkg/si_web_harness_bg.wasm': VALID_WASM,
      'assets/key': assetKey,
      'assets/manifest.json': JSON.stringify({
        version: assetVersion,
        variants: [{ id: 'spruce', height: 16, width: 6 }],
        files: { 'plants.bin': 16, 'atlas_00.bin': 16, 'near_00.bin': 16 },
      }),
      'assets/plants.bin.br': brotliCompressSync(assetBytes('SIPL')),
      'assets/atlas_00.bin.br': brotliCompressSync(assetBytes('SIAT')),
      'assets/near_00.bin.br': brotliCompressSync(assetBytes('SINR')),
      'LICENSE-SMARTIMPOSTER': 'SmartImposter fixture notice\n',
    }
    for (const [name, content] of Object.entries(files)) {
      const path = join(directory, name)
      await mkdir(dirname(path), { recursive: true })
      await writeFile(path, content)
    }
    await artifact.writeWorkerManifest(directory, {
      profile,
      modelHash: hash(models),
      modelHashAlgorithm: 'sha256-raw-input-bytes',
      source: {
        integration: { commit: state.commit, tree: '1'.repeat(40), dirty },
        upstream: lock.upstream,
        composition: { commit: COMPOSITION_COMMIT, tree: COMPOSITION_TREE, inputsSha256: INPUTS_HASH },
        submodules: [],
      },
      toolchain: {
        node: process.version,
        rustc: 'rustc fixture',
        cargo: 'cargo fixture',
        wasmBindgen: 'wasm-bindgen 0.2.130',
        platform: process.platform,
        arch: process.arch,
        target: 'wasm32-unknown-unknown',
        features: ['pgmaps'],
      },
    })
    state.nextBuild = directory
    return directory
  }

  function run(command, commandArgs, options) {
    if (command === 'git') {
      assert.equal(options.cwd, source)
      if (commandArgs.join(' ') === 'rev-parse HEAD') return state.commit + '\n'
      if (commandArgs.join(' ') === 'status --porcelain --untracked-files=normal') {
        return state.dirty ? ' M overlay/pgmaps/scene.mjs\n' : ''
      }
    }
    if (
      command === process.execPath &&
      commandArgs.join(' ') === '--import tsx scripts/forestry/smartimposter-models.ts'
    ) {
      assert.equal(options.cwd, root)
      return state.models
    }
    if (commandArgs.join(' ') === 'scripts/compose.py verify-inputs') {
      assert.equal(options.cwd, source)
      state.verifyCalls++
      if (state.verifyError) throw state.verifyError
      return JSON.stringify({ inputsSha256: INPUTS_HASH, expectedTree: COMPOSITION_TREE })
    }
    if (commandArgs.join(' ') === '--version' && command === (process.env.SMARTIMPOSTER_CARGO ?? 'cargo')) {
      if (!state.cargoAvailable) throw new Error('Fixture Rust is unavailable')
      return state.cargoVersion + '\n'
    }
    if (command === 'npm' && commandArgs[0] === 'run' && commandArgs[1] === 'build:pgmaps-worker') {
      assert.equal(options.cwd, source)
      state.buildCalls++
      if (!state.cargoAvailable) throw new Error('Fixture Rust is unavailable')
      assert.ok(state.nextBuild, 'Prepare a real validated fixture bundle before invoking a build')
      const modelArgument = commandArgs.find((arg) => arg.startsWith('--models='))
      assert.ok(modelArgument)
      state.modelFileBytes = readFileSync(modelArgument.slice('--models='.length))
      assert.deepEqual(state.modelFileBytes, state.models)
      const output = join(source, 'dist-pgmaps-worker')
      rmSync(output, { recursive: true, force: true })
      mkdirSync(dirname(output), { recursive: true })
      cpSync(state.nextBuild, output, { recursive: true })
      state.afterBuild?.(output, commandArgs)
      return ''
    }
    throw new Error(`Unexpected subprocess in consumer test: ${command} ${commandArgs.join(' ')}`)
  }

  const build = (buildArgs = args, requiredEnvironment = '') =>
    buildEngines({
      root,
      args: buildArgs,
      requiredEnvironment,
      run,
      log: (message) => state.logs.push(message),
    })
  const validateTarget = (extra = {}) =>
    artifact.validateWorkerBundle(target, {
      expectedProfile: 'pgmaps',
      expectedModelHash: hash(state.models),
      expectedIntegrationCommit: state.commit,
      expectedInputsSha256: INPUTS_HASH,
      expectedCompositionTree: COMPOSITION_TREE,
      expectedUpstreamRevision: UPSTREAM,
      allowedExtraFiles: ['engine.json', 'LICENSE-PGMAPS'],
      ...extra,
    })
  return { root, source, target, state, artifact, prepareBundle, build, validateTarget }
}

test('valid worker is staged with notices, and its verified cache is reused', async (t) => {
  const f = await fixture(t)
  await f.prepareBundle()
  await f.build()
  assert.equal(f.state.buildCalls, 1)
  const manifest = await f.validateTarget()
  assert.equal(manifest.profile, 'pgmaps')
  assert.equal(await readFile(join(f.target, 'LICENSE-PGMAPS'), 'utf8'), 'PGMaps fixture notice\n')
  const stamp = JSON.parse(await readFile(join(f.target, 'engine.json'), 'utf8'))
  assert.equal(stamp.commit, COMMIT)
  assert.equal(stamp.modelHash, hash(f.state.models))
  assert.equal(stamp.dirty, false)
  const before = await snapshot(f.target)
  await f.build()
  assert.equal(f.state.buildCalls, 1, 'An unchanged verified output should not invoke npm build again')
  assert.equal(f.state.verifyCalls, 2, 'Source inputs must be checked even on the cache path')
  assert.deepEqual(await snapshot(f.target), before)
  assert.ok(f.state.logs.some((line) => line.includes('up to date') && line.includes('bundle verified')))
})

test('tampering with a staged worker invalidates the cache and rebuilds it', async (t) => {
  const f = await fixture(t)
  await f.prepareBundle()
  await f.build()
  await writeFile(join(f.target, 'scene.mjs'), 'tampered staged source\n')
  await f.build()
  assert.equal(f.state.buildCalls, 2)
  await f.validateTarget()
  assert.ok(f.state.logs.some((line) => line.includes('cached bundle failed validation')))
  assert.equal(await readFile(join(f.target, 'scene.mjs'), 'utf8'), 'export const fixtureScene = true\n')
})

test('changed exported model bytes force a new worker and model stamp', async (t) => {
  const f = await fixture(t)
  await f.prepareBundle()
  await f.build()
  const previous = await f.validateTarget()
  f.state.models = Buffer.from('{"models":[{"id":"spruce","height":22}]}\n')
  await f.prepareBundle()
  await f.build()
  const current = await f.validateTarget()
  assert.equal(f.state.buildCalls, 2)
  assert.notEqual(current.modelHash, previous.modelHash)
  assert.notEqual(current.assetKey, previous.assetKey)
  const stamp = JSON.parse(await readFile(join(f.target, 'engine.json'), 'utf8'))
  assert.equal(stamp.modelHash, hash(f.state.models))
  assert.deepEqual(f.state.modelFileBytes, f.state.models)
})

test('--force bypasses the consumer cache and is forwarded to the worker builder', async (t) => {
  const f = await fixture(t)
  await f.prepareBundle()
  await f.build()
  f.state.afterBuild = (_output, commandArgs) => assert.ok(commandArgs.includes('--force'))
  await f.build([...args, '--force'])
  assert.equal(f.state.buildCalls, 2)
  await f.validateTarget()
})

test('rejected new build preserves every byte of the previously staged worker', async (t) => {
  const f = await fixture(t)
  await f.prepareBundle()
  await f.build()
  const before = await snapshot(f.target)
  f.state.models = Buffer.from('{"models":[{"id":"spruce","height":23}]}\n')
  await f.prepareBundle()
  f.state.afterBuild = (output) => writeFileSync(join(output, 'scene.mjs'), 'corrupt new build\n')
  await assert.rejects(f.build(), /Worker file checksum mismatch: scene\.mjs/)
  assert.equal(f.state.buildCalls, 2)
  assert.deepEqual(await snapshot(f.target), before)
})

test('Field can recursively initialize submodules without Worldgen and web builds request its explicit checkout', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'pgmaps-field-checkout-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const git = (...args) => execFileSync('git', ['-c', 'protocol.allow=never', ...args], { cwd: root, stdio: 'pipe' })
  git('init', '--quiet')
  await copyFile(join(projectRoot, '.gitmodules'), join(root, '.gitmodules'))
  // Only the Worldgen gitlink is in this index. Any attempt to fetch it fails offline.
  git('add', '.gitmodules')
  git('update-index', '--add', '--cacheinfo', `160000,${COMMIT},vendor/threejs-worldgen`)
  git('submodule', 'update', '--init', '--recursive')
  assert.equal(existsSync(join(root, 'vendor/threejs-worldgen/.git')), false)
  await assert.rejects(
    buildEngines({ root, args: ['--if-ready', '--engine=worldgen'], requiredEnvironment: 'worldgen' }),
    /npm run worldgen:checkout/,
  )
})

test('--require overrides --if-ready for missing checkouts and unavailable Rust', async (t) => {
  const f = await fixture(t)
  const packageFile = join(f.source, 'package.json')
  const packageBytes = await readFile(packageFile)
  await rm(packageFile)
  await f.build([...args, '--if-ready'])
  assert.equal(f.state.buildCalls, 0)
  assert.ok(f.state.logs.some((line) => line.includes('not checked out') && line.includes('Skipped')))
  await assert.rejects(f.build([...args, '--if-ready', '--require=smartimposter']), /not checked out/)
  await assert.rejects(f.build([...args, '--if-ready'], 'smartimposter'), /not checked out/)
  await writeFile(packageFile, packageBytes)
  await f.prepareBundle()
  f.state.cargoAvailable = false
  await f.build([...args, '--if-ready'])
  assert.equal(f.state.buildCalls, 0)
  assert.ok(f.state.logs.some((line) => line.includes('Rust is unavailable') && line.includes('Skipped')))
  await assert.rejects(f.build([...args, '--if-ready', '--require=smartimposter']), /Fixture Rust is unavailable/)
})

test('--if-ready skips a Rust release the engine does not build with, and --require does not', async (t) => {
  const f = await fixture(t)
  await writeFile(join(f.source, 'toolchain.json'), '{"rust":"1.100.1"}\n')
  await f.prepareBundle()
  f.state.cargoVersion = 'cargo 1.100.0 (3acc79c0c 2026-11-05) (Homebrew)'
  await f.build([...args, '--if-ready'])
  assert.equal(f.state.buildCalls, 0)
  assert.ok(f.state.logs.some((line) => line.includes('Rust 1.100.1 is required; found 1.100.0. Skipped.')))
  await f.build([...args, '--if-ready', '--require=smartimposter'])
  assert.equal(f.state.buildCalls, 1)
  await f.prepareBundle()
  f.state.cargoVersion = 'cargo 1.100.1 (0123456789 2026-12-01)'
  await f.build([...args, '--if-ready', '--force'])
  assert.equal(f.state.buildCalls, 2)
})

test('dirty integration sources never silently reuse or become a clean cache', async (t) => {
  const f = await fixture(t)
  await f.prepareBundle()
  await f.build()
  const cleanSnapshot = await snapshot(f.target)
  f.state.dirty = true
  await assert.rejects(f.build(), /uncommitted changes/)
  assert.equal(f.state.buildCalls, 1)
  assert.deepEqual(await snapshot(f.target), cleanSnapshot)
  await f.prepareBundle()
  await f.build([...args, '--allow-dirty'])
  assert.equal(f.state.buildCalls, 2)
  const dirty = await f.validateTarget({ allowDirtySource: true })
  assert.equal(dirty.source.integration.dirty, true)
  await assert.rejects(f.validateTarget(), /dirty integration checkout/)
  await f.build([...args, '--allow-dirty'])
  assert.equal(f.state.buildCalls, 3, 'An explicit dirty preview must rebuild on the next invocation')
  f.state.dirty = false
  await f.prepareBundle()
  await f.build()
  assert.equal(f.state.buildCalls, 4, 'A clean checkout cannot reuse a prior dirty preview')
  const cleaned = await f.validateTarget()
  assert.equal(cleaned.source.integration.dirty, false)
  assert.equal(JSON.parse(await readFile(join(f.target, 'engine.json'), 'utf8')).dirty, false)
})

test('a stale integration input preflight blocks cache reuse without replacing the old target', async (t) => {
  const f = await fixture(t)
  await f.prepareBundle()
  await f.build()
  const before = await snapshot(f.target)
  f.state.verifyError = new Error('Overlay inputs differ from upstream.lock.json')
  await assert.rejects(f.build(), /Overlay inputs differ/)
  assert.equal(f.state.buildCalls, 1)
  assert.deepEqual(await snapshot(f.target), before)
})

test('required engine options reject excluded engines and dirty release sources', () => {
  assert.throws(
    () => parseBuildOptions(['--engine=nanite', '--require=smartimposter']),
    /Required engine smartimposter is excluded/,
  )
  assert.throws(() => parseBuildOptions(['--allow-dirty', '--require=smartimposter']), /must use clean source/)
  assert.throws(() => parseBuildOptions(['--engine=unknown']), /Unknown engine/)
  const selected = parseBuildOptions(['--engine=smartimposter', '--if-ready'], 'smartimposter')
  assert.ok(selected.required.has('smartimposter'))
  assert.ok(selected.ifReady)
})
