import { readFileSync } from 'node:fs'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, it, expect } from 'vitest'
import { mapColours } from '@/lib/mapApps/colours'
import { resultTable } from '@/lib/mapApps/resultTable'
import { phoneLink, readPhoneLink } from '@/lib/mapApps/links'
import { regions, labLevels } from '@/lib/mapApps/boundaries'
import { CLUSTER_COLORS } from '@/maps/scorebuilder/lib/spatialPatternView'
import { labDefaults, prepareLab, calculateLab, readLabSelection, labWebLink } from '../src/maps/labs'
import { useLabEditor } from '../src/maps/useLabEditor'

describe.each(labLevels)('Lab hand-off and spatial patterns on %s', (level) => {
  const file = regions[level].file
    .replace('/data/walkability/', 'walkability/output/')
    .replace('/data/census/', 'census/output/')
  const fc = JSON.parse(
    readFileSync(new URL('../../../vendor/bcdatamapper/datascrapers/' + file, import.meta.url), 'utf8'),
  ) as GeoJSON.FeatureCollection
  it.each(['index', 'density', 'correlate'] as const)(
    'opens an edited %s recipe with local Moran colours and exports only active cluster columns',
    (kind) => {
      const input = prepareLab(level, kind, fc.features)
      const initial = calculateLab(input)
      const settings = {
        ...labDefaults,
        clusters: true,
        fdr: true,
        clusterVariable: 'residual' as const,
        edits: { weights: { parkDensity: -25 }, normal: 'minMax' as const },
        density: 'parkDensity' as const,
        x: 'parkDensity' as const,
        y: 'parkAreaRatio' as const,
      }
      const target = new URL(labWebLink('https://example.org/map', input, settings))
      const reset = new URL(labWebLink(target.toString(), input, { ...settings, clusters: false }))
      expect(readLabSelection(input, reset.searchParams)).toMatchObject({
        clusters: false,
        fdr: false,
        clusterVariable: 'y',
      })
      const opened = readPhoneLink(phoneLink({ id: kind, selection: target.search }))!
      const params = new URLSearchParams(opened.selection)
      const restored = readLabSelection(input, params)!
      expect(restored.clusters).toBe(true)
      expect(restored.fdr).toBe(true)
      if (kind === 'index') expect(restored.edits.weights.parkDensity).toBe(-25)
      if (kind === 'density') expect(restored.density).toBe('parkDensity')
      if (kind === 'correlate')
        expect(restored).toMatchObject({ x: settings.x, y: settings.y, clusterVariable: 'residual' })
      function Editor() {
        const lab = useLabEditor({ input, initial }, undefined, { kind, level, params })!
        const { result, pattern } = lab
        expect(lab.unsupported).toBe(false)
        expect(pattern.summary?.global?.permutations).toBe(999)
        expect(pattern.summary?.analysedCount).toBeGreaterThan(8)
        expect(pattern.exportColumns?.values.size).toBe(pattern.summary?.analysedCount)
        const colors = mapColours(kind, result.places)
        expect(colors.subtitle).toContain('FDR')
        const table = resultTable(result.places, result.places, colors)
        expect(table.columns.map((c) => c.id)).toEqual(
          expect.arrayContaining(['lab-cluster', 'lab-local-p', 'lab-local-i']),
        )
        for (const [i, p] of result.places.entries()) {
          const region = input.spatial.find((r) => r.id.endsWith(':' + p.facts?.lab?.id))
          const state = pattern.summary?.clusterById.get(region!.id) ?? 'none'
          expect(colors.keys[i].color).toBe(CLUSTER_COLORS[state])
          expect(p.facts?.lab?.cluster?.classification).toBe(state)
        }
        return null
      }
      renderToStaticMarkup(createElement(Editor))
      expect(resultTable(initial.places, initial.places).columns.some((c) => c.id === 'lab-cluster')).toBe(false)
    },
  )
  it('rejects missing metrics and invalid model weights instead of silently retaining a partial formula', () => {
    expect(readLabSelection(prepareLab(level, 'index', fc.features), new URLSearchParams('w=0,0'))).toBeUndefined()
    expect(
      readLabSelection(prepareLab(level, 'density', fc.features), new URLSearchParams('dm=unknown')),
    ).toBeUndefined()
  })
})

// Values read from the rendered web legends using ?src=census&level=ct,
// the named measures and the same local Moran controls on all three pages.
it.each([
  ['index', 'map=clusters', 0.18, 2, 2],
  ['density', 'dm=parkDensity&map=clusters&cfdr=1', 0.17, 0, 0],
  ['correlate', 'cx=parkDensity&cy=parkAreaRatio&cstyle=clusters&ccv=residual', 0.14, 3, 1],
] as const)('reproduces the 23-tract %s browser legend and Moran statistic', (kind, query, expected, high, low) => {
  const level = 'ct'
  const file = regions.ct.file.replace('/data/census/', 'census/output/')
  const features = JSON.parse(
    readFileSync(new URL('../../../vendor/bcdatamapper/datascrapers/' + file, import.meta.url), 'utf8'),
  ).features as GeoJSON.Feature[]
  const input = prepareLab(level, kind, features)
  const params = new URLSearchParams('src=census&level=ct&' + query)
  function Pattern() {
    const lab = useLabEditor({ input, initial: calculateLab(input) }, undefined, { kind, level, params })!
    expect(lab.unsupported).toBe(false)
    expect(lab.pattern.summary?.global?.I.toFixed(2)).toBe(expected.toFixed(2))
    expect(lab.pattern.mapCounts).toEqual({ HH: high, LL: low, HL: 0, LH: 0, ns: 23 - high - low, none: 0 })
    return null
  }
  renderToStaticMarkup(createElement(Pattern))
})
