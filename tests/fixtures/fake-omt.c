/* A stand-in OMT library for tests/omt-smoke.cjs. "FAKE (Bars)" has coloured quadrants
   (UYVY in HD colours) and a square wave; "FAKE (Sent)" returns the last picture that
   was sent, so output and input are checked in one go.
   Build: gcc -shared -fPIC -o /tmp/libfakeomt.so tests/fixtures/fake-omt.c
   Run:   EIDOLARIUM_OMT_LIBRARY=/tmp/libfakeomt.so python3 launch.py --no-browser --omt-discovery 127.0.0.1:6399 */
#include <pthread.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>
#define W 320
#define H 720
#define BGRA 0x41524742
#define UYVY 0x59565955
typedef struct {
  int type; int64_t time; int codec, width, height, stride, flags, rate_n, rate_d; float aspect; int space;
  int rate, channels, samples; void* data; int length; void* packed; int packed_length; void* meta; int meta_length;
} frame_t;
typedef struct { int sent, bgra; frame_t frame; uint8_t* own; float pcm[1920]; } receiver_t;
static pthread_mutex_t lock = PTHREAD_MUTEX_INITIALIZER;
static frame_t last;
static char* names[2] = {"FAKE (Bars)", "FAKE (Sent)"};
static int program = 0;

char** omt_discovery_getaddresses(int* count) { *count = 2; return names; }
void omt_setloggingfilename(const char* name) {}
void omt_settings_set_string(const char* name, const char* value) {}
void* omt_receive_create(const char* source, int types, int format, int flags) {
  receiver_t* r = calloc(1, sizeof *r);
  r->sent = strstr(source, "Sent") != 0;
  r->bgra = format == 2;
  r->own = calloc(1, 1920 * 1080 * 4);
  return r;
}
void omt_receive_destroy(receiver_t* r) { free(r->own); free(r); }
void omt_receive_settally(receiver_t* r, int* tally) { program = tally[1]; }
frame_t* omt_receive(receiver_t* r, int types, int wait) {
  frame_t* f = &r->frame;
  usleep(20000);
  memset(f, 0, sizeof *f);
  f->type = types;
  if (types == 4) {
    for (int i = 0; i < 960; i++) r->pcm[960 + i] = (r->pcm[i] = i % 240 < 120 ? 0.4f : -0.4f) * 0.5f;
    f->rate = 48000; f->channels = 2; f->samples = 960; f->data = r->pcm;
    return f;
  }
  f->data = r->own;
  if (r->sent) {
    pthread_mutex_lock(&lock);
    if (last.data) memcpy(r->own, last.data, last.length);
    f->codec = BGRA; f->width = last.width; f->height = last.height; f->stride = last.stride; f->flags = last.flags;
    pthread_mutex_unlock(&lock);
    return f->width ? f : 0;
  }
  /* Red, green, blue and white in BT.709. */
  static const uint8_t bars[4][3] = {{63, 102, 240}, {173, 42, 26}, {32, 240, 118}, {235, 128, 128}};
  static const uint8_t bgr[4][3] = {{0, 0, 255}, {0, 255, 0}, {255, 0, 0}, {255, 255, 255}};
  for (int y = 0; y < H; y++)
    for (int x = 0; x < W; x++) {
      int k = (y >= H / 2) * 2 + (x >= W / 2);
      if (r->bgra) { memcpy(r->own + (y * W + x) * 4, bgr[k], 3); continue; }
      uint8_t* p = r->own + (y * W + x) * 2;
      p[0] = bars[k][x % 2 ? 2 : 1]; p[1] = bars[k][0];
    }
  f->codec = r->bgra ? BGRA : UYVY; f->width = W; f->height = H; f->stride = W * (r->bgra ? 4 : 2); f->space = 709;
  return f;
}
void* omt_send_create(const char* name, int quality) { return (void*)1; }
void omt_send_destroy(void* s) {}
int omt_send_connections(void* s) { return 2; }
int omt_send_gettally(void* s, int wait, int* tally) { tally[0] = 0; tally[1] = program; return 1; }
int omt_send(void* s, frame_t* f) {
  pthread_mutex_lock(&lock);
  void* copy = realloc(last.data, f->length);
  memcpy(copy, f->data, f->length);
  last = *f;
  last.data = copy;
  pthread_mutex_unlock(&lock);
  return f->length;
}
