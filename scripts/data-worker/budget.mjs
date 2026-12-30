/* global console */
export const LIMIT = 1_000_000
const warnings = [500_000, 800_000]

export function cycle(now) {
  const date = new Date(now)
  const year = date.getUTCFullYear()
  const month = date.getUTCMonth() - (date.getUTCDate() < 18 ? 1 : 0)
  return {
    start: new Date(Date.UTC(year, month, 18)).toISOString().slice(0, 10),
    reset: Date.UTC(year, month + 1, 18),
  }
}

export function initialize(sql) {
  sql.exec('CREATE TABLE IF NOT EXISTS cycles (start TEXT PRIMARY KEY, reads INTEGER NOT NULL)')
  sql.exec('CREATE TABLE IF NOT EXISTS pending (start TEXT, threshold INTEGER, PRIMARY KEY(start,threshold))')
}

// Synchronous SQL in one DO turn. The output gate holds grants until writes commit.
// Conservative reservations include failed reads and abandoned requests.
export async function reserve(storage, now) {
  const { start, reset } = cycle(now)
  const { sql } = storage
  // Rollout allowance for earlier December traffic. INSERT only, never re-seed on restart.
  const initial = start === '2026-12-18' ? 14_000 : 0
  const [row] = sql.exec(
    'INSERT INTO cycles VALUES (?, ?) ON CONFLICT(start) DO UPDATE SET reads=reads+1 WHERE reads < ? RETURNING reads',
    start,
    initial + 1,
    LIMIT,
  )
  if (!row) return { granted: false, reset }
  if (warnings.includes(row.reads)) {
    sql.exec('INSERT INTO pending VALUES (?, ?)', start, row.reads)
    await storage.setAlarm(now + 1000)
  }
  return { granted: true }
}

// Keep delivery off the tile request. Re-arm before network I/O so a failed send
// survives a restart and the platform's finite automatic alarm retries.
export async function notify(storage, env, now) {
  const { sql } = storage
  const jobs = [...sql.exec('SELECT start, threshold FROM pending ORDER BY start, threshold')]
  if (!jobs.length) return
  await storage.setAlarm(now + 15 * 60_000)
  for (const { start, threshold } of jobs) {
    const reset = new Date(cycle(Date.parse(start)).reset).toISOString()
    const action =
      threshold === 500_000
        ? 'Check traffic growth, cache hits and unusual paths.'
        : 'Investigate now. Pause bulk downloads and contain abusive traffic with narrowly scoped WAF rules.'
    try {
      await env.EMAIL.send({
        from: 'pgmaps-alerts@ahmadjalil.com',
        to: env.ALERT_TO,
        subject: 'PGMaps R2 warning at ' + threshold.toLocaleString('en-US') + ' reads for ' + start,
        text: [
          'PGMaps reserved ' + threshold + ' of ' + LIMIT + ' origin reads for the cycle starting ' + start + ' UTC.',
          'At the cutoff, uncached data requests return 503 until ' + reset + '.',
          action,
          'Check pgmaps-data / ReadBudget / pgmaps and docs/r2-read-budget.md in the PGMaps repository.',
        ].join('\n'),
      })
      sql.exec('DELETE FROM pending WHERE start=? AND threshold=?', start, threshold)
    } catch {
      console.error(JSON.stringify({ event: 'pgmaps_warning_pending', start, threshold }))
    }
  }
}
