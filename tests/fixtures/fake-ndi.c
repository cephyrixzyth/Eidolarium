/* A stand-in NDI runtime for tests/ndi-input-smoke.cjs: one source, "FAKE (Bars)",
   with colored video quadrants and a stereo square wave.
   Build: gcc -shared -fPIC -o /tmp/libfakendi.so tests/fixtures/fake-ndi.c
   Run:   EIDOLARIUM_NDI_LIBRARY=/tmp/libfakendi.so python3 launch.py --no-browser */
#include <stdint.h>
#include <stdbool.h>
#include <stdlib.h>
#include <string.h>
#ifdef _WIN32
#include <windows.h>
#define API __declspec(dllexport)
static void pause_ms(unsigned ms) { Sleep(ms); }
#else
#include <unistd.h>
#define API
static void pause_ms(unsigned ms) { usleep(ms * 1000); }
#endif
typedef struct { const char* name; const char* url; } src_t;
typedef struct { int xres,yres,fourcc,frn,frd; float ar; int fft; int64_t tc; uint8_t* p; int stride; const char* meta; int64_t ts; } vf_t;
typedef struct { int rate,channels,samples; int64_t tc; float* p; int stride; const char* meta; int64_t ts; } af_t;
static src_t srcs[1] = {{"FAKE (Bars)", 0}};
static int n = 0, format = 2;
API bool NDIlib_initialize(void){return true;}
API void* NDIlib_find_create_v2(void* c){return (void*)1;}
API void NDIlib_find_destroy(void* f){}
API const src_t* NDIlib_find_get_current_sources(void* f, uint32_t* c){*c=1;return srcs;}
typedef struct { src_t source; int color; int bandwidth; } rc_t;
API void* NDIlib_recv_create_v3(const rc_t* c){format=c->color;return (void*)2;}
API void NDIlib_recv_destroy(void* r){}
API int NDIlib_recv_capture_v2(void* r, vf_t* v, af_t* a, void* m, uint32_t t){
  if (a) {
    pause_ms(20);
    int samples=960, stride=992;
    float* pcm=calloc(2*stride,sizeof(float));
    for (int i=0;i<samples;i++) {
      pcm[i]=i%240<120 ? 0.4f : -0.4f;
      pcm[stride+i]=pcm[i]*0.5f;
    }
    memset(a,0,sizeof *a);
    a->rate=48000; a->channels=2; a->samples=samples; a->p=pcm; a->stride=stride*sizeof(float);
    return 2;
  }
  pause_ms(33); n++;
  int w=320,h=180,s=w*4+64; uint8_t* p=calloc(s*h,1);
  for(int y=0;y<h;y++)for(int x=0;x<w;x++){uint8_t* q=p+y*s+x*4; q[0]=x<w/2?255:0; q[1]=y<h/2?255:0; q[2]=(n*4)&255; q[3]=255;}
  int cc='R'|'G'<<8|'B'<<16|'A'<<24;
  if (format==3) { /* UYVY in BT.709, two pixels at a time */
    cc='U'|'Y'<<8|'V'<<16|'Y'<<24;
    for(int y=0;y<h;y++)for(int x=0;x<w;x+=2){uint8_t* q=p+y*s+x*4; float r=q[0],g=q[1],b=q[2],l=.2126f*r+.7152f*g+.0722f*b;
      uint8_t* o=p+y*s+x*2; uint8_t Y=16.5f+l*219/255; o[0]=128.5f+(b-l)/1.8556f*224/255; o[2]=128.5f+(r-l)/1.5748f*224/255; o[1]=o[3]=Y;}
  }
  memset(v,0,sizeof *v); v->fourcc=cc; v->xres=w; v->yres=h; v->p=p; v->stride=s; return 1;}
API void NDIlib_recv_free_video_v2(void* r, vf_t* v){free(v->p);}
API void NDIlib_recv_free_audio_v2(void* r, af_t* a){free(a->p);}
typedef struct { bool program, preview; } tally_t;
static int told = -1;
API bool NDIlib_recv_set_tally(void* r, const tally_t* t){told=t->program; return true;}
API int fake_tally(void){return told;}
/* send side stubs so video_out loader is happy too */
API void* NDIlib_send_create(void* c){return 0;} API void NDIlib_send_destroy(void* s){}
API void NDIlib_send_send_video_v2(void* s, void* v){} API int NDIlib_send_get_no_connections(void* s, uint32_t t){return 0;}
