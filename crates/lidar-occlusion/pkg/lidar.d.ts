/* tslint:disable */
/* eslint-disable */

export class Analysis {
    private constructor();
    free(): void;
    [Symbol.dispose](): void;
    /**
     * [source,channel,time,originX,originY,originZ,lastX,lastY,lastZ,groundOrWater] per traced pulse.
     */
    beams(): Float64Array;
    /**
     * X fastest, then Y, then Z. 0 unknown, 1 occluded, 2 empty, 3 filled.
     */
    cells(): Uint8Array;
    /**
     * Number of distinct (source, scanner channel, GPS time) groups.
     */
    groups(): number;
    /**
     * Ambiguous, incomplete or out-of-order pulse groups.
     */
    incomplete(): number;
    /**
     * [source,channel,time,x,y,z,support,rms] per sensor fit.
     */
    track(): Float64Array;
}

/**
 * Analyze decoded return rows and [xmin,ymin,zmin,nx,ny,nz,cellSize] in metres.
 * Copy out the required arrays and call free() on the result.
 */
export function analyze_plot(rows: Float64Array, spec: Float64Array, window_seconds: number): Analysis;

/**
 * Input four XYZ triples. Output closest XYZ on AB then closest XYZ on CD.
 */
export function closest(a: Float64Array, b: Float64Array, c: Float64Array, d: Float64Array): Float64Array;

/**
 * Decode a small LAS/LAZ plot. Exclude withheld and noise records.
 * Rows: x, y, z, gpsTime, sourceId, scannerChannel, returnNumber, count, groundOrWater.
 */
export function decode_las(bytes: Uint8Array): Float64Array;

/**
 * Flat X-fastest cell indices crossed by the clipped segment.
 */
export function traverse(spec: Float64Array, start: Float64Array, end: Float64Array): Uint32Array;

export type InitInput = RequestInfo | URL | Response | BufferSource | WebAssembly.Module;

export interface InitOutput {
    readonly memory: WebAssembly.Memory;
    readonly __wbg_analysis_free: (a: number, b: number) => void;
    readonly analysis_beams: (a: number, b: number) => void;
    readonly analysis_cells: (a: number, b: number) => void;
    readonly analysis_groups: (a: number) => number;
    readonly analysis_incomplete: (a: number) => number;
    readonly analysis_track: (a: number, b: number) => void;
    readonly analyze_plot: (a: number, b: number, c: number, d: number, e: number, f: number) => void;
    readonly closest: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number, i: number) => void;
    readonly decode_las: (a: number, b: number, c: number) => void;
    readonly traverse: (a: number, b: number, c: number, d: number, e: number, f: number, g: number) => void;
    readonly __wbindgen_add_to_stack_pointer: (a: number) => number;
    readonly __wbindgen_export: (a: number, b: number, c: number) => void;
    readonly __wbindgen_export2: (a: number, b: number) => number;
}

export type SyncInitInput = BufferSource | WebAssembly.Module;

/**
 * Instantiates the given `module`, which can either be bytes or
 * a precompiled `WebAssembly.Module`.
 *
 * @param {{ module: SyncInitInput }} module - Passing `SyncInitInput` directly is deprecated.
 *
 * @returns {InitOutput}
 */
export function initSync(module: { module: SyncInitInput } | SyncInitInput): InitOutput;

/**
 * If `module_or_path` is {RequestInfo} or {URL}, makes a request and
 * for everything else, calls `WebAssembly.instantiate` directly.
 *
 * @param {{ module_or_path: InitInput | Promise<InitInput> }} module_or_path - Passing `InitInput` directly is deprecated.
 *
 * @returns {Promise<InitOutput>}
 */
export default function __wbg_init (module_or_path?: { module_or_path: InitInput | Promise<InitInput> } | InitInput | Promise<InitInput>): Promise<InitOutput>;
