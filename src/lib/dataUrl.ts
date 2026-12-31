import dataHostsConfig from '@/config/data-hosts.json'
import { parseDataHosts, type DataHost } from './dataHosts'

import { desktopBridge } from './desktop/environment'
import { resolveDataPath } from './resolveDataPath'

/**
 * The hosts serving data folders other than this site, from
 * `src/config/data-hosts.json`. `VITE_DATA_HOSTS_LOCAL=1` ignores the file, so
 * a local build reads a changed bcdatamapper snapshot from public/data before
 * it is published (the sync script then copies every folder too).
 * `VITE_DATA_HOSTS` (the file's JSON) replaces it for a build deployed
 * elsewhere, such as the standalone road designer (docs/data-hosts.md).
 */
export const DATA_HOSTS: readonly DataHost[] =
  import.meta.env.VITE_DATA_HOSTS_LOCAL === '1'
    ? []
    : parseDataHosts(import.meta.env.VITE_DATA_HOSTS ? JSON.parse(import.meta.env.VITE_DATA_HOSTS) : dataHostsConfig)

/**
 * Resolve a root-relative path for this deploy.
 *
 * A `/data/...` path in a folder that `src/config/data-hosts.json` assigns to
 * another host becomes that host's URL. Anything else is resolved against the
 * deploy base: the app is served from `/` by default but from `VITE_BASE_PATH`
 * when deployed under a sub-path, and most data URLs in this repo are written
 * as bare '/data/...' literals. Routing them through here (which `fetchBytes`
 * does for every request) keeps those literals correct under either deploy
 * without each call site having to remember the prefix or the host.
 *
 * A path that already carries the deploy base is not prefixed twice, so
 * resolving a resolved path is harmless. Absolute URLs and already-relative
 * paths are returned untouched.
 */
export function withBase(path: string, hosts: readonly DataHost[] = DATA_HOSTS): string {
  // The native allowlist is compiled from the public scraper outputs. Respect explicit host
  // overrides, versioned URLs and the local-data switch. Workers have no desktop bridge.
  if (
    hosts === DATA_HOSTS &&
    path.startsWith('/data/') &&
    !import.meta.env.VITE_DATA_HOSTS &&
    import.meta.env.VITE_DATA_HOSTS_LOCAL !== '1'
  ) {
    const native = desktopBridge()?.bcDataUrl(path)
    if (native) return native
  }
  return resolveDataPath(path, import.meta.env.BASE_URL, hosts)
}

/**
 * A package link's href: a `/data/...` file goes through `withBase`, since its
 * folder may be served by another host; any other href (a route, an outside
 * page) is left as written.
 */
export function packageLinkHref(href: string): string {
  return href.startsWith('/data/') ? withBase(href) : href
}

/** Build a URL under the deploy base's `data/` directory. */
export function dataUrl(...segments: string[]): string {
  const path = segments
    .map((segment) => segment.replace(/^\/+|\/+$/g, ''))
    .filter(Boolean)
    .join('/')
  return withBase(`/data/${path}`)
}
