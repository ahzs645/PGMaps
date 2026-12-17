// Read the shipped surveys directly in node tests without needing a Vite server.
import { vi } from 'vitest'

vi.mock('./surveys', async () => {
  const { readFileSync } = await import('node:fs')
  const read = (name: string) => JSON.parse(readFileSync(new URL(name, import.meta.url), 'utf8'))
  return { study: read('prince-george.json'), sample: read('lidar-sample.json'), history: read('fire-history.json') }
})
