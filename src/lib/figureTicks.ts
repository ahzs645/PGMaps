/** Select evenly spaced source positions. Keep the first and last readings even
 * when the sample count is not an exact multiple of the requested interval. */
export function figureTicks<T>(values: readonly T[], limit = 6): T[] {
  const count = Math.min(values.length, Math.max(2, Math.floor(limit)))
  if (count === values.length) return [...values]
  return Array.from({ length: count }, (_, i) => values[Math.round((i * (values.length - 1)) / (count - 1))])
}
