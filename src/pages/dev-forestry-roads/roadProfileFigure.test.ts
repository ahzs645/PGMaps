import { createReportChapter, chartsOptions } from './reportSettings'
import { expect, it } from 'vitest'
import { analyzeRoad } from './engine'
import { createDemoProject, demoTerrain } from './terrain'
import { chapterFigure, roadProfileFigure } from './roadProfileFigure'
import { roadFigureName } from './exportFiles'
import { analysisArtwork, profileCursor, figureFile } from '@/lib/reportFigure'

it('links elevation and cut/fill to actual chainages, including incomplete sections and stationed roads', async () => {
  const project = createDemoProject()
  const analysis = analyzeRoad(project.alignments[0], demoTerrain, project.settings)
  const stations = analysis.stations.map((s, i) => (i === 2 ? { ...s, complete: false, groundElevation: null } : s))
  const chart = roadProfileFigure({ stations, stationing: { startStation: 2000, equations: [] } })
  expect(chart.ticks?.[0]).toMatchObject({ value: 0, label: '2+000.0' })
  const { plots } = analysisArtwork(chart)
  expect(plots).toHaveLength(2)
  for (const p of plots) {
    const cursor = profileCursor(
      stations.map((s) => s.chainage),
      p,
    )
    expect(cursor.at(cursor.position(stations[2].chainage))).toBe(2)
  }
  expect(chart.panels[1].series[0].points[2].y).toBeNull()
  expect(chart.panels[1].series[1].points[2].y).toBeNull()
  expect(chart.panels[0].series[1].points[2].y).toBe(stations[2].designElevation)
  expect(await (await figureFile(chart, 'json')).text()).not.toContain('coordinate')
  expect(roadFigureName('road-profile', 'json')).toBe('road-profile.graph-kit.json')
})

it('copies just the selected plot book panels and station range without filling gaps', () => {
  const project = createDemoProject()
  const analysis = analyzeRoad(project.alignments[0], demoTerrain, project.settings)
  const chapter = createReportChapter('charts', 'test')
  chapter.startM = analysis.stations[1].chainage
  chapter.endM = analysis.stations[5].chainage
  chapter.charts = { ...chartsOptions(chapter), panels: ['grade', 'mass'] }
  const chart = chapterFigure(analysis, chapter)
  expect(chart.panels.map((p) => p.unit)).toEqual(['%', 'm³'])
  expect(chart.panels[1].series[0].points.map((p) => p.y)).toEqual(analysis.stations.slice(1, 6).map((s) => s.massM3))
  expect(analysisArtwork(chart).plots).toHaveLength(2)
})
