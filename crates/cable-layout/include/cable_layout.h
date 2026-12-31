/*
 * The cable-layout crate's C interface, for native builds (scripts/build-cable-native.mjs).
 * MIT licensed, as PGMaps.
 *
 * Buffers are arrays of IEEE 754 doubles in the layout of src/codec.rs, which
 * src/pages/dev-forestry-roads/cableLayout/cableLayout.ts mirrors (encodeLayoutInput,
 * encodeCoverInput, decodeLayoutResult, decodeCoverResult).
 */
#ifndef CABLE_LAYOUT_H
#define CABLE_LAYOUT_H

#include <stddef.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

/* --- One call per job: no state, any thread ------------------------------------------------ */

#define CL_OP_SEARCH 1u  /* a whole search: cl_begin, cl_step until done, cl_finish */
#define CL_OP_ANALYZE 2u /* the layout appended to the input, analysed: cl_analyze */
#define CL_OP_COVER 3u   /* a batch of coverage lines: cl_cover */

/* Runs job `op` on `len` doubles at `input`. Returns a reply of `*out_len` doubles, to be freed
 * with cl_native_free; NULL with *out_len 0 for an unknown op. Refused input is a reply too
 * (the codec's error form). */
double *cl_native_call(uint32_t op, const double *input, size_t len, size_t *out_len);
void cl_native_free(double *ptr, size_t len);
/* The buffer format's version (the codec's VERSION). */
double cl_native_format(void);

/* --- The stepped interface the browser uses: one search at a time, one shared result -------- */

double *cl_alloc(size_t len);
void cl_free(double *ptr, size_t len);
double cl_begin(const double *ptr, size_t len);
double cl_step(uint32_t budget);
size_t cl_finish(void);
size_t cl_analyze(const double *ptr, size_t len);
size_t cl_cover(const double *ptr, size_t len);
const double *cl_result_ptr(void);
size_t cl_result_len(void);

#ifdef __cplusplus
}
#endif

#endif
