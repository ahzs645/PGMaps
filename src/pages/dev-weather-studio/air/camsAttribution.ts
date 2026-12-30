export const CAMS_SOURCE = 'https://open-meteo.com/en/docs/air-quality-api'
export const CAMS_ATTRIBUTION = 'Copernicus CAMS global (ECMWF) via Open-Meteo'
export const CAMS_LICENSE = 'https://creativecommons.org/licenses/by/4.0/'
export const CAMS_DOI = 'https://doi.org/10.24381/04a0b097'
export const CAMS_PROCESSING =
  'PGMaps displays hourly surface PM2.5 from Open-Meteo on a 9 × 7 sample grid with bilinear interpolation.'

/** The global product has its own ADS citation, distinct from the European ensemble. */
export function camsCitation(accessed: number) {
  const day = new Intl.DateTimeFormat('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  })
    .format(accessed)
    .replace(/ /g, '-')
  return (
    'Copernicus Atmosphere Monitoring Service (2021): CAMS global atmospheric composition forecasts. ' +
    'Copernicus Atmosphere Monitoring Service (CAMS) Atmosphere Data Store, DOI: 10.24381/04a0b097 (Accessed on ' +
    day +
    ').'
  )
}

export function camsNotice(valid: number) {
  return (
    'Contains modified Copernicus Atmosphere Monitoring Service information ' +
    new Date(valid).getUTCFullYear() +
    '. Neither the European Commission nor ECMWF is responsible for any use that may be made of the Copernicus information or data it contains.'
  )
}
