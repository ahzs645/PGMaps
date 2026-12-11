/*
 * JNI glue between CableLayoutNative.kt and the cable-layout engine's C interface
 * (native/pgmaps_cable_layout.h: the browser's cable_layout.wasm translated by wasm2c). Bytes
 * cross as Java byte arrays holding little-endian doubles; each input is copied into aligned
 * memory before the engine reads it. A failure, a trap in the WebAssembly included, is thrown as a
 * Java exception, which the Expo module hands JavaScript as an error. MIT licensed, as PGMaps.
 */
#include <jni.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "pgmaps_cable_layout.h"

static void throw_named(JNIEnv *env, const char *class_name, const char *message) {
  jclass type = (*env)->FindClass(env, class_name);
  if (type != NULL) (*env)->ThrowNew(env, type, message);
}

/* Throws for any status but PCL_OK; returns 1 when it threw. */
static int failed(JNIEnv *env, int status) {
  char message[160];
  switch (status) {
    case PCL_OK:
      return 0;
    case PCL_UNKNOWN_OP:
      throw_named(env, "java/lang/IllegalArgumentException", "Unknown cable-layout operation");
      return 1;
    case PCL_TRAP:
      snprintf(message, sizeof message, "The cable-layout engine trapped: %s", pcl_trap_text());
      throw_named(env, "java/lang/IllegalStateException", message);
      return 1;
    case PCL_OUT_OF_MEMORY:
      throw_named(env, "java/lang/OutOfMemoryError", "The cable-layout engine ran out of memory");
      return 1;
    default:
      snprintf(message, sizeof message, "The cable-layout engine failed with status %d", status);
      throw_named(env, "java/lang/IllegalStateException", message);
      return 1;
  }
}

/* The array's bytes as doubles, in memory the caller frees; NULL (with an exception thrown) when
 * not a whole number of doubles or out of memory. */
static double *read_doubles(JNIEnv *env, jbyteArray input, size_t *count) {
  jsize bytes = (*env)->GetArrayLength(env, input);
  if (bytes % (jsize)sizeof(double) != 0) {
    throw_named(env, "java/lang/IllegalArgumentException", "The input is not a whole number of doubles");
    return NULL;
  }
  *count = (size_t)bytes / sizeof(double);
  double *doubles = malloc(bytes > 0 ? (size_t)bytes : sizeof(double));
  if (doubles == NULL) {
    failed(env, PCL_OUT_OF_MEMORY);
    return NULL;
  }
  (*env)->GetByteArrayRegion(env, input, 0, bytes, (jbyte *)doubles);
  return doubles;
}

static jbyteArray to_bytes(JNIEnv *env, const double *doubles, size_t count) {
  jsize bytes = (jsize)(count * sizeof(double));
  jbyteArray out = (*env)->NewByteArray(env, bytes);
  if (out != NULL && bytes > 0) (*env)->SetByteArrayRegion(env, out, 0, bytes, (const jbyte *)doubles);
  return out;
}

#define NATIVE(name) Java_expo_modules_pgmapscablelayout_CableLayoutNative_##name

JNIEXPORT jdouble JNICALL NATIVE(format)(JNIEnv *env, jclass cls) {
  (void)cls;
  double version = 0;
  failed(env, pcl_format(&version));
  return version;
}

JNIEXPORT jbyteArray JNICALL NATIVE(call)(JNIEnv *env, jclass cls, jint op, jbyteArray input) {
  (void)cls;
  size_t count = 0;
  double *doubles = read_doubles(env, input, &count);
  if (doubles == NULL) return NULL;
  double *reply = NULL;
  size_t length = 0;
  int status = pcl_call((uint32_t)op, doubles, count, &reply, &length);
  free(doubles);
  jbyteArray out = failed(env, status) ? NULL : to_bytes(env, reply, length);
  free(reply);
  return out;
}

JNIEXPORT jdouble JNICALL NATIVE(begin)(JNIEnv *env, jclass cls, jbyteArray input) {
  (void)cls;
  size_t count = 0;
  double *doubles = read_doubles(env, input, &count);
  if (doubles == NULL) return 0;
  double spans = 0;
  int status = pcl_begin(doubles, count, &spans);
  free(doubles);
  failed(env, status);
  return spans;
}

JNIEXPORT jdouble JNICALL NATIVE(step)(JNIEnv *env, jclass cls, jint budget) {
  (void)cls;
  double share = 0;
  failed(env, pcl_step(budget < 0 ? 0u : (uint32_t)budget, &share));
  return share;
}

JNIEXPORT jlong JNICALL NATIVE(finish)(JNIEnv *env, jclass cls) {
  (void)cls;
  size_t length = 0;
  failed(env, pcl_finish(&length));
  return (jlong)length;
}

static jlong measured(JNIEnv *env, jbyteArray input, int (*job)(const double *, size_t, size_t *)) {
  size_t count = 0;
  double *doubles = read_doubles(env, input, &count);
  if (doubles == NULL) return 0;
  size_t length = 0;
  int status = job(doubles, count, &length);
  free(doubles);
  failed(env, status);
  return (jlong)length;
}

JNIEXPORT jlong JNICALL NATIVE(analyze)(JNIEnv *env, jclass cls, jbyteArray input) {
  (void)cls;
  return measured(env, input, pcl_analyze);
}

JNIEXPORT jlong JNICALL NATIVE(cover)(JNIEnv *env, jclass cls, jbyteArray input) {
  (void)cls;
  return measured(env, input, pcl_cover);
}

JNIEXPORT jbyteArray JNICALL NATIVE(result)(JNIEnv *env, jclass cls) {
  (void)cls;
  double *reply = NULL;
  size_t length = 0;
  int status = pcl_result(&reply, &length);
  jbyteArray out = failed(env, status) ? NULL : to_bytes(env, reply, length);
  free(reply);
  return out;
}
