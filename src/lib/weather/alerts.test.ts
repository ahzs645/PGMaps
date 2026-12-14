import { describe, expect, it } from 'vitest'
import { alertsUrl, groupAlerts, readAlerts, RISK_COLOURS } from './alerts'

const square = {
  type: 'Polygon',
  coordinates: [
    [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 0],
    ],
  ],
}

// The fields of a real answer (14 December 2026), shortened.
const ANSWER = {
  type: 'FeatureCollection',
  features: [
    {
      id: 'a',
      geometry: square,
      properties: {
        alert_type: 'warning',
        alert_name_en: 'snowfall warning',
        alert_short_name_en: 'Snowfall',
        alert_text_en: '20 to 30 cm of snow.',
        risk_colour_en: 'yellow',
        feature_name_en: 'Haines Road',
        province: 'BC/YT',
        status_en: 'continued',
        expiration_datetime: '2026-12-15T01:36:59.009Z',
      },
    },
    { id: 'b', geometry: null, properties: { alert_type: 'warning' } },
    {
      id: 'c',
      geometry: square,
      properties: { alert_type: 'statement', alert_name_en: 'special weather statement', risk_colour_en: '' },
    },
    {
      id: 'd',
      geometry: square,
      properties: {
        alert_type: 'warning',
        alert_name_en: 'snowfall warning',
        alert_text_en: '20 to 30 cm of snow.',
        risk_colour_en: 'yellow',
        feature_name_en: 'South Klondike Highway',
      },
    },
  ],
}

describe('alerts', () => {
  it('asks for the western bounding box and only the fields shown', () => {
    const url = alertsUrl()
    expect(url).toContain('bbox=-141,48,-110,70')
    expect(url).toContain('properties=alert_type,')
    expect(url).not.toContain('_fr')
  })

  it('reads polygons with their alert, the most serious drawn last, and skips features without one', () => {
    const { features } = readAlerts(ANSWER)
    expect(features.map((feature) => feature.properties.id)).toEqual(['c-2', 'a-0', 'd-3'])
    expect(features[1].properties).toMatchObject({
      type: 'warning',
      shortName: 'Snowfall',
      risk: 'yellow',
      colour: RISK_COLOURS.yellow,
      area: 'Haines Road',
      expires: '2026-12-15T01:36:59.009Z',
    })
    expect(features[0].properties).toMatchObject({ type: 'statement', risk: null, colour: RISK_COLOURS.none })
    expect(() => readAlerts({})).toThrow(/no features/)
  })

  it('lists one alert issued for several areas once, warnings first', () => {
    const groups = groupAlerts(readAlerts(ANSWER).features.map((feature) => feature.properties))
    expect(groups.map((group) => [group.alert.name, group.areas])).toEqual([
      ['snowfall warning', ['Haines Road', 'South Klondike Highway']],
      ['special weather statement', []],
    ])
  })
})
