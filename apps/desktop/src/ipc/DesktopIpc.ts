/**
 * Every invoke handler goes through here: the sender must be the app window's main frame on a
 * trusted page, and the payload must pass its parser before the handler sees it. `ipcMain` is
 * shared by every webContents, so a handler never trusts the channel alone.
 */
import type { IpcMain, IpcMainInvokeEvent } from 'electron'

export interface DesktopIpc {
  handle<T>(
    channel: string,
    parse: (raw: unknown) => T,
    handler: (input: T, event: IpcMainInvokeEvent) => unknown,
  ): void
}

export function createDesktopIpc(
  ipcMain: IpcMain,
  isTrustedSender: (event: IpcMainInvokeEvent) => boolean,
): DesktopIpc {
  return {
    handle(channel, parse, handler) {
      ipcMain.removeHandler(channel)
      ipcMain.handle(channel, async (event, raw) => {
        if (!isTrustedSender(event)) throw Error(`Rejected ${channel} from a sender that is not the app window.`)
        return handler(parse(raw), event)
      })
    },
  }
}

/** For channels without a payload. */
export const noPayload = (): undefined => undefined
