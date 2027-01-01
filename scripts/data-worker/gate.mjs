/* global clearTimeout, setTimeout, console */
// One stable identity for all PGMaps delivery Workers. Never cache grants.
const blocked = new WeakMap()
export async function allowRead(namespace) {
  if (!namespace || Date.now() < (blocked.get(namespace) || 0)) return false
  let timer
  try {
    const result = await Promise.race([
      namespace.getByName('pgmaps').reserve(),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(Error('Budget timeout')), 5000)
      }),
    ])
    if (result?.granted === true) return true
    if (result?.granted === false && Number.isFinite(result.reset)) {
      blocked.set(namespace, Math.min(result.reset, Date.now() + 60000))
    }
  } catch {
    console.error(JSON.stringify({ event: 'pgmaps_budget_unavailable' }))
  } finally {
    clearTimeout(timer)
  }
  return false
}
