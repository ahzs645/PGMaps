/*
 * The cable-layout engine for the phone (pgmaps_cable_layout.h): calls into the wasm2c
 * translation of cable_layout.wasm (generated/cable_layout_wasm.c), exactly as
 * src/pages/dev-forestry-roads/cableLayout/cableLayout.ts calls the WebAssembly in the browser:
 * cl_alloc a buffer in the instance's linear memory, copy the input in, call, cl_free it, and read
 * the result at cl_result_ptr. MIT licensed, as PGMaps.
 *
 * Instances. pcl_call makes an instance for the one job and frees it after, so jobs run on any
 * thread at the same time with nothing shared (an instance is about 1.1 MB of linear memory and
 * the module's data, made in well under a millisecond). The stepped functions keep one instance,
 * as the browser's worker keeps one, behind a lock: the WebAssembly holds one search at a time.
 *
 * Traps. Every call into the WebAssembly runs under setjmp on wasm2c's thread-local jump buffer;
 * a trap longjmps back, the instance is freed (its state is undefined after a trap) and the call
 * returns PCL_TRAP. The runtime is built with explicit bounds checks and no signal handlers
 * (WASM_RT_USE_MMAP=0, WASM_RT_MEMCHECK_BOUNDS_CHECK=1, WASM_RT_SKIP_SIGNAL_RECOVERY=1), so it
 * installs nothing that competes with the app's own crash handling, and counts call depth
 * (WASM_RT_STACK_DEPTH_COUNT) so deep recursion traps rather than overflowing the native stack.
 */
#include "pgmaps_cable_layout.h"

#include <pthread.h>
#include <stdlib.h>
#include <string.h>

#include "cable_layout_wasm.h"
#include "wasm-rt-impl.h"

/* The build must give every file of the engine the runtime described above (the podspec, the
 * Android CMakeLists.txt): explicit bounds checks, no signal handlers, call depth counted. */
#if WASM_RT_USE_MMAP || !WASM_RT_MEMCHECK_BOUNDS_CHECK || !WASM_RT_SKIP_SIGNAL_RECOVERY || \
    !WASM_RT_STACK_DEPTH_COUNT
#error "Build the cable-layout engine with WASM_RT_USE_MMAP=0 WASM_RT_MEMCHECK_BOUNDS_CHECK=1 WASM_RT_SKIP_SIGNAL_RECOVERY=1"
#endif

typedef struct {
  w2c_cable__layout wasm;
  int live;
} Instance;

typedef enum { JOB_BEGIN, JOB_STEP, JOB_FINISH, JOB_ANALYZE, JOB_COVER, JOB_SEARCH, JOB_RESULT } JobKind;

typedef struct {
  JobKind kind;
  const double *input;
  size_t len;
  uint32_t budget;
  int status;
  double value;     /* cl_begin's span count, cl_step's share */
  size_t count;     /* a result's length in doubles */
  double *out;      /* JOB_RESULT and pcl_call: a malloc'd copy of the result */
} Job;

static pthread_once_t runtime_once = PTHREAD_ONCE_INIT;
static WASM_RT_THREAD_LOCAL wasm_rt_trap_t last_trap = WASM_RT_TRAP_NONE;

static void runtime_init(void) { wasm_rt_init(); }

const char *pcl_trap_text(void) {
  return last_trap == WASM_RT_TRAP_NONE ? "" : wasm_rt_strerror(last_trap);
}

/* Copies the input into a buffer from the WebAssembly's own allocator, as CableLayoutEngine.withInput
 * does; the caller passes the pointer to one export and frees it with cl_free. Returns 0 when the
 * input cannot be placed (job->status says why). */
static int put_input(Instance *in, Job *job, u32 *ptr, u32 *len) {
  if (job->len > UINT32_MAX / sizeof(double)) {
    job->status = PCL_OUT_OF_MEMORY;
    return 0;
  }
  *len = (u32)job->len;
  *ptr = w2c_cable__layout_cl_alloc(&in->wasm, *len);
  wasm_rt_memory_t *memory = w2c_cable__layout_memory(&in->wasm);
  if ((uint64_t)*ptr + (uint64_t)*len * sizeof(double) > memory->size) {
    job->status = PCL_OUT_OF_MEMORY;
    return 0;
  }
  if (*len > 0) memcpy(memory->data + *ptr, job->input, (size_t)*len * sizeof(double));
  return 1;
}

/* A copy of the instance's result buffer (cl_result_ptr, cl_result_len). */
static void copy_result(Instance *in, Job *job) {
  u32 len = w2c_cable__layout_cl_result_len(&in->wasm);
  u32 ptr = w2c_cable__layout_cl_result_ptr(&in->wasm);
  wasm_rt_memory_t *memory = w2c_cable__layout_memory(&in->wasm);
  if ((uint64_t)ptr + (uint64_t)len * sizeof(double) > memory->size) {
    job->status = PCL_TRAP;
    last_trap = WASM_RT_TRAP_OOB;
    return;
  }
  double *out = malloc(len > 0 ? (size_t)len * sizeof(double) : sizeof(double));
  if (out == NULL) {
    job->status = PCL_OUT_OF_MEMORY;
    return;
  }
  if (len > 0) memcpy(out, memory->data + ptr, (size_t)len * sizeof(double));
  job->out = out;
  job->count = len;
}

static void body(Instance *in, Job *job) {
  switch (job->kind) {
    case JOB_BEGIN: {
      u32 ptr, len;
      if (!put_input(in, job, &ptr, &len)) return;
      job->value = w2c_cable__layout_cl_begin(&in->wasm, ptr, len);
      w2c_cable__layout_cl_free(&in->wasm, ptr, len);
      return;
    }
    case JOB_STEP:
      job->value = w2c_cable__layout_cl_step(&in->wasm, job->budget);
      return;
    case JOB_FINISH:
      job->count = w2c_cable__layout_cl_finish(&in->wasm);
      return;
    case JOB_ANALYZE:
    case JOB_COVER: {
      u32 ptr, len;
      if (!put_input(in, job, &ptr, &len)) return;
      job->count = job->kind == JOB_ANALYZE ? w2c_cable__layout_cl_analyze(&in->wasm, ptr, len)
                                            : w2c_cable__layout_cl_cover(&in->wasm, ptr, len);
      w2c_cable__layout_cl_free(&in->wasm, ptr, len);
      return;
    }
    case JOB_SEARCH: {
      /* crate::run: a refused input leaves the error as the result; otherwise cl_finish steps to
       * the end (job.step(4096) until done) and encodes the outcome. */
      Job begin = *job;
      begin.kind = JOB_BEGIN;
      body(in, &begin);
      if (begin.status != PCL_OK) {
        job->status = begin.status;
        return;
      }
      if (begin.value >= 0) w2c_cable__layout_cl_finish(&in->wasm);
      copy_result(in, job);
      return;
    }
    case JOB_RESULT:
      copy_result(in, job);
      return;
  }
}

static void release(Instance *in) {
  if (!in->live) return;
  wasm2c_cable__layout_free(&in->wasm);
  memset(in, 0, sizeof *in);
}

/* Runs the job on the instance (made first if it has none) under wasm2c's trap handler. */
static int run(Instance *in, Job *job) {
  pthread_once(&runtime_once, runtime_init);
  job->status = PCL_OK;
  last_trap = WASM_RT_TRAP_NONE;
  WASM_RT_SAVE_STACK_DEPTH();
  wasm_rt_trap_t trap = (wasm_rt_trap_t)WASM_RT_SETJMP(g_wasm_rt_jmp_buf);
  if (trap != WASM_RT_TRAP_NONE) {
    /* Only `in` and `job` are read here, neither changed since setjmp. */
    g_wasm_rt_jmp_buf.initialized = false;
    last_trap = trap;
    in->live = 1; /* the trap may have come from instantiation itself; free what it made */
    release(in);
    if (job->out != NULL) {
      free(job->out);
      job->out = NULL;
    }
    return PCL_TRAP;
  }
  if (!in->live) {
    wasm2c_cable__layout_instantiate(&in->wasm);
    in->live = 1;
  }
  body(in, job);
  g_wasm_rt_jmp_buf.initialized = false;
  return job->status;
}

/* --- One call per job ---------------------------------------------------------------------- */

int pcl_call(uint32_t op, const double *input, size_t len, double **out, size_t *out_len) {
  *out = NULL;
  *out_len = 0;
  Job job = {0};
  job.input = input;
  job.len = len;
  switch (op) {
    case PCL_OP_SEARCH:
      job.kind = JOB_SEARCH;
      break;
    case PCL_OP_ANALYZE:
    case PCL_OP_COVER: {
      /* The job, then its result copied, on the same instance. */
      job.kind = op == PCL_OP_ANALYZE ? JOB_ANALYZE : JOB_COVER;
      Instance in = {0};
      int status = run(&in, &job);
      if (status == PCL_OK) {
        Job result = {0};
        result.kind = JOB_RESULT;
        status = run(&in, &result);
        *out = result.out;
        *out_len = result.count;
      }
      release(&in);
      return status;
    }
    default:
      return PCL_UNKNOWN_OP;
  }
  Instance in = {0};
  int status = run(&in, &job);
  release(&in);
  if (status == PCL_OK) {
    *out = job.out;
    *out_len = job.count;
  }
  return status;
}

static pthread_once_t format_once = PTHREAD_ONCE_INIT;
static int format_status = PCL_TRAP;
static double format_version = 0;

static void read_format(void) {
  /* An empty input is refused with the codec's error form, [VERSION, 1, code]. */
  double *reply = NULL;
  size_t count = 0;
  format_status = pcl_call(PCL_OP_ANALYZE, NULL, 0, &reply, &count);
  if (format_status == PCL_OK && count == 0) format_status = PCL_TRAP;
  if (format_status == PCL_OK) format_version = reply[0];
  free(reply);
}

int pcl_format(double *version) {
  pthread_once(&format_once, read_format);
  *version = format_version;
  return format_status;
}

/* --- The stepped interface ----------------------------------------------------------------- */

static pthread_mutex_t shared_lock = PTHREAD_MUTEX_INITIALIZER;
static Instance shared = {0};

static int run_shared(Job *job) {
  pthread_mutex_lock(&shared_lock);
  int status = run(&shared, job);
  pthread_mutex_unlock(&shared_lock);
  return status;
}

int pcl_begin(const double *input, size_t len, double *spans) {
  Job job = {0};
  job.kind = JOB_BEGIN;
  job.input = input;
  job.len = len;
  int status = run_shared(&job);
  *spans = job.value;
  return status;
}

int pcl_step(uint32_t budget, double *share) {
  Job job = {0};
  job.kind = JOB_STEP;
  job.budget = budget;
  int status = run_shared(&job);
  *share = job.value;
  return status;
}

int pcl_finish(size_t *result_len) {
  Job job = {0};
  job.kind = JOB_FINISH;
  int status = run_shared(&job);
  *result_len = job.count;
  return status;
}

int pcl_analyze(const double *input, size_t len, size_t *result_len) {
  Job job = {0};
  job.kind = JOB_ANALYZE;
  job.input = input;
  job.len = len;
  int status = run_shared(&job);
  *result_len = job.count;
  return status;
}

int pcl_cover(const double *input, size_t len, size_t *result_len) {
  Job job = {0};
  job.kind = JOB_COVER;
  job.input = input;
  job.len = len;
  int status = run_shared(&job);
  *result_len = job.count;
  return status;
}

int pcl_result(double **out, size_t *out_len) {
  Job job = {0};
  job.kind = JOB_RESULT;
  int status = run_shared(&job);
  *out = job.out;
  *out_len = job.count;
  return status;
}
