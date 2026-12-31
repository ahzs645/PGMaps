// Native 1 m interior blocks, one terrain cell on every side. Experimental display math.
// Reference methods and comparison limits are in README.md. No rendering or IO here.
const slopes = [20, 30, 35, 40, 50, 60, 85, 95]
const heights = [5, 10, 15, 20, 25, 30, 35, 40]

function classify(v, limits) {
  if (!Number.isFinite(v)) return 0
  let k = 0
  while (k < limits.length && v > limits[k]) k++
  return k + 1
}
function tenth(v) {
  const t = Math.fround(10 * Math.fround(v))
  const n = Math.floor(t)
  return Math.fround((t - n === 0.5 && !(n % 2) ? n : Math.round(t)) / 10)
}
function cell(z, j, centre) {
  return Number.isFinite(z[j]) ? z[j] : centre
}
export function classifyBlock(values, isSlope) {
  const result = new Uint8Array(values.length)
  for (let i = 0; i < result.length; i++) {
    result[i] = isSlope ? classify(tenth(values[i]), slopes) : classify(values[i], heights)
  }
  return result
}
const f = Math.fround
function sum(a, b, c) {
  return f(f(f(a + b) + b) + c)
}
export function derive(z, chm, width, height) {
  const n = width * height
  const stride = width + 2
  if (z.length !== stride * (height + 2) || chm.length !== n) throw Error('Invalid halo')
  const slope = new Float32Array(n).fill(NaN)
  const shade = new Uint8Array(n)
  const slopeClass = new Uint8Array(n)
  const heightClass = classifyBlock(chm, false)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = x + width * y
      const j = x + 1 + stride * (y + 1)
      const v = z[j]
      if (!Number.isFinite(v)) continue
      const nw = cell(z, j - stride - 1, v)
      const ne = cell(z, j - stride + 1, v)
      const sw = cell(z, j + stride - 1, v)
      const se = cell(z, j + stride + 1, v)
      const east = (sum(ne, cell(z, j + 1, v), se) - sum(nw, cell(z, j - 1, v), sw)) / 8
      const south = (sum(sw, cell(z, j + stride, v), se) - sum(nw, cell(z, j - stride, v), ne)) / 8
      // Preserve float32 Horn evaluation for the Renolds slope reference.
      // Shade is a display preview from the same neighbourhood in double precision.
      const dx = (ne - nw + 2 * (cell(z, j + 1, v) - cell(z, j - 1, v)) + se - sw) / 8
      const dy = (sw - nw + 2 * (cell(z, j + stride, v) - cell(z, j - stride, v)) + se - ne) / 8
      const norm = dx * dx + dy * dy
      slope[i] = tenth(100 * f(Math.sqrt(f(east * east + f(south * south)))))
      slopeClass[i] = classify(slope[i], slopes)
      const light = (Math.SQRT1_2 + 0.5 * (dx + dy)) / Math.sqrt(1 + norm)
      shade[i] = 1 + Math.round(254 * Math.max(0, light))
    }
  }
  return { slope, shade, slopeClass, heightClass }
}
