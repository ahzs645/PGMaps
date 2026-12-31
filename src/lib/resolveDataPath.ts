import { remoteDataUrl, type DataHost } from './dataHosts'

const ABSOLUTE = /^[a-z][a-z0-9+.-]*:|^\/\//i

/** Apply the same host and deployment rules to an Expo build and a Vite build. */
export function resolveDataPath(path: string, deployBase: string, hosts: readonly DataHost[]): string {
  if (!path.startsWith('/') || ABSOLUTE.test(path)) return path
  const base = (deployBase || '/').replace(/\/$/, '')
  const rootPath = base && path.startsWith(`${base}/`) ? path.slice(base.length) : path
  return remoteDataUrl(rootPath, hosts) ?? `${base}${rootPath}`
}
