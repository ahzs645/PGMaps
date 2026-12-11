/*
 * The cable-layout engine for the phone: the browser's own cable_layout.wasm, translated to C by
 * wasm2c (generated/cable_layout_wasm.c, scripts/generate-cable-wasm2c.mjs), behind the interface
 * the Expo module's Swift and JNI glue call. MIT licensed, as PGMaps.
 *
 * Buffers are arrays of IEEE 754 doubles in the layout of crates/cable-layout/src/codec.rs, which
 * src/pages/dev-forestry-roads/cableLayout/cableLayout.ts mirrors. Every function returns a status:
 * PCL_OK, or why it failed. A trap in the WebAssembly (an out-of-bounds access, a Rust panic, which
 * the WebAssembly turns into `unreachable`, running out of memory) is caught and returned as
 * PCL_TRAP with its name (pcl_trap_text); it never ends the process.
 */
#ifndef PGMAPS_CABLE_LAYOUT_H
#define PGMAPS_CABLE_LAYOUT_H

#include <stddef.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

#define PCL_OK 0
#define PCL_UNKNOWN_OP 1     /* pcl_call's op is not 1, 2 or 3 */
#define PCL_TRAP 2           /* the WebAssembly trapped; pcl_trap_text names the trap */
#define PCL_OUT_OF_MEMORY 3  /* the input does not fit, or a host buffer could not be allocated */

#define PCL_OP_SEARCH 1u  /* a whole search: cl_begin, then cl_finish */
#define PCL_OP_ANALYZE 2u /* the layout appended to the input, analysed: cl_analyze */
#define PCL_OP_COVER 3u   /* a batch of coverage lines: cl_cover */

/* The name of the last trap on this thread (wasm2c's wasm_rt_strerror), or "" when none. */
const char *pcl_trap_text(void);

/* The buffer format's version (the codec's VERSION), read from the WebAssembly's own reply to an
 * empty input. */
int pcl_format(double *version);

/* --- One call per job, on its own instance: any thread, at the same time -------------------- */

/* Runs job `op` on `len` doubles at `input` in a new instance and puts a copy of the reply, of
 * `*out_len` doubles, at `*out`, to be freed with free(). Refused input is a reply too (the
 * codec's error form). */
int pcl_call(uint32_t op, const double *input, size_t len, double **out, size_t *out_len);

/* --- The browser's stepped interface, on one shared instance behind a lock ------------------- */

int pcl_begin(const double *input, size_t len, double *spans);
int pcl_step(uint32_t budget, double *share);
int pcl_finish(size_t *result_len);
int pcl_analyze(const double *input, size_t len, size_t *result_len);
int pcl_cover(const double *input, size_t len, size_t *result_len);
/* A copy of the last result, to be freed with free(). */
int pcl_result(double **out, size_t *out_len);

#ifdef __cplusplus
}
#endif

#endif
