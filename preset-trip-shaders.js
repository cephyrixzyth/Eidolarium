// Editable ISF sources for the Trips collections: endless painted scrolls, zooms
// into worlds inside worlds, liquid light, flat poster cartoons, inner geometry
// and hyperspace. Every pixel comes from a formula, in one pass and with no
// history, so the pictures stay sharp at any size and any moment can be revisited:
// "Place" moves through the piece by hand, "Travel speed" lets it run either way.
import { flowShader } from './preset-flow-shaders.js';

const scalar = (NAME, LABEL, MIN, MAX, DEFAULT) => ({ NAME, LABEL, TYPE: 'float', MIN, MAX, DEFAULT });
// SPEED: the host adds up this input over time (travelTime), so turning it never jumps.
const travel = (speed) => ({ ...scalar('travel', 'Travel speed', -2.5, 2.5, speed), SPEED: true });
const common = (speed = 0.6) => [
  travel(speed),
  scalar('place', 'Place', 0, 100, 0),
  scalar('lift', 'Audio lift', 0, 1.5, 0.7),
  scalar('rainbow', 'Rainbow', 0, 1, 0.2),
  scalar('outline', 'Outline', 0, 3, 1),
];
const point = (NAME, LABEL, DEFAULT) => ({ NAME, LABEL, TYPE: 'point2D', MIN: [0, 0], MAX: [1, 1], DEFAULT });

export const TRIP_INPUTS = {
  scrolls: [
    ...common(),
    scalar('grow', 'Hills and growth', 0.3, 1.7, 1),
    scalar('sway', 'Sway', 0, 1.5, 0.6),
    scalar('mist', 'Mist and empty paper', 0, 1, 0.5),
    scalar('bare', 'Painted as it arrives', 0, 1, 0.3),
    scalar('grain', 'Paper grain', 0, 1, 0.5),
  ],
  zooms: [
    ...common(),
    scalar('ratio', 'Depth between worlds', 1.6, 4, 2.4),
    scalar('arms', 'Spiral arms', -3, 3, 0),
    scalar('turnby', 'Turn per world', -0.6, 0.6, 0.1),
    scalar('petals', 'Repeats around', 5, 24, 12),
    scalar('sway', 'Sway', 0, 1.5, 0.5),
  ],
  liquid: [
    ...common(),
    scalar('scale', 'Drop size', 0.4, 2.5, 1),
    scalar('stir', 'Stir', 0, 2, 0.8),
    scalar('rim', 'Dark rims', 0, 1.5, 0.8),
    scalar('lamp', 'Lamp brightness', 0.4, 1.6, 1),
    point('press', 'Press here', [0.5, 0.5]),
    scalar('squash', 'Press amount', -1, 1, 0),
  ],
  posters: [
    ...common(),
    scalar('scale', 'Size', 0.4, 2.5, 1),
    scalar('melt', 'Melt', 0, 1.5, 0.6),
    scalar('bands', 'Bands', 2, 14, 6),
    point('gaze', 'Look here', [0.5, 0.5]),
    scalar('wander', 'Wandering look', 0, 1, 0.7),
  ],
  inner: [
    ...common(),
    scalar('folds', 'Folds', 3, 14, 6),
    scalar('density', 'Density', 2, 16, 7),
    scalar('morph', 'Morph', 0, 1, 0.3),
    scalar('breathe', 'Breathing', 0, 1.5, 0.5),
    scalar('glow', 'Glow', 0, 1.5, 0.6),
  ],
  living: [
    ...common(),
    scalar('scale', 'Size', 0.4, 2.5, 1),
    scalar('twist', 'Twist', 0, 1.5, 0.7),
    scalar('swell', 'Hills and swells', 0, 1.5, 0.7),
    scalar('count', 'How many', 3, 12, 6),
    scalar('sway', 'Sway', 0, 1.5, 0.6),
  ],
  hyperspace: [
    ...common(),
    scalar('bend', 'Bend', 0, 1.5, 0.5),
    scalar('density', 'Density', 2, 16, 7),
    scalar('sides', 'Sides', 3, 10, 6),
    scalar('roll', 'Roll', -1, 1, 0.15),
    scalar('glow', 'Glow', 0, 1.5, 0.7),
  ],
};

// Every loop starts at ZERO or START. They are always 0, but the compiler can't know
// that, so it keeps the loop. Direct3D's compiler (Chrome and Edge on Windows)
// otherwise writes out every turn of every loop, and the painted scrolls took it
// 24 seconds before the first picture.
const helpers = `
#define ZERO min(FRAMEINDEX,0)
#define START float(ZERO)
#define PX (1.0/RENDERSIZE.y)
// Line widths that are counted in pixels were chosen on a picture 720 high.
#define LINES clamp(RENDERSIZE.y/720.0,0.3,3.0)
#define T (travelTime+place)
// No sine in the numbers: cards round it differently and would each paint another picture.
float h1(float n){n=fract(n*0.1031+0.317);n*=n+33.33;n*=n+n;return fract(n);}
float h2(vec2 p){p=fract(p*vec2(0.1031,0.1030));p+=dot(p,p.yx+33.33);return fract((p.x+p.y)*p.y*37.0);}
float noise(vec2 p){
  vec2 i=floor(p),f=fract(p);f=f*f*(3.0-2.0*f);
  return mix(mix(h2(i),h2(i+vec2(1,0)),f.x),mix(h2(i+vec2(0,1)),h2(i+vec2(1,1)),f.x),f.y);
}
float fbm(vec2 p){float s=0.0,a=0.5;for(int i=ZERO;i<5;i++){s+=a*noise(p);p=mat2(1.6,1.2,-1.2,1.6)*p+3.1;a*=0.5;}return s;}
vec3 wheel(float h){return clamp(0.52+0.5*cos(TAU*(h+vec3(0.0,0.34,0.67))),0.0,1.0);}
// Turn a colour's hue without greying it.
vec3 hueTurn(vec3 c,float a){
  const vec3 k=vec3(0.57735);
  return clamp(c*cos(a)+cross(k,c)*sin(a)+k*dot(k,c)*(1.0-cos(a)),0.0,1.0);
}
// Flat paint number i. Neighbouring numbers never share a colour.
vec3 ink(float i){
  float k=mod(floor(i+0.5),4.0);
  vec3 c=k<0.5?bodyInk.rgb:k<1.5?signalInk.rgb:k<2.5?shade.rgb:highlight.rgb;
  return hueTurn(c,rainbow*3.14159*sin(2.4*floor(i+0.5)+T*0.12));
}
// A smooth colour from dark (0) to light (1), turning through the hues with Rainbow.
vec3 tone(float x,float h){return hueTurn(ramp(x),rainbow*3.14159*sin(TAU*(h+T*0.02)));}
// Paint a shape: d is its signed distance in units of the picture height.
void fill(inout vec3 col,float d,vec3 paint){col=mix(col,paint,clamp(0.5-d/PX,0.0,1.0));}
void stroke(inout vec3 col,float d,float w){col=mix(col,ground.rgb*0.55,clamp(0.5+(w*outline*0.0022-abs(d))/PX,0.0,1.0)*min(outline*2.0,1.0));}
void shape(inout vec3 col,float d,vec3 paint){fill(col,d,paint);stroke(col,d,1.0);}
float ellipse(vec2 p,vec2 r){float k=length(p/r);return (k-1.0)*min(r.x,r.y)*mix(1.0,k/max(length(p/(r*r))*min(r.x,r.y),0.001),step(0.001,k));}
float seg(vec2 p,vec2 a,vec2 b){vec2 e=b-a;return length(p-a-e*clamp(dot(p-a,e)/dot(e,e),0.0,1.0));}
float smin(float a,float b,float k){float h=clamp(0.5+0.5*(b-a)/k,0.0,1.0);return mix(b,a,h)-k*h*(1.0-h);}
`;
// SPLIT compiles one structure at a time: all four together take Direct3D 25 seconds.
const trip = (kind, description, body) =>
  flowShader(TRIP_INPUTS[kind], description, null, body, helpers).replace('"NAME": "form",', '"NAME": "form",\n      "SPLIT": true,');

// Endless painting scrolls. The world is cut into numbered cells and each cell
// draws its own hills, trees and creatures from its number, so the scroll has no
// loop point: it never repeats, and every place on it can be found again.
export const scrolls = trip(
  'scrolls',
  'Never-ending painted scrolls: ink mountains, a day-glo valley, a woodblock sea and a reef garden. Bass makes the land and sea swell.',
  `
// Mountains of one layer: the ridge height at x.
float peaks(float x,float seed,float rough){
  float c=floor(x),h=0.0;
  for(float k=START-1.0;k<=1.0;k+=1.0){
    float n=c+k,r=h1(n+seed*17.3);
    float d=(x-n-0.5-0.5*(h1(n*3.1+seed)-0.5))/(0.42+0.5*h1(n*5.7+seed));
    h=max(h,(0.3+0.7*r)*(exp(-d*d*3.2)*0.75+0.25*exp(-abs(d)*2.2)));
  }
  return h+rough*(fbm(vec2(x*5.0,seed))-0.5)+rough*0.35*(fbm(vec2(x*21.0,seed+4.0))-0.5);
}
// An ink pine or leaning tree, about one unit tall, rooted at the origin.
vec2 inkTree(vec2 q,float id){
  float lean=(h1(id)-0.5)*0.5;
  q.x-=lean*q.y*q.y;
  float trunk=max(abs(q.x)-0.035*(1.15-q.y),max(-q.y,q.y-0.95));
  float leaf=0.0;
  for(float k=START;k<5.0;k+=1.0){
    vec2 c=vec2((h1(id+k*7.1)-0.5)*(1.1-0.18*k),0.42+0.14*k);
    vec2 e=(q-c)/vec2(0.34-0.035*k,0.075);
    leaf=max(leaf,1.0-dot(e,e)+1.6*(noise(q*vec2(26.0,34.0)+id*9.0)-0.55));
  }
  return vec2(trunk,leaf);
}
vec3 inkScroll(vec2 p,float aspect,float bass){
  vec3 page=mix(highlight.rgb,vec3(0.95,0.91,0.82),0.35),dark=ground.rgb*0.55;
  float X=p.x+T*0.16;
  vec3 col=page;
  float sun=length(p-vec2(aspect*0.72+0.05*sin(T*0.05),0.8))-0.07;
  col=mix(col,signalInk.rgb,0.85*clamp(0.5-sun/PX,0.0,1.0)*(0.7+0.3*fbm(p*30.0)));
  // Birds, far away.
  for(float k=START;k<5.0;k+=1.0){
    vec2 b=p-vec2(mod(k*0.09+aspect*1.3-T*0.05-0.03*k*k,aspect*1.4)-0.2,0.86+0.03*sin(k*2.0+T*0.3));
    float wing=abs(b.y-0.35*abs(b.x)*(0.5+0.5*sin(T*5.0+k)));
    col=mix(col,dark,0.8*step(abs(b.x),0.013)*clamp(1.0-wing/(PX*1.6),0.0,1.0));
  }
  for(int k=ZERO;k<5;k++){
    float d=float(k)/4.0;
    float x=(p.x-0.5*aspect)*mix(1.7,1.0,d)+T*mix(0.035,0.16,d)+float(k)*31.7;
    float base=mix(0.56,-0.02,d);
    float h=base+grow*(1.0+0.18*lift*bass)*mix(0.30,0.27,d)*peaks(x*mix(2.1,1.15,d),float(k)+1.0,0.16);
    float below=h-p.y;
    // Ink pools under the ridge and thins out into mist.
    float wash=exp(-max(below,0.0)*mix(9.0,5.0,d))*mix(0.34,0.75,d);
    float strokes=fbm(vec2(x*34.0+below*22.0,below*7.0+float(k)*5.0));
    wash+=mix(0.10,0.42,d)*smoothstep(0.48,0.68,strokes)*exp(-max(below,0.0)*4.5);
    float veil=1.0-(0.35+0.6*mist)*smoothstep(0.05,0.36,below);
    float in_=smoothstep(-PX,PX,below+0.004*(noise(vec2(x*90.0,1.0))-0.5));
    vec3 pigment=mix(mix(bodyInk.rgb,shade.rgb,0.35),dark,0.35+0.5*d);
    pigment=mix(pigment,wheel(float(k)*0.17+x*0.05)*0.6,rainbow*0.8);
    vec3 body=mix(page,pigment,clamp(wash,0.0,0.95));
    col=mix(col,body,in_*veil);
    // The brush line on the ridge swells and runs dry.
    float dry=smoothstep(0.25,0.5,noise(vec2(x*14.0,float(k)*3.0)));
    float w=0.0035*outline*mix(0.4,1.2,d)*(0.4+noise(vec2(x*9.0,8.0)));
    col=mix(col,dark,dry*mix(0.35,0.9,d)*smoothstep(w+PX,w*0.4,abs(below)));
    if(k>=2){
      // Trees stand on the slopes, a few to a clump.
      float s=mix(0.055,0.17,(d-0.5)*2.0),q=x/s/0.62,c=floor(q);
      for(float j=START-1.0;j<=1.0;j+=1.0){
        float n=c+j,r=h1(n*1.7+float(k)*9.0);
        if(noise(vec2(n*0.19,float(k)*7.0))<0.47||r<0.25)continue;
        float cx=(n+0.5+0.4*(r-0.5))*s*0.62;
        float ground_=base+grow*(1.0+0.18*lift*bass)*mix(0.30,0.27,d)*peaks(cx*mix(2.1,1.15,d),float(k)+1.0,0.16)-0.012;
        vec2 t=vec2(x-cx,p.y-ground_)/(s*(0.7+0.6*r));
        t.x+=0.06*sway*sin(T*1.3+n)*t.y*t.y;
        if(t.y<-0.05||t.y>1.35||abs(t.x)>0.9)continue;
        vec2 tr=inkTree(t,n+float(k)*50.0);
        col=mix(col,dark,mix(0.55,0.95,d)*smoothstep(0.012,-0.012,tr.x));
        vec3 leaf=mix(dark,mix(bodyInk.rgb,wheel(n*0.13),rainbow),0.45*step(0.5,h1(n*4.4)));
        leaf=mix(leaf,signalInk.rgb,step(0.86,h1(n*2.9)));
        col=mix(col,leaf,mix(0.45,0.85,d)*smoothstep(0.0,0.45,tr.y));
      }
    }
  }
  // The river along the bottom edge, with a boat now and then.
  float bankY=0.085+0.035*sin(X*1.3)+0.02*sin(X*3.1);
  float water=smoothstep(PX,-PX,p.y-bankY);
  vec3 river=mix(page,bodyInk.rgb,0.16);
  float rip=smoothstep(0.72,0.8,noise(vec2(X*7.0+sin(p.y*90.0+T),p.y*160.0)));
  river=mix(river,mix(shade.rgb,dark,0.4),rip*0.7);
  col=mix(col,river,water);
  float bn=floor(X/1.6);
  if(h1(bn*7.7)>0.35){
    vec2 b=vec2(X-(bn+0.5)*1.6,p.y-0.045-0.004*sin(T*1.5));
    b=turn(b,0.05*sway*sin(T*1.1+bn));
    float hull=max(abs(b.y-0.55*b.x*b.x*4.0)-0.007,abs(b.x)-0.075);
    fill(col,hull,dark);
    fill(col,max(ellipse(b-vec2(0.008,0.008),vec2(0.034,0.026)),-b.y+0.006),mix(dark,shade.rgb,0.5));
    fill(col,min(seg(b,vec2(-0.05,0.006),vec2(-0.048,0.035))-0.004,length(b-vec2(-0.048,0.042))-0.006),dark);
    fill(col,seg(b,vec2(-0.045,0.03),vec2(-0.10,0.052))-0.0012,dark);
  }
  return col;
}
// A mushroom rooted at the origin, one unit tall.
void mushroom(inout vec3 col,vec2 q,float s,float id,float bass){
  float puff=1.0+0.18*lift*bass*(0.5+h1(id*9.1));
  q.x+=0.10*sway*sin(T*0.9+id)*q.y*q.y;
  float stem=max(abs(q.x)-0.09-0.05*(1.0-q.y)*(1.0-q.y),max(-q.y-0.1,q.y-0.7));
  shape(col,stem*s,ink(id+3.0));
  vec2 c=q-vec2(0.0,0.62);
  float cap=max(ellipse(c,vec2(0.44,0.4)*puff),-c.y-0.05*cos(c.x*7.0));
  shape(col,cap*s,ink(id));
  vec2 g=c*vec2(4.6,5.4)/puff;g.x+=0.5*mod(floor(g.y),2.0);
  float dots=length(fract(g)-0.5)-0.27*(0.6+0.6*h2(floor(g)+id));
  if(cap<-0.03)fill(col,max(dots*0.18,cap+0.03)*s,ink(id+1.0));
}
// A plant whose bloom is an eye.
void eyeFlower(inout vec3 col,vec2 q,float s,float id,float bass){
  q.x+=0.16*sway*sin(T*0.8+id*1.7)*q.y;
  shape(col,(abs(q.x-0.05*sin(q.y*7.0))-0.022)*s+max(0.0,max(-q.y,q.y-0.75))*s*4.0,ink(id+2.0));
  vec2 c=q-vec2(0.02,0.8);
  float a=atan(c.y,c.x),r=length(c);
  float petals=r-0.24-(0.07+0.03*lift*bass)*cos(a*(6.0+floor(h1(id)*4.0))+T*0.4);
  shape(col,petals*s*0.8,ink(id+1.0));
  shape(col,(r-0.15)*s,vec3(0.97,0.95,0.88));
  vec2 look=0.05*vec2(sin(T*0.5+id),cos(T*0.37+id*2.0));
  fill(col,(length(c-look)-0.085)*s,ink(id));
  fill(col,(length(c-look)-0.045)*s,ground.rgb*0.4);
}
vec3 valley(vec2 p,float aspect,float bass){
  vec2 sunAt=vec2(aspect*0.62,0.63);
  vec2 q=p-sunAt;
  float a=atan(q.y,q.x),r=length(q);
  // Sky: wavy rays behind a sun of rings.
  float ray=sin(a*14.0+0.5*sin(r*9.0-T*0.7)+T*0.08);
  vec3 col=mix(ink(2.0),mix(ink(2.0),ink(0.0),0.55),clamp(0.5+ray*r/14.0/PX,0.0,1.0));
  float rings=r-0.05*lift*bass;
  for(float k=START+4.0;k>=0.0;k-=1.0)shape(col,rings-0.055-0.036*k,ink(k+1.0));
  // Clouds of overlapping puffs.
  for(float k=START;k<2.0;k+=1.0){
    float x=p.x+T*(0.03+0.03*k)+k*9.0,w=0.62,n=floor(x/w);
    for(float j=START-1.0;j<=1.0;j+=1.0){
      float id=n+j;
      vec2 c=vec2(x-(id+0.5)*w,p.y-0.83+0.13*h1(id*3.3+k)+0.1*k);
      float d=1e3;
      for(float m=START-2.0;m<=2.0;m+=1.0)d=min(d,length(c-vec2(m*0.052,0.018*cos(m*1.3)))-0.05+0.008*abs(m)-0.012*h1(id+m*2.0));
      d=max(d,-c.y-0.022);
      if(h1(id*5.1+k)>0.35){shape(col,d,ink(3.0));if(d<-0.012)stroke(col,mod(d,0.02)-0.01,0.6);}
    }
  }
  // Hills with contour stripes that follow their outline.
  for(int k=ZERO;k<4;k++){
    float d=float(k)/3.0;
    float x=(p.x-0.5*aspect)*mix(1.5,1.0,d)+T*mix(0.05,0.2,d)+float(k)*13.3;
    float f=mix(1.5,1.0,d);
    float hill=mix(0.46,0.16,d)+grow*(1.0+0.25*lift*bass)*(0.085*sin(x*2.3*f+float(k))+0.06*sin(x*3.9*f+1.0)+0.05*noise(vec2(x*1.7,float(k))));
    // Things growing on the hill stand behind its edge.
    float s=mix(0.13,0.30,d)*grow,w=s*0.95,n=floor(x/w);
    for(float j=START-1.0;j<=1.0;j+=1.0){
      float id=n+j+float(k)*40.0,rr=h1(id*2.3);
      if(rr<0.3)continue;
      float cx=(n+j+0.5+0.3*(rr-0.5))*w;
      float at=mix(0.46,0.16,d)+grow*(1.0+0.25*lift*bass)*(0.085*sin(cx*2.3*f+float(k))+0.06*sin(cx*3.9*f+1.0)+0.05*noise(vec2(cx*1.7,float(k))));
      vec2 t=vec2(x-cx,p.y-at+0.012)/s*(1.0+0.5*h1(id*7.0));
      if(abs(t.x)<0.75&&t.y>-0.12&&t.y<1.25){
        if(rr<0.68)mushroom(col,t,s,id,bass);
        else eyeFlower(col,t,s,id,bass);
      }
    }
    float e=p.y-hill;
    shape(col,e*0.85,ink(float(k)*1.0+floor(max(-e,0.0)/(0.045+0.02*d))));
    if(e<0.0)stroke(col,(mod(-e,0.045+0.02*d)-0.5*(0.045+0.02*d)*0.0)*0.85,0.7);
  }
  // The rainbow road.
  float x=p.x+T*0.3;
  float road=0.115+0.045*sin(x*2.1)+0.022*sin(x*4.7+T*0.3)-p.y;
  if(road>-0.01){
    float w=0.021;
    shape(col,-road,ink(floor(max(road,0.0)/w)));
    if(road>0.0)stroke(col,min(mod(road,w),w-mod(road,w)),0.8);
  }
  return col;
}
vec3 woodblock(vec2 p,float aspect,float bass){
  vec3 page=mix(highlight.rgb,vec3(0.96,0.92,0.82),0.4);
  // Bokashi: the printed sky fades from a dark top edge.
  vec3 col=mix(page,mix(bodyInk.rgb,page,0.25),smoothstep(0.62,1.0,p.y));
  float x0=p.x+T*0.02;
  shape(col,length(p-vec2(aspect*0.3,0.74))-0.1,signalInk.rgb);
  // Bars of cloud.
  for(float k=START;k<4.0;k+=1.0){
    float y=0.66+k*0.075,x=x0*(1.0+0.25*k)+k*3.0+T*0.02,n=floor(x/0.9);
    float len=0.12+0.25*h1(n+k*7.0);
    float d=length(vec2(max(abs(x-(n+0.5)*0.9)-len,0.0),p.y-y))-0.014;
    shape(col,d,page);
  }
  // A snow-capped mountain drifting by every so often.
  float mx=p.x+T*0.035,mn=floor(mx/2.6);vec2 m=vec2(mx-(mn+0.5)*2.6,p.y-0.42);
  float slope=m.y-0.36*grow*exp(-abs(m.x)*3.4);
  shape(col,slope*0.65,mix(shade.rgb,wheel(mn*0.3),rainbow*0.6));
  fill(col,max(slope*0.65,-(m.y-0.20*grow+0.025*abs(fract(m.x*16.0)-0.5)*4.0)),page);
  // Rows of sea, back to front. Each row is a crest with foam and nested arcs.
  for(int k=ZERO;k<7;k++){
    float d=float(k)/6.0,s=mix(0.05,0.15,d);
    float x=(p.x-0.5*aspect)+T*mix(0.07,0.32,d)+float(k)*5.31;
    float amp=mix(0.012,0.075,d)*grow*(1.0+0.7*lift*bass);
    float ph=x*mix(5.0,2.2,d)+float(k)*1.9;
    float y=mix(0.44,-0.02,d)+amp*(sin(ph+0.35*sin(ph))+0.5*sin(ph*0.37+T*0.4*sway));
    float e=p.y-y;
    // Foam: scallops with curling fingers along the crest.
    float fw=s*0.42,fx=x+0.25*e,fn=floor(fx/fw);
    float foam=1e3;
    for(float j=START-1.0;j<=1.0;j+=1.0){
      float r=h1(fn+j+float(k)*31.0);
      vec2 c=vec2(fx-(fn+j+0.5)*fw,e-0.18*s*(r-0.3)-0.05*s*sin(T*1.2+r*9.0));
      foam=min(foam,length(c)-fw*(0.5+0.18*r));
      vec2 drop=c-vec2(0.35*fw,(0.8+1.2*r)*fw*(0.8+0.3*sin(T*0.9+r*20.0)));
      foam=min(foam,length(drop)-fw*0.16*step(0.45,r)*(0.4+d));
    }
    shape(col,min(e,foam),page);
    float in_=max(e+s*0.16,-(foam+s*0.10));
    vec3 blue=mix(mix(bodyInk.rgb,page,0.25*(1.0-d)),shade.rgb,mod(float(k),2.0)*0.55);
    blue=mix(blue,wheel(0.55+0.09*float(k)+T*0.01),rainbow);
    shape(col,max(e+s*0.2,0.0-1.0),blue);
    if(e<-s*0.2){
      // Seigaiha: overlapping fans of rings.
      vec2 g=vec2(x,p.y-y)/s;
      float best=1e3;
      for(float row=START;row<3.0;row+=1.0){
        float gy=floor(g.y*2.0)-row+1.0;
        float off=mod(abs(gy),2.0)*0.5;
        vec2 c=vec2(g.x-floor(g.x+off)-0.5+off,g.y-gy*0.5+0.5);
        float r=length(c);
        if(r<0.56){best=r;}
      }
      if(best<1.0){
        float ring=abs(mod(best,0.14)-0.07)*s;
        col=mix(col,page,0.75*clamp(0.5+(0.0018*outline-ring)/PX,0.0,1.0)*smoothstep(0.03,0.12,s*(0.4+d)));
      }
    }
  }
  float X=p.x+T*0.2,bn=floor(X/2.1);
  if(h1(bn*3.7)>0.3){
    vec2 b=vec2(X-(bn+0.5)*2.1,p.y-0.225-0.03*sin(X*2.0+T*0.8)*sway);
    b=turn(b,0.22*sway*sin(T*0.8+bn));
    shape(col,max(b.y-0.03-1.6*b.x*b.x,-(b.y+0.012-1.1*b.x*b.x))*0.8+max(abs(b.x)-0.14,0.0),signalInk.rgb);
    float sail=max(max(b.x-0.075*(1.0-b.y*3.0)-0.01,-b.x-0.055),max(b.y-0.24,0.045-b.y));
    shape(col,sail,page);
    if(sail<-0.004)stroke(col,mod(b.y,0.04)-0.02,0.5);
  }
  return col;
}
// A branching fan of coral rooted at the origin.
float coral(vec2 q,float id){
  float d=1e3,w=0.055;
  vec2 dir=vec2(0.0,1.0);
  for(int i=ZERO;i<5;i++){
    d=min(d,(seg(q,vec2(0.0),vec2(0.0,0.30))-w));
    q.y-=0.27;
    q.x=abs(q.x)-0.012;
    q=turn(q,-0.52-0.16*h1(id+float(i)))*1.22;
    w*=1.02;d*=1.22;
  }
  return d/pow(1.22,5.0);
}
vec3 reef(vec2 p,float aspect,float bass){
  float shaft=0.5+0.5*sin((p.x+0.35*p.y)*9.0+sin(T*0.2)*2.0)*sin((p.x+0.35*p.y)*4.3-T*0.13);
  vec3 col=mix(ground.rgb,mix(shade.rgb,bodyInk.rgb,0.5),p.y*0.75+0.25*shaft*p.y);
  col=mix(col,wheel(0.5+p.y*0.25+T*0.01)*(0.15+0.55*p.y),rainbow*0.7);
  for(int k=ZERO;k<5;k++){
    float d=float(k)/4.0;
    float x=(p.x-0.5*aspect)*mix(1.6,1.0,d)+T*mix(0.04,0.22,d)+float(k)*17.9;
    float s=mix(0.26,0.50,d)*grow,w=s*0.62,n=floor(x/w);
    // Jellyfish and fish swim between the layers.
    float jw=1.25,jn=floor((x+T*0.05)/jw),jr=h1(jn*3.1+float(k)*7.0);
    if(jr>0.45){
      float pulse=sin(T*1.7+jr*30.0);
      vec2 j=vec2(x+T*0.05-(jn+0.5)*jw,p.y-0.55-0.27*(h1(jn*9.0+float(k))-0.3)-0.03*sin(T*0.6+jr*9.0));
      float js=mix(0.05,0.10,d)*(1.0+0.3*lift*bass);j/=js;
      if(abs(j.x)<1.6&&j.y<1.3&&j.y>-3.6){
        for(float m=START-2.0;m<=2.0;m+=1.0){
          float tx=j.x-m*0.3-0.16*sin(j.y*2.6+T*2.0+m)*sway;
          fill(col,(abs(tx)-0.045+max(j.y,0.0)+max(-j.y-2.4-0.5*cos(m*3.0),0.0))*js,mix(ink(jn+1.0),col,0.25));
        }
        vec2 b=j*vec2(1.0-0.1*pulse,1.0+0.12*pulse);
        float bell=max(length(b)-0.95,-b.y-0.12*cos(b.x*11.0)-0.05);
        shape(col,bell*js,ink(jn));
        fill(col,max(length(b-vec2(0,0.05))-0.55,-b.y+0.12)*js,ink(jn+1.0));
      }
    }
    if(k<4){
      float fy=floor(p.y/0.13),fx=x*1.0+(T*0.12+fy*3.7)*(mod(fy,2.0)<0.5?1.0:-0.6)+0.02*sin(T*4.0+fy);
      float fw=0.36,fn=floor(fx/fw),fr=h1(fn*5.3+fy*11.0+float(k)*3.0);
      if(fr>0.72){
        vec2 f=vec2(fx-(fn+0.5)*fw,p.y-(fy+0.5)*0.13)/mix(0.03,0.055,d);
        if(mod(fy,2.0)<0.5)f.x=-f.x;
        f.y+=0.10*sin(f.x*2.0-T*7.0);
        float body=ellipse(f,vec2(0.95,0.48));
        float tail=max(abs(f.y)-0.55*(-f.x-0.7),max(-f.x-1.45,f.x+0.7));
        float fs=mix(0.03,0.055,d);
        shape(col,min(body,tail)*fs,ink(fr*37.0));
        if(body<-0.05)fill(col,(abs(mod(f.x+0.1,0.5)-0.25)-0.07)*fs,ink(fr*37.0+1.0));
        fill(col,(length(f-vec2(0.55,0.1))-0.13)*fs,vec3(0.97));
        fill(col,(length(f-vec2(0.58,0.1))-0.065)*fs,ground.rgb*0.4);
      }
    }
    for(float j=START-1.0;j<=1.0;j+=1.0){
      float id=n+j+float(k)*60.0,r=h1(id*3.7);
      float cx=(n+j+0.5+0.4*(r-0.5))*w;
      vec2 q=vec2(x-cx,p.y+0.03+0.05*(1.0-d)*-1.0)/s;
      if(q.y>2.4||abs(q.x)>1.3)continue;
      if(r<0.42){
        // Kelp: a ribbon with leaves, reaching up.
        float top=1.0+0.9*h1(id*8.0);
        float bendx=0.13*sway*sin(q.y*3.0-T*1.1+id)*q.y+0.05*sin(q.y*6.0+id);
        float kx=q.x-bendx;
        float leafy=0.055+0.075*abs(sin(q.y*9.0+id))*(1.0-q.y/top);
        leafy*=sqrt(clamp((top-q.y)*3.0,0.0,1.0));
        shape(col,(max(abs(kx)-leafy,q.y-top))*s*0.7,ink(id));
        fill(col,(abs(kx)-0.012+max(q.y-top+0.05,0.0))*s,ink(id+1.0));
      }else if(r<0.78){
        q.x+=0.05*sway*sin(T*0.9+id)*q.y;
        float c=coral(q*1.05,id);
        shape(col,c*s*0.8,ink(id));
        fill(col,(c+0.03)*s*0.8,ink(id+1.0));
      }else{
        // A sponge of tubes, opening on the bass.
        for(float m=START-1.0;m<=1.0;m+=1.0){
          float hh=0.34+0.28*h1(id+m*5.0);
          vec2 t=q-vec2(m*0.19+0.05*sway*sin(T*0.7+id+m)*q.y,0.0);
          float r0=0.085*(1.0+0.3*q.y);
          shape(col,max(abs(t.x)-r0,t.y-hh)*s,ink(id+m));
          shape(col,ellipse(t-vec2(0.0,hh),vec2(0.11,0.045*(1.0+lift*bass)))*s,ink(id+m+1.0));
          fill(col,ellipse(t-vec2(0.0,hh),vec2(0.07,0.022*(1.0+lift*bass)))*s,ground.rgb*0.5);
        }
      }
    }
    float sand=p.y-0.03-0.05*(1.0-d)-0.02*sin(x*3.0+float(k));
    shape(col,sand,mix(ink(float(k)+2.0),ground.rgb,0.25));
    col=mix(col,mix(shade.rgb,bodyInk.rgb,0.4),0.22*mist*(1.0-d));
  }
  // Bubbles.
  vec2 g=vec2((p.x+T*0.2)*9.0,p.y*9.0-T*0.9);vec2 c=floor(g);
  float r=h2(c+3.0);
  if(r>0.86){float bd=(length(fract(g)-0.5-0.2*vec2(sin(T+r*50.0),0.0))-0.16*r)/9.0;fill(col,abs(bd)-0.0012,highlight.rgb);}
  return col;
}
// h2, noise and fbm at four places at once. Asking once compiles faster than asking four times.
vec4 h24(vec4 x,vec4 y){
  x=fract(x*0.1031);y=fract(y*0.1030);
  vec4 d=x*(y+33.33)+y*(x+33.33);x+=d;y+=d;
  return fract((x+y)*y*37.0);
}
vec4 fbm4(vec4 x,vec4 y){
  vec4 s=vec4(0.0);float a=0.5;
  for(int i=ZERO;i<5;i++){
    vec4 u=floor(x),v=floor(y),f=x-u,g=y-v;f=f*f*(3.0-2.0*f);g=g*g*(3.0-2.0*g);
    s+=a*mix(mix(h24(u,v),h24(u+1.0,v),f),mix(h24(u,v+1.0),h24(u+1.0,v+1.0),f),g);
    vec4 n=1.6*x-1.2*y+3.1;y=1.2*x+1.6*y+3.1;x=n;a*=0.5;
  }
  return s;
}
void main(){
  vec2 uv=isf_FragNormCoord;
  float aspect=RENDERSIZE.x/RENDERSIZE.y,bass=energy(0.06);
  vec2 p=vec2(uv.x*aspect,uv.y);
  vec3 col=form==0?inkScroll(p,aspect,bass):form==1?valley(p,aspect,bass):form==2?woodblock(p,aspect,bass):reef(p,aspect,bass);
  // The painting is made as it arrives: bare paper, a drawn line, then colour.
  vec3 page=mix(highlight.rgb,vec3(0.95,0.91,0.82),form==0?0.35:0.5);
  float X=p.x+T*(form==1?0.2:0.18);
  float from=travel<0.0?p.x:aspect-p.x;
  // The edge, its two inner borders and the long fibres.
  vec4 rough=fbm4(X*vec4(5.0,18.0,30.0,150.0),p.y*vec4(7.0,18.0,30.0,620.0));
  float ragged=0.10*(rough.x-0.5)+0.03*(noise(vec2(X*60.0,p.y*9.0))-0.5);
  float edge=(from+ragged)/max(bare*aspect*0.8,0.001);
  if(bare>0.01&&edge<1.0){
    float l=dot(col,vec3(0.3,0.59,0.11));
    float drawn=smoothstep(0.42,0.12,l);
    vec3 sketch=mix(page,ground.rgb*0.6,drawn*0.8);
    vec3 wash=mix(page,col,0.45);
    vec3 made=mix(page,sketch,smoothstep(0.02,0.3,edge));
    made=mix(made,wash,smoothstep(0.38,0.56,edge+0.10*(rough.y-0.5)));
    col=mix(made,col,smoothstep(0.72,0.9,edge+0.08*(rough.z-0.5)));
  }
  // Fibres belong to the paper, so they travel with it.
  float fibre=rough.w*0.5+fbm(vec2(X,p.y)*300.0)*0.5;
  col*=1.0-grain*0.30*(fibre-0.45);
  gl_FragColor=vec4(clamp(col,0.0,1.0),1.0);
}
`,
);

// Endless zooms. Layers sit at powers of one ratio, each with a hole in the middle
// that shows the next. A layer's number picks its colours and details, so a new
// world keeps arriving. Spiral arms wind the layers into one another (the map
// z -> z^c that Escher's Print Gallery uses); numbers then repeat every few layers
// so the winding closes without a seam.
export const zooms = trip(
  'zooms',
  'Endless zooms through worlds inside worlds: painted doorways, eyes within eyes, a jungle of leaves and a spiral of windows. Bass widens the openings.',
  `
void main(){
  vec2 uv=isf_FragNormCoord;
  float aspect=RENDERSIZE.x/RENDERSIZE.y,bass=energy(0.06);
  vec2 p=(uv-0.5)*vec2(aspect,1.0);
  p+=0.012*sway*vec2(sin(T*0.31),cos(T*0.23));
  float reps=floor(petals+0.5);
  float lr=log(ratio),arm=floor(abs(arms)+0.5)*sign(arms);
  if(form==3&&arm==0.0)arm=1.0;
  float zoom=T*0.45;
  float rad=max(length(p),1e-5),ang=atan(p.y,p.x),lg=log(rad);
  // Complex power in log-polar form: rotating the (log r, angle) plane.
  float c=arm*lr/TAU,shrink=1.0;
  if(arm!=0.0){
    float n2=1.0+c*c;
    vec2 w=vec2(lg+c*ang,ang-c*lg);
    lg=w.x;ang=w.y;shrink=sqrt(n2);
  }
  // u counts layers outward from the centre of the zoom.
  float u=lg/lr-zoom,cell=floor(u);
  vec3 col=ground.rgb;
  // Units of picture height per unit of layer space, for edges and outlines.
  for(float k=START-1.0;k<=2.0;k+=1.0){
    float n=cell+k;
    float id=arm==0.0?n:mod(n,max(abs(arm),1.0)*2.0);
    if(abs(arm)>0.5)id=mod(n,abs(arm));
    // Leaves may keep turning; doors and eyes only rock, so they stay upright.
    float rot=form==2?turnby*n:turnby*sin(n*1.7);
    float lq=exp((u-n)*lr);
    vec2 q=lq*vec2(cos(ang),sin(ang));
    if(arm==0.0)q=turn(q,rot);
    float s=rad/lq/shrink;
    float r=lq,a=atan(q.y,q.x),h=h1(id*1.37+0.5);
    if(form==0){
      // A doorway in a painted wall. The opening is an arch; its floor is tiled.
      float open_=1.0+0.10*lift*bass;
      vec2 w=q/open_;
      float arch=w.y>0.35?length(vec2(w.x,(w.y-0.35)*(0.8+0.5*h)))-0.62:max(abs(w.x)-0.62,-w.y-0.86);
      if(arch>-0.02||arch*s>-0.01){
        vec3 wall=ink(id);
        vec2 b=q*vec2(3.2,5.2);b.x+=0.5*mod(floor(b.y),2.0);vec2 bi=floor(b),bf=fract(b)-0.5;
        vec3 paint=mix(wall,ink(id+3.0),step(0.72,h2(bi+id)));
        vec3 here=paint;
        float joint=min((0.5-abs(bf.x))/3.2,(0.5-abs(bf.y))/5.2)*s;
        stroke(here,joint,0.7);
        if(h>0.5){
          // Papered walls: fans of rings instead of bricks.
          vec2 g=q*2.4;g.x+=0.5*mod(floor(g.y),2.0);
          float fr=length(vec2(fract(g.x)-0.5,fract(g.y)));
          here=ink(id+floor(fr*4.0)*1.0+1.0);stroke(here,(abs(fract(fr*4.0)-0.5)-0.5)/4.0/2.4*s,0.7);
        }
        if(q.y<-0.86*open_){
          // Floor in perspective, meeting at the doorway.
          float z=0.5/max(-q.y-0.55,0.05);
          float ch=mod(floor(q.x*z*4.0+20.0)+floor(z*5.0),2.0);
          here=mix(ink(id+1.0),highlight.rgb,ch);
          stroke(here,(q.y+0.86*open_)*s,1.2);
        }
        float trim=arch*open_;
        if(trim<0.17){
          float seg_=fract(a*reps/TAU*1.0);
          here=ink(id+2.0);
          vec3 stone=mix(ink(id+2.0),ink(id+1.0),step(0.5,fract(a*reps/TAU)));
          here=trim<0.12?stone:ink(id+3.0);
          stroke(here,min(abs(seg_-0.5),0.5-abs(seg_-0.5))/reps*TAU*r*s+step(0.12,trim),0.8);
          stroke(here,(trim-0.12)*s,1.0);stroke(here,(trim-0.17)*s,1.0);
        }
        col=mix(col,here,clamp(0.5+arch*s/PX,0.0,1.0));
        stroke(col,arch*s,1.4);
      }
    }else if(form==1){
      // An eye. Its pupil opens on to the next eye.
      float pupil=0.34*(1.0+0.12*lift*bass),iris=0.60;
      float lids=0.58+0.03*sin(T*0.7+n);
      float R=(lids*lids+1.21)/(2.0*lids),c0=R-lids;
      float almond=max(length(q-vec2(0.0,c0))-R,length(q+vec2(0.0,c0))-R);
      if(r>pupil-0.05){
        vec3 here=ink(id+2.0);
        // Skin: rows of lines echo the lids.
        float skin=almond;
        here=ink(id+2.0+floor(max(skin,0.0)*8.0));
        stroke(here,min(mod(max(skin,0.0),0.125),0.125-mod(max(skin,0.0),0.125))*s*0.8,0.8);
        vec3 ball=vec3(0.98,0.95,0.88);
        if(almond<0.0){
          here=mix(ball,ink(id+1.0),0.35*smoothstep(-0.2,0.0,almond));
          // Veins.
          float v=abs(sin(a*floor(reps*0.5)+2.0*noise(q*3.0+id)))*r;
          here=mix(here,ink(id+1.0),0.6*clamp(0.5+(0.012-v*0.12)*s/PX,0.0,1.0)*smoothstep(0.62,0.95,r));
        }
        if(r<iris&&almond<0.0){
          float fib=noise(vec2(cos(a),sin(a))*reps*1.6+vec2(r*3.0,id*5.0))+0.35*sin(a*reps*2.0);
          float g=(r-pupil)/(iris-pupil);
          float zig=g+0.05*sin(a*reps);
          here=zig<0.35?ink(id+1.0):zig<0.72?ink(id):ink(id+3.0);
          here*=0.75+0.35*smoothstep(0.3,0.7,fib);
          stroke(here,(abs(zig-0.535)-0.185)*(iris-pupil)*s*0.8,0.8);
          float gl=length(q-vec2(-0.30,0.36))-0.055;
          fill(here,gl*s,vec3(1.0));
        }
        if(almond<0.05)stroke(here,(r-iris)*s+max(almond,0.0)*50.0*s,1.4);
        stroke(here,almond*s*0.8,2.2);
        // Lashes.
        if(almond>0.0&&q.y>0.0){float la=abs(fract(a*reps/TAU*2.0)-0.5)-0.16*(1.0-almond*6.0);fill(here,max(la*r*TAU/reps*0.5,almond-0.17)*s,ground.rgb*0.5);}
        col=mix(col,here,clamp(0.5+(r-pupil)*s/PX,0.0,1.0));
        stroke(col,(r-pupil)*s,1.6);
      }
    }else if(form==2){
      // Three rings of leaves reaching in from the edge.
      for(float m=START+2.0;m>=0.0;m-=1.0){
        float count=floor(reps*(0.55+0.2*m)+0.5);
        float an=a+0.35*sin(id*2.0+m)*0.0+m*0.4+id*0.7+0.07*sway*sin(T*0.6+m*2.0+id);
        float sector=TAU/count,ai=floor(an/sector),af=(fract(an/sector)-0.5)*sector;
        ai=mod(ai,count);
        float lr_=h1(ai+id*13.0+m*31.0);
        // Along the leaf from its tip (0) towards the outside.
        float tip=(0.60+0.36*m+0.17*lr_)*(1.0+0.08*lift*bass),len=1.15;
        float y=(r-tip)/len;
        float half_=0.62*r*sin(sector*0.5)*2.0;
        float x=af*r+0.05*sin(y*7.0+ai)*sway;
        float prof=half_*pow(clamp(y*1.9,0.0,1.0),0.75);
        bool fern=lr_>0.62;
        if(fern)prof*=0.55+0.45*abs(sin(y*24.0));
        float d=y<0.0?length(vec2(x,y*len)):abs(x)-prof;
        d*=0.75;
        if(d*s<0.03){
          vec3 leaf=ink(id+m+floor(lr_*2.0));
          if(lr_<0.3&&abs(x)<prof*0.45)leaf=ink(id+m+1.0);
          leaf*=1.0-0.25*step(0.0,x);
          float vein=min(abs(x)-0.012,abs(fract(y*9.0-abs(x)*4.0/max(half_,0.05)*0.6)-0.5)/9.0*len-0.004);
          vec3 here=col;
          fill(here,d*s,leaf);
          if(d<-0.02)fill(here,max(vein,d+0.03)*s,mix(leaf,ground.rgb,0.55));
          stroke(here,d*s,1.1);
          col=here;
        }
      }
      // Now and then a flower or an eye among the leaves.
      float ba=TAU*h1(id*3.3),bd=length(q-1.35*vec2(cos(ba),sin(ba)));
      float pet=bd-0.17-0.05*cos(7.0*atan(q.y-1.35*sin(ba),q.x-1.35*cos(ba))+T*0.3);
      shape(col,pet*s,ink(id+1.0));shape(col,(bd-0.085)*s,vec3(0.98,0.95,0.88));
      fill(col,(bd-0.045)*s,ground.rgb*0.4);
    }else{
      // Square windows, wound into a spiral stair.
      float sq=max(abs(q.x),abs(q.y))*1.0;
      vec2 e=abs(q.x)>abs(q.y)?vec2(q.y,sq*sign(q.x)):vec2(q.x,sq*sign(q.y)+3.0);
      float inner=0.72*(1.0+0.05*lift*bass);
      if(sq>inner-0.03){
        float v=(sq-inner)/(inner*ratio-inner);
        float cols=floor(reps*0.5),t=e.x/sq*0.5+0.5;
        vec2 g=vec2(t*cols,v*3.0);vec2 gi=floor(g),gf=fract(g)-0.5;
        float r2=h2(gi+vec2(id*7.0,e.y>1.5||e.y<-1.5?3.0:1.0));
        vec3 here=ink(id+gi.y+floor(r2*2.0));
        vec2 size=vec2(sq*2.0/cols,(ratio-1.0)*inner/3.0);
        float edge=min((0.5-abs(gf.x))*size.x,(0.5-abs(gf.y))*size.y);
        // Panes hold a disc, a ladder, a diamond or an arch.
        vec2 m=gf*size;float ms=min(size.x,size.y);
        float d=r2<0.25?length(m)-0.32*ms:r2<0.5?abs(m.x)+abs(m.y)-0.4*ms:r2<0.75?max(abs(m.x),abs(m.y))-0.3*ms:abs(length(m)-0.27*ms)-0.08*ms;
        if(gi.y==1.0){shape(here,d*s*0.8,ink(id+gi.y+2.0+floor(r2*2.0)));fill(here,(d+0.14*ms)*s*0.8,ink(id+r2*9.0));}
        else if(mod(gi.x,2.0)<0.5)here=mix(here,ground.rgb,0.28);
        stroke(here,edge*s,0.9);
        col=mix(col,here,clamp(0.5+(sq-inner)*s/PX,0.0,1.0));
        stroke(col,(sq-inner)*s,1.5);
      }
    }
  }
  // The far end of the zoom sinks into the dark ground, a little.
  col=mix(ground.rgb,col,smoothstep(0.0,0.05,rad));
  gl_FragColor=vec4(clamp(col,0.0,1.0),1.0);
}
`,
);

// Liquid light: what a dish of oil, water and dye does on an overhead projector.
// Drops and combs move the paper under them by exact formulas (the ink drop and
// the tine line used in mathematical marbling), so edges stay crisp.
export const liquid = trip(
  'liquid',
  'Liquid light show: cells of oil in dye, combed marbling, ink drops pushing one another aside and a slide boiling on the lamp. Bass presses the glass.',
  `
vec2 h22(vec2 p){return vec2(h2(p),h2(p+17.7));}
// Nearest and second nearest cell centre; z identifies the cell.
vec3 cells(vec2 p,float t){
  vec2 i=floor(p),f=fract(p);float a=9.1,b=9.1,id=0.1;
  for(float y=START-1.0;y<=1.0;y+=1.0)for(float x=START-1.0;x<=1.0;x+=1.0){
    vec2 g=vec2(x,y),o=h22(i+g);
    float w=0.34*h2(i+g+5.0);
    vec2 r=g+0.5+0.42*sin(t*(0.5+o.yx)+TAU*o)-f;
    float d=length(r)-w;
    if(d<a){b=a;a=d;id=h2(i+g+9.0);}else if(d<b)b=d;
  }
  return vec3(a,b,id);
}
vec2 flow(vec2 p,float t){
  p+=0.22*stir*vec2(sin(p.y*1.7+t*0.31)+0.5*sin(p.y*3.1-t*0.23),cos(p.x*1.5-t*0.27)+0.5*sin(p.x*2.7+t*0.19));
  p+=0.10*stir*vec2(sin(p.y*4.3+t*0.4),sin(p.x*3.9-t*0.37));
  return p;
}
vec3 light(vec3 dye){return dye*lamp;}
vec3 dish(vec2 p,float bass){
  float t=T;
  vec2 q=flow(p*1.6/scale,t);
  // The water dye: two broad pools that slide over each other.
  float pool=fbm(q*0.9+vec2(t*0.05,-t*0.03));
  float pool2=fbm(q*0.7+vec2(4.0-t*0.04,t*0.05)+pool);
  vec3 dye=mix(ink(0.0),ink(1.0),smoothstep(0.42,0.50,pool2));
  dye=mix(dye,ink(2.0),smoothstep(0.55,0.62,pool)*0.9);
  dye=mix(dye,highlight.rgb,0.55*smoothstep(0.60,0.75,pool2));
  vec3 col=dye;
  // Oil: big cells, then small beads crowding the gaps.
  for(int k=ZERO;k<3;k++){
    float f=k==0?1.5:k==1?4.2:9.5;
    vec3 c=cells(q*f+float(k)*7.3+0.3*vec2(sin(t*0.2),cos(t*0.17)),t*(k==0?0.6:0.9));
    float want=k==0?0.08:k==1?0.02:-0.02;
    float crowd=smoothstep(0.38,0.62,fbm(q*(0.8+0.5*float(k))+float(k)*3.0-t*0.03));
    float R=(want+0.24*crowd+0.12*lift*bass*(1.0-0.3*float(k)))*step(k==0?0.15:0.35,c.z);
    float d=(-smin(R-c.x,(c.y-c.x)*0.5-0.02,0.10))/f/1.6*scale;
    float depth=-d*f;
    if(d<0.02){
      vec3 oil=ink(floor(c.z*23.0));
      oil=mix(oil,highlight.rgb,0.45*smoothstep(0.02,0.45,depth));
      vec3 seen=mix(oil,oil*(0.45+0.65*dye),0.55);
      // A drop is a lens: dark at the rim, with a bright line inside it.
      float edge=clamp(-d/(0.012*rim+0.0001),0.0,1.0);
      seen*=mix(0.22,1.0,smoothstep(0.0,1.0,edge));
      seen+=0.45*highlight.rgb*exp(-pow((d+0.018*rim+0.004)/0.004,2.0));
      col=mix(col,seen,clamp(0.5-d/PX,0.0,1.0));
    }
    col*=1.0-0.35*rim*exp(-max(d,0.0)*90.0)*step(0.0,d);
  }
  return light(col);
}
vec3 marbled(vec2 p,float bass){
  float t=T*0.35;
  // Undo the last stroke first. The comb keeps moving, so the sheet never settles.
  for(float k=START;k<9.0;k+=1.0){
    float a=k*2.4+0.15*sin(t*0.5+k),ph=t*(0.3+0.05*k)+k*1.3;
    vec2 M=vec2(cos(a),sin(a)),N=vec2(-M.y,M.x);
    float spacing=(0.17+0.10*h1(k))*scale;
    float x=dot(p,N)+0.2*sin(ph*0.7);
    float d=abs(mod(x,spacing*2.0)-spacing);
    float z=0.13*stir*sin(ph)*(1.0+0.4*lift*bass);
    p-=M*z*exp(-d/(0.045*scale));
    if(mod(k,3.0)>1.5){
      // Now and then a whirl instead of a comb.
      vec2 c=0.45*vec2(sin(k*4.0+t*0.4),cos(k*3.0-t*0.3)*0.7);
      vec2 r=p-c;p=c+turn(r,2.4*stir*sin(ph*0.6)*exp(-length(r)*5.0));
    }
  }
  p+=0.012*vec2(sin(p.y*23.0+t),cos(p.x*19.0-t));
  // Under it all: rings of dropped paint on a grid, and a fine vein between them.
  vec2 g=p/(0.42*scale);vec2 i=floor(g);float best=9.0;vec2 who=i;
  for(float y=START-1.0;y<=1.0;y+=1.0)for(float x=START-1.0;x<=1.0;x+=1.0){
    vec2 c=i+vec2(x,y);float d=length(g-c-0.2-0.6*h22(c));if(d<best){best=d;who=c;}
  }
  // Not fract(rr): Direct3D compiled that wrongly here and left dark patches.
  float rr=best*7.0+2.0*noise(who*3.0),ring=floor(rr),fr=rr-ring;
  vec3 col=ink(ring+floor(h2(who)*4.0));
  col=mix(col,ground.rgb,0.85*smoothstep(0.07*outline,0.04*outline,min(fr,1.0-fr)));
  col*=0.92+0.16*fbm(p*9.0);
  return light(col);
}
vec3 drops(vec2 p,float aspect,float bass){
  float rate=0.8,t=T*rate,now=floor(t);
  vec3 col=ground.rgb;float found=0.0;
  float gap=1e3;
  p+=0.015*stir*vec2(sin(p.y*7.0+T*0.3),cos(p.x*6.0-T*0.25));
  // Newest drop first: inside it, that is the colour; outside, step the point back
  // to where it was before the drop pushed it away. Old drops shrink before they go.
  for(float k=START;k<26.0;k+=1.0){
    float n=now-k,age=t-n;
    float r1=h1(n*1.31),r2=h1(n*2.17),r3=h1(n*3.71);
    vec2 c=vec2((r1-0.5)*aspect*0.95,(r2-0.5)*0.95);
    if(mod(n,4.0)<1.5){float m=floor(n/4.0);c=vec2((h1(m*7.7)-0.5)*aspect*0.7,(h1(m*9.1)-0.5)*0.7);}
    float grow_=1.0-exp(-age*1.4);
    float R=scale*(0.10+0.16*r3)*grow_*(1.0-smoothstep(20.0,26.0,age))*(1.0+0.12*lift*bass*exp(-age*0.4));
    vec2 v=p-c;float a=atan(v.y,v.x);
    float d=length(v),R_=R*(1.0+0.05*stir*(sin(a*3.0+n)+0.6*sin(a*5.0+n*2.0+T*0.2)));
    gap=min(gap,abs(d-R_)*(found>0.5?0.0:1.0)+1e-6);
    if(d<R_){
      float inside=(R_-d)/max(R_,0.001);
      col=ink(n);
      // Dye thins to the middle and piles up at the rim, with a fine fringe.
      col=mix(col,highlight.rgb,0.35*smoothstep(0.35,1.0,inside));
      col*=1.0-0.35*rim*exp(-inside*14.0);
      float frill=noise(vec2(a*22.0,n+inside*3.0));
      col=mix(col,ink(n+1.0),smoothstep(0.55,0.75,frill)*smoothstep(0.30,0.05,inside)*0.75);
      found=1.0;break;
    }
    p=c+v*sqrt(max(1.0-R_*R_/(d*d),0.0));
  }
  if(found<0.5){
    float b=fbm(p*3.0/scale+T*0.02);
    col=mix(ink(2.0),ink(0.0),smoothstep(0.45,0.5,b));
    col=mix(col,ground.rgb,0.35);
  }
  col=mix(col,ground.rgb*0.6,clamp(0.5+(0.0016*outline-gap)/PX,0.0,1.0)*0.8);
  return light(col);
}
vec3 boil(vec2 p,float bass){
  float t=T;
  vec2 q=p*1.4/scale;q+=0.10*stir*vec2(sin(q.y*2.3+t*0.3),cos(q.x*2.1-t*0.25));
  // Heat spreads from wandering spots; the dye thins there and burns bright.
  float heat=fbm(q*1.1+vec2(0.0,-t*0.10))+0.30*lift*bass-0.10;
  vec3 col=mix(ink(0.0),ink(1.0),smoothstep(0.30,0.62,heat+0.12*(fbm(q*5.0)-0.5)));
  col=mix(col*0.55,col,smoothstep(0.15,0.55,heat));
  col=mix(col,highlight.rgb,smoothstep(0.62,0.82,heat)*0.8);
  for(int k=ZERO;k<4;k++){
    float f=2.2*pow(1.9,float(k));
    vec2 b=q*f+float(k)*5.1+vec2(0.0,-t*0.10*float(k));
    vec2 i=floor(b);float dd=9.1,rr=0.1,wh=0.1;
    for(float y=START-1.0;y<=1.0;y+=1.0)for(float x=START-1.0;x<=1.0;x+=1.0){
      vec2 c=i+vec2(x,y),o=h22(c);
      // Every bubble swells, pops and starts again somewhere else.
      float life=t*(0.13+0.2*o.x)+o.y*7.0,turn_=floor(life),ph=fract(life);
      vec2 at=c+0.2+0.6*h22(c+turn_*3.1);
      float R=0.42*pow(ph,0.6)*smoothstep(0.30,0.60,heat+0.25*h2(c+turn_))*(1.0-smoothstep(0.93,1.0,ph));
      float d=length(b-at)-R;
      if(R>0.01&&d<dd){dd=d;rr=R;wh=h2(c+turn_*1.7);}
    }
    float d=dd/f/1.4*scale;
    if(d<0.01){
      float in_=clamp(-dd/max(rr,0.01),0.0,1.0);
      vec3 clear_=mix(highlight.rgb,ink(floor(wh*9.0)),0.45+0.4*wh);
      vec3 seen=mix(col*0.25,clear_,smoothstep(0.0,0.22*rim+0.02,in_));
      seen=mix(seen,ink(floor(wh*9.0)+1.0),0.5*smoothstep(0.55,0.62,in_)*step(0.5,wh));
      col=mix(col,seen,clamp(0.5-d/PX,0.0,1.0));
    }
    col=mix(col,col*0.35,0.8*rim*exp(-abs(d)*260.0));
  }
  return light(col);
}
void main(){
  vec2 uv=isf_FragNormCoord;
  float aspect=RENDERSIZE.x/RENDERSIZE.y,bass=energy(0.06);
  vec2 p=(uv-0.5)*vec2(aspect,1.0);
  // Pressing the top glass pushes the liquid out from under the finger; pulling draws it in.
  vec2 at=(press-0.5)*vec2(aspect,1.0),v=p-at;
  float push=squash+0.10*lift*bass;
  p=at+v*(1.0-0.75*push*exp(-dot(v,v)*9.0));
  vec3 col;
  if(form==1||form==2){
    // Paint pulled into threads is finer than a pixel, so take four looks at each.
    col=vec3(0.0);
    for(int i=ZERO;i<4;i++){
      vec2 o=p+PX*(vec2(i==0||i==3?0.125:-0.375,i<2?0.375:-0.125)+vec2(i==1||i==3?0.25:0.0,i==0||i==3?0.0:-0.25));
      col+=0.25*(form==1?marbled(o,bass):drops(o,aspect,bass));
    }
  }else col=form==0?dish(p,bass):boil(p,bass);
  gl_FragColor=vec4(clamp(col,0.0,1.0),1.0);
}
`,
);

// Flat poster cartoons: unshaded colour, a dark line round everything, and shapes
// that drip, bulge and look back.
export const posters = trip(
  'posters',
  'Flat poster cartoons: melting curtains of colour, swelling 1960s poster bands, a wall of watching eyes and a sea of holes. Bass makes them swell.',
  `
vec3 curtains(vec2 p,float bass){
  // Curtains hang one in front of another and all slide down: a new one is always on its way.
  float gap=0.30*scale,y=p.y+0.5+T*0.12,top=floor(y/gap);
  vec3 col=ink(top);
  // The lowest hem is the furthest back; higher ones hang in front of it.
  for(float k=START;k<5.0;k+=1.0){
    float n=top+k,w=(0.055+0.05*h1(n*3.1))*scale;
    float x=p.x+0.035*melt*sin(p.y*5.0+T*0.5+n)+h1(n)*3.0;
    float cx=floor(x/w),d=1e3;
    float base=n*gap;
    for(float j=START-1.0;j<=1.0;j+=1.0){
      float r=h1((cx+j)*1.9+n*7.0);
      float len=gap*(0.3+1.5*melt*r*(0.75+0.35*sin(T*0.6+r*40.0))+0.35*lift*bass*r);
      vec2 q=vec2(x-(cx+j+0.5)*w,y-base+len);
      // A drip: straight sides, round end, and a drop hanging below the long ones.
      float hw=w*0.42;
      d=min(d,q.y>0.0?abs(q.x)-hw:length(q)-hw);
      if(r>0.6){float fall=fract(T*0.12+r*9.0);d=min(d,length(vec2(q.x,(q.y+hw*2.2+fall*gap)*0.8))-hw*0.55*(1.0-fall));}
    }
    d=smin(d,base-y,0.05*scale);
    shape(col,d,ink(n));
    if(d<-0.006){
      // A second line inside, and a shine.
      stroke(col,d+0.016*scale,0.8);
      if(mod(n,2.0)<0.5)fill(col,abs(d+0.027*scale)-0.0035*scale,ink(n+1.0));
    }
  }
  return col;
}
float blobs(vec2 p,float bass){
  float d=1e3;
  for(float k=START;k<6.0;k+=1.0){
    vec2 c=vec2(0.62*sin(T*0.13*(1.0+0.21*k)+k*2.4),0.36*sin(T*0.17*(1.0+0.17*k)+k*1.7));
    vec2 q=turn(p-c,k+T*0.05);
    d=smin(d,length(q*vec2(1.0,1.6))-(0.10+0.04*sin(k*3.0+T*0.4)+0.05*lift*bass),0.16);
  }
  return d;
}
vec3 bandsArt(vec2 p,float bass){
  p/=scale;
  vec2 q=p+0.10*melt*vec2(sin(p.y*6.0+T*0.3)+0.4*sin(p.y*13.0-T*0.2),0.7*sin(p.x*5.0-T*0.23));
  // Melting: the lower a line is, the further it has run.
  q.y+=0.06*melt*sin(q.x*17.0+2.0*sin(q.x*5.0+T*0.1))*smoothstep(0.3,-0.5,p.y);
  float d=blobs(q,bass);
  float w=0.38/bands,u=d/w-T*0.35,n=floor(u),f=fract(u);
  float g=max(length(vec2(dFdx(d),dFdy(d))),1e-5);
  vec3 col=ink(n);
  // Every other band is filled with a pattern, as on a hand-drawn poster.
  float kind=mod(n,4.0);
  float a=atan(q.y,q.x),calm=smoothstep(0.10,0.22,length(q));
  if(kind>0.5&&kind<1.5){float m=fract(a*24.0/TAU+n*0.13);col=mix(col,ink(n+1.0),calm*smoothstep(0.03,0.0,abs(f-0.5)*2.0-0.75*(1.0-abs(m*2.0-1.0))));}
  if(kind>2.5){vec2 c=vec2(fract(a*36.0/TAU)-0.5,f-0.5);col=mix(col,ink(n+2.0),calm*smoothstep(0.31,0.27,length(c)));}
  // A line of steady width, whatever the slope of the field.
  float e=min(f,1.0-f)*w/g;
  col=mix(col,ground.rgb*0.55,clamp(outline*1.3*LINES+0.5-e*0.9,0.0,1.0)*step(0.05,outline));
  return col;
}
void eye(inout vec3 col,vec2 q,float s,float id,vec2 look,float bass){
  // Blinks come seldom and at odd times.
  float b=fract(T*0.09+h1(id)*7.0),shut=smoothstep(0.0,0.02,b)*(1.0-smoothstep(0.03,0.06,b));
  float open_=mix(0.40*(0.75+0.5*h1(id*3.0)),0.015,shut)*(1.0+0.25*lift*bass);
  float R=(open_*open_+0.49)/(2.0*open_),c0=R-open_;
  float lid=max(length(q-vec2(0.0,c0))-R,length(q+vec2(0.0,c0))-R);
  // The skin round the eye, in rings.
  float outer=ellipse(q,vec2(0.86,0.66));
  shape(col,outer*s,ink(id));
  if(outer<0.0){float k=max(lid,0.0);col=mix(col,ink(id+1.0),step(0.5,fract(k*bands*0.7+0.25)));stroke(col,(abs(fract(k*bands*0.7+0.25)-0.5)-0.0)/bands*1.4*s,0.6);stroke(col,(0.5-abs(fract(k*bands*0.7+0.25)-0.5))/bands*1.4*s,0.6);}
  vec3 in_=vec3(0.98,0.96,0.90);
  float r=length(q-look),a=atan(q.y-look.y,q.x-look.x);
  float iris=r-0.29;
  fill(in_,iris*s,ink(id+2.0+floor(2.0*h1(id*5.0))));
  if(iris<0.0)fill(in_,(abs(sin(a*9.0))*0.05+r-0.24)*s,ink(id+3.0));
  stroke(in_,iris*s,1.1);
  fill(in_,(r-0.13*(1.0+0.35*lift*bass))*s,ground.rgb*0.35);
  fill(in_,(length(q-look-vec2(-0.08,0.10))-0.05)*s,vec3(1.0));
  col=mix(col,in_,clamp(0.5-lid*s/PX,0.0,1.0));
  stroke(col,lid*s,1.7);
  // Lashes along the upper lid.
  if(q.y>0.0&&lid>0.0&&lid<0.16&&shut<0.5){float l=abs(fract(q.x*9.0)-0.5)/9.0-0.016*(1.0-lid*6.0);fill(col,l*s,ground.rgb*0.45);}
}
vec3 eyes(vec2 p,float bass){
  float s=0.17*scale;
  vec2 g=p/s;
  g+=0.18*melt*vec2(sin(g.y*0.9+T*0.4),sin(g.x*0.8-T*0.33));
  g.y+=T*0.12;
  vec3 col=ink(floor(p.x*3.0+4.0+0.6*sin(p.y*6.0+T*0.3))+2.0);
  vec2 cell=vec2(1.62,1.18);
  float row=floor(g.y/cell.y);
  for(float y=START+1.0;y>=-1.0;y-=1.0)for(float x=START-1.0;x<=1.0;x+=1.0){
    float ry=row+y,off=mod(ry,2.0)*0.5;
    float cx=floor(g.x/cell.x+off)+x;
    vec2 c=vec2((cx+0.5-off)*cell.x,(ry+0.5)*cell.y);
    float id=cx*7.0+ry*13.0;
    vec2 q=g-c;
    if(abs(q.x)>1.0||abs(q.y)>0.8)continue;
    vec2 toward=(gaze-0.5)*vec2(RENDERSIZE.x/RENDERSIZE.y,1.0)-(c-vec2(0.0,T*0.12))*s;
    vec2 look=0.24*toward/(0.25+length(toward));
    look=mix(look,vec2(0.24,0.12)*vec2(sin(T*0.5+floor(T*0.4+h1(id))*2.7),cos(T*0.4+id)),wander*step(0.25,h1(id*2.0)));
    look*=vec2(1.0,0.45);
    eye(col,q,s,id,look,bass);
  }
  return col;
}
vec3 holes(vec2 p,float aspect,float bass){
  // Two endless sheets, above and below, rolling in slow hills.
  float horizon=0.02*sin(T*0.2),side=p.y>horizon?1.0:-1.0;
  p=turn(p,0.10*sin(T*0.13));
  float v=abs(p.y-horizon);
  float z=0.22/max(v,0.002);
  // A few steps settle the height of the hills under this pixel.
  for(int i=ZERO;i<4;i++){
    float x=p.x*z*2.2;
    float hill=0.35*melt*sin(x*0.9+side)*sin(z*1.1+T*0.7)+0.10*lift*bass*sin(z*2.0+T);
    z=(0.22+0.10*hill)/max(v,0.002);
  }
  vec2 q=vec2(p.x*z*2.2,z*2.2+T*1.1)*2.2/scale;
  float n=side>0.0?3.0:0.0;
  q.x+=0.5*mod(floor(q.y),2.0);
  vec2 i=floor(q),f=fract(q)-0.5;
  float r=length(f),R=0.33+0.10*sin(T*0.6+h2(i)*TAU)+0.05*lift*bass;
  // Width of a pixel on the sheet.
  float px=max(z*2.2*2.2/scale*PX*max(1.0,z*2.2),1e-4);
  vec3 sheet=ink(n+mod(i.x+i.y*2.0,2.0)*2.0);
  sheet=mix(sheet,highlight.rgb,0.35);
  vec3 hole=ground.rgb*0.5;
  // The wall of the hole, seen from the side, then the next sheet far below.
  vec2 g=f+vec2(-p.x*0.35,-0.16);
  float inner=length(g)-R*0.92;
  vec3 deep=ink(n+1.0+floor(h2(i)*3.0));
  hole=mix(deep,mix(deep*0.35,ground.rgb*0.4,0.5),smoothstep(px,-px,inner));
  vec3 col=mix(sheet,hole,smoothstep(px,-px,r-R));
  col=mix(col,ground.rgb*0.45,smoothstep(px*1.2+0.02*outline,0.02*outline-px*0.2,abs(r-R))*min(outline*2.0,1.0));
  col=mix(col,mix(sheet,ground.rgb,0.45),smoothstep(0.12,0.4,px));
  // The far edge is a printed sunset: a few flat stripes.
  float far=0.085+0.012*sin(p.x*5.0+T*0.4);
  col=mix(col,mix(ink(1.0),ground.rgb,0.25),smoothstep(0.15,far,v)*0.85);
  for(float k=START;k<4.0;k+=1.0)shape(col,v-far*(1.0-0.24*k),mix(ink(n+1.0+k),highlight.rgb,0.22*k));
  // A visitor: a ball rolling along the horizon.
  vec2 b=p-vec2(aspect*0.55*sin(T*0.17),horizon+0.02+0.05*abs(sin(T*0.9)));
  float rb=0.085*(1.0+0.35*lift*bass),d=length(b)-rb;
  if(d<0.02){
    vec2 e=turn(b/rb,T*0.6);float zz=sqrt(max(1.0-dot(e,e),0.0));
    float lon=atan(e.x,zz)*3.0+T*0.8;
    vec3 ball=ink(floor(lon));stroke(ball,(abs(fract(lon)-0.5)-0.5)*rb*0.3*zz,1.0);
    shape(col,d,ball);
    if(d<0.0)fill(col,length(b-rb*vec2(-0.35,0.4))-rb*0.14,vec3(1.0));
  }
  return col;
}
void main(){
  vec2 uv=isf_FragNormCoord;
  float aspect=RENDERSIZE.x/RENDERSIZE.y,bass=energy(0.06);
  vec2 p=(uv-0.5)*vec2(aspect,1.0);
  vec3 col=form==0?curtains(p,bass):form==1?bandsArt(p,bass):form==2?eyes(p,bass):holes(p,aspect,bass);
  gl_FragColor=vec4(clamp(col,0.0,1.0),1.0);
}
`,
);

// Inner geometry. The four forms people see with closed eyes (tunnels, spirals,
// honeycombs, cobwebs) are flat stripes and hexagons in the brain's own map of the
// eye, where across is log(distance) and up is angle. Drawing the flat pattern
// and undoing that map gives all four.
export const inner = trip(
  'inner',
  'Inner geometry: the four form constants morphing into each other, a neon vine labyrinth, a quasicrystal and a turning hyperbolic tiling. Sound runs outward through them.',
  `
float line(float d,float w){return clamp(0.5+(w-abs(d))/PX,0.0,1.0);}
vec3 forms_(vec2 p,float bass){
  float r=max(length(p),0.0015),a=atan(p.y,p.x),lr=log(r);
  lr+=0.10*breathe*sin(T*0.5)+0.05*breathe*sin(a*floor(folds)+T*0.3);
  float n=floor(density+0.5)*2.0;
  // Whole numbers of waves round the circle, so every stage joins up.
  float at=morph*4.0+T*0.10,stage=floor(at),mixer=smoothstep(0.25,0.75,fract(at));
  float before=0.0,after=0.0;
  for(int k=ZERO;k<2;k++){
    float s=mod(stage+float(k),4.0);
    float v;
    float rad=lr*n-T*3.0;
    if(s<0.5)v=sin(rad);                                         // tunnel
    else if(s<1.5)v=sin(rad*0.7+a*floor(folds+0.5));              // spiral
    else if(s<2.5){                                              // honeycomb
      float m=n,q=lr*n*0.8660254-T*2.0;
      v=(cos(a*m)+cos(a*m*0.5+q)+cos(a*m*0.5-q))*0.6667+0.22;
    }else v=1.0-2.0*min(abs(sin(rad*0.5)),abs(sin(a*floor(folds+0.5))))*1.6; // cobweb
    if(k==0)before=v;else after=v;
  }
  float v=mix(before,after,mixer);
  float e=energy(clamp(0.05+0.55*r,0.0,1.0));
  float hue=lr*0.35-T*0.08+0.12*floor(v*2.0);
  v+=0.55*lift*(e-0.35);
  float g=max(fwidth(v),1e-4);
  if(g>1.2)g=1.2;
  // Colours travel outward and change along the way, without a seam.
  float ci=-lr*1.1+T*0.25,cf=smoothstep(0.35,0.65,fract(ci));ci=floor(ci);
  vec3 one=mix(ink(ci),ink(ci+1.0),cf),two=mix(ink(ci+2.0),ink(ci+3.0),cf);
  vec3 col=mix(mix(ground.rgb,two,0.16),one,smoothstep(-g,g,v)*(1.0-smoothstep(0.9,2.2,g)));
  col=mix(col,two,smoothstep(-g,g,v-0.5));
  col=mix(col,highlight.rgb,smoothstep(-g,g,v-0.88));
  col=mix(col,ground.rgb*0.5,clamp(outline*1.2*LINES+0.5-abs(v)/g,0.0,1.0)*step(0.05,outline));
  col=mix(col,tone(0.8,hue),0.25*rainbow);
  col+=highlight.rgb*glow*(0.6+lift*bass)*0.016/(r+0.03);
  return mix(highlight.rgb,col,smoothstep(0.0,0.05,r));
}
vec3 vines(vec2 p,float bass){
  float r=max(length(p),0.002),a=atan(p.y,p.x);
  float F=floor(folds+0.5)*2.0;
  // Mirrored wedges, then a square maze in log-polar space.
  float wedge=abs(fract(a/TAU*F*0.5)-0.5)*2.0;
  float rows=floor(density*0.5+1.5);
  vec2 g=vec2(wedge*rows*0.5,log(r)*F/TAU*rows*0.5-T*0.35);
  g.y+=0.25*breathe*sin(T*0.4+g.x);
  float unit=TAU/F*r/(rows*0.5);
  vec3 col=ground.rgb*0.45;
  col+=tone(0.55,log(r)*0.3-T*0.05)*0.10*glow;
  for(int k=ZERO;k<2;k++){
    vec2 q=g*(k==0?1.0:2.0)+float(k)*0.5;
    float un=unit/(k==0?1.0:2.0);
    vec2 i=floor(q),f=fract(q)-0.5;
    if(h2(vec2(abs(i.x),i.y)+float(k)*9.0)<0.5)f.x=-f.x;
    // Stepped corners: the maze turns at right angles with a cut.
    float turn1=max(abs(f.x-0.5),abs(f.y-0.5)),turn2=max(abs(f.x+0.5),abs(f.y+0.5));
    float cut1=(abs(f.x-0.5)+abs(f.y-0.5))*0.72,cut2=(abs(f.x+0.5)+abs(f.y+0.5))*0.72;
    float d=min(abs(max(turn1,cut1)-0.5),abs(max(turn2,cut2)-0.5));
    float wave=0.5+0.5*sin(i.y*0.8-T*1.6);
    float live=0.45+0.55*wave+0.8*lift*energy(clamp(0.08+0.5*r,0.0,1.0));
    float h=i.y*0.11+float(k)*0.3;
    if(k==0){
      // A double cord with a bright core and beads.
      vec3 c=mix(ink(floor(i.y*0.5)),wheel(h+T*0.03),rainbow);
      col=mix(col,c*0.8,line(d*un,0.115*un));
      col=mix(col,ground.rgb*0.4,line(d*un,0.065*un));
      col=mix(col,mix(c,highlight.rgb,0.75)*min(live,1.3),line(d*un,0.030*un));
      col+=c*glow*0.35*live*exp(-d*9.0)*smoothstep(0.004,0.05,un);
    }else{
      vec3 c=ink(floor(i.y*0.25)+2.0);
      float seen=smoothstep(0.012,0.03,un);
      col=mix(col,max(col,c*0.55*live),line(d*un,0.05*un)*seen);
      float dot_=length(f)-0.09;
      col=mix(col,max(col,highlight.rgb*live*0.8),clamp(0.5-dot_*un/PX,0.0,1.0)*seen);
    }
  }
  // The light at the centre, with long rays.
  float ray=pow(abs(cos(a*F*0.5+T*0.1)),24.0);
  col+=highlight.rgb*(glow*(0.8+lift*bass))*(0.018/(r*r*6.0+0.012)*0.5+0.05*ray*exp(-r*3.0));
  return col;
}
vec3 quasi(vec2 p,float bass){
  float n=floor(folds+0.5);n=n+1.0-mod(n,2.0);
  float zoom=exp(0.35*breathe*sin(T*0.17));
  p=turn(p,T*0.03)*density*4.6*zoom;
  float s=0.0,s2=0.0;
  for(float k=START;k<15.0;k+=1.0){
    if(k>=n)break;
    float a=k*TAU*0.5/n;
    float w=dot(p,vec2(cos(a),sin(a)));
    s+=cos(w+T*(0.6+0.8*morph)*(mod(k,2.0)<0.5?1.0:-1.0));
    s2+=cos(w*0.618+T*0.4);
  }
  s/=sqrt(n);s2/=sqrt(n);
  float v=s*1.35+s2*0.55+lift*bass*0.5;
  float g=max(fwidth(v),PX*density*zoom*2.2),n_=clamp(floor(v*1.5),-3.0,3.0),f=v*1.5-n_;
  vec3 col=n_<-2.5?ground.rgb:ink(n_+8.0);
  float e=min(n_<-2.5?9.0:abs(f),n_>2.5?9.0:abs(1.0-f))/1.5/g;
  col=mix(col,ground.rgb*0.5,clamp(outline*0.9*LINES+0.5-e,0.0,1.0)*step(0.05,outline));
  col=mix(col,highlight.rgb,smoothstep(2.4-g,2.4+g,v));
  col+=tone(0.7,length(p)*0.02)*glow*0.12*smoothstep(1.0,3.0,v);
  return col;
}
vec2 cmul(vec2 a,vec2 b){return vec2(a.x*b.x-a.y*b.y,a.x*b.y+a.y*b.x);}
vec2 cdiv(vec2 a,vec2 b){return cmul(a,vec2(b.x,-b.y))/dot(b,b);}
vec3 hyper(vec2 p,float bass){
  // {P,Q}: P-sided tiles, Q round each corner. The disc is folded into one triangle.
  float P=floor(folds+0.5),Q=P<3.5?7.0:P<4.5?5.0:P<6.5?4.0:3.0;
  vec2 z=p*2.06;
  float rr=length(z);
  vec3 out_=ground.rgb*0.4+tone(0.5,atan(p.y,p.x)/TAU)*glow*0.35*exp(-(rr-1.0)*9.0)*(0.6+lift*bass);
  if(rr>=0.999)return out_;
  // Glide across the plane: a Moebius map that keeps the disc a disc.
  float far=0.62*(0.5+0.5*breathe)*0.8;
  vec2 c=far*vec2(cos(T*0.21),sin(T*0.17));
  z=cdiv(z-c,vec2(1.0,0.0)-cmul(vec2(c.x,-c.y),z));
  z=turn(z,T*0.08);
  float A=TAU*0.5/P,B=TAU*0.5/Q;
  float cc=cos(B)/sqrt(max(cos(B)*cos(B)-sin(A)*sin(A),1e-4));
  float R=sqrt(cc*cc-1.0);
  float flips=0.0,shrink=1.0;
  for(int i=ZERO;i<40;i++){
    float a=atan(z.y,z.x),k=floor(a/(2.0*A)+0.5);
    z=turn(z,k*2.0*A);
    if(z.y<0.0){z.y=-z.y;}
    vec2 d=z-vec2(cc,0.0);float m=dot(d,d);
    if(m>=R*R)break;
    z=vec2(cc,0.0)+d*R*R/m;shrink*=m/(R*R);flips+=1.0;
  }
  float px=PX*2.06/max(shrink,1e-4)*(1.0-dot(z,z))/max(1.0-rr*rr,1e-3)*shrink;
  float edge=length(z-vec2(cc,0.0))-R,mid=length(z),corner=z.y;
  float tile=mod(flips,3.0);
  float e=energy(clamp(0.05+0.12*flips,0.0,1.0));
  vec3 col=ink(tile+flips);
  // Each tile holds a flower whose petals follow its corners.
  float a=atan(z.y,z.x);
  float reach=(cc-R);
  float pet=mid-reach*(0.62+0.24*cos(a*P)+0.12*sin(T*0.6+flips)*breathe+0.25*lift*(e-0.3));
  col=mix(col,ink(flips+1.0),smoothstep(px,-px,pet));
  col=mix(col,ink(flips+2.0),smoothstep(px,-px,mid-reach*(0.42+0.10*cos(a*P*2.0+T*0.5))));
  col=mix(col,highlight.rgb,smoothstep(px,-px,mid-reach*0.20*(1.0+lift*bass)));
  float w=0.010*outline;
  col=mix(col,ground.rgb*0.45,smoothstep(px+w*0.6,w*0.6,abs(pet))*min(outline*2.0,1.0));
  col=mix(col,ground.rgb*0.45,smoothstep(px+w,w,abs(mid-reach*(0.42+0.10*cos(a*P*2.0+T*0.5))))*min(outline*2.0,1.0));
  col=mix(col,ground.rgb*0.45,smoothstep(px+w*1.6,w*1.6,edge)*min(outline*2.0,1.0));
  col=mix(col,tone(0.45,rr),smoothstep(0.93,0.999,rr));
  return col;
}
void main(){
  vec2 uv=isf_FragNormCoord;
  float aspect=RENDERSIZE.x/RENDERSIZE.y,bass=energy(0.06);
  vec2 p=(uv-0.5)*vec2(aspect,1.0);
  vec3 col=form==0?forms_(p,bass):form==1?vines(p,bass):form==2?quasi(p,bass):hyper(p,bass);
  gl_FragColor=vec4(clamp(col,0.0,1.0),1.0);
}
`,
);

// Hyperspace: flying fast through light, halls and tunnels.
export const hyperspace = trip(
  'hyperspace',
  'Flight: two walls of streaked light, neon portals along a bending road, jewelled folded halls and a tunnel of scales with watching eyes. Bass pushes the walls of light outward.',
  `
vec2 path(float z){return bend*vec2(sin(z*0.23)+0.4*sin(z*0.51),0.6*cos(z*0.19)+0.3*sin(z*0.37));}
vec3 stargate(vec2 p,float bass){
  p=turn(p,roll*2.0+0.35*bend*sin(T*0.1));
  // One slit, dragged towards the camera: every column is a slice of a moving picture.
  float v=abs(p.y)+0.0015,z=0.10/v,side=p.y>0.0?1.0:-1.0;
  float x=p.x/v*0.10;
  float u=x*density*0.55+side*3.7,run=z*1.6;
  float t=T*2.2;
  vec3 col=vec3(0.0);
  // Broad washes, then streaks, then thin bright wires.
  float broad=fbm(vec2(u*0.6+side*9.0,(z*0.35+t*0.35)));
  col+=tone(0.3+0.42*broad,u*0.06+z*0.05+0.25*side)*smoothstep(0.42,0.8,broad)*0.7;
  for(float k=START;k<4.0;k+=1.0){
    float f=4.0*pow(2.1,k);
    float cx=floor(u*f),fx=fract(u*f)-0.5;
    float r=h1(cx*1.7+k*31.0+side*7.0);
    float s=noise(vec2(cx*3.1,(z*(0.5+r)+t*(0.6+r))*1.3));
    float w=smoothstep(0.5,0.1,abs(fx));
    float px=f*density*0.055*PX/v*length(vec2(1.0,p.x/v));
    float seen=clamp(1.4-px*2.2,0.0,1.0);
    col+=mix(ink(cx+k),tone(0.9,r+z*0.04),0.4)*w*smoothstep(0.58,0.9,s+0.16*lift*energy(r*0.7))*seen*(0.95-0.2*k);
    // Diamonds and discs riding the slit.
    if(k<0.5&&r>0.55){
      float cell=(z*0.9+t*0.9);float fy=fract(cell)-0.5;
      float d=(r>0.78?length(vec2(fx,fy*1.4)):abs(fx)+abs(fy)*1.2)-0.30;
      float e=max(px,0.03);
      col=mix(col,ink(floor(cell)+cx),smoothstep(e,-e,d)*seen*0.9);
      col=mix(col,highlight.rgb,smoothstep(e,-e,abs(d)-0.03)*seen);
    }
  }
  // Keep the hue when light piles up, instead of bleaching to white.
  float top=max(col.r,max(col.g,col.b));
  col*=(1.0-exp(-1.7*top))/max(top,0.001);
  col*=smoothstep(0.0,0.09,v);
  vec3 seam=mix(tone(0.8,T*0.05+p.x*0.3),highlight.rgb,0.5);
  col+=seam*glow*(0.7+1.2*lift*bass)*(exp(-v*34.0)*0.55+0.0022/(v+0.003))*exp(-p.x*p.x*1.4);
  return col;
}
float poly(vec2 p,float n){float a=atan(p.x,p.y),r=TAU/n;return cos(floor(0.5+a/r)*r-a)*length(p);}
vec3 portals(vec2 p,float bass){
  float cam=T*2.0,N=floor(sides+0.5);
  vec2 eye_=path(cam);
  vec3 col=mix(ground.rgb*0.4,shade.rgb*0.35,smoothstep(0.5,0.0,length(p)));
  // Stars, or dust, rushing past.
  for(float k=START;k<3.0;k+=1.0){
    float zz=fract(k/3.0-cam*0.10),sc=mix(9.0,0.6,zz);
    vec2 q=turn(p,k*2.0)*sc+k*17.0+floor(k/3.0-cam*0.10)*-5.0;vec2 i=floor(q*3.0),f=fract(q*3.0)-0.5;
    float r=h2(i+k*7.0);
    col+=highlight.rgb*step(0.86,r)*smoothstep(0.10*r,0.0,length(f+0.6*(vec2(h2(i),h2(i+3.0))-0.5)))*zz*(1.0-zz)*2.6;
  }
  float first=floor(cam/1.0);
  for(float k=START+18.0;k>=0.0;k-=1.0){
    float n=first+k+1.0,z=n-cam;
    if(z<0.06)continue;
    vec2 q=p*z*1.1-(path(n)-eye_)*0.35;
    q=turn(q,roll*(n*0.35)+0.2*sin(T*0.3+n*0.2));
    float kind=mod(floor(n/8.0),3.0),s=1.0/(z*1.1);
    float size=0.62+0.05*sin(n*1.1)+0.16*lift*energy(fract(n*0.13)*0.7);
    float d=kind<0.5?poly(q,N)-size*0.85:kind<1.5?length(q)-size*(1.0+0.06*cos(atan(q.y,q.x)*N*2.0+T)):max(abs(q.x)-size*1.25,abs(q.y)-size*0.72);
    float near=smoothstep(0.06,0.5,z),fog=exp(-z*0.085);
    vec3 c=mix(ink(floor(n/2.0)),ink(n),0.5);c=mix(c,wheel(n*0.07+T*0.02),max(rainbow,0.35));c/=max(max(c.r,max(c.g,c.b)),0.3);
    float w=0.040;
    // A solid frame hides what is behind it; the tube on it glows.
    float frame=abs(d-0.10)-0.10;
    col=mix(col,mix(ground.rgb*0.5,c*0.16,0.7)*fog,clamp(0.5-frame*s/PX,0.0,1.0)*near);
    float bolt=fract(atan(q.y,q.x)/TAU*density*2.0)-0.5;
    col=mix(col,c*0.9*fog,clamp(0.5-max(abs(bolt)-0.18,abs(d-0.12)-0.025)*s/PX,0.0,1.0)*near);
    float tube=clamp(0.5-(abs(d)-w*0.5)*s/PX,0.0,1.0);
    col=mix(col,mix(c,vec3(1.0),0.25)*mix(0.35,1.15,fog),tube*near);
    col=mix(col,vec3(1.0),clamp(0.5-(abs(d)-w*0.13)*s/PX,0.0,1.0)*near*fog);
    col+=c*glow*(0.30+0.35*lift*energy(fract(n*0.13)*0.7))*fog*near*exp(-abs(d)*11.0);
  }
  return col;
}
// A vaulted hall wrapped round the path: ribs, columns, a jewel in every panel and
// spinning stars in the air. part says what was hit: 0 wall, 1 gold, 2 jewel.
float vault(vec3 p,out float part,out vec2 panel){
  vec2 c=path(p.z)*0.35;
  p.xy-=c;
  p.xy=turn(p.xy,roll*p.z*0.6);
  float N=floor(sides+0.5)+2.0,sector=TAU/N;
  float r=length(p.xy),a=atan(p.y,p.x),af=(fract(a/sector)-0.5)*sector;
  float z=fract(p.z)-0.5;
  const float R=1.0;
  panel=vec2(af*R,z);
  // Walls billow outward between the ribs, like the inside of a flower.
  float bulge=0.16*cos(af*N*0.5)*cos(z*TAU*0.5);
  float d=(R+bulge-r)*0.8;part=0.0;
  float ribs=length(vec2(r-R,0.5-abs(z)))-0.055-0.014*cos(a*N*6.0);
  float side=(sector*0.5-abs(af))*r;
  float columns=length(vec2(r-R,side))-0.045-0.012*cos(z*TAU*7.0);
  float knots_=length(vec3(r-R,side,0.5-abs(z)))-0.12;
  float gold=smin(min(ribs,columns),knots_,0.05);
  // A bezel holds each jewel.
  float q=length(vec2(af*R,z));
  gold=min(gold,length(vec2(r-R-bulge+0.02,q-0.20))-0.022);
  if(gold<d){d=gold;part=1.0;}
  float gem=length(vec3((r-R-bulge+0.02)*1.3,af*R,z))-0.16;
  // Eight-pointed stars turn in the air, between the ribs.
  float za=fract(p.z*0.5)-0.5;vec3 s=vec3(p.xy,za*2.0);
  float af2=(fract(a/sector+0.5*mod(floor(p.z*0.5),2.0))-0.5)*sector;
  vec3 st=vec3(r-0.58,af2*r,s.z);
  st.xy=turn(st.xy,T*0.9);st.yz=turn(st.yz,T*0.7);
  st=abs(st);
  float star=min((st.x+st.y+st.z-0.095)*0.57,max(st.x,max(st.y,st.z))-0.055);
  gem=min(gem,star);
  if(gem<d){d=gem;part=2.0;}
  return d;
}
vec3 halls_(vec2 p,float bass){
  float cam=T*0.7,part;vec2 panel;
  vec3 ro=vec3(path(cam)*0.35,cam),to=vec3(path(cam+1.4)*0.35,cam+1.4);
  vec3 f=normalize(to-ro),rt=normalize(cross(vec3(0,1,0),f)),up=cross(f,rt);
  vec2 q=turn(p,0.3*sin(T*0.13));
  vec3 rd=normalize(f*0.62+q.x*rt+q.y*up);
  float d=0.05,steps=0.0;bool hit=false;
  for(int i=ZERO;i<90;i++){
    float h=vault(ro+rd*d,part,panel);
    if(h<0.0006+0.0010*d){hit=true;break;}
    d+=h*0.75;steps+=1.0;
    if(d>14.0)break;
  }
  vec3 far=mix(ground.rgb*0.4,highlight.rgb,glow*(0.45+0.35*lift*bass));
  vec3 col=far;
  if(hit){
    vec3 pos=ro+rd*d;float k;vec2 u;
    vec2 e=vec2(0.0015+0.0012*d,0.0);
    float h0=vault(pos,k,u);
    vec3 n=normalize(vec3(vault(pos+e.xyy,k,u),vault(pos+e.yxy,k,u),vault(pos+e.yyx,k,u))-h0+1e-6);
    vault(pos,k,u);
    float id=floor(pos.z);
    float back=max(dot(n,-rd),0.0),occ=clamp(1.2-steps/60.0,0.25,1.0);
    vec3 r=reflect(rd,n);
    float env=0.5+0.5*sin(r.x*5.0+r.y*7.0+r.z*3.0+T*0.4),shine=pow(env,6.0);
    float beat=energy(fract(id*0.17)*0.7);
    if(part<0.5){
      // Painted petals round the jewel.
      float qa=atan(u.y,u.x),ql=length(u);
      float ring=(ql-0.22-0.035*cos(qa*8.0+T*0.6))*9.0-T*0.4;
      col=ink(floor(ring)+id);
      float w=9.0*PX*d*2.2;
      float fr=fract(ring);
      col=mix(col,ground.rgb*0.4,smoothstep(0.07*outline+w,0.07*outline,min(fr,1.0-fr))*step(0.05,outline));
      col*=0.35+0.75*back;
    }else if(part<1.5){
      vec3 metal=mix(vec3(1.0,0.72,0.26),signalInk.rgb,0.35);metal=mix(metal,wheel(pos.z*0.08+T*0.02),rainbow*0.35);
      col=metal*(0.16+0.5*back)+mix(metal,vec3(1.0),0.55)*(shine*0.9+0.25*pow(1.0-back,2.0));
    }else{
      vec3 g=ink(id+1.0);
      float facet=floor(dot(n,vec3(4.0,5.0,3.0)))*0.37;
      col=g*(0.35+0.35*fract(facet)+0.45*back+glow*(0.10+0.6*lift*beat))+vec3(1.0)*(0.55*shine+0.2*pow(1.0-back,3.0));
    }
    // Light runs down the hall.
    col*=0.75+0.9*glow*smoothstep(0.75,1.0,sin(pos.z*1.3-T*2.2));
    col/=max(1.0,max(col.r,max(col.g,col.b)));
    col=mix(far,col*occ,exp(-d*0.17));
  }
  return col;
}
vec3 scales_(vec2 p,float bass){
  // Follow a bending tube by stepping along it.
  float cam=T*0.9;
  vec2 off=vec2(0.0);float r=0.0,z=0.3;
  for(int i=ZERO;i<24;i++){
    vec2 c=(path(cam+z)-path(cam)-(path(cam+0.3)-path(cam))*z*1.2)*0.10;
    off=p*z*1.25-c;
    r=length(off);
    float R=0.60+0.05*sin((cam+z)*1.7)+0.03*lift*bass*sin((cam+z)*5.0);
    z+=(R-r)*0.75/max(length(p)*1.25,0.25);
    z=clamp(z,0.15,14.0);
  }
  float a=atan(off.y,off.x)/TAU+roll*z*0.12+0.02*sin(T*0.3);
  float n=floor(density+0.5)*2.0;
  float dz=cam+z;
  vec2 g=vec2(a*n,-dz*n*0.42);
  vec3 col=ground.rgb;
  float px=PX*n*(1.25*z)/(TAU*0.6)*1.2;
  // Overlapping scales, nearest row last.
  float gy=floor(g.y*2.0);
  bool done=false;
  for(float k=START-1.0;k<3.0;k+=1.0){
    if(done)break;
    float ry=gy-k+1.0,sh=mod(abs(ry),2.0)*0.5;
    vec2 q=vec2(fract(g.x+sh)-0.5,g.y-ry*0.5-0.35);
    float cx=mod(floor(g.x+sh),n);
    float d=max(length(q*vec2(1.0,0.8))-0.56,0.0-(q.y+0.75));
    if(d>px)continue;
    float id=h2(vec2(cx,ry));
    float ring=floor((d+0.56)*8.0);
    float wave=energy(fract(ry*0.03)*0.8);
    col=ink(ry*1.0+ring*step(1.5,ring));
    col=mix(col,col*0.55,smoothstep(-0.15,0.5,q.y+0.0));
    float rf=fract((d+0.56)*8.0);
    col=mix(col,ground.rgb*0.4,smoothstep(px*8.0+0.10*outline,0.10*outline,min(rf,1.0-rf))*0.8*step(0.05,outline)*clamp(1.4-px*9.0,0.0,1.0));
    col=mix(col,highlight.rgb,0.55*lift*wave*smoothstep(-0.2,-0.45,d));
    if(id>0.90){
      // One scale in ten is an eye.
      vec2 e=q+vec2(0.0,0.10);
      float lids=0.21*(1.0-0.9*smoothstep(0.96,1.0,sin(T*0.7+id*90.0)));
      float L=(lids*lids+0.1225)/(2.0*lids),c0=L-lids;
      float l=max(length(e-vec2(0.0,c0))-L,length(e+vec2(0.0,c0))-L);
      vec3 w=vec3(0.98,0.95,0.86);
      vec2 look=0.09*vec2(sin(T*0.6+id*30.0),0.4*cos(T*0.5+id*50.0));
      w=mix(w,ink(ry+2.0),smoothstep(px,-px,length(e-look)-0.15));
      w=mix(w,ground.rgb*0.3,smoothstep(px,-px,length(e-look)-0.075));
      col=mix(col,w,smoothstep(px,-px,l));
      col=mix(col,ground.rgb*0.3,smoothstep(px+0.02*outline,0.02*outline,abs(l)));
    }
    col=mix(col,ground.rgb*0.4,smoothstep(px+0.018*outline,0.018*outline,abs(d))*min(outline*2.0,1.0));
    done=true;
  }
  col=mix(col,ink(floor(dz*1.4))*0.8,smoothstep(0.14,0.5,max(px,PX*z*z*n*0.9)));
  float fog=exp(-z*0.16);
  col=mix(mix(ink(floor(dz*0.35)),highlight.rgb,min(glow*0.7,0.9)*smoothstep(3.0,12.0,z)),col,fog);
  float ringl=smoothstep(0.93,1.0,sin(dz*1.3-T*3.0));
  col+=tone(0.8,dz*0.05)*ringl*glow*0.35*fog;
  return col;
}
void main(){
  vec2 uv=isf_FragNormCoord;
  float aspect=RENDERSIZE.x/RENDERSIZE.y,bass=energy(0.06);
  vec2 p=(uv-0.5)*vec2(aspect,1.0);
  vec3 col=form==0?stargate(p,bass):form==1?portals(p,bass):form==2?halls_(p,bass):scales_(p,bass);
  gl_FragColor=vec4(clamp(col,0.0,1.0),1.0);
}
`,
);

// Pictures that are alive: brush strokes crawling along a night sky, checks bent over
// hills, squares that turn inside squares, and heads that sprout from heads.
export const living = trip(
  'living',
  'Living canvas: a painted night sky whose strokes crawl along the wind, chequered hills, squares twisting inside squares and heads sprouting from heads. Bass swells them.',
  `
// Whirls and stars of the painted sky, one to a cell: centre in xy, size in z.
vec3 whirl(vec2 c){return vec3(c+0.5+0.5*(vec2(h2(c+1.3),h2(c+7.9))-0.5),0.55+0.45*h2(c+4.1));}
float ridge(float x){return -0.24+0.10*swell*sin(x*1.9)+0.05*swell*sin(x*4.3+1.0);}
float cypress(vec2 q){
  float x=mod(q.x,2.6)-0.55,y=q.y+0.52;
  float lick=0.02*sin(y*26.0+x*9.0)+0.014*sin(y*47.0);
  return abs(x+0.03*sin(y*6.0)+lick)-0.115*sqrt(max(1.0-y/0.86,0.0))*(0.55+0.45*sin(min(y*3.4,1.5708)));
}
// Which way the paint runs at q, and in z how much light a star or whirl throws there.
vec3 wind(vec2 q,float bass){
  vec2 v=vec2(1.0,0.35*sin(q.x*1.7+T*0.05));float light_=0.0;
  vec2 g=q/0.62,i=floor(g);
  for(float y=START-1.0;y<=1.0;y+=1.0)for(float x=START-1.0;x<=1.0;x+=1.0){
    vec2 c=i+vec2(x,y);vec3 w=whirl(c);vec2 d=g-w.xy;float r=length(d)/w.z;
    float spin=h2(c+9.0)<0.5?-1.0:1.0;
    v+=vec2(-d.y,d.x)/max(length(d),0.02)*spin*4.5*exp(-r*r*3.2);
    float star=step(0.45,h2(c+2.2));
    light_+=star*(exp(-r*r*26.0)*1.4+0.75*exp(-r*3.4)*(0.55+0.45*cos(r*21.0-T*0.7)))*(1.0+0.6*lift*bass);
  }
  return vec3(normalize(v+1e-4),light_);
}
vec3 night(vec2 q,vec3 w){
  float hill=ridge(q.x);
  if(cypress(q)<0.0)return mix(ground.rgb*0.5,shade.rgb,0.35*h2(floor(q*40.0)));
  if(q.y<hill){
    float deep=(hill-q.y)*7.0;
    vec3 land=mix(mix(shade.rgb,bodyInk.rgb,0.3),ground.rgb,clamp(deep*0.35,0.0,0.8));
    vec2 house=vec2(q.x/0.05,(q.y+0.36)/0.035),h=floor(house),in_=abs(fract(house)-0.5);
    if(h.y>=0.0&&h.y<2.0&&h2(h)>0.70&&max(in_.x,in_.y)<0.36)land=mix(land,highlight.rgb,0.9);
    return land;
  }
  vec3 sky=mix(bodyInk.rgb,shade.rgb,smoothstep(0.25,0.75,noise(q*vec2(2.0,5.0)+3.0)));
  sky=mix(sky,ground.rgb,0.45*smoothstep(0.1,0.6,q.y-hill)*noise(q*3.0));
  sky=mix(sky,signalInk.rgb,clamp(w.z*0.8,0.0,0.8));
  return mix(sky,highlight.rgb,smoothstep(0.55,1.1,w.z));
}
vec3 starry(vec2 p,float bass){
  p.x+=T*0.05;p/=scale;
  vec3 col=mix(bodyInk.rgb,ground.rgb,0.4);
  for(float k=START;k<3.0;k+=1.0){
    float s=k<0.5?0.075:k<1.5?0.05:0.032;
    // Not whole numbers to start from: Direct3D then takes the variable for whole and fract() of it is 0.
    vec2 g=p/s+k*5.7,i=floor(g);float best=-0.5;vec2 from=p,mark=vec2(0.1);
    vec2 dir=wind(p,bass).xy;
    for(float y=START-1.0;y<=1.0;y+=1.0)for(float x=START-1.0;x<=1.0;x+=1.0){
      vec2 n=i+vec2(x,y);float h=h2(n+k*13.0);
      // A stroke slides along the wind, dries, and is painted again where it began.
      float at=fract(T*0.16*(0.6+0.8*sway)+h*7.0);
      vec2 c=n+0.5+0.5*(vec2(h2(n+3.1),h2(n+5.7))-0.5)+dir*(at-0.5)*0.7;
      vec2 d=g-c;d=vec2(dot(d,dir),dot(d,vec2(-dir.y,dir.x)));
      d.y+=0.12*twist*d.x*d.x*(h-0.5);
      float body=1.0-length(d/vec2(1.05,0.30));
      body*=smoothstep(0.0,0.15,at)*smoothstep(1.0,0.85,at);
      // 0.001*g for the same reason: without it Direct3D leaves specks along the strokes.
      float rough=noise(vec2(d.x*1.5+h*30.0,d.y*15.0)+0.001*g);
      if(body+0.35*(rough-0.6)>0.0&&h>best){best=h;from=(c-k*5.7)*s;mark=vec2(d.y,body);}
    }
    if(best>=0.0){
      vec3 paint=night(from,wind(from,bass));
      paint=mix(paint,hueTurn(paint,1.1*(fract(best*17.0)-0.5)),0.7)*(0.82+0.36*fract(best*31.0));
      // The ridge of thick paint catches the light on one side.
      paint*=1.0+0.55*(noise(vec2(mark.x*16.0,best*40.0))-0.5)-0.25*outline*smoothstep(0.22,0.0,mark.y);
      col=clamp(paint,0.0,1.0);
    }
  }
  return col;
}
float land(vec2 q,float bass){
  return (0.42*sin(q.x*0.9)*sin(q.y*0.7+1.0)+0.24*sin(q.x*1.7+q.y*1.1)+0.13*sin(q.y*2.3-q.x*0.6))*swell*(1.0+0.35*lift*bass);
}
vec3 checks(vec2 p,float aspect,float bass){
  p=turn(p,0.12*sway*sin(T*0.23));
  vec3 eye_=vec3(0.7*sway*sin(T*0.19),1.35,T*0.9);
  vec3 ray=normalize(vec3(p.x*1.15,p.y*1.15-0.42,1.0));
  // Sky: rings round a sun that sinks behind the hills.
  float r=length(p-vec2(0.22*aspect,0.24)),ring=r/0.055-T*0.6;
  vec3 col=ink(floor(ring)+1.0);
  stroke(col,(0.5-abs(fract(ring)-0.5))*0.055,0.9);
  if(r<0.10){col=highlight.rgb;}
  stroke(col,r-0.10,1.4);
  float d=0.35,step_=0.0,gap=1.0,last=0.0;bool hit=false;
  for(int i=ZERO;i<72;i++){
    vec3 at=eye_+ray*d;gap=at.y-land(at.xz,bass);
    if(gap<0.0){hit=true;break;}
    last=d;step_=max(gap*0.45,0.012*d);d+=step_;
    if(d>26.0)break;
  }
  if(hit){
    for(int i=ZERO;i<6;i++){float m=0.5*(last+d);vec3 at=eye_+ray*m;if(at.y<land(at.xz,bass))d=m;else last=m;}
    vec3 at=eye_+ray*d;float e=0.02;
    vec2 slope=vec2(land(at.xz+vec2(e,0),bass)-land(at.xz-vec2(e,0),bass),land(at.xz+vec2(0,e),bass)-land(at.xz-vec2(0,e),bass))/(2.0*e);
    vec3 n=normalize(vec3(-slope.x,1.0,-slope.y));
    float size=0.36*scale;
    // How wide one pixel is on the ground: checks finer than that melt into their mean.
    float wide=PX*d*1.15/size,flat_=wide/max(abs(dot(n,ray)),0.05);
    vec2 u=at.xz/size+twist*0.5*vec2(sin(at.z*0.6),0.0),t=abs(fract(u*0.5)-0.5)*2.0-0.5;
    vec2 edge=clamp(t/vec2(wide*1.4,flat_)+0.0,-1.0,1.0);
    float tone_=0.5+0.5*edge.x*edge.y*(1.0-smoothstep(0.5,1.6,flat_));
    float row=floor(at.z/size/8.0);
    vec3 light_=mix(highlight.rgb,ink(row+2.0),min(rainbow*1.6,1.0)),dark=mix(ground.rgb*0.45,ink(row+3.0)*0.35,rainbow);
    vec3 c=mix(dark,light_,tone_);
    c*=0.72+0.28*clamp(dot(n,normalize(vec3(-0.5,0.7,-0.3)))*1.3,0.0,1.0);
    col=mix(c,ink(floor(ring)+1.0),0.55*smoothstep(12.0,26.0,d));
  }
  return col;
}
vec3 squares(vec2 p,float bass){
  float s=0.25*scale;
  p.y+=T*0.03;p.x+=0.04*sway*sin(T*0.3);
  vec2 g=p/s,c=floor(g),q=(fract(g)-0.5)*2.0;
  float id=mod(c.x+c.y,2.0),wave=sin(c.x*0.7+c.y*0.9-T*0.5);
  // Neighbours turn opposite ways, so the corners of every ring meet.
  float a=(0.10+0.24*twist*(0.55+0.45*wave)+0.10*lift*bass)*(id<0.5?1.0:-1.0);
  float grow_=cos(a)+abs(sin(a)),size=s*0.5;
  mat2 m=mat2(cos(a),sin(a),-sin(a),cos(a))*grow_;
  vec3 col=ink(id*2.0+floor(h2(c)*3.0));
  float n=floor(count+0.5)*3.0;
  for(float k=START;k<36.0;k+=1.0){
    if(k>=n)break;
    float d=(max(abs(q.x),abs(q.y))-1.0)*size;
    vec3 paint=mod(k,2.0)<0.5?ink(id*2.0+floor(k*0.25)):mix(ground.rgb*0.4,ink(id*2.0+floor(k*0.25)+2.0),min(rainbow*1.5,1.0));
    if(k>0.5)fill(col,d,paint);
    stroke(col,d,0.45*smoothstep(0.0,0.03,size));
    q=m*q;size/=grow_;
    if(size<PX*1.5)break;
  }
  return col;
}
// A head on a stalk. q is centred on it, its radius is 1, s its size on the screen.
void head(inout vec3 col,vec2 q,float s,float id,float bass){
  float r=length(q),mood=h1(id*3.3);
  shape(col,(r-1.0)*s,ink(id));
  if(r>1.0)return;
  if(mood<0.35){
    // One big eye.
    fill(col,(r-0.72)*s,vec3(0.98,0.96,0.90));stroke(col,(r-0.72)*s,1.0);
    vec2 look=q-0.22*vec2(sin(T*0.6+id),cos(T*0.43+id*2.0));
    fill(col,(length(look)-0.40)*s,ink(id+1.0));
    fill(col,(length(look)-0.20*(1.0+0.4*lift*bass))*s,ground.rgb*0.35);
    fill(col,(length(look-vec2(-0.12,0.14))-0.08)*s,vec3(1.0));
  }else{
    // A face: two eyes, and a mouth that opens on the bass.
    vec2 e=vec2(abs(q.x)-0.36,q.y-0.22);
    float shut=smoothstep(0.96,0.98,fract(T*0.11+mood*7.0));
    fill(col,ellipse(e,vec2(0.27,mix(0.34,0.03,shut)))*s,vec3(0.98,0.96,0.90));
    stroke(col,ellipse(e,vec2(0.27,mix(0.34,0.03,shut)))*s,0.9);
    vec2 look=vec2(q.x-0.36*sign(q.x),q.y-0.22)-0.10*vec2(sin(T*0.6+id),cos(T*0.43+id*2.0));
    if(shut<0.5)fill(col,(length(look)-0.13)*s,ground.rgb*0.35);
    vec2 m=q+vec2(0.0,0.42);m.y-=0.35*m.x*m.x;
    float open_=0.05+0.10*mood+0.22*lift*bass;
    fill(col,ellipse(m,vec2(0.46,open_))*s,ground.rgb*0.4);
    fill(col,max(ellipse(m,vec2(0.46,open_)),m.y+open_*0.45)*s,ink(id+1.0));
    stroke(col,ellipse(m,vec2(0.46,open_))*s,0.9);
  }
}
vec3 sprouts(vec2 p,float bass){
  float zoom=T*0.32,now=floor(zoom),part=zoom-now,ratio=1.85;
  float r=length(p),a=atan(p.y,p.x);
  // Behind everything: rays that turn slowly.
  float ray=sin(a*floor(count+0.5)*2.0+0.6*twist*sin(r*7.0-T*0.6));
  vec3 col=mix(ink(now+1.0),ink(now+2.0),clamp(0.5+ray*r/(floor(count+0.5)*2.0)/PX,0.0,1.0));
  // The oldest ring is the largest and lies furthest back. New ones come from the middle.
  for(float k=START;k<8.0;k+=1.0){
    float n=now-6.0+k,R=0.95*scale*pow(ratio,part+1.0-k);
    if(R<0.012)break;
    if(R*0.35>r+0.35*R)continue;
    float many=floor(count+0.5)+floor(3.0*h1(n*2.1)),w=TAU/many;
    float turn_=n*0.7+0.25*sway*sin(T*0.35+n)+twist*0.35*(r/R-0.6);
    float at=a+turn_,c=floor(at/w);
    // The two nearest stalks, so heads may overlap their neighbours.
    for(float j=START;j<2.0;j+=1.0){
      float m=c+(j<0.5?(fract(at/w)<0.5?-1.0:1.0):0.0),id=n*3.0+mod(m,many)*1.0;
      float b=at-(m+0.5)*w;
      vec2 q=vec2(r*cos(b),r*sin(b))/R;
      float len=0.80+0.14*h1(id*1.7);
      q.y+=0.05*sway*sin(q.x*7.0-T*1.5+id)*q.x;
      float size=0.47*min(w,0.75)*(0.8+0.35*h1(id*2.9))*(1.0+0.15*lift*bass);
      shape(col,max(abs(q.y)-0.055*(1.2-0.5*q.x),max(q.x-len,-q.x))*R,ink(id+2.0));
      // Small heads sprout from the big one.
      vec2 h=vec2(-q.y,q.x-len)/size;
      float ha=atan(h.y,h.x)+0.2*sin(T*0.5+id),hw=TAU/5.0,hc=floor(ha/hw+0.5);
      float hb=ha-hc*hw,hr=length(h);
      vec2 bud=vec2(hr*sin(hb),hr*cos(hb)-1.34)/0.36;
      if(hr>0.8&&hr<2.2&&hr*cos(ha+1.5708)<hr*0.75){
        shape(col,max(abs(bud.x)-0.22,abs(bud.y+0.8)-0.8)*0.36*size*R,ink(id+2.0));
        head(col,bud,0.36*size*R,id+mod(hc,5.0)*7.0+1.0,bass);
      }
      head(col,h,size*R,id,bass);
    }
  }
  return col;
}
void main(){
  vec2 uv=isf_FragNormCoord;
  float aspect=RENDERSIZE.x/RENDERSIZE.y,bass=energy(0.06);
  vec2 p=(uv-0.5)*vec2(aspect,1.0);
  vec3 col=form==0?starry(p,bass):form==1?checks(p,aspect,bass):form==2?squares(p,bass):sprouts(p,bass);
  gl_FragColor=vec4(clamp(col,0.0,1.0),1.0);
}
`,
);
