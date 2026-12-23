import { existsSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { editorSteps } from './steps'
import { EDITOR_TOOL, editorCommands } from './tool'

const layouts = EDITOR_TOOL.parse(JSON.parse(readFileSync('public/' + EDITOR_TOOL.file, 'utf8')))

describe('campus editor interfaces', () => {
  it('offers the four of road design, the ribbon first', () => {
    expect(layouts.map((l) => l.name)).toEqual(['Ribbon', 'Guided map', 'Guided mode', 'Dashboard'])
    expect(EDITOR_TOOL.preferences.initialInterfaceId(layouts, '', null)).toBe('ribbon')
    for (const { preview } of layouts) expect(existsSync('public/interface-previews/' + preview), preview).toBe(true)
  })
  it('gives every step a ribbon tab and a place in the guide, and every command a button', () => {
    const [ribbon, guide] = layouts.map((l) => l.toolbar?.groups ?? [])
    expect(ribbon.flatMap((g) => g.editor ?? [])).toEqual([...editorSteps])
    expect(guide.flatMap((g) => g.commands ?? [])).toEqual(expect.arrayContaining([...editorSteps]))
    const placed = new Set<string>(ribbon.flatMap((g) => g.sections ?? []).flatMap((s) => s.items))
    // The steps open from their tabs, the sidebar is Guided mode's, and the switch is a widget.
    const elsewhere = new Set<string>([...editorSteps, 'controls', 'chooseInterface'])
    expect(Object.keys(editorCommands).filter((id) => !placed.has(id) && !elsewhere.has(id))).toEqual([])
  })
  it('gives every command its own icon', () => {
    const icons = Object.values(editorCommands).map((c) => c.icon)
    expect(new Set(icons).size).toBe(icons.length)
  })
})
