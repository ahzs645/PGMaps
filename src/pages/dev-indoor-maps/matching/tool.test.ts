import { existsSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { MATCH_TOOL, matchCommands } from './tool'

const layouts = MATCH_TOOL.parse(JSON.parse(readFileSync('public/' + MATCH_TOOL.file, 'utf8')))

describe('photo matching interfaces', () => {
  it('opens in the ribbon, and has a picture of each', () => {
    expect(layouts.map((l) => l.name)).toEqual(['Ribbon', 'Guided mode'])
    expect(MATCH_TOOL.preferences.initialInterfaceId(layouts, '', null)).toBe('ribbon')
    for (const { preview } of layouts) expect(existsSync('public/interface-previews/' + preview), preview).toBe(true)
  })
  it('gives every step a ribbon tab, and every command a button', () => {
    const groups = layouts[0].toolbar?.groups ?? []
    const steps = MATCH_TOOL.steps.map(({ id }) => id)
    expect(groups.flatMap((g) => g.editor ?? [])).toEqual(steps)
    const placed = new Set<string>(groups.flatMap((g) => g.sections ?? []).flatMap((s) => s.items))
    // The steps open from their tabs, the sidebar is Guided mode's, and the switch is a widget.
    const elsewhere = new Set<string>([...steps, 'controls', 'chooseInterface'])
    expect(Object.keys(matchCommands).filter((id) => !placed.has(id) && !elsewhere.has(id))).toEqual([])
  })
  it('gives every command its own icon', () => {
    const icons = Object.values(matchCommands).map((c) => c.icon)
    expect(new Set(icons).size).toBe(icons.length)
  })
  it('reads its layout file from the network first', () => {
    expect(readFileSync('public/sw.js', 'utf8')).toContain('/' + MATCH_TOOL.file)
  })
})
