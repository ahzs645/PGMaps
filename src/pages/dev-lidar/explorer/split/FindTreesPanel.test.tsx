import { act, create, type ReactTestInstance } from 'react-test-renderer'
import { beforeEach, expect, it, onTestFinished, vi } from 'vitest'
import { Slider } from '@/components/ui/slider'
import { provideWindowTimers } from '@/lib/testing/windowTimers'
import type { Cloud } from '../cloud'
import { useScene, type SceneController } from '../useScene'
import { validateViewCode } from '../overview/share/shareView'
import { FOUND } from './found'
import { FindTreesPanel } from './FindTreesPanel'
import type { SplitReply, SplitRequest } from './split.worker'
import { splitTrees } from './trees'

const workers: { request?: SplitRequest; reply(data: SplitReply): void; stopped: boolean }[] = []
vi.mock('./split.worker?worker&inline', () => ({
  default: class {
    onmessage?: (e: { data: SplitReply }) => void
    request?: SplitRequest
    stopped = false
    constructor() {
      workers.push(this)
    }
    postMessage(request: SplitRequest) {
      this.request = request
    }
    terminate() {
      this.stopped = true
    }
    reply(data: SplitReply) {
      this.onmessage?.({ data })
    }
  },
}))
provideWindowTimers()
// What the (i) asks of a browser. It asks again as it unmounts, so these stay for the whole file.
Object.assign(window, { matchMedia: () => ({ matches: true, addEventListener() {}, removeEventListener() {} }) })
vi.stubGlobal('requestAnimationFrame', () => 0)
vi.stubGlobal('cancelAnimationFrame', () => undefined)
beforeEach(() => void (workers.length = 0))

/** Two columns of returns, 8 m apart. */
const positions = Float32Array.from({ length: 120 }, (_, i) =>
  i % 3 === 0 ? (i < 60 ? 1 : 9) : i % 3 === 1 ? 5 : 2 + (Math.floor(i / 3) % 20) / 2,
)
const text = (node: ReactTestInstance | string): string =>
  typeof node === 'string' ? node : node.children.map(text).join('')

async function render(overrides: Partial<Cloud> = {}, hash = '') {
  const cloud: Cloud = {
    id: 'plot',
    label: 'Plot',
    crs: 3157,
    size: 10,
    sourceCount: 40,
    source: 'fixture',
    ids: Uint32Array.from({ length: 40 }, (_, i) => i),
    origin: [0, 0],
    heightRange: [0, 12],
    positions,
    models: [{ id: 'sat', label: 'A', instance: new Int32Array(40).fill(1) }],
    ...overrides,
  }
  let scene!: SceneController
  const report = vi.fn((c: SceneController) => void (scene = c))
  function Host() {
    const c = useScene(cloud, hash)
    report(c)
    return <FindTreesPanel trees={c.trees} onClose={() => undefined} />
  }
  let view!: ReturnType<typeof create>
  await act(async () => void (view = create(<Host />)))
  onTestFinished(() => {
    act(() => view.unmount())
  })
  const button = (name: string) => view.root.findAll((node) => node.type === 'button' && text(node) === name)[0]
  return {
    scene: () => report.mock.lastCall![0] ?? scene,
    button,
    press: (name: string) => act(async () => button(name).props.onClick({ defaultPrevented: false })),
    shown: () => text(view.root),
    slide: (label: string, value: number) =>
      act(async () => {
        const slider = view.root.findAllByType(Slider).find((node) => node.props.thumbLabels[0] === label)!
        slider.props.onValueChange([value])
        slider.props.onValueCommit([value])
      }),
    finish: () =>
      act(async () => {
        const worker = workers.at(-1)!
        const { positions, search } = worker.request!
        worker.reply({ split: splitTrees(positions, null, search, search.spot ?? undefined) })
      }),
  }
}

it('splits the whole plot, colours the trees, and goes back to the model it had', async () => {
  const { scene, press, finish, shown, button } = await render()
  await press('Find trees')
  expect(shown()).toContain('Looking for trees…')
  expect(workers[0].request).toMatchObject({ elevations: false, search: { spot: null } })
  await finish()
  expect(scene()).toMatchObject({ s: { model: FOUND, attribute: 'instance' }, model: { id: FOUND } })
  expect(scene().cloud.models.map(({ id }) => id)).toEqual(['sat', FOUND])
  expect(new Set(scene().model.instance)).toEqual(new Set([1, 2]))
  expect(shown()).toContain('2 trees')
  expect(workers[0].stopped).toBe(true)
  expect(scene().share()).toContain('&trees=all,1,3')
  // Whoever opens the link has the plot without them.
  const code = scene().share()
  expect(code).toContain('&model=sat&color=instance')
  expect(validateViewCode(scene().opened, code)).toEqual({ hash: code })
  await press('Remove trees')
  expect(scene()).toMatchObject({ s: { model: 'sat' }, model: { id: 'sat' } })
  expect(scene().cloud).toBe(scene().opened)
  expect(scene().share()).not.toContain('trees=')
  expect(button('Find trees')).toBeDefined()
})

it('waits for a click, then follows its settings there and drops what it no longer needs', async () => {
  const { scene, press, slide, finish, shown } = await render()
  await press('Around a click')
  await slide('Radius', 6)
  expect(workers).toHaveLength(0)
  expect(scene().trees.ring).toBeNull()
  await act(async () => scene().trees.around([1, 5, 8]))
  expect(workers[0].request?.search.spot).toEqual({ x: 1, y: 5, radius: 6 })
  await slide('Lowest tree', 4)
  expect(workers[0].stopped).toBe(true)
  await finish()
  expect(shown()).toContain('1 tree ·')
  expect(scene().trees.ring).toHaveLength(49)
})

it('tells what went wrong, and keeps the trees that were there', async () => {
  const { scene, press, slide, finish, shown } = await render()
  await press('Find trees')
  await finish()
  await slide('Crown width', 2)
  await act(async () => workers[1].reply({ error: 'This area is too large to split at once.' }))
  expect(shown()).toContain('This area is too large')
  expect(scene().model.id).toBe(FOUND)
})

it('splits a file without tree IDs, whose Z is an elevation', async () => {
  const local = { segments: false, normalized: false } as Cloud['local']
  const { scene, press, finish } = await render({
    local,
    models: [{ id: 'source', label: 'Source', instance: new Int32Array(40).fill(-1) }],
  })
  await press('Find trees')
  expect(workers[0].request?.elevations).toBe(true)
  await finish()
  expect(scene().cloud.models.map(({ id }) => id)).toEqual([FOUND])
  const code = scene().share()
  expect(validateViewCode(scene().opened, code)).toEqual({ hash: code })
  await press('Remove trees')
  expect(scene().s).toMatchObject({ model: 'source', attribute: 'height' })
})

it('repeats the search of a link', async () => {
  const { scene, finish } = await render({}, '#trees=9,5,5,1,3')
  await finish()
  expect(scene().model.id).toBe(FOUND)
  expect(scene().trees.split?.trees).toMatchObject([{ x: 9, y: 5 }])
})
