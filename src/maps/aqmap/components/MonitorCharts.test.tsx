import { renderToStaticMarkup } from 'react-dom/server'
import { expect, test, vi } from 'vitest'
import { MonitorPlotChart } from './MonitorPlotChart'
import { MonitorScatterChart } from './MonitorScatterChart'

vi.mock('@pgmaps/geo-toolkit/ui/use-element-size', () => ({
  useElementSize: () => ({ width: 370, height: 200 }),
}))

test('AQMap orders readings by timestamp, retains zero and paints the visible risk bands and thresholds', () => {
  const points = [
    { date: '2026-02-13T03:00Z', pm25: 106 },
    { date: '2026-02-13T02:00Z', pm25: 0 },
    { date: 'invalid', pm25: 200 },
  ]
  const chart = renderToStaticMarkup(<MonitorPlotChart locale="en" points={points} />)
  expect(chart).toContain('106.0')
  expect(chart.match(/data-graphkit="sample"/g)).toHaveLength(2)
  expect(chart.match(/data-graphkit="band"/g)).toHaveLength(4)
  expect(chart.match(/data-graphkit="reference"/g)).toHaveLength(3)
  expect(chart).toContain('data-graphkit="gradient"')
})

test('the AQMap plot never invents hourly values when empty or reuses readings while switching stations', () => {
  expect(renderToStaticMarkup(<MonitorPlotChart locale="fr" points={[]} />)).toContain('Aucune donnée')
  const chart = renderToStaticMarkup(
    <MonitorPlotChart loading locale="en" points={[{ date: '2026-02-13T02:00Z', pm25: 21 }]} />,
  )
  expect(chart).toContain('Loading plot data')
  expect(chart).not.toContain('<svg')
})

test('sensor comparisons share one canvas and the diagonal guide with no plot for empty data', () => {
  const abPoints = [
    { date: 0, a: 4, b: 5, valid: true },
    { date: 1, a: 8, b: 26, valid: false },
  ]
  const chart = renderToStaticMarkup(<MonitorScatterChart locale="en" mode="xy" abPoints={abPoints} />)
  expect(chart.match(/data-graphkit="scatter-canvas"/g)).toHaveLength(1)
  expect(chart).toContain('data-graphkit="identity"')
  expect(renderToStaticMarkup(<MonitorScatterChart locale="fr" mode="xy_cor" />)).toContain('Aucune donnée')
})
