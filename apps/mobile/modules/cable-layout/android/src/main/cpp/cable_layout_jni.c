/*
 * JNI glue between CableLayoutNative.kt and the cable-layout crate's C interface
 * (cable_layout.h). Bytes cross as Java byte arrays holding little-endian doubles; each input is
 * copied into aligned memory before the crate reads it. MIT licensed, as PGMaps.
 */
#include <jni.h>
#include <stdlib.h>
#include <string.h>

#include "cable_layout.h"

/* The array's bytes as doubles, in memory the caller frees; NULL when not a whole number of doubles. */
static double *read_doubles(JNIEnv *env, jbyteArray input, size_t *count) {
  jsize bytes = (*env)->GetArrayLength(env, input);
  if (bytes % (jsize)sizeof(double) != 0) return NULL;
  *count = (size_t)bytes / sizeof(double);
  double *doubles = malloc(bytes > 0 ? (size_t)bytes : sizeof(double));
  if (doubles == NULL) return NULL;
  (*env)->GetByteArrayRegion(env, input, 0, bytes, (jbyte *)doubles);
  return doubles;
}

static jbyteArray to_bytes(JNIEnv *env, const double *doubles, size_t count) {
  jsize bytes = (jsize)(count * sizeof(double));
  jbyteArray out = (*env)->NewByteArray(env, bytes);
  if (out != NULL && bytes > 0) (*env)->SetByteArrayRegion(env, out, 0, bytes, (const jbyte *)doubles);
  return out;
}

static void throw_argument(JNIEnv *env, const char *message) {
  jclass type = (*env)->FindClass(env, "java/lang/IllegalArgumentException");
  if (type != NULL) (*env)->ThrowNew(env, type, message);
}

#define NATIVE(name) Java_expo_modules_pgmapscablelayout_CableLayoutNative_##name

JNIEXPORT jdouble JNICALL NATIVE(format)(JNIEnv *env, jclass cls) {
  (void)env;
  (void)cls;
  return cl_native_format();
}

JNIEXPORT jbyteArray JNICALL NATIVE(call)(JNIEnv *env, jclass cls, jint op, jbyteArray input) {
  (void)cls;
  size_t count = 0;
  double *doubles = read_doubles(env, input, &count);
  if (doubles == NULL) {
    throw_argument(env, "The input is not a whole number of doubles");
    return NULL;
  }
  size_t length = 0;
  double *reply = cl_native_call((uint32_t)op, doubles, count, &length);
  free(doubles);
  if (reply == NULL) {
    throw_argument(env, "Unknown cable-layout operation");
    return NULL;
  }
  jbyteArray out = to_bytes(env, reply, length);
  cl_native_free(reply, length);
  return out;
}

/* begin, analyze and cover: one input, a number back. */
#define WITH_INPUT(result_type, expr)                                       \
  size_t count = 0;                                                         \
  double *doubles = read_doubles(env, input, &count);                       \
  if (doubles == NULL) {                                                    \
    throw_argument(env, "The input is not a whole number of doubles");      \
    return 0;                                                               \
  }                                                                         \
  result_type value = (expr);                                               \
  free(doubles);                                                            \
  return value;

JNIEXPORT jdouble JNICALL NATIVE(begin)(JNIEnv *env, jclass cls, jbyteArray input) {
  (void)cls;
  WITH_INPUT(jdouble, cl_begin(doubles, count))
}

JNIEXPORT jdouble JNICALL NATIVE(step)(JNIEnv *env, jclass cls, jint budget) {
  (void)env;
  (void)cls;
  return cl_step(budget < 0 ? 0u : (uint32_t)budget);
}

JNIEXPORT jlong JNICALL NATIVE(finish)(JNIEnv *env, jclass cls) {
  (void)env;
  (void)cls;
  return (jlong)cl_finish();
}

JNIEXPORT jlong JNICALL NATIVE(analyze)(JNIEnv *env, jclass cls, jbyteArray input) {
  (void)cls;
  WITH_INPUT(jlong, (jlong)cl_analyze(doubles, count))
}

JNIEXPORT jlong JNICALL NATIVE(cover)(JNIEnv *env, jclass cls, jbyteArray input) {
  (void)cls;
  WITH_INPUT(jlong, (jlong)cl_cover(doubles, count))
}

JNIEXPORT jbyteArray JNICALL NATIVE(result)(JNIEnv *env, jclass cls) {
  (void)cls;
  return to_bytes(env, cl_result_ptr(), cl_result_len());
}
