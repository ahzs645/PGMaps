/**
 * Utility-process entry for whole catchments (`ipc/methods/wholeCatchments.ts`): one request, one
 * reply, then exit. Network reads go through Electron's `net.fetch`, which uses the system's proxy
 * and certificate settings, as the browser does.
 */
import { net } from 'electron'
import { parseWholeCatchmentsRequest } from '@/lib/desktop/contract'
import { measureWholeCatchments } from '@/pages/dev-forestry-roads/wholeCatchmentsOffPage'

globalThis.fetch = net.fetch as typeof fetch

process.parentPort.once('message', async ({ data }) => {
  try {
    const result = await measureWholeCatchments(parseWholeCatchmentsRequest(data))
    process.parentPort.postMessage({ ok: true, result })
  } catch (error) {
    process.parentPort.postMessage({ ok: false, error: error instanceof Error ? error.message : String(error) })
  }
  setImmediate(() => process.exit(0))
})
