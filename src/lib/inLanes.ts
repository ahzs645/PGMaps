/**
 * `run` over every item, at most `limit` at once, the results in the items' order. The first
 * rejection (a cancel, say) stops new items starting and is thrown once the items started have
 * settled. No DOM and no network.
 */
export async function inLanes<T, R>(
  items: readonly T[],
  limit: number,
  run: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const out = new Array<R>(items.length)
  let next = 0
  const failures: unknown[] = []
  const lane = async () => {
    while (!failures.length && next < items.length) {
      const i = next++
      try {
        out[i] = await run(items[i], i)
      } catch (error) {
        failures.push(error)
      }
    }
  }
  await Promise.all(Array.from({ length: Math.max(1, Math.min(Math.floor(limit) || 1, items.length)) }, lane))
  if (failures.length) throw failures[0]
  return out
}
