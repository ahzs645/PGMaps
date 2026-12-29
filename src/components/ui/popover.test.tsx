// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it } from 'vitest'
import { Popover, PopoverContent, PopoverTrigger } from './popover'

afterEach(() => document.body.replaceChildren())

it('leaves room round what is in a popover, unless it asks for less', () => {
  const host = document.body.appendChild(document.createElement('div'))
  const root = createRoot(host)
  const classes = (className?: string) => {
    act(() =>
      root.render(
        <Popover open>
          <PopoverTrigger>View</PopoverTrigger>
          <PopoverContent className={className} data-testid="panel">
            Light
          </PopoverContent>
        </Popover>,
      ),
    )
    return document.querySelector('[data-testid="panel"]')!.className.split(' ')
  }
  expect(classes('w-80')).toContain('p-3')
  expect(classes('p-1')).toContain('p-1')
  expect(classes('p-1')).not.toContain('p-3')
  act(() => root.unmount())
})
