import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { inertProps } from './inertProps'

describe('inertProps', () => {
  it('writes the inert attribute under the installed React', () => {
    expect(renderToStaticMarkup(<div {...inertProps(true)} />)).toMatch(/<div inert(="")?>/)
  })

  it('writes nothing while off', () => {
    expect(renderToStaticMarkup(<div {...inertProps(false)} />)).toBe('<div></div>')
  })
})
