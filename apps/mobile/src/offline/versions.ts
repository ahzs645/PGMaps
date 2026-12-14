// Store source-relative paths only. Never persist a request URL with a query or the user's position.
export type Version = { path: string; tag?: string; modified?: string; revision?: string }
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
export function validRevision(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-f]{1,8}-[0-9a-f]{8}$/.test(value)
}
export function validVersions(rows: Version[]) {
  return (
    Array.isArray(rows) &&
    rows.length <= 32 &&
    rows.every(
      (v) =>
        v &&
        publicPath(v.path) &&
        (v.revision === undefined || validRevision(v.revision)) &&
        (v.tag === undefined || (typeof v.tag === 'string' && v.tag.length <= 256)) &&
        (v.modified === undefined || (typeof v.modified === 'string' && Number.isFinite(Date.parse(v.modified)))),
    )
  )
}
export { planet, basemapVersion } from '@/lib/fieldNotes/streetTiles'
