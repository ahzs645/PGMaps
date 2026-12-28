// Types for pack.mjs, whose output src/pages/dev-brazil/data.ts unpacks and brazil.test.ts checks.
export declare const COORDINATE_SCALE: number
export declare function packLine(coordinates: ReadonlyArray<readonly [number, number]>): number[]
export declare function packPoint(coordinate: readonly [number, number]): [number, number]
export declare function packTable(
  fields: readonly string[],
  records: ReadonlyArray<Record<string, unknown>>,
): { fields: string[]; rows: unknown[][] }
