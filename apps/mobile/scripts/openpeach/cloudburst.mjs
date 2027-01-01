import { env } from 'node:process'
import { log } from 'node:console'
import assert from 'node:assert/strict'
import { resolve, join } from 'node:path'
if (!env.OP) throw Error('Set OP to the checkout of Indosaram/openpeach in README.md')
const app = resolve(import.meta.dir, '../..')
const op = resolve(env.OP)
const react = await import(join(op, 'node_modules/react/index.js'))
const load = (file) => import(join(op, 'packages/react-native/src', file + '.ts'))
globalThis.openPeachRN = await load('index')
globalThis.__DEV__ = false
const { renderRoot } = await load('reconciler')
const { layoutReactNativeScene } = await load('rn-layout')
const { DEVICE_PRESETS } = await import(join(op, 'packages/core/src/device-presets.ts'))
const { bundleResolvedReactNativeProject, resolveReactNativeProject } = await load('project-resolver')
const aliases = Object.fromEntries(
  [
    '@expo/ui',
    'expo-symbols',
    'react-native-safe-area-context',
    './TerrainDOM',
    '../components/native/Sheet',
    '../components/native/Progress',
    '../components/theme',
    './theme',
    '../theme',
    './Glass',
    './native/MapEntry',
    './haptics',
    '../dev/usePreview',
  ].map((k) => [k, join(import.meta.dir, 'cloudburst-host.jsx')]),
)
aliases['react-native'] = join(import.meta.dir, 'cloudburst-rn.mjs')
aliases['@/lib/cloudburst/model'] = resolve(app, '../../src/lib/cloudburst/model.ts')
const entryPath = join(app, 'src/cloudburst/Cloudburst.tsx')
for (const preset of ['iphone-17-pro', 'pixel-9']) {
  const device = DEVICE_PRESETS[preset]
  const platform = device.os
  const project = resolveReactNativeProject(app, { platform })
  const bundle = await bundleResolvedReactNativeProject({ ...project, entryPath }, { platform, aliases })
  assert.deepEqual(bundle.diagnostics, [])
  const { Cloudburst } = await bundle.loadModule()

  let closed = false
  const element = react.createElement(Cloudburst, { close: () => (closed = true), fix: { lat: 49, lon: -123 } })
  const errors = []
  const root = renderRoot(element, {
    onUncaughtError: (e) => errors.push(e),
    onCaughtError: (e) => errors.push(e),
    onRecoverableError: (e) => errors.push(e),
  })
  const all = (n) => [n, ...(n.children ?? []).flatMap(all)]
  const nodes = () => all(root.getSceneTree())
  const button = (id) => nodes().find((n) => n.testID === id || n.accessibilityLabel === id)
  const press = (id) => {
    const node = button(id)
    assert.ok(node?.onPress, 'Missing control ' + id)
    root.flushSync(() => node.onPress())
    root.render(element)
  }
  const props = () => globalThis.terrainProps
  assert.equal(props().options.tool, 'burst')
  for (const tool of ['pour', 'soak', 'burst']) {
    press('cloud-' + tool)
    assert.equal(props().options.tool, tool)
  }
  press('Map settings')
  for (const label of [
    'Place labels',
    'Peak labels',
    'Water labels',
    'Streets',
    'Land use',
    'Animate water',
    'Use feet',
  ])
    press(label)
  assert.deepEqual(props().options, {
    tool: 'burst',
    unit: 'ft',
    places: false,
    peaks: false,
    water: false,
    streets: false,
    land: true,
    motion: false,
  })
  press('Face north')
  assert.equal(props().request.action, 'north')
  for (const action of ['in', 'out']) {
    press('Map settings')
    press('Zoom ' + action)
    assert.equal(props().request.action, action)
  }
  press('Gallery')
  assert.equal(nodes().filter((n) => n.testID?.startsWith('cloud-place-')).length, 21)
  root.flushSync(() => globalThis.gallerySearch.onChange('53.9, -122.8'))
  root.render(element)
  press('cloud-place-0')
  assert.equal(props().request.action.lon, -122.8)
  press('Gallery')
  press('cloud-place-1')
  assert.equal(props().request.action.zoom, 16.09)
  press('Gallery')
  press('cloud-locate')
  assert.equal(props().request.action.lat, 49)
  const location = props().request.action
  await props().report({ error: 'Could not load terrain.', loading: false })
  root.render(element)
  press('Retry')
  assert.equal(props().request.action, 'retry')
  await props().report({
    reading: { view: location, volume: 57, remaining: 0.55, min: 100, max: 240, detail: true },
    loading: false,
  })
  root.render(element)
  const layout = layoutReactNativeScene(root.getSceneTree(), device)
  press('cloud-drain')
  assert.equal(props().request.action, 'drain')
  press('Return to Maps')
  assert.ok(closed)
  const frame = (id) => all(layout).find((n) => n.testID === id).modelRect
  const controls = ['cloud-burst', 'cloud-pour', 'cloud-soak', 'cloud-drain'].map(frame)
  for (const rect of controls) {
    assert.ok(
      rect.width >= 44 &&
        rect.height >= 44 &&
        rect.x >= 0 &&
        rect.y >= 0 &&
        rect.x + rect.width <= device.width &&
        rect.y + rect.height <= device.height,
    )
  }
  for (const i of [0, 1]) assert.ok(controls[i].x + controls[i].width <= controls[i + 1].x)
  assert.ok(frame('terrain').height > device.height / 2)
  log(device.shortLabel, 'Cloudburst controls passed', controls)
  root.unmount()
  assert.deepEqual(errors, [])
}
