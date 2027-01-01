import { expect, it } from 'vitest'
import { panelTarget, studioPanels } from './panels'

it('keeps supported views and selects a compatible view for direct tool links', () => {
  const target = (query: string) => panelTarget(new URLSearchParams(query))
  expect(target('tool=drainage')).toEqual({ view: 'landform', panel: 'drainage' })
  expect(target('view=street&tool=sun')).toEqual({ view: 'plan', panel: 'sun' })
  expect(target('view=scan&tool=sun')).toEqual({ view: 'scan', panel: 'sun' })
  expect(target('view=street&tool=delete')).toEqual({ view: 'street', panel: undefined })
  expect(new Set(studioPanels.map(({ key }) => key)).size).toBe(studioPanels.length)
})
