import { describe, expect, it } from 'vitest'

import {
  apparentTemperature,
  celsiusToFahrenheit,
  formatHeight,
  formatPrecipitation,
  formatSnowfall,
  formatTemperature,
  formatWind,
  humidex,
  kgPerM3ToMicrograms,
  msToKmh,
  readTemperatureDisplay,
  vapourPressureHpa,
  windChill,
} from './forecastUnits'

describe('the temperature display', () => {
  it('reads only the two choices', () => {
    expect(readTemperatureDisplay('feels-like')).toBe('feels-like')
    expect(readTemperatureDisplay('air')).toBe('air')
    expect(readTemperatureDisplay('humidex')).toBeUndefined()
    expect(readTemperatureDisplay(undefined)).toBeUndefined()
  })
})

describe('conversions', () => {
  it('converts the units sources give into the ones shown', () => {
    expect(celsiusToFahrenheit(-40)).toBe(-40)
    expect(celsiusToFahrenheit(100)).toBe(212)
    expect(msToKmh(10)).toBe(36)
    expect(kgPerM3ToMicrograms(2.5e-8)).toBeCloseTo(25)
    expect(formatTemperature(-0.4)).toBe('0°C')
    expect(formatTemperature(-12.6, 'imperial')).toBe('9°F')
    expect(formatTemperature(null)).toBe('')
    expect(formatWind(32.2)).toBe('32 km/h')
    expect(formatWind(32.2, 'imperial')).toBe('20 mph')
    expect(formatPrecipitation(4.25)).toBe('4.3 mm')
    expect(formatPrecipitation(25.4, 'imperial')).toBe('1 in')
    expect(formatSnowfall(12.7, 'imperial')).toBe('5 in')
    expect(formatHeight(1450)).toBe('1,450 m')
    expect(formatHeight(1000, 'imperial')).toBe('3,281 ft')
  })
})

describe('feels-like temperature', () => {
  it('gives ECCC’s published wind chill values', () => {
    // ECCC's wind chill chart: −20 °C in a 30 km/h wind is −33; −10 °C at 20 km/h is −18 (rounded).
    expect(Math.round(windChill(-20, 30)!)).toBe(-33)
    expect(Math.round(windChill(-10, 20)!)).toBe(-18)
    expect(windChill(15, 30)).toBeNull()
    expect(windChill(-5, 2)).toBeNull()
  })

  it('gives humidex for warm humid air', () => {
    // 30 °C at 70% relative humidity: vapour pressure about 29.7 hPa, humidex about 41.
    expect(vapourPressureHpa(30, 70)).toBeCloseTo(29.7, 0)
    expect(Math.round(humidex(30, 70)!)).toBe(41)
    expect(humidex(15, 90)).toBeNull()
  })

  it('takes the wind chill in the cold, humidex in the heat, the air between', () => {
    expect(apparentTemperature({ airC: -20, windKmh: 30, humidityPercent: 80 })).toBeCloseTo(windChill(-20, 30)!)
    expect(apparentTemperature({ airC: 30, windKmh: 10, humidityPercent: 70 })).toBeCloseTo(humidex(30, 70)!)
    expect(apparentTemperature({ airC: 14, windKmh: 30, humidityPercent: 60 })).toBe(14)
    // Dry heat: humidex below the air temperature is not used.
    expect(apparentTemperature({ airC: 25, humidityPercent: 5 })).toBe(25)
    expect(apparentTemperature({ airC: Number.NaN })).toBeNull()
  })
})
