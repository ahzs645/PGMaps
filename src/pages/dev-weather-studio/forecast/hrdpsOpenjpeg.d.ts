// Type only the decode-only entry. The package does not ship declarations.
declare module '@cornerstonejs/codec-openjpeg/decodewasmjs' {
  interface Decoder {
    getEncodedBuffer(size: number): Uint8Array
    getDecodedBuffer(): Uint8ClampedArray
    getFrameInfo(): {
      width: number
      height: number
      bitsPerSample: number
      componentCount: number
      isSigned: boolean
    }
    getIsReversible(): boolean
    decode(): void
    delete(): void
  }
  export interface Module {
    J2KDecoder: new () => Decoder
  }
  export default function initialize(options: {
    locateFile: (file: string) => string
    print: (message: string) => void
  }): Promise<Module>
}
