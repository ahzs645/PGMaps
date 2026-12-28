// lerc 3 (Esri's JavaScript LERC decoder, a dependency of geotiff) ships no types.
declare module 'lerc' {
  interface LercDecoded {
    width: number
    height: number
    pixelType: string
    /** One array per band. */
    pixels: ArrayLike<number>[]
    /** 1 where a cell holds data; absent when every cell does. */
    mask?: Uint8Array | null
  }
  const Lerc: { decode(buffer: ArrayBuffer, options?: Record<string, unknown>): LercDecoded }
  export default Lerc
}
