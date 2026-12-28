/**
 * The compact form the Brazil infrastructure page reads (`src/pages/dev-brazil/data.ts` unpacks it): coordinates as
 * whole numbers of 1/10,000 degree (about 11 m), each vertex as the step from the one before.
 */
export const COORDINATE_SCALE = 10_000

const toInt = (degrees) => Math.round(degrees * COORDINATE_SCALE)

/** One line or ring as `[x0, y0, dx1, dy1, …]`, leaving out vertices that round onto the one before. */
export function packLine(coordinates) {
  const out = []
  let x = 0
  let y = 0
  for (const [lng, lat] of coordinates) {
    const nextX = toInt(lng)
    const nextY = toInt(lat)
    if (out.length && nextX === x && nextY === y) continue
    out.push(nextX - x, nextY - y)
    x = nextX
    y = nextY
  }
  // A line shorter than the grid still needs two ends.
  if (out.length === 2) out.push(0, 0)
  return out
}

export const packPoint = ([lng, lat]) => [toInt(lng), toInt(lat)]

/** Records as one list of field names and a row each, so names are not repeated thousands of times. */
export function packTable(fields, records) {
  return { fields, rows: records.map((record) => fields.map((field) => record[field] ?? null)) }
}
