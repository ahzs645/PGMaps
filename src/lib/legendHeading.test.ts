import { describe, expect, it } from 'vitest'
import { legendHeading } from './legendHeading'

describe('legendHeading', () => {
  it('drops a lone heading that only says layers', () => {
    expect(legendHeading('Legend', ['Layers'])).toEqual({ title: 'Legend', grouped: false })
    expect(legendHeading('Heat & Shade Layers', ['Map layers'])).toEqual({
      title: 'Heat & Shade Layers',
      grouped: false,
    })
  })
  it('makes a lone heading that says more the title', () => {
    expect(legendHeading('Legend', ['Parks'])).toEqual({ title: 'Parks', grouped: false })
  })
  it('keeps the title for a lone list with no name', () => {
    expect(legendHeading('Legend', [''])).toEqual({ title: 'Legend', grouped: false })
  })
  it('keeps every heading where there are groups to tell apart', () => {
    expect(legendHeading('Legend', ['Parks', 'Trails'])).toEqual({ title: 'Legend', grouped: true })
    expect(legendHeading('Legend', [])).toEqual({ title: 'Legend', grouped: true })
  })
})
