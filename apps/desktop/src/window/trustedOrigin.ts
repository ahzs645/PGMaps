/**
 * Which pages the app trusts with its bridge: its own built site, or in development only the
 * explicit loopback Vite origin. Everything else opens in the system browser, if it is a plain
 * http(s) link. Pure.
 */
import { isAppUrl, URL_ROOT } from '../electron/assetHandler.ts'

export const DEV_ORIGIN = 'http://127.0.0.1:5173'

export function pageOrigin(dev: boolean): string {
  return dev ? DEV_ORIGIN : URL_ROOT
}

export function isTrustedPage(url: string, dev: boolean): boolean {
  if (!dev) return isAppUrl(url)
  try {
    return new URL(url).origin === DEV_ORIGIN
  } catch {
    return false
  }
}

/** The link to hand to the system browser, or `null`: no file:, custom handlers, credentials or commands. */
export function externalLink(url: string): string | null {
  try {
    const parsed = new URL(url)
    if (!['https:', 'http:'].includes(parsed.protocol) || parsed.username || parsed.password) return null
    return parsed.href
  } catch {
    return null
  }
}
