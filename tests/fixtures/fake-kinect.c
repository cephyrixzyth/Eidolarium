// A stand-in Kinect20 library: the few table entries depth_in.py uses, at their places.
#include <stdint.h>
#include <stddef.h>
typedef struct { void **table; } Obj;
static int live, running;
int fakeLive(void) { return live * 10 + running; }
static int32_t bad(Obj *o) { return -1; }
static int32_t release(Obj *o) { live--; return 0; }
static int32_t start(Obj *o) { running++; return 0; }
static int32_t stop(Obj *o) { running--; return 0; }
static int32_t copy(Obj *o, uint32_t n, uint16_t *out) {
  if (n != 512 * 424) return -1;
  for (uint32_t i = 0; i < n; i++) out[i] = i % 512;
  return 0;
}
static void *frameTable[] = {bad, bad, release, copy};
static Obj frame = {frameTable};
static int32_t latest(Obj *o, Obj **out) { static int n; if (n++ % 2) return -1; live++; *out = &frame; return 0; }
static void *readerTable[] = {bad, bad, release, bad, bad, bad, latest};
static Obj reader = {readerTable};
static int32_t openReader(Obj *o, Obj **out) { live++; *out = &reader; return 0; }
static void *sourceTable[] = {bad, bad, release, bad, bad, bad, bad, openReader};
static Obj source = {sourceTable};
static int32_t depthSource(Obj *o, Obj **out) { live++; *out = &source; return 0; }
static void *sensorTable[] = {bad, bad, release, bad, bad, bad, start, stop, bad, bad, bad, depthSource};
static Obj sensor = {sensorTable};
int32_t GetDefaultKinectSensor(Obj **out) { live++; *out = &sensor; return 0; }
