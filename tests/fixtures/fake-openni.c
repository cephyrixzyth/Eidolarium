// A stand-in OpenNI 2 with one sensor of 64 x 48: a wall at 3 m, and a box at 1 m
// while the file named in FAKE_BOX exists. EIDOLARIUM_OPENNI_LIBRARY points at it.
#include <stdint.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>
typedef struct { int format, width, height, fps; } Mode;
typedef struct { char uri[256], vendor[256], name[256]; uint16_t usbVendor, usbProduct; } Info;
typedef struct { int size; void *data; int sensor; uint64_t timestamp; int index, width, height; Mode mode; int cropping, cropX, cropY, stride; } Frame;
static int frames, opened;
#define STRIDE 160
int oniInitialize(int version) { return version == 2002 ? 0 : 1; }
const char *oniGetExtendedError(void) { return "stand-in error"; }
int oniGetDeviceList(Info **list, int *count) {
  *list = calloc(1, sizeof(Info));
  strcpy((*list)->uri, "fake/1"); strcpy((*list)->vendor, "Acme"); strcpy((*list)->name, "Depth");
  *count = 1;
  return 0;
}
int oniReleaseDeviceList(Info *list) { free(list); return 0; }
int oniDeviceOpen(const char *uri, void **device) { if (strcmp(uri, "fake/1")) return 6; opened++; *device = &opened; return 0; }
int oniDeviceClose(void *device) { opened--; return 0; }
int fakeOpened(void) { return opened; }
int oniDeviceCreateStream(void *device, int sensor, void **stream) { *stream = &frames; return sensor == 3 ? 0 : 3; }
int oniStreamStart(void *stream) { return 0; }
void oniStreamStop(void *stream) {}
void oniStreamDestroy(void *stream) {}
int oniWaitForAnyStream(void **streams, int count, int *ready, int timeout) { usleep(20000); *ready = 0; return 0; }
int oniStreamReadFrame(void *stream, Frame **out) {
  Frame *f = calloc(1, sizeof(Frame));
  uint16_t *d = calloc(48, STRIDE);
  const char *name = getenv("FAKE_BOX");
  int box = name && !access(name, F_OK);
  for (int y = 0; y < 48; y++)
    for (int x = 0; x < 64; x++) d[y * STRIDE / 2 + x] = box && x < 16 && y > 8 ? 1000 : 3000;
  frames++;
  f->size = 48 * STRIDE; f->data = d; f->sensor = 3; f->index = frames; f->width = 64; f->height = 48; f->stride = STRIDE;
  f->mode.format = 100;
  *out = f;
  return 0;
}
void oniFrameRelease(Frame *f) { free(f->data); free(f); }
