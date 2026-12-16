import { describe, expect, it } from 'vitest'
import { readTraceDeployment } from './deployment'

describe('readTraceDeployment', () => {
  it("keeps PGMaps' Dev Library when nothing is set", () => {
    expect(readTraceDeployment({})).toEqual({ back: '/dev' })
  })

  it('drops the back arrow when the variable is empty', () => {
    expect(readTraceDeployment({ VITE_TRACE_BACK_URL: '' })).toEqual({ back: null })
    expect(readTraceDeployment({ VITE_TRACE_BACK_URL: '  ' })).toEqual({ back: null })
  })

  it('accepts a route or an https URL', () => {
    expect(readTraceDeployment({ VITE_TRACE_BACK_URL: '/tools' })).toEqual({ back: '/tools' })
    expect(readTraceDeployment({ VITE_TRACE_BACK_URL: 'https://example.org/' })).toEqual({
      back: 'https://example.org/',
    })
  })

  it('refuses anything else', () => {
    expect(() => readTraceDeployment({ VITE_TRACE_BACK_URL: 'http://example.org' })).toThrow(/VITE_TRACE_BACK_URL/)
    expect(() => readTraceDeployment({ VITE_TRACE_BACK_URL: 'tools' })).toThrow(/VITE_TRACE_BACK_URL/)
  })
})
