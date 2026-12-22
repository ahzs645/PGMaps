import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { InterfacePreferences } from '@/components/interfaces/interfacePreference'
import type { CommandDef } from '@/components/interfaces/workspaceKit'
import { CUTBLOCK_TOOL } from '@/pages/dev-cutblock/interface/tool'
import { VOLUME_TOOL } from '@/pages/dev-forestry-volume/interface/layouts'
import { FUEL_TOOL } from '@/pages/dev-fuel-types/interface/tool'
import { THLB_TOOL } from '@/pages/dev-thlb/interface/tool'
import { ECA_TOOL } from '@/pages/eca/interface/tool'

/** What the checks read of a tool, whatever its own command and widget names. */
interface AnyTool {
  title: string
  storage: string
  file: string
  parse: (raw: unknown) => {
    id: string
    toolbar?: { quickAccess?: string[]; groups: { editor?: string; sections?: { items: string[] }[] }[] }
  }[]
  preferences: InterfacePreferences
  steps: readonly { id: string }[]
  commands: Record<string, CommandDef>
  widgets: Record<string, string>
}
const TOOLS = [CUTBLOCK_TOOL, VOLUME_TOOL, FUEL_TOOL, THLB_TOOL, ECA_TOOL] as unknown as AnyTool[]

describe.each(TOOLS.map((tool) => [tool.title, tool] as const))('%s interfaces', (_, tool) => {
  const layouts = tool.parse(JSON.parse(readFileSync('public/' + tool.file, 'utf8')))
  it('offers the ribbon first, then guided mode', () => {
    expect(layouts.map((l) => l.id)).toEqual(['ribbon', 'guided'])
    expect(tool.preferences.initialInterfaceId(layouts, '', null)).toBe('ribbon')
    expect(tool.preferences.initialInterfaceId(layouts, '', 'guided')).toBe('guided')
  })
  it('gives every step a ribbon tab, and every command and field a place', () => {
    const groups = layouts[0].toolbar!.groups
    expect(groups.flatMap((g) => g.editor ?? []).sort()).toEqual(tool.steps.map((s) => s.id).sort())
    const placed = new Set<string>([
      ...(layouts[0].toolbar!.quickAccess ?? []),
      ...groups.flatMap((g) => g.sections ?? []).flatMap((s) => s.items),
    ])
    // The steps open from their tabs, the sidebar is Guided mode's, and the switch is a widget.
    const elsewhere = new Set<string>([...tool.steps.map((s) => s.id), 'controls', 'chooseInterface'])
    const known = [...Object.keys(tool.commands), ...Object.keys(tool.widgets)]
    expect(known.filter((id) => !placed.has(id) && !elsewhere.has(id))).toEqual([])
  })
  it('gives every command its own icon', () => {
    const icons = Object.values(tool.commands).map((c) => c.icon)
    expect(new Set(icons).size).toBe(icons.length)
  })
})

it('keeps every tool in browser storage of its own', () => {
  expect(new Set(TOOLS.map((tool) => tool.storage)).size).toBe(TOOLS.length)
})
