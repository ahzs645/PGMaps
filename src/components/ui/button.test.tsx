import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { Button, iconButtonSize } from './button'
import { ToolbarPopover } from './toolbar-popover'

describe('action sizes', () => {
  it.each([
    ['2xs', 6],
    ['xs', 7],
    ['field', 8],
    ['sm', 9],
    ['default', 10],
    ['lg', 11],
  ] as const)('pairs %s with a square of the same height', (size, height) => {
    const caption = renderToStaticMarkup(<Button size={size}>Add</Button>)
    const icon = renderToStaticMarkup(<Button size={iconButtonSize[size]} aria-label="Add" />)
    expect(caption).toContain(`h-${height}`)
    if (!icon.includes(`size-${height}`)) {
      expect(icon).toContain(`h-${height}`)
      expect(icon.includes(`w-${height}`) || icon.includes('aspect-square')).toBe(true)
    }
  })

  it('keeps link semantics and sets touch minimums without leaking component props', () => {
    const html = renderToStaticMarkup(
      <Button asChild size="field" touchSize="lg">
        <a href="/projects">Projects</a>
      </Button>,
    )
    expect(html).toMatch(/^<a /)
    expect(html).toContain('h-8')
    expect(html).toContain('touch:min-h-11 touch:min-w-11')
    expect(html).not.toMatch(/touchsize/i)
  })

  it('keeps the same popover label and target height with or without a caption', () => {
    for (const caption of ['Layers', undefined]) {
      const html = renderToStaticMarkup(
        <ToolbarPopover label="Map layers" buttonSize="field" touchSize="default" icon={<svg />} caption={caption}>
          Layer options
        </ToolbarPopover>,
      )
      expect(html).toContain('aria-label="Map layers"')
      expect(html).toContain('h-8')
      expect(html).toContain('touch:min-h-10')
      expect(html.includes('aspect-square')).toBe(!caption)
    }
  })
})
