/*
 * Replays encoded cable-layout requests through the native library's C interface, for the parity
 * check (scripts/cable-native/parity.ts). Each request is answered twice: by cl_native_call, the
 * one-call interface the phone module uses, and by the stepped interface the browser drives
 * (cl_begin, cl_step with the request's budget, cl_finish; cl_analyze; cl_cover).
 *
 *   replay <requests> <replies>
 *
 * Requests: per request, u32 op (1 search, 2 analyze, 3 cover), u32 step budget, u32 count, then
 * count doubles. Replies: per request, u32 count and count doubles from the one-call interface,
 * then the same from the stepped interface. Little-endian, as the host is.
 */
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>

#include "cable_layout.h"

static int read_u32(FILE *f, uint32_t *v) { return fread(v, sizeof *v, 1, f) == 1; }

static void write_reply(FILE *out, const double *data, size_t len) {
  uint32_t n = (uint32_t)len;
  fwrite(&n, sizeof n, 1, out);
  if (len) fwrite(data, sizeof *data, len, out);
}

int main(int argc, char **argv) {
  if (argc != 3) {
    fprintf(stderr, "usage: replay <requests> <replies>\n");
    return 2;
  }
  FILE *in = fopen(argv[1], "rb");
  FILE *out = fopen(argv[2], "wb");
  if (!in || !out) {
    perror("replay");
    return 2;
  }
  uint32_t op, budget, count;
  size_t done = 0;
  while (read_u32(in, &op) && read_u32(in, &budget) && read_u32(in, &count)) {
    double *input = malloc((count ? count : 1) * sizeof(double));
    if (count && fread(input, sizeof(double), count, in) != count) {
      fprintf(stderr, "replay: request %zu is cut short\n", done);
      return 2;
    }
    size_t len = 0;
    double *reply = cl_native_call(op, input, count, &len);
    write_reply(out, reply, len);
    cl_native_free(reply, len);

    if (op == CL_OP_SEARCH) {
      if (cl_begin(input, count) >= 0)
        while (cl_step(budget) < 1.0) {
        }
      /* A refused input leaves its error in the result buffer; cl_finish would clear it. */
      if (cl_result_len() == 0) cl_finish();
    } else if (op == CL_OP_ANALYZE) {
      cl_analyze(input, count);
    } else {
      cl_cover(input, count);
    }
    write_reply(out, cl_result_ptr(), cl_result_len());
    free(input);
    done++;
  }
  fclose(out);
  fclose(in);
  fprintf(stderr, "replay: %zu requests\n", done);
  return 0;
}
