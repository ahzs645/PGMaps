import { describe, expect, it } from 'vitest'
import { ANALYSIS_MODES } from './analysisWorkflows'
import { LIDAR_TOOLS, resolveLidarRoute, toolPath } from './workspaceTools'

describe('focused LiDAR routes', () => {
  it('keeps only the supported DEM handoffs on the terrain route', () => {
    const path = '/dev/lidar/terrain/'
    expect(resolveLidarRoute(path, '?source=restoration').canonical).toBe(path + '?source=restoration')
    expect(resolveLidarRoute(path, '?source=import&unrelated=1').canonical).toBe(path + '?source=import')
    expect(resolveLidarRoute(path, '?source=other').canonical).toBe(path)
  })
  it('assigns every existing analysis to exactly one workspace', () => {
    const modes = LIDAR_TOOLS.flatMap((t) => t.modes)
    expect([...modes].sort()).toEqual(ANALYSIS_MODES.map((m) => m.id).sort())
    expect(new Set(modes).size).toBe(modes.length)
    for (const tool of LIDAR_TOOLS) {
      const route = resolveLidarRoute(toolPath(tool.id), '')
      expect(route.valid).toBe(true)
      expect(route.tool?.id).toBe(tool.id)
      expect(route.mode).toBe(tool.defaultMode)
      expect(route.canonical).toBe(toolPath(tool.id))
    }
  })
  it('preserves every legacy analysis link and roof inspection entry', () => {
    for (const mode of ANALYSIS_MODES) {
      const route = resolveLidarRoute('/', `?view=${mode.id}`)
      expect(route.mode).toBe(mode.id)
      const parsed = new URL(route.canonical, 'https://example.test')
      expect(resolveLidarRoute(parsed.pathname, parsed.search).canonical).toBe(route.canonical)
    }
    expect(resolveLidarRoute('/', '?view=context').tool?.id).toBe('canopy')
    expect(resolveLidarRoute('/', '?view=analysis').tool?.id).toBe('forestry')
    expect(resolveLidarRoute('/dev/lidar', '?view=inspection').canonical).toBe('/dev/lidar/buildings/?panel=roofs')
  })
  it('preserves the property runner only in the inventory tool', () => {
    expect(resolveLidarRoute('/dev/lidar/inventory/', '?property=1').canonical).toBe('/dev/lidar/inventory/?property=1')
    for (const key of ['biomass', 'carbon'])
      expect(resolveLidarRoute('/dev/lidar/inventory/', '?property=1&stock=' + key).canonical).toBe(
        '/dev/lidar/inventory/?property=1&stock=' + key,
      )
    expect(resolveLidarRoute('/dev/lidar/inventory/', '?property=1&stock=bad').canonical).toBe(
      '/dev/lidar/inventory/?property=1',
    )
    const inventory = '/dev/lidar/inventory/'
    expect(resolveLidarRoute(inventory, '?stems=1').canonical).toBe(inventory + '?stems=1')
    expect(resolveLidarRoute(inventory, '?stems=1&property=1').canonical).toBe(inventory + '?property=1&stems=1')
    expect(resolveLidarRoute(inventory, '?stems=1&property=1&stock=carbon').canonical).toBe(
      inventory + '?property=1&stock=carbon',
    )
    expect(resolveLidarRoute(inventory, '?stems=other').canonical).toBe(inventory)
    expect(resolveLidarRoute('/dev/lidar/trees/', '?stems=1').canonical).toBe('/dev/lidar/trees/')
    expect(resolveLidarRoute('/dev/lidar/trees/', '?property=1').canonical).toBe('/dev/lidar/trees/')
  })
  it('keeps a workshop lesson and study area only on the Forsite page', () => {
    expect(resolveLidarRoute('/dev/lidar/forsite/', '?example=search&site=thompson&other=x').canonical).toBe(
      '/dev/lidar/forsite/?example=search&site=thompson',
    )
    expect(resolveLidarRoute('/dev/lidar/forsite/', '?example=../&site=etc').canonical).toBe('/dev/lidar/forsite/')
    expect(resolveLidarRoute('/dev/lidar/trees/', '?example=search&site=quesnel').canonical).toBe('/dev/lidar/trees/')
  })
  it('keeps repeatable workshop trials, survey plots, peak links and the hybrid guide', () => {
    const canonical = (search: string) => resolveLidarRoute('/dev/lidar/forsite/', search).canonical
    for (const query of [
      '?example=search&site=quesnel&peak=RP2007',
      '?example=search&site=quesnel&crown=1213815.5%2C892014.5',
      '?example=carbon&site=omineca&variant=test',
      '?example=drone&site=thompson&variant=test&plot=EN22063_05',
      '?guide=hybrid',
    ])
      expect(canonical(query)).toBe('/dev/lidar/forsite/' + query)
    expect(canonical('?example=search&site=quesnel&crown=invalid')).toBe(
      '/dev/lidar/forsite/?example=search&site=quesnel',
    )
    expect(canonical('?example=search&site=omineca&crown=1213815.5,892014.5')).toBe(
      '/dev/lidar/forsite/?example=search&site=omineca',
    )
    expect(canonical('?example=search&variant=x&peak=../&plot=EN22063_05&guide=z')).toBe(
      '/dev/lidar/forsite/?example=search',
    )
  })
  it('preserves valid comparison family links during canonical navigation', () => {
    expect(resolveLidarRoute('/dev/lidar/compare/', '?family=neural&inspect=trees').canonical).toBe(
      '/dev/lidar/compare/?family=neural&inspect=trees',
    )
    expect(resolveLidarRoute('/dev/lidar/compare/', '?family=rgb&inspect=trees').canonical).toBe(
      '/dev/lidar/compare/?family=rgb',
    )
    expect(resolveLidarRoute('/dev/lidar/compare/', '?family=neural').canonical).toBe(
      '/dev/lidar/compare/?family=neural',
    )
    expect(resolveLidarRoute('/dev/lidar/compare/', '?family=unknown').canonical).toBe('/dev/lidar/compare/')
    expect(resolveLidarRoute('/dev/lidar/trees/', '?family=neural').canonical).toBe('/dev/lidar/trees/')
  })
  it('scopes analysis parameters to the tool and rejects unknown/nested paths', () => {
    expect(resolveLidarRoute('/dev/lidar/canopy/', '?view=models').mode).toBe('canopy-height')
    expect(resolveLidarRoute('/dev/lidar/forestry/', '?view=plots').canonical).toBe('/dev/lidar/forestry/?view=plots')
    expect(resolveLidarRoute('/dev/lidar/unknown/', '').valid).toBe(false)
    expect(resolveLidarRoute('/dev/lidar/trees/anything/', '').valid).toBe(false)
    expect(resolveLidarRoute('/dev/lidar/', '').tool).toBeUndefined()
  })
  it('keeps a coverage link’s area, name and survey, and only on the coverage tool', () => {
    const search = '?area=%2Fdata%2Fa.geojson&name=Lois&survey=2020%7CBCTS%20TPG-TKA&junk=1'
    const route = resolveLidarRoute('/dev/lidar/coverage/', search)
    const params = new URL(route.canonical, 'https://example.test').searchParams
    expect(params.get('area')).toBe('/data/a.geojson')
    expect(params.get('name')).toBe('Lois')
    expect(params.get('survey')).toBe('2020|BCTS TPG-TKA')
    expect(params.has('junk')).toBe(false)
    const parsed = new URL(route.canonical, 'https://example.test')
    expect(resolveLidarRoute(parsed.pathname, parsed.search).canonical).toBe(route.canonical)
    expect(resolveLidarRoute('/dev/lidar/trees/', search).canonical).not.toContain('area=')
  })
})
