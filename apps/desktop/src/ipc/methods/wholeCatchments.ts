/** Whole catchments routed in a utility process (`workers/whole-catchments.ts`), and their cancel. */
import {
  DESKTOP_CHANNELS,
  parseRequestId,
  parseWholeCatchmentsRequest,
  type WholeCatchmentsResult,
} from '../../../../../src/lib/desktop/contract.ts'
import { runUtilityJob } from '../../jobs/UtilityJob.ts'
import type { DesktopIpc } from '../DesktopIpc.ts'

export function installWholeCatchments(ipc: DesktopIpc, entry: string) {
  const active = new Map<string, AbortController>()
  ipc.handle(DESKTOP_CHANNELS.wholeCatchments, parseWholeCatchmentsRequest, async (request) => {
    if (active.has(request.requestId)) throw Error('That request is already running.')
    const controller = new AbortController()
    active.set(request.requestId, controller)
    try {
      return await runUtilityJob<WholeCatchmentsResult>({
        entry,
        serviceName: 'PGMaps whole catchments',
        message: request,
        signal: controller.signal,
        timeoutMs: 10 * 60_000,
      })
    } finally {
      active.delete(request.requestId)
    }
  })
  ipc.handle(DESKTOP_CHANNELS.wholeCatchmentsCancel, parseRequestId, (requestId) => {
    active.get(requestId)?.abort()
  })
  return {
    cancelAll: () => {
      for (const controller of active.values()) controller.abort()
    },
  }
}
