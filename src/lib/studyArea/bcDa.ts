// Shared by the web study area, the Field input generator and the native map.
export const bcDaManifest = '/data/census/bc-da-simplified/manifest.json'
type Chunk = { path: string }
type Manifest = { chunks: Chunk[]; levels?: { id: string; chunks: Chunk[] }[] }
export function overviewPaths(manifest: Manifest) {
  const chunks = manifest.levels?.find((level) => level.id === 'overview')?.chunks ?? manifest.chunks
  return chunks.map(({ path }) => {
    if (!/^(?:[a-z0-9_-]+\/)*[a-z0-9_-]+\.geojson$/i.test(path)) throw Error('Invalid census chunk path.')
    return bcDaManifest.slice(0, bcDaManifest.lastIndexOf('/') + 1) + path
  })
}
export function daCode(p: Record<string, unknown> | null) {
  return String(p?.boundaryCode ?? p?.DAUID ?? p?.id ?? '').trim()
}
