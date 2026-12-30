import { describe, expect, it, vi } from 'vitest'
import { createBcDataResolver, DESKTOP_BRIDGE_VERSION } from './desktop/contract'
import { dataUrl, withBase } from './dataUrl'

// BASE_URL is '/' under vitest, so these assert the pass-through behaviour that
// keeps the default deploy byte-identical.
describe('withBase', () => {
  it('leaves root-relative paths alone when the app is served from /', () => {
    expect(withBase('/data/monitors.csv')).toBe('/data/monitors.csv')
  })

  it('routes only named public files to Desktop and honours explicit overrides', () => {
    const file = '/data/citypg/test.geojson'
    const normal = withBase(file)
    try {
      vi.stubGlobal('pgmapsDesktop', {
        version: DESKTOP_BRIDGE_VERSION,
        bcDataUrl: createBcDataResolver(['citypg/test.geojson']),
      })
      vi.stubEnv('VITE_DATA_HOSTS_LOCAL', '0')
      vi.stubEnv('VITE_DATA_HOSTS', '')
      expect(withBase(file)).toBe('pgmaps://bcdatamapper' + file)
      expect(withBase(withBase(file))).toBe(withBase(file))
      expect(withBase(file, [])).toBe(file)
      expect(withBase(file + '?v=1')).not.toMatch(/^pgmaps:/)
      expect(withBase('/data/projects/index.json')).toBe('/data/projects/index.json')
      vi.stubEnv('VITE_DATA_HOSTS_LOCAL', '1')
      expect(withBase(file)).toBe(normal)
    } finally {
      vi.unstubAllGlobals()
      vi.unstubAllEnvs()
    }
    expect(withBase(file)).toBe(normal)
  })

  it('never rewrites absolute URLs', () => {
    expect(withBase('https://example.com/a.json')).toBe('https://example.com/a.json')
    expect(withBase('//cdn.example.com/a.json')).toBe('//cdn.example.com/a.json')
    expect(withBase('blob:abc')).toBe('blob:abc')
    expect(withBase('data:application/json,{}')).toBe('data:application/json,{}')
  })

  it('sends a folder listed in the data-hosts config to its host', () => {
    const hosts = [{ name: 'bcdatamapper', baseUrl: 'https://data.example.org/data', folders: ['census'] }]
    expect(withBase('/data/census/catalog.json', hosts)).toBe('https://data.example.org/data/census/catalog.json')
    expect(withBase('/data/projects/index.json', hosts)).toBe('/data/projects/index.json')
  })

  it('never rewrites already-relative paths', () => {
    expect(withBase('data/monitors.csv')).toBe('data/monitors.csv')
    expect(withBase('./a.json')).toBe('./a.json')
  })
})

// `projects` is app-owned, so no data host can take it and these stay local.
describe('dataUrl', () => {
  it('joins segments under /data', () => {
    expect(dataUrl('projects', 'index.json')).toBe('/data/projects/index.json')
  })

  it('tolerates leading and trailing slashes on segments', () => {
    expect(dataUrl('/projects/', '/index.json')).toBe('/data/projects/index.json')
  })

  it('drops empty segments', () => {
    expect(dataUrl('projects', '', 'index.json')).toBe('/data/projects/index.json')
  })
})
