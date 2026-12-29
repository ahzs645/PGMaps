import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { reviewCommands } from './commands'
import { parseReviewLayouts } from './layouts'

describe('legal review interfaces', () => {
  it('reads every interface in the served layout file', () => {
    const layouts = parseReviewLayouts(JSON.parse(readFileSync('public/legal-review-layouts.json', 'utf8')))
    expect(layouts.map((l) => l.id)).toEqual(['guided', 'ribbon'])
    const ribbon = layouts.find((l) => l.id === 'ribbon')!
    expect(ribbon.toolbar?.groups.filter((g) => g.editor).map((g) => g.editor)).toEqual(['cases', 'review', 'releases'])
  })

  it('gives every command an icon of its own', () => {
    const icons = Object.values(reviewCommands).map((c) => c.icon)
    expect(new Set(icons).size).toBe(icons.length)
  })
})
