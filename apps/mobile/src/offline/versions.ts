// Store source-relative paths only. Never persist a request URL with a query or the user's position.
export type Version = { path: string; tag?: string; modified?: string }
export function publicPath(path: string) {
  return (
    typeof path === 'string' && path.length < 300 && /^\/data\/[A-Za-z0-9_./-]+$/.test(path) && !path.includes('..')
  )
}
export function sourceVersion(path: string, headers: Pick<Headers, 'get'>): Version {
  const tag = headers.get('etag')?.replace(/^W\//, '')
  const modified = headers.get('last-modified')
  return {
    path,
    tag: tag && tag.length <= 256 ? tag : undefined,
    modified: modified && Number.isFinite(Date.parse(modified)) ? modified : undefined,
  }
}
export function validVersions(rows: Version[]) {
  return (
    Array.isArray(rows) &&
    rows.length <= 32 &&
    rows.every(
      (v) =>
        v &&
        publicPath(v.path) &&
        (v.tag === undefined || (typeof v.tag === 'string' && v.tag.length <= 256)) &&
        (v.modified === undefined || (typeof v.modified === 'string' && Number.isFinite(Date.parse(v.modified)))),
    )
  )
}
export const planet = 'https://tiles.openfreemap.org/planet'
export function basemapVersion(url: unknown) {
  return typeof url === 'string'
    ? /^https:\/\/tiles\.openfreemap\.org\/planet\/([a-z0-9_-]+)\/\{z\}\/\{x\}\/\{y\}\.pbf$/i.exec(url)?.[1]
    : undefined
}
