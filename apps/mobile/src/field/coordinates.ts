import proj4 from 'proj4'

// Show the hemisphere explicitly. These are WGS84 coordinates, not a transformation to a survey grid.
export function gridLabel([lon, lat]: readonly number[]) {
  if (!Number.isFinite(lon) || !Number.isFinite(lat) || lat < -80 || lat > 84 || Math.abs(lon) > 180) return
  let zone = Math.min(60, Math.floor((lon + 180) / 6) + 1)
  if (lat >= 56 && lat < 64 && lon >= 3 && lon < 12) zone = 32
  if (lat >= 72 && lon >= 0 && lon < 42) zone = lon < 9 ? 31 : lon < 21 ? 33 : lon < 33 ? 35 : 37
  const [x, y] = proj4(
    'EPSG:4326',
    '+proj=utm +zone=' + zone + (lat < 0 ? ' +south' : '') + ' +datum=WGS84 +units=m +no_defs',
    [lon, lat],
  )
  return 'WGS84 · UTM ' + zone + (lat < 0 ? 'S' : 'N') + ' · ' + Math.round(x) + ' E · ' + Math.round(y) + ' N'
}
