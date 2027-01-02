/** Test support: a file layer's row with the real scene state around it, as the explorer composes them. */
import { act, create } from 'react-test-renderer'
import { onTestFinished, vi } from 'vitest'
import type { ReactNode } from 'react'
import { LayerBranch, LayerEye } from '@/components/map-layers/LayerTree'
import type { Cloud } from '../cloud'
import { useSceneExtras, type SceneExtras } from '../extras/useSceneExtras'
import { useScene, type SceneController } from '../useScene'

export const plot: Cloud = {
  id: 'p',
  label: 'Plot',
  origin: [500000, 5970000],
  crs: 32610,
  size: 50,
  sourceCount: 2,
  source: 'test',
  ids: Uint32Array.of(0, 1),
  positions: Float32Array.of(5, 25, 0, 25, 25, 30),
  heightRange: [0, 30],
  models: [{ id: 'source', label: 'Source', instance: new Int32Array(2) }],
}

/** Holds the current state where a test can read it. */
const State = (_: { extras: SceneExtras }) => null

export async function renderLayer(
  row: (c: SceneController, extras: SceneExtras) => ReactNode,
  fileLabel: string,
  hash = '',
) {
  Object.assign(window, {
    matchMedia: () => ({ matches: false, addEventListener: () => undefined, removeEventListener: () => undefined }),
  })
  vi.stubGlobal('requestAnimationFrame', (run: () => void) => setTimeout(run, 0))
  vi.stubGlobal('cancelAnimationFrame', clearTimeout)
  // The layers' own code is a separate chunk, which can outlast a short wait the first time.
  await Promise.all([import('./parts'), import('../acquisition/parts')])
  function Host() {
    const c = useScene(plot, hash)
    const extras = useSceneExtras(plot, hash)
    return (
      <>
        <State extras={extras} />
        {row(c, extras)}
        {extras.shown.map((extra) => (
          <div key={extra.key}>{extra.legend}</div>
        ))}
        {extras.inspection}
      </>
    )
  }
  let renderer!: ReturnType<typeof create>
  await act(async () => {
    renderer = create(<Host />)
  })
  onTestFinished(() => {
    act(() => renderer.unmount())
  })
  const { root } = renderer
  const label = (name: string) => root.findAllByProps({ 'aria-label': name }).find((n) => typeof n.type === 'string')
  const button = (name: string) =>
    root.findAllByType('button').find((b) => b.props['aria-label'] === name || b.children.includes(name))
  const settle = () => act(async () => new Promise((done) => setTimeout(done, 20)))
  const press = async (name: string) => {
    const found = button(name)
    if (!found) throw Error('No button ' + name)
    await act(async () => found.props.onClick?.({}))
    await settle()
  }
  return {
    root,
    label,
    button,
    press,
    act: async (change: () => void) => {
      await act(async () => change())
      await settle()
    },
    fold: () => act(async () => root.findAllByType(LayerBranch)[0].props.toggle()),
    eye: () => act(async () => root.findAllByType(LayerEye)[0].props.onToggle()),
    open: () => !!root.findAllByType(LayerBranch)[0].props.open,
    load: async (data: unknown, size = 100) => {
      const text = typeof data === 'string' ? data : JSON.stringify(data)
      await act(async () =>
        label(fileLabel)!.props.onChange({ target: { files: [{ size, text: async () => text }], value: 'x' } }),
      )
      await settle()
    },
    text: () => JSON.stringify(renderer.toJSON()),
    extras: () => root.findByType(State).props.extras as SceneExtras,
  }
}
