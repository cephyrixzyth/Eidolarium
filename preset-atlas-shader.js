// Joins one Atlas subject (preset-atlas-fields.js) with a space, which bends the
// picture plane, and a finish, which paints the result. Each look is one ordinary,
// editable ISF shader that holds only the code it uses.
import { REACH } from './preset-atlas-fields.js';
import { FLOW_COLORS } from './preset-flow-shaders.js';

const scalar = (NAME, LABEL, MIN, MAX, DEFAULT) => ({ NAME, LABEL, TYPE: 'float', MIN, MAX, DEFAULT });
export const ATLAS_INPUTS = [
  scalar('zoom', 'Pattern size', 0.4, 20, 3),
  scalar('shape', 'Shape', 0, 1, 0.5),
  scalar('warp', 'Space amount', 0, 1, 0.5),
  scalar('detail', 'Finish detail', 0, 1, 0.5),
  scalar('lift', 'Audio lift', 0, 1.5, 0.7),
  scalar('glow', 'Glow', 0, 1.5, 0.7),
  scalar('travel', 'Travel speed', 0, 2.5, 0.6),
];

const s = (id, phrase, description, tags, code) => ({ id, phrase, description, tags, code });
// vec2 space(vec2 p,float t): p is the picture (0 in the middle, 0.5 at the top edge).
export const SPACES = [
  s('plane', 'on a Drifting Plane', 'It lies flat and drifts by.', ['flat'], `
  return turn(p,0.6*(warp-0.5)+0.1*sin(t*0.2))+vec2(t*0.05,t*0.03);`),
  s('kaleidoscope', 'in a Kaleidoscope', 'A ring of mirrors repeats it round the centre.', ['kaleidoscope', 'mirror', 'mandala'], `
  float n=3.0+floor(warp*6.0),a=abs(mod(atan(p.y,p.x)+t*0.1,TAU/n)-PI/n);return length(p)*vec2(cos(a),sin(a))+vec2(0.1*sin(t*0.13),t*0.03);`),
  s('mirror-tiles', 'in Mirror Tiles', 'Square mirrors fold it into a wallpaper.', ['mirror', 'wallpaper', 'tiles'], `
  float w=0.22+0.3*warp;vec2 q=abs(mod(turn(p,0.3*warp)+vec2(t*0.04,0.0),2.0*w)-w);if(q.y>q.x)q=q.yx;return q+vec2(0.0,t*0.04);`),
  s('tunnel', 'down a Tunnel', 'It lines the wall of an endless tunnel.', ['tunnel', 'endless', '3D'], `
  float r=length(p-0.08*vec2(sin(t*0.3),cos(t*0.23)));fade=smoothstep(0.02,0.4,r);float m=1.0+floor(warp*3.0);
  return vec2(abs(fract(atan(p.y,p.x)/TAU*m+0.1*t*0.2)-0.5)*3.0/m,0.28/max(r,0.004)+t*0.35);`),
  s('log-spiral', 'in a Log Spiral', 'It winds into the centre and never arrives.', ['spiral', 'endless', 'zoom'], `
  float r=max(length(p),1e-3),l=log(r),m=1.0+floor(warp*3.0);fade=smoothstep(0.0,0.12,r);
  return vec2(abs(fract(atan(p.y,p.x)/TAU*m+l*0.45+t*0.03)-0.5)*2.4/m,l*0.42-t*0.14);`),
  s('endless-zoom', 'in an Endless Zoom', 'Mirrored rings carry it outward for ever.', ['zoom', 'endless', 'mirror'], `
  float r=max(length(p),1e-3),k=abs(fract((log(r)-t*0.22)*(0.4+0.4*warp))-0.5)*2.0;return turn(p/r,t*0.05+0.4*k)*0.14*exp(k*1.7);`),
  s('planet', 'on a Planet', 'It covers a turning globe, with a halo behind.', ['sphere', 'planet', '3D'], `
  vec2 q=p/(0.34+0.12*warp);float r=length(q);if(r<1.0){float z=sqrt(1.0-r*r);fade=0.12+0.95*z;return vec2(atan(q.x,z)+t*0.25,asin(clamp(q.y,-1.0,1.0)))*0.55;}
  fade=0.42*exp(-(r-1.0)*2.2);return turn(q/(r*r),t*0.05)*0.7;`),
  s('ripples', 'under Ripples', 'Rings spread through it from the middle.', ['ripple', 'water'], `
  float r=length(p);return p+p/max(r,0.02)*(0.02+0.055*warp)*sin(r*(20.0+14.0*warp)-t*2.6)*smoothstep(0.0,0.1,r);`),
  s('vortex', 'in a Vortex', 'The middle is wrung round like a whirlpool.', ['vortex', 'twist', 'swirl'], `
  float r=length(p);return turn(p,(2.0+5.0*warp)*exp(-r*3.2)*(0.9+0.2*sin(t*0.3))+t*0.07);`),
  s('hyperbolic', 'in a Hyperbolic Disc', 'It is tiled into a disc whose rim is infinitely far away.', ['hyperbolic', 'escher', 'disc'], `
  vec2 q=turn(p*2.06,t*0.06);float r=length(q);if(r>1.0){q/=r*r;fade=0.3;}q=cdiv(q+vec2(0.28*sin(t*0.17),0.28*cos(t*0.17)),vec2(1.0,0.0)+cmul(vec2(0.28*sin(t*0.17),-0.28*cos(t*0.17)),q));
  float m=4.0+floor(warp*3.99),A=PI/m,B=PI/5.0,k=1.0/sqrt(cos(A)*cos(A)+cos(B)*cos(B)-1.0),d=cos(B)*k,R=sin(A)*k;
  for(int i=0;i<14;i++){float a=abs(mod(atan(q.y,q.x)+A,2.0*A)-A);q=length(q)*vec2(cos(a),sin(a));vec2 v=q-vec2(d,0.0);float e=dot(v,v);if(e<R*R)q=vec2(d,0.0)+v*R*R/max(e,1e-5);else break;}return q*0.9;`),
  s('horizon', 'over the Horizon', 'It is the floor and the sky, meeting far off.', ['landscape', 'perspective', '3D'], `
  float y=p.y+0.1*(warp-0.5),d=max(abs(y),0.004);fade=smoothstep(0.01,0.3,d);return vec2(p.x*0.2/d+0.1*sin(t*0.2),0.2/d+t*0.35)*(0.8+0.4*warp);`),
  s('inversion', 'through a Glass Fold', 'It is folded through curved glass three times over.', ['folding', 'fractal', 'glass'], `
  vec2 q=turn(p*1.7,0.1*t);for(int i=0;i<3;i++){q=abs(q)/clamp(dot(q,q),0.3,1.3)-vec2(0.5+0.3*warp,0.32);q=turn(q,0.35+0.05*sin(t*0.3));}return q*0.42;`),
  s('liquid', 'in Liquid', 'It bends and flows like something under water.', ['liquid', 'warp', 'melting'], `
  vec2 q=p;for(int i=0;i<3;i++){float k=float(i)+1.0;q+=(0.05+0.1*warp)/k*vec2(sin(q.y*7.0*k+t*0.8+k),cos(q.x*6.0*k-t*0.7+k*2.0));}return q;`),
  s('sliding-strips', 'in Sliding Strips', 'Strips of it slide past each other.', ['glitch', 'strips', 'sliced'], `
  float n=5.0+floor(warp*9.0),k=floor((p.y+0.5)*n),h=h1(vec2(k,5.0));return vec2(p.x*(mod(k,2.0)*2.0-1.0)+(h-0.5)*(1.0+t*0.5),p.y+h*0.6);`),
  s('mirror-room', 'in a Mirror Room', 'It papers four walls that run away from you.', ['room', 'corridor', 'perspective', '3D'], `
  vec2 a=abs(p)*vec2(0.5625,1.0);float m=max(max(a.x,a.y),0.004);fade=smoothstep(0.01,0.3,m);float side=step(a.y,a.x);return vec2(mix(p.x*0.5625,p.y,side)/m*0.45,0.2/m*(0.7+0.6*warp)+t*0.3+side*0.37);`),
  s('two-poles', 'between Two Poles', 'It streams out of one point and into another.', ['poles', 'magnetic', 'spiral'], `
  vec2 a=vec2(0.2+0.28*warp,0.0),q=turn(p,t*0.05),w=cdiv(q-a,q+a);float l=log(max(length(w),1e-3));fade=1.0-smoothstep(1.8,4.2,abs(l));return vec2(abs(fract(atan(w.y,w.x)/TAU*2.0)-0.5)*1.4,l*0.3-t*0.14);`),
];

const p = (id, word, description, tags, code, extra = {}) => ({ id, word, description, tags, code, ...extra });
// vec3 paint(vec2 p,vec2 a): a is the drawing at p. look(q) reads it anywhere else.
export const FINISHES = [
  p('ink', 'Ink', 'Drawn in ink on pale paper.', ['ink', 'line', 'paper', 'bright'], `
  float l=iso(a.x,2.0+floor(detail*6.0));vec3 c=mix(highlight.rgb,mix(highlight.rgb,cyc(a.y),0.55),step(0.55,a.x));return mix(mix(highlight.rgb,c,0.3+0.7*dim),ground.rgb,l*dim);`),
  p('neon', 'Neon', 'Bent in glowing neon tube.', ['neon', 'glow', 'line', 'dark'], `
  float n=1.0+floor(detail*3.0),x=a.x*n,d=abs(fract(x)-0.5);vec3 c=cyc(a.y+0.3*floor(x)+t*0.04);float g=exp(-d*d*(26.0+60.0*detail));return ground.rgb*0.5+(c*(g+glow*0.5*exp(-d*5.0))+highlight.rgb*pow(g,6.0)*0.8)*dim*smoothstep(0.02,0.2,a.x);`),
  p('relief', 'Carved Relief', 'Carved in relief under a moving lamp.', ['relief', '3D', 'sculpted'], `
  vec3 n=slope(p,0.0035,0.05+0.06*detail),L=normalize(vec3(cos(t*0.4),sin(t*0.4)+0.6,0.9));float d=max(dot(n,L),0.0),q=pow(max(reflect(-L,n).z,0.0),24.0);return (ramp(0.2+0.45*a.x+0.25*a.y)*(0.18+1.0*d)+highlight.rgb*q*glow*0.6)*(0.15+0.85*dim);`),
  p('stained-glass', 'Stained Glass', 'Leaded panes with the sun behind them.', ['stained glass', 'colourful', 'panes'], `
  float n=2.0+floor(detail*4.0),k=floor(a.x*n);vec3 c=cyc(a.y*1.7+k*0.29)*(0.75+0.5*vn(p*14.0));c+=highlight.rgb*0.35*exp(-3.0*dot(p-vec2(0.2,0.25),p-vec2(0.2,0.25)));return mix(c*(0.35+0.65*dim),ground.rgb*0.4,iso(a.x,n)*0.95);`),
  p('halftone', 'Halftone', 'Printed in coarse coloured dots.', ['halftone', 'dots', 'print', 'pop art'], `
  float n=34.0+44.0*detail;vec2 q=turn(p,0.5)*n,c=(floor(q)+0.5)/n;vec2 b=look(turn(c,-0.5));float r=0.72*sqrt(clamp(b.x*dim,0.0,1.0)),d=length(fract(q)-0.5),w=n/RENDERSIZE.y*1.5;return mix(highlight.rgb,mix(cyc(b.y),shade.rgb,0.25),1.0-smoothstep(r-w,r+w,d));`),
  p('paper-cut', 'Paper Cut', 'Cut from stacked sheets of coloured paper.', ['paper', 'layers', 'flat'], `
  float n=3.0+floor(detail*4.0),k=min(floor(a.x*n),n-1.0),u=min(floor(look(p+vec2(-0.007,0.011)).x*n),n-1.0),u2=min(floor(look(p+vec2(-0.003,0.005)).x*n),n-1.0);vec3 c=ramp((k+0.35)/n);c=mix(c,cyc(a.y),0.25);return c*(1.0-0.28*step(k+0.5,u)-0.22*step(k+0.5,u2))*(0.3+0.7*dim);`),
  p('iridescent', 'Iridescent', 'Coloured by thin film, like a beetle or a soap bubble.', ['iridescent', 'rainbow', 'holographic'], `
  vec3 n=slope(p,0.004,0.05),r=0.5+0.5*cos(TAU*(a.x*(0.8+1.6*detail)+n.x*0.45+a.y*0.5+t*0.05+vec3(0.0,0.33,0.67)));return (mix(r,cyc(a.x+n.y*0.3),0.35)*(0.35+0.75*n.z)+highlight.rgb*pow(max(n.y,0.0),3.0)*glow)*(0.12+0.88*dim);`),
  p('engraving', 'Engraving', 'Engraved like a banknote, in lines that swell.', ['engraving', 'lines', 'etched', 'bright'], `
  float n=46.0+44.0*detail,y=turn(p,0.35).y*n+a.x*2.2,w=n/RENDERSIZE.y*1.4,d=abs(fract(y)-0.5)*2.0,th=clamp(a.x*dim,0.04,0.93);float l=smoothstep(th+w,th-w,d);return mix(mix(highlight.rgb,signalInk.rgb,0.18*a.y),mix(ground.rgb,shade.rgb,a.y),l);`),
  p('light-tiles', 'LED Tiles', 'Shown on a wall of square lamps.', ['LED', 'pixels', 'mosaic', 'tiles'], `
  float n=20.0+30.0*detail;vec2 q=p*n,c=(floor(q)+0.5)/n,b=look(c),e=abs(fract(q)-0.5);float m=smoothstep(0.46,0.38,max(e.x,e.y));vec3 k=mix(ramp(b.x),cyc(b.y),0.5)*(0.15+1.05*b.x);return ground.rgb*0.35+k*dim*m*(1.0+glow*0.4*(1.0-4.0*dot(e,e)));`),
  p('split-colour', 'Split Colour', 'Three colours printed out of register.', ['chromatic', '3D glasses', 'overprint'], `
  float o=0.008+0.022*detail+0.02*lift*bass;vec3 v=vec3(look(p+vec2(o,0.0)).x,a.x,look(p-vec2(o,o*0.4)).x);v=smoothstep(0.25,0.85,v)*dim;return ground.rgb*0.4+bodyInk.rgb*v.x*0.75+signalInk.rgb*v.y*0.65+highlight.rgb*v.z*0.4;`),
  p('velvet', 'Velvet', 'Soft pigment with no edges at all.', ['soft', 'velvet', 'gradient'], `
  vec2 b=look(p+0.012),c=look(p-0.012);float v=(a.x+b.x+c.x)/3.0;vec3 k=mix(ramp(0.08+0.85*v),cyc(a.y*0.6+v*0.4),0.3);return mix(ground.rgb*0.5,k,0.1+0.9*dim)+highlight.rgb*glow*0.2*v*v*v;`),
  p('embers', 'Embers', 'Only the crests burn; the rest is night.', ['embers', 'sparks', 'dark', 'fire'], `
  float n=120.0+90.0*detail;vec2 c=floor(p*n);float h=h1(c),k=0.5+0.5*sin(t*(2.0+4.0*h)+h*40.0);float v=smoothstep(0.35,1.0,a.x)*dim;return ground.rgb*0.3+mix(signalInk.rgb,bodyInk.rgb,a.y)*v*v*0.75+highlight.rgb*step(0.86-0.3*v,h)*k*v*(0.6+glow);`),
  p('chrome', 'Liquid Chrome', 'Poured in mirror-bright metal.', ['chrome', 'metal', 'reflective'], `
  vec3 n=slope(p,0.0045,0.045+0.05*detail);float y=n.y*2.6+n.x*0.9+0.25*a.x+t*0.06;float b=0.5+0.5*sin(y*5.0);b=smoothstep(0.08,0.92,b);vec3 c=ramp(b);c=mix(c,c*c*1.5,0.4);return (c+highlight.rgb*pow(b,10.0)*glow*0.5)*(0.1+0.9*dim);`),
  p('light-trails', 'Light Trails', 'Every bright edge leaves a trail behind it.', ['feedback', 'trails', 'echo'], `
  float v=smoothstep(0.62,0.95,a.x)*dim;vec3 fresh=cyc(a.y+t*0.07)*v;vec2 q=turn(p,0.018+0.03*(detail-0.5))*(0.975-0.02*bass);return max(fresh,before(q)*0.945-0.002);`, { feedback: true }),
  p('wet-paint', 'Wet Paint', 'Colour that keeps running before it can dry.', ['feedback', 'paint', 'melting'], `
  vec2 g=vec2(look(p+vec2(0.012,0.0)).x-a.x,look(p+vec2(0.0,0.012)).x-a.x);vec2 q=p+vec2(-g.y,g.x)*0.02*(0.5+detail)+vec2(0.0,0.0016);vec3 c=mix(cyc(a.y+a.x*0.6),ramp(a.x),0.4)*(0.2+0.8*dim);return mix(before(q),c,FRAMEINDEX<2?1.0:0.075);`, { feedback: true }),
  p('cross-stitch', 'Cross Stitch', 'Sewn stitch by stitch on dark cloth.', ['embroidery', 'stitch', 'textile'], `
  float n=36.0+26.0*detail;vec2 q=p*n,c=(floor(q)+0.5)/n,b=look(c),e=fract(q)-0.5;float d=min(abs(e.x-e.y),abs(e.x+e.y)),on=step(0.22,b.x*dim);float m=smoothstep(0.2,0.12,d)*step(max(abs(e.x),abs(e.y)),0.45);vec3 k=mix(cyc(b.y+floor(b.x*3.0)*0.23),highlight.rgb,0.15);return mix(ground.rgb*(0.7+0.3*step(0.4,max(abs(e.x),abs(e.y)))),k*(0.75+0.5*step(abs(e.x-e.y),0.15)),m*on);`),
];

// Shared code, added only where a look calls it.
const LIBRARY = [
  ['h1', 'float h1(vec2 p){p=fract(p*vec2(0.1031,0.1030)+0.0137);p+=dot(p,p.yx+33.33);return fract((p.x+p.y)*p.x*17.17);}'],
  ['h2', 'vec2 h2(vec2 p){return vec2(h1(p),h1(p+vec2(71.7,19.3)));}'],
  ['vn', 'float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.0-2.0*f);return mix(mix(h1(i),h1(i+vec2(1.0,0.0)),f.x),mix(h1(i+vec2(0.0,1.0)),h1(i+1.0),f.x),f.y);}'],
  ['fbm', 'float fbm(vec2 p){float s=0.0,a=0.5;for(int i=0;i<5;i++){s+=a*vn(p);p=turn(p,0.6)*2.03+7.1;a*=0.5;}return s*1.03;}'],
  ['vor', '// Moving cells: distance to the nearest point, the gap to the next one, and the cell\'s own number.\nvec3 vor(vec2 p,float t){vec2 c=floor(p),f=fract(p);float a=8.0,b=8.0,id=0.0;for(int j=-1;j<=1;j++)for(int i=-1;i<=1;i++){vec2 g=vec2(float(i),float(j)),o=0.5+0.42*sin(t+TAU*h2(c+g));float d=length(g+o-f);if(d<a){b=a;a=d;id=h1(c+g+3.0);}else if(d<b)b=d;}return vec3(a,b-a,id);}'],
  ['hexc', '// The hexagon holding p: its place in it, and which one it is.\nvec4 hexc(vec2 p){const vec2 s=vec2(1.0,1.7320508);vec4 c=floor(vec4(p,p-vec2(0.5,0.8660254))/s.xyxy)+0.5;vec4 h=vec4(p-c.xy*s,p-(c.zw*s+vec2(0.5,0.8660254)));return dot(h.xy,h.xy)<dot(h.zw,h.zw)?vec4(h.xy,c.xy):vec4(h.zw,c.zw+0.5);}'],
  ['hexd', 'float hexd(vec2 p){p=abs(p);return max(dot(p,vec2(0.5,0.8660254)),p.x);}'],
  ['cmul', 'vec2 cmul(vec2 a,vec2 b){return vec2(a.x*b.x-a.y*b.y,a.x*b.y+a.y*b.x);}'],
  ['cdiv', 'vec2 cdiv(vec2 a,vec2 b){return vec2(a.x*b.x+a.y*b.y,a.y*b.x-a.x*b.y)/max(dot(b,b),1e-6);}'],
  ['seg', 'float seg(vec2 p,vec2 a,vec2 b){vec2 u=p-a,v=b-a;return length(u-v*clamp(dot(u,v)/max(dot(v,v),1e-6),0.0,1.0));}'],
];
const AFTER = [
  ['iso', 'float iso(float v,float n){float x=v*n,w=clamp(fwidth(x),0.002,0.35);return 1.0-smoothstep(w*0.7,w*1.7+0.02,abs(fract(x-0.5)-0.5));}'],
  ['slope', 'vec3 slope(vec2 p,float e,float h){float a=look(p).x;return normalize(vec3((a-look(p+vec2(e,0.0)).x)*h/e,(a-look(p+vec2(0.0,e)).x)*h/e,1.0));}'],
  ['before', 'vec3 before(vec2 q){return IMG_NORM_PIXEL(history,q/vec2(RENDERSIZE.x/RENDERSIZE.y,1.0)+0.5).rgb;}'],
];
const BASE = `
const float PI=3.14159265359,TAU=6.28318530718;
// fade: how near the space brings a point (1) or how far off it is (0); dim is its value at this pixel.
float t,bass,mid,hi,fade,dim;
vec2 turn(vec2 p,float a){float c=cos(a),s=sin(a);return mat2(c,-s,s,c)*p;}
float energy(float u){u=clamp(u,0.0,1.0);return sqrt(textureLod(bins,vec2(0.004+0.90*u*u,0.5),0.0).r);}
vec3 ramp(float x){
  x=clamp(x,0.0,1.0)*4.0;
  if(x<1.0)return mix(ground.rgb,shade.rgb,x);
  if(x<2.0)return mix(shade.rgb,bodyInk.rgb,x-1.0);
  if(x<3.0)return mix(bodyInk.rgb,signalInk.rgb,x-2.0);
  return mix(signalInk.rgb,highlight.rgb,x-3.0);
}
// The palette as a ring, without its darkest end.
vec3 cyc(float x){return ramp(0.3+0.7*abs(fract(x)*2.0-1.0));}
`;
const uses = (code, name) => new RegExp('\\b' + name + '\\(').test(code);
function pick(library, code) {
  const chosen = new Set();
  for (let grew = true; grew; ) {
    grew = false;
    for (const [name, text] of library)
      if (!chosen.has(text) && uses(code, name)) {
        chosen.add(text);
        code += text;
        grew = true;
      }
  }
  return library.map((l) => l[1]).filter((text) => chosen.has(text));
}

const sources = new Map();
export function atlasSource(field, space, finish) {
  const key = field.slug + '/' + space.id + '/' + finish.id;
  if (sources.has(key)) return sources.get(key);
  const header = {
    ISFVSN: '2',
    DESCRIPTION: field.description + ' ' + space.description + ' ' + finish.description,
    INPUTS: [{ NAME: 'bins', LABEL: 'Spectrum', TYPE: 'audioFFT' }, ...ATLAS_INPUTS, ...FLOW_COLORS],
    ...(finish.feedback ? { PASSES: [{ TARGET: 'history', PERSISTENT: true }, {}] } : {}),
  };
  const R = REACH[field.slug]?.toFixed(2);
  const mirror = R ? 'q=abs(mod(q+' + R + ',4.0*' + R + ')-2.0*' + R + ')-' + R + ';' : '';
  const drawing =
    '// Subject: ' + field.title + '\nvec2 field(vec2 p){' + field.code.trimEnd() + '\n}\n' +
    '// Space: ' + space.id + '\nvec2 space(vec2 p){fade=1.0;' + space.code.trimEnd() + '\n}\n' +
    'vec2 look(vec2 p){vec2 q=space(p)*zoom;' + mirror + 'vec2 a=field(q);a.x=clamp(a.x*(1.0+lift*bass*0.35),0.0,1.0);return a;}\n';
  const finishCode = '// Finish: ' + finish.word + '\nvec3 paint(vec2 p,vec2 a){' + finish.code.trimEnd() + '\n}\n';
  const paintCall = 'vec2 a=look(p);dim=fade;\n  vec3 c=paint(p,a);';
  const main =
    'void main(){\n  vec2 p=(isf_FragNormCoord-0.5)*vec2(RENDERSIZE.x/RENDERSIZE.y,1.0);\n' +
    (finish.feedback ? '  if(PASSINDEX==1){gl_FragColor=vec4(IMG_THIS_NORM_PIXEL(history).rgb,1.0);return;}\n' : '') +
    '  t=TIME*travel+4.0;bass=energy(0.06);mid=energy(0.3);hi=energy(0.7);\n  ' + paintCall +
    '\n  gl_FragColor=vec4(clamp(c,0.0,1.0),1.0);\n}\n';
  const text =
    '/*' + JSON.stringify(header, null, 2) + '*/\n' + BASE +
    [...pick(LIBRARY, drawing + finishCode), drawing.trimEnd(), ...pick(AFTER, finishCode), finishCode + main].join('\n');
  if (sources.size > 64) sources.delete(sources.keys().next().value);
  sources.set(key, text);
  return text;
}
