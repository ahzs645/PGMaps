// Keep large files out of history.state and persistent storage. Give the lazy
// route time to load, then release our reference even if navigation was cancelled.
let pending: File | null = null
let expiry: ReturnType<typeof setTimeout> | undefined

export function passTerrainFile(file: File) {
  pending = file
  clearTimeout(expiry)
  expiry = setTimeout(() => {
    pending = null
  }, 60_000)
}

export function pendingTerrainFile() {
  return pending
}

// Clear only after the receiving route has committed, including when React
// retries a suspended render. A late effect must never discard a newer file.
export function releaseTerrainFile(file: File) {
  if (pending !== file) return
  clearTimeout(expiry)
  pending = null
}
