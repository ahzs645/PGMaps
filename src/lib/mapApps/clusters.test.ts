import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { renderDonutSvg } from '@pgmaps/geo-toolkit/visualizations'
import { circleClusters, clusterRadius, litterClusters } from './clusters'
import { foodView } from './foodView'

const root = join(import.meta.dirname, '../../..')

it('groups points farther apart than the widest ring or circle', () => {
  const widest = renderDonutSvg({ counts: [500, 500], colors: ['#111111', '#222222'], shadow: false }).size
  for (const radius of [clusterRadius, litterClusters.clusterRadius, foodView.clusterRadius])
    expect(radius).toBeGreaterThan(1.3 * Math.max(widest, ...circleClusters.clusterSizes.map((size) => size * 2)))
})

/** AQmap offers its own grouping distance as a control, and the wait-time maps place their own markers. */
const ownDistance = /^src\/(maps\/aqmap|maps\/project-workspace\/wait-times|pages\/dev-trip-planner)\//

it('takes every map’s grouping distance from the shared settings', () => {
  const files = ['src', 'apps/mobile/src'].flatMap((folder) =>
    readdirSync(join(root, folder), { recursive: true, encoding: 'utf8' })
      .filter((file) => file.endsWith('.tsx') && !file.includes('.test.'))
      .map((file) => folder + '/' + file),
  )
  const own = files.filter((file) => {
    if (ownDistance.test(file)) return false
    const text = readFileSync(join(root, file), 'utf8')
    if (/clusterRadius(=\{|: )\d/.test(text)) return true
    return (text.match(/<Map(Pie)?ClusterLayer[^]*?\/>/g) ?? []).some(
      (layer) => !/clusterRadius=|\{\.\.\.\w*([cC]lusters|MonitorStyle)\}/.test(layer),
    )
  })
  expect(own).toEqual([])
})
