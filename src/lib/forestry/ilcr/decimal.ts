/**
 * The Interior Logging Costs Reporting (ILCR) application's money arithmetic, ported from bcgov/nr-ilcr
 * (Apache-2.0, `frontend/src/utils/derivedMath.ts`, which mirrors the Java `CoreUtil` the Ministry's
 * schedules compute with). See `NOTICE-ILCR.md`. Exact decimals over `bigint` so a `$/m³` at scale 10
 * then 2 rounds as BigDecimal HALF_UP does, and the null rules per figure the schedules use. DOM-free.
 */

export type Operand = number | null | undefined

interface Dec {
  readonly units: bigint
  readonly scale: number
}

const DECIMAL_LITERAL = /^(-?)(\d+)(?:\.(\d+))?(?:[eE]([+-]?\d+))?$/
const TEN = 10n

function toDec(value: number): Dec | null {
  if (!Number.isFinite(value)) return null
  const match = DECIMAL_LITERAL.exec(value.toString())
  if (!match) return null
  const [, sign, whole, fraction = '', exponent] = match
  const scale = fraction.length - (exponent ? Number(exponent) : 0)
  const units = BigInt(sign + whole + fraction)
  return scale < 0 ? { units: units * TEN ** BigInt(-scale), scale: 0 } : { units, scale }
}

/** HALF_UP away from zero, as BigDecimal's `setScale(scale, HALF_UP)`. */
function rescale(d: Dec, scale: number): Dec {
  if (scale === d.scale) return d
  if (scale > d.scale) return { units: d.units * TEN ** BigInt(scale - d.scale), scale }
  const divisor = TEN ** BigInt(d.scale - scale)
  const negative = d.units < 0n
  const magnitude = negative ? -d.units : d.units
  const quotient = magnitude / divisor
  const carried = (magnitude % divisor) * 2n >= divisor ? quotient + 1n : quotient
  return { units: negative ? -carried : carried, scale }
}

function divide(a: Dec, b: Dec, scale: number): Dec | null {
  if (b.units === 0n) return null
  const numerator = a.units * TEN ** BigInt(b.scale + scale)
  const denominator = b.units * TEN ** BigInt(a.scale)
  const negative = numerator < 0n !== denominator < 0n
  const n = numerator < 0n ? -numerator : numerator
  const d = denominator < 0n ? -denominator : denominator
  const quotient = n / d
  const carried = (n % d) * 2n >= d ? quotient + 1n : quotient
  return { units: negative ? -carried : carried, scale }
}

function toNumber(d: Dec): number {
  if (d.units === 0n) return 0
  let { units, scale } = d
  while (scale > 0 && units % TEN === 0n) {
    units /= TEN
    scale -= 1
  }
  return scale === 0 ? Number(units) : Number(units) / 10 ** scale
}

/** Round HALF_UP to `decimals` places, exactly (not through a double's binary fraction). */
export function halfUp(value: number, decimals = 0): number {
  const dec = toDec(value)
  return dec === null ? value : toNumber(rescale(dec, decimals))
}

/**
 * `$/m³` (or `$/km`) as Schedules 1, 3 and 10 compute it: divide at scale 10 HALF_UP, then round to
 * scale 2 HALF_UP. Null on a missing operand or a zero divisor; never throws.
 */
export function perUnitLegacy(cost: Operand, volume: Operand): number | null {
  if (cost == null || volume == null) return null
  const a = toDec(cost)
  const b = toDec(volume)
  if (a === null || b === null) return null
  const atScale10 = divide(a, b, 10)
  return atScale10 === null ? null : toNumber(rescale(atScale10, 2))
}

/** A derived money figure on whole dollars (COST columns are integers). */
export const wholeDollars = (cost: Operand): number | null => (cost == null ? null : halfUp(cost, 0))

/** Null only when both are null (legacy `bigDecimalAddition`). */
export function addN(a: Operand, b: Operand): number | null {
  if (a == null) return b ?? null
  return b == null ? a : a + b
}

/** The minuend when the subtrahend is null; null when the minuend is null (legacy `bigDecimalSubtraction`). */
export const subN = (a: Operand, b: Operand): number | null => (a == null ? null : b == null ? a : a - b)

/** Null only when every term is null (legacy `sumBigDecimalValues`). */
export function sumN(...values: readonly Operand[]): number | null {
  let total = 0
  let any = false
  for (const value of values)
    if (value != null) {
      total += value
      any = true
    }
  return any ? total : null
}

/** Nulls as 0, and 0 for nothing at all: the figures legacy never shows blank. */
export const sumAsZero = (...values: readonly Operand[]): number =>
  values.reduce<number>((total, value) => total + (value ?? 0), 0)
