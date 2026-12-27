/** A data file as its bytes. Only `pack-venue.mjs` bundles these, with esbuild's own loader. */
declare module '*.bin' {
  const bytes: Uint8Array<ArrayBuffer>
  export default bytes
}
