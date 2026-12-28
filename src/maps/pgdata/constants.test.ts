import { expect, it } from 'vitest'
import { crimeTypeName, getCrimeCategory } from './constants'

/** Every code in the city's PGCrime layer on 25 December 2026. */
it.each([
  ['BreakEnter', 'Break & Enter', 'Break & Enter'],
  ['BikeU5k', 'Bike Theft under $5,000', 'Bike Theft'],
  ['BikeO5k', 'Bike Theft over $5,000', 'Bike Theft'],
  ['MischiefU5k', 'Mischief under $5,000', 'Mischief'],
  ['MischiefO5k', 'Mischief over $5,000', 'Mischief'],
  ['TheftU5k', 'Theft under $5,000', 'Other Theft'],
  ['TheftO5k', 'Theft over $5,000', 'Other Theft'],
  ['VehicleFromU5k', 'Theft from Vehicle under $5,000', 'Theft from Vehicle'],
  ['Vehicle-FromU5k', 'Theft from Vehicle under $5,000', 'Theft from Vehicle'],
  ['VehicleFromO5k', 'Theft from Vehicle over $5,000', 'Theft from Vehicle'],
  ['VehicleOfU5k', 'Theft of Vehicle under $5,000', 'Theft of Vehicle'],
  ['VehicleOfO5k', 'Theft of Vehicle over $5,000', 'Theft of Vehicle'],
  ['VehicleoOfU5k', 'Theft of Vehicle under $5,000', 'Theft of Vehicle'],
  ['VehicleoOfO5k', 'Theft of Vehicle over $5,000', 'Theft of Vehicle'],
])('names %s and puts it in its category', (code, name, category) => {
  expect(crimeTypeName(code)).toBe(name)
  expect(getCrimeCategory(name)).toBe(category)
})
it('leaves words the city spelled out, and codes it adds later, as they are', () => {
  for (const type of ['Theft from Vehicle Under $5000', 'Unknown', 'Arson']) expect(crimeTypeName(type)).toBe(type)
})
