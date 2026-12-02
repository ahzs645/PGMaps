import { describe, expect, it } from 'vitest'
import layouts from '../../../../public/timber-volume-layouts.json'
import { volumeCommands } from './commands'
import { parseVolumeLayouts } from './layouts'

describe('timber volume interfaces', () => {
  it('reads every layout in the file', () => {
    expect(parseVolumeLayouts(layouts).map((l) => l.id)).toEqual(['ribbon', 'guided'])
  })
  it('gives every command its own icon', () => {
    const icons = Object.values(volumeCommands).map((c) => c.icon)
    expect(new Set(icons).size).toBe(icons.length)
  })
})
