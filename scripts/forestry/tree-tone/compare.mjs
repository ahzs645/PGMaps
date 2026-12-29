/** Brightness as the eye weighs it, of linear red, green and blue. */
export const luminance = ([red, green, blue]) => 0.2126 * red + 0.7152 * green + 0.0722 * blue

const mean = (values) => values.reduce((sum, value) => sum + value, 0) / values.length

/**
 * Each species' brightness over aspen and birch's, from stands in several images. Haze and the sun's height make one
 * image brighter than another, so an image's own level is taken out before its species are compared: a least-squares
 * fit of log brightness by image and species, found by taking each one's mean off by turns. (Medians taken off by turns
 * stop short where one species fills an image.)
 */
export function againstBroadleaf(stands) {
  const rows = stands.map((stand) => ({ ...stand, left: Math.log(Math.max(1e-3, luminance(stand.rgb))) }))
  const level = {}
  for (let turn = 0; turn < 200; turn += 1)
    for (const key of ['area', 'species'])
      for (const name of new Set(rows.map((row) => row[key]))) {
        const own = rows.filter((row) => row[key] === name)
        const middle = mean(own.map((row) => row.left))
        for (const row of own) row.left -= middle
        if (key === 'species') level[name] = (level[name] ?? 0) + middle
      }
  const broadleaf = (level.aspen + level.birch) / 2
  return Object.fromEntries(Object.entries(level).map(([name, value]) => [name, Math.exp(value - broadleaf)]))
}
