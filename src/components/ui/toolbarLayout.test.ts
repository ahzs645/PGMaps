import { describe, expect, it } from 'vitest'
import { toolbarLayout } from './toolbarLayout'

describe('toolbar layout', () => {
  const actions = [
    { id: 'open', iconOrder: 2 },
    { id: 'save', menuOrder: 3 },
    { id: 'clear', iconOrder: 1, menuOrder: 4 },
    { id: 'run' },
  ]
  const fit = (width: number) => toolbarLayout(actions, [100, 90, 120, 95], width, 44, 8)

  it('folds in the declared order, including the width of the menu trigger', () => {
    expect(fit(429)).toEqual({})
    expect(fit(428)).toEqual({ clear: 'icon' })
    expect(fit(353)).toEqual({ clear: 'icon' })
    expect(fit(352)).toEqual({ clear: 'icon', open: 'icon' })
    expect(fit(251)).toEqual({ clear: 'icon', open: 'icon', save: 'menu' })
    expect(fit(250)).toEqual({ clear: 'menu', open: 'icon', save: 'menu' })
    expect(fit(429)).toEqual({})
  })

  it('never hides a pinned control and skips missing actions', () => {
    expect(fit(0)).toEqual({ clear: 'menu', open: 'icon', save: 'menu' })
    expect(toolbarLayout([actions[0], actions[3]], [90, 95], 145, 36, 8)).toEqual({ open: 'icon' })
    expect(toolbarLayout([], [], 0, 44, 8)).toEqual({})
  })
})
