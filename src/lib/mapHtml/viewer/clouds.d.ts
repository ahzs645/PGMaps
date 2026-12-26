/** Types of `clouds.js`, for the saver and the tests. */
export interface CloudColumns {
  lng: ArrayLike<number>
  lat: ArrayLike<number>
  z: ArrayLike<number>
  kind?: ArrayLike<number> | null
  strength?: ArrayLike<number> | null
  /** Three numbers a return. */
  rgb?: ArrayLike<number> | null
}
export type CloudBox = [low: number, high: number][]
export interface OpenCloud {
  count: number
  lng: Float64Array
  lat: Float64Array
  z: Float64Array
  kind: Uint8Array | null
  strength: Uint8Array | null
  rgb: Uint8Array[] | null
}
export function packCloud(columns: CloudColumns): { bytes: Uint8Array; box: CloudBox }
export function unpackCloud(
  bytes: Uint8Array,
  shape: { count: number; box: CloudBox; has: readonly string[] },
): OpenCloud
export function classOf(code: number): [name: string, colour: string]
export function besideLine(
  cloud: Pick<OpenCloud, 'count' | 'lng' | 'lat' | 'z' | 'kind'>,
  places: readonly (readonly [number, number])[],
  lengths: readonly number[],
  width: number,
  hidden: ReadonlySet<number>,
): number[]
