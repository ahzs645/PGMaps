import { describe, expect, it } from 'vitest'

import { foodRiskPoints } from './foodRiskPoints'

describe('foodRiskPoints', () => {
  it('rates each facility as the food risk term does and counts the unrated', () => {
    const { collection, counts } = foodRiskPoints([
      { name: 'A', latitude: 53.9, longitude: -122.7, current_hazard_rating: 'Low', hazard_rating: 'Moderate' },
      { name: 'B', latitude: 53.9, longitude: -122.7, current_hazard_rating: 'Unknown', hazard_rating: 'Moderate' },
      { name: 'C', latitude: 53.9, longitude: -122.7, current_hazard_rating: 'Unknown', hazard_rating: 'Unknown' },
      { name: 'D', latitude: null, longitude: -122.7, hazard_rating: 'High' },
    ])
    expect(collection.features.map((feature) => feature.properties.rating)).toEqual(['Low', 'Moderate', 'Unknown'])
    expect(counts).toEqual({ Low: 1, Moderate: 1, High: 0, Unknown: 1 })
  })
})
