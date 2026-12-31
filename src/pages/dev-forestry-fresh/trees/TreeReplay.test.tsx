import { readFileSync } from 'node:fs'
import { MemoryRouter } from 'react-router-dom'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { expect, it, vi } from 'vitest'
import { provideWindowTimers } from '@/lib/testing/windowTimers'
import { TreeReplay, type TreeCase } from './TreeReplay'

provideWindowTimers()

it('selects a Quesnel crown by its original coordinates, scrubs in both directions and clears the link in Prince George', async () => {
  const example = (site: string): TreeCase =>
    JSON.parse(readFileSync(new URL(`../data/trees-${site}.json`, import.meta.url), 'utf8'))
  const q = example('q')
  const panel = (data: TreeCase, site: 'q' | 'pg') => (
    <MemoryRouter>
      <TreeReplay
        data={data}
        site={site}
        rule="all"
        landing="MID"
        onRule={vi.fn()}
        onLanding={vi.fn()}
        onTerrain={vi.fn()}
      />
    </MemoryRouter>
  )
  let view!: ReactTestRenderer
  await act(async () => {
    view = create(panel(q, 'q'))
  })
  try {
    const root = view.root
    const id = q.trees[7]
    const selected = root.findAllByType('title').find((node) => node.children[0] === id.tree_id)!
    await act(async () => selected.parent!.props.onClick())
    const links = () =>
      root
        .findAllByType('a')
        .map((a) => a.props.href)
        .filter((href) => href?.includes('crown='))
    expect(links()).toEqual([`/dev/lidar/forsite/?example=search&site=quesnel&crown=${id.x},${id.y}`])
    const zoom = root.findAllByType('button').find((node) => node.children.includes('Zoom to tree'))!
    const frame = () => root.findByProps({ role: 'img' }).props.viewBox
    expect(frame()).toBe('0 0 560 384')
    await act(async () => zoom.props.onClick())
    expect(Number(frame().split(' ')[2])).toBeLessThan(560)
    await act(async () => zoom.props.onClick())
    expect(frame()).toBe('0 0 560 384')
    const slider = root.findByProps({ 'aria-label': 'Frame' })
    const label = () => root.findByProps({ role: 'img' }).props['aria-label']
    await act(async () => slider.props.onChange({ target: { value: slider.props.max } }))
    expect(label()).toContain('103 of 103')
    await act(async () => slider.props.onChange({ target: { value: 0 } }))
    expect(label()).toContain('0 of 103')
    await act(async () => view.update(panel(example('pg'), 'pg')))
    expect(label()).toContain('0 of 120')
    expect(links()).toEqual([])
  } finally {
    await act(async () => view.unmount())
  }
})
