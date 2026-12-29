// Editable ISF sources for the Flow and form collections. Each source keeps its own
// rendering rule: advected dye, recursive feedback, raymarched solids or projected
// 3D curves. Palettes, structure and controls are stored as ordinary shader inputs.
const scalar = (NAME, LABEL, MIN, MAX, DEFAULT) => ({ NAME, LABEL, TYPE: 'float', MIN, MAX, DEFAULT });
export const FLOW_COLORS = [
  ['ground', 'Ground', [0.025, 0.04, 0.07, 1]],
  ['shade', 'Shadow pigment', [0.07, 0.16, 0.22, 1]],
  ['bodyInk', 'Body pigment', [0.15, 0.55, 0.57, 1]],
  ['signalInk', 'Signal pigment', [0.98, 0.57, 0.32, 1]],
  ['highlight', 'Highlight', [1, 0.91, 0.64, 1]],
].map(([NAME, LABEL, DEFAULT]) => ({ NAME, LABEL, DEFAULT, TYPE: 'color' }));

export const FLOW_SHARED = `
const float TAU=6.28318530718;
vec2 turn(vec2 p,float a){float c=cos(a),s=sin(a);return mat2(c,-s,s,c)*p;}
float energy(float u){u=clamp(u,0.0,1.0);return sqrt(IMG_NORM_PIXEL(bins,vec2(0.004+0.90*u*u,0.5)).r);}
vec3 ramp(float x){
  x=clamp(x,0.0,1.0)*4.0;
  if(x<1.0)return mix(ground.rgb,shade.rgb,x);
  if(x<2.0)return mix(shade.rgb,bodyInk.rgb,x-1.0);
  if(x<3.0)return mix(bodyInk.rgb,signalInk.rgb,x-2.0);
  return mix(signalInk.rgb,highlight.rgb,x-3.0);
}
vec3 paper(vec2 p){return mix(ground.rgb,shade.rgb,0.10+0.16*exp(-2.2*dot(p,p)));}
`;

// Every collection exposes the same structure selector and palette inputs, then
// adds the controls that matter to its own technique.
export const FLOW_INPUTS = {
  currents: [
    scalar('swirl', 'Vortex strength', 0.1, 2.5, 1),
    scalar('scale', 'Eddy scale', 0.6, 6, 2.4),
    scalar('inject', 'Dye injection', 0.05, 1.5, 0.6),
    scalar('decay', 'Dye persistence', 0.85, 0.999, 0.975),
    scalar('travel', 'Travel speed', 0.05, 2.5, 0.6),
    scalar('origin', 'Phase offset', 0, 6.28, 1),
  ],
  halls: [
    scalar('zoom', 'Recession', 0.8, 1.2, 0.94),
    scalar('twist', 'Twist per echo', -0.25, 0.25, 0.04),
    scalar('decay', 'Echo persistence', 0.6, 0.99, 0.9),
    scalar('frame', 'Frame size', 0.1, 0.48, 0.32),
    scalar('weight', 'Frame weight', 0.2, 3, 1),
    scalar('travel', 'Travel speed', 0.05, 2.5, 0.6),
  ],
  lathe: [
    scalar('twist', 'Twist', -3, 3, 0.8),
    scalar('swell', 'Swell', 0, 1, 0.4),
    scalar('ridges', 'Ridges', 1, 16, 6),
    scalar('orbit', 'Camera orbit', 0, 1.5, 0.3),
    scalar('gloss', 'Gloss', 0, 1, 0.5),
    scalar('travel', 'Travel speed', 0.05, 2.5, 0.6),
  ],
  knots: [
    scalar('turns', 'Winding', 1, 7, 3),
    scalar('reach', 'Spectral reach', 0, 1.2, 0.45),
    scalar('tilt', 'Tilt', -1.4, 1.4, 0.4),
    scalar('weight', 'Line weight', 0.3, 3, 1),
    scalar('glow', 'Glow', 0, 1.5, 0.6),
    scalar('travel', 'Travel speed', 0.05, 2.5, 0.6),
  ],
  grain: [
    scalar('density', 'Density', 2, 24, 8),
    scalar('warp', 'Domain warp', 0, 1.5, 0.4),
    scalar('edge', 'Edge sharpness', 0.05, 1, 0.5),
    scalar('lift', 'Audio lift', 0, 1.5, 0.6),
    scalar('glow', 'Glow', 0, 1.5, 0.5),
    scalar('travel', 'Travel speed', 0.05, 2.5, 0.6),
  ],
};

// An ISF source: spectrum, structure selector, the collection's controls and
// the palette, then the shared helpers and the body.
export function flowShader(controls, description, passes, body, helpers = '') {
  const inputs = [
    { NAME: 'bins', LABEL: 'Spectrum', TYPE: 'audioFFT' },
    { NAME: 'form', LABEL: 'Structure (0–3)', TYPE: 'long', MIN: 0, MAX: 3, DEFAULT: 0 },
    ...controls,
    ...FLOW_COLORS,
  ];
  const header = { ISFVSN: '2', DESCRIPTION: description, INPUTS: inputs };
  if (passes) header.PASSES = passes;
  return '/*' + JSON.stringify(header, null, 2) + '*/\n' + FLOW_SHARED + helpers + body;
}
const makeShader = (kind, description, passes, body) => flowShader(FLOW_INPUTS[kind], description, passes, body);

// Semi-Lagrangian dye transport through a divergence-free velocity field. The
// stream function changes with the structure, so each form stirs differently.
export const currents = makeShader(
  'currents',
  'Dye advected through a divergence-free stream field. Bass feeds the emitters.',
  [{ TARGET: 'dye', PERSISTENT: true }, {}],
  `
float stream(vec2 p,float t){
  float s=0.0;
  vec2 c=vec2(0.42*cos(t*0.31),0.18*sin(t*0.47));
  if(form==0){
    s=swirl*(exp(-6.0*dot(p-c,p-c))-exp(-6.0*dot(p+c,p+c)));
  }else if(form==1){
    s=0.35*swirl*tanh(5.0*(p.y+0.06*sin(scale*3.0*p.x-t)))+0.05*swirl*sin(scale*p.x+t)*cos(scale*p.y);
  }else if(form==2){
    s=-0.5*swirl*p.x*exp(-3.0*p.x*p.x)*(1.2-p.y)+0.06*swirl*sin(scale*2.0*p.y-1.7*t)*exp(-4.0*p.x*p.x);
  }else{
    for(int k=0;k<4;k++){
      float a=float(k)*TAU/4.0+t*0.4;
      vec2 v=0.38*vec2(cos(a),sin(a));
      s+=(k%2==0?1.0:-1.0)*0.7*swirl*exp(-9.0*dot(p-v,p-v));
    }
  }
  return s+0.03*swirl*sin(scale*p.x+t*0.7)*sin(scale*p.y-t*0.5);
}
vec2 velocity(vec2 p,float t){
  const float e=0.004;
  return vec2(stream(p+vec2(0.0,e),t)-stream(p-vec2(0.0,e),t),stream(p-vec2(e,0.0),t)-stream(p+vec2(e,0.0),t))/(2.0*e);
}
void main(){
  vec2 uv=isf_FragNormCoord;
  float aspect=RENDERSIZE.x/RENDERSIZE.y;
  vec2 p=(uv-0.5)*vec2(aspect,1.0);
  float t=TIME*travel+origin;
  if(PASSINDEX==0){
    float dt=clamp(TIMEDELTA,0.0,0.05);
    vec2 back=p-velocity(p,t)*dt*0.9;
    vec4 old=IMG_NORM_PIXEL(dye,back/vec2(aspect,1.0)+0.5);
    vec3 col=old.rgb*pow(decay,dt*60.0);
    float bass=energy(0.08),hi=energy(0.7);
    for(int k=0;k<3;k++){
      float a=t*(0.6+0.17*float(k))+float(k)*2.1;
      vec2 at=form==2?vec2(0.22*sin(a)*float(k-1),-0.42):0.34*vec2(cos(a),sin(a*1.3));
      float d=length(p-at);
      float spot=exp(-d*d*900.0/(1.0+3.0*bass));
      col+=ramp(0.45+0.2*float(k)+0.15*hi)*spot*inject*dt*14.0*(0.6+bass);
    }
    gl_FragColor=vec4(min(col,vec3(1.0)),1.0);
  }else{
    vec3 d=IMG_THIS_NORM_PIXEL(dye).rgb;
    float m=max(d.r,max(d.g,d.b));
    vec3 col=mix(paper(p),d/max(m,0.001)*mix(0.35,1.0,m),smoothstep(0.0,0.45,m));
    col+=highlight.rgb*0.18*smoothstep(0.6,1.0,m);
    gl_FragColor=vec4(col,1.0);
  }
}
`,
);

// Each frame redraws a thin outline and folds the previous frame into it, so the
// outline recedes into a corridor of echoes. Bass thickens the newest frame.
export const halls = makeShader(
  'halls',
  'Recursive video feedback. Each echo is scaled, twisted and faded from the frame before it.',
  [{ TARGET: 'hall', PERSISTENT: true }, {}],
  `
float polygon(vec2 p,float n){
  float a=atan(p.y,p.x),r=TAU/n;
  return cos(floor(0.5+a/r)*r-a)*length(p);
}
void main(){
  vec2 uv=isf_FragNormCoord;
  float aspect=RENDERSIZE.x/RENDERSIZE.y;
  vec2 p=(uv-0.5)*vec2(aspect,1.0);
  float t=TIME*travel;
  if(PASSINDEX==0){
    vec2 q=turn(p,twist)/zoom;
    if(form==2)q.x=abs(q.x)-0.02*sin(t);
    if(form==3)q=turn(q,0.15*sin(t*0.7));
    vec3 old=IMG_NORM_PIXEL(hall,q/vec2(aspect,1.0)+0.5).rgb;
    if(abs(q.x)>0.5*aspect||abs(q.y)>0.5)old=vec3(0.0);
    float sides=form==0?4.0:form==1?6.0:form==2?3.0:9.0;
    vec2 s=form==1?turn(p,t*0.5):form==2?vec2(abs(p.x),p.y):p;
    float bass=energy(0.06);
    float d=abs(polygon(s,sides)-frame*(1.0+0.2*sin(t*1.3)));
    float line=1.0-smoothstep(0.0,0.004*weight*(1.0+2.0*bass)+0.002,d);
    vec3 ink=ramp(0.66+0.34*sin(t*0.9+energy(0.4)*3.0));
    gl_FragColor=vec4(min(old*decay+ink*line,vec3(1.0)),1.0);
  }else{
    vec3 c=IMG_THIS_NORM_PIXEL(hall).rgb;
    float m=max(c.r,max(c.g,c.b));
    gl_FragColor=vec4(mix(paper(p),c,smoothstep(0.0,0.25,m))+highlight.rgb*0.1*m*m,1.0);
  }
}
`,
);

// Raymarched solids lit from a moving key light. Structure chooses the distance
// function: a lathed vessel, a twisted prism, linked rings or a metaball cluster.
export const lathe = makeShader(
  'lathe',
  'Raymarched solids of revolution, twisted prisms, linked rings and metaballs.',
  null,
  `
float smin(float a,float b,float k){float h=clamp(0.5+0.5*(b-a)/k,0.0,1.0);return mix(b,a,h)-k*h*(1.0-h);}
float torus(vec3 p,vec2 r){return length(vec2(length(p.xz)-r.x,p.y))-r.y;}
float scene(vec3 p,float t){
  float bass=energy(0.08);
  if(form==0){
    float r=0.32+0.13*swell*sin(p.y*ridges*0.8+t)+0.12*cos(p.y*2.1)+0.05*bass;
    float a=atan(p.z,p.x);
    r+=0.012*swell*cos(a*ridges+p.y*twist*3.0);
    return max((length(p.xz)-r)*0.6,abs(p.y)-0.62);
  }
  if(form==1){
    float a=p.y*twist;p.xz=turn(p.xz,a);
    vec3 q=abs(p);
    float hex=max(q.x*0.866+q.z*0.5,q.z)-0.3-0.06*swell*sin(p.y*ridges+t)-0.04*bass;
    return max(hex,q.y-0.62)*0.7;
  }
  if(form==2){
    float d=1e3;
    for(int k=0;k<3;k++){
      vec3 q=p;
      q.xy=turn(q.xy,float(k)*TAU/3.0+t*0.2);
      q.yz=turn(q.yz,1.1+0.3*twist*float(k));
      q.x-=0.2;
      d=min(d,torus(q,vec2(0.34+0.06*swell,0.05+0.03*bass)));
    }
    return d;
  }
  float d=1e3;
  for(int k=0;k<6;k++){
    float a=float(k)*1.7+t*(0.4+0.07*float(k));
    vec3 c=0.36*vec3(cos(a),sin(a*0.8+twist),sin(a*1.3));
    d=smin(d,length(p-c)-0.15-0.05*swell*sin(float(k)+t)-0.05*energy(float(k)/6.0),0.12+0.1*swell);
  }
  return d;
}
vec3 normalAt(vec3 p,float t){
  vec2 e=vec2(0.002,0.0);
  return normalize(vec3(scene(p+e.xyy,t)-scene(p-e.xyy,t),scene(p+e.yxy,t)-scene(p-e.yxy,t),scene(p+e.yyx,t)-scene(p-e.yyx,t)));
}
void main(){
  vec2 uv=isf_FragNormCoord;
  vec2 p=(uv-0.5)*vec2(RENDERSIZE.x/RENDERSIZE.y,1.0);
  float t=TIME*travel;
  float yaw=t*0.5,pitch=0.25+orbit*0.4*sin(t*0.37);
  vec3 ro=2.7*vec3(cos(yaw)*cos(pitch),sin(pitch),sin(yaw)*cos(pitch));
  vec3 fw=normalize(-ro),rt=normalize(cross(fw,vec3(0.0,1.0,0.0))),up=cross(rt,fw);
  vec3 rd=normalize(fw*1.6+p.x*rt+p.y*up);
  float dist=0.0,hit=0.0;
  for(int i=0;i<80;i++){
    float d=scene(ro+rd*dist,t);
    if(d<0.0015){hit=1.0;break;}
    dist+=d;
    if(dist>5.0)break;
  }
  vec3 col=paper(p);
  if(hit>0.5){
    vec3 pos=ro+rd*dist,n=normalAt(pos,t);
    vec3 key=normalize(vec3(cos(t*0.6),0.8,sin(t*0.6)));
    float diff=max(dot(n,key),0.0),rim=pow(1.0-max(dot(n,-rd),0.0),3.0);
    float spec=pow(max(dot(reflect(rd,n),key),0.0),8.0+40.0*gloss)*gloss;
    col=ramp(0.15+0.6*diff+0.1*n.y)+highlight.rgb*(0.5*spec+0.35*rim);
  }
  gl_FragColor=vec4(col,1.0);
}
`,
);

// A closed 3D curve sampled into 96 segments. Each sample takes a spectrum bin,
// so the curve bulges where that band is loud, then is projected with perspective.
export const knots = makeShader(
  'knots',
  'Projected 3D knots and roses. Each point along the curve is displaced by its own spectrum bin.',
  null,
  `
// Folds the loop onto the spectrum twice, low to high and back, so the closed curve stays continuous.
float band(float s){return 1.0-abs(fract(s*2.0)*2.0-1.0);}
vec3 curve(float s,float t){
  float a=s*TAU,w=floor(turns+0.5);
  vec3 q;
  if(form==0)q=vec3((0.55+0.22*cos(w*a))*cos(2.0*a),(0.55+0.22*cos(w*a))*sin(2.0*a),0.22*sin(w*a));
  else if(form==1)q=vec3((0.5+0.2*cos((w+2.0)*a))*cos(3.0*a),(0.5+0.2*cos((w+2.0)*a))*sin(3.0*a),0.24*sin((w+2.0)*a));
  else if(form==2){float r=0.7*cos(w*a);q=vec3(r*cos(a),r*sin(a),0.35*sin(2.0*a+t*0.3));}
  else q=0.62*vec3(sin(3.0*a+t*0.2),sin(w*a),cos(2.0*a));
  return q*(1.0+reach*energy(band(s)));
}
vec2 project(vec3 q,float t){
  q.xz=turn(q.xz,t*0.4);
  q.yz=turn(q.yz,tilt);
  return q.xy*(1.6/(2.4+q.z));
}
float segment(vec2 p,vec2 a,vec2 b){vec2 pa=p-a,ba=b-a;return length(pa-ba*clamp(dot(pa,ba)/max(dot(ba,ba),1e-6),0.0,1.0));}
void main(){
  vec2 uv=isf_FragNormCoord;
  vec2 p=(uv-0.5)*vec2(RENDERSIZE.x/RENDERSIZE.y,1.0)*1.25;
  float t=TIME*travel;
  vec2 last=project(curve(0.0,t),t);
  float best=1e3,along=0.0;
  for(int i=1;i<=96;i++){
    float s=float(i)/96.0;
    vec2 next=project(curve(s,t),t);
    float d=segment(p,last,next);
    if(d<best){best=d;along=s;}
    last=next;
  }
  float px=1.25/RENDERSIZE.y;
  float core=1.0-smoothstep(0.0,px*(1.2+1.6*weight),best);
  float halo=glow*exp(-best*best/(0.0009*(1.0+weight)));
  vec3 col=paper(p)+ramp(0.35+0.5*energy(band(along)))*halo*0.6;
  col=mix(col,ramp(0.6+0.4*sin(along*TAU+t)),core);
  gl_FragColor=vec4(col,1.0);
}
`,
);

// Procedural noise fields: Worley cells, layered simplex noise, stacked ridgelines
// and a triangle mosaic. All are computed per pixel from hashes, with no history.
export const grain = makeShader(
  'grain',
  'Procedural cells and noise: Worley cells, simplex flow, ridgelines and a triangle mosaic. Bass lifts the brightest features.',
  null,
  `
vec2 hash2(vec2 p){p=vec2(dot(p,vec2(127.1,311.7)),dot(p,vec2(269.5,183.3)));return fract(sin(p)*43758.5453);}
// Simplex noise in 2D from webgl-noise: Copyright (C) 2011 Ashima Arts, MIT License,
// https://github.com/ashima/webgl-noise (full text: vendor/adapted-code.LICENSE).
vec3 permute(vec3 x){return mod(((x*34.0)+1.0)*x,289.0);}
float simplex(vec2 v){
  const vec4 C=vec4(0.211324865405187,0.366025403784439,-0.577350269189626,0.024390243902439);
  vec2 i=floor(v+dot(v,C.yy));
  vec2 x0=v-i+dot(i,C.xx);
  vec2 i1=x0.x>x0.y?vec2(1.0,0.0):vec2(0.0,1.0);
  vec4 x12=x0.xyxy+C.xxzz;x12.xy-=i1;
  i=mod(i,289.0);
  vec3 p=permute(permute(i.y+vec3(0.0,i1.y,1.0))+i.x+vec3(0.0,i1.x,1.0));
  vec3 m=max(0.5-vec3(dot(x0,x0),dot(x12.xy,x12.xy),dot(x12.zw,x12.zw)),0.0);
  m=m*m;m=m*m;
  vec3 x=2.0*fract(p*C.www)-1.0;
  vec3 h=abs(x)-0.5;
  vec3 a0=x-floor(x+0.5);
  m*=1.79284291400159-0.85373472095314*(a0*a0+h*h);
  vec3 g;
  g.x=a0.x*x0.x+h.x*x0.y;
  g.yz=a0.yz*x12.xz+h.yz*x12.yw;
  return 130.0*dot(m,g);
}
float fbm(vec2 p){float s=0.0,a=0.5;for(int i=0;i<5;i++){s+=a*simplex(p);p=turn(p,0.6)*2.03;a*=0.5;}return s;}
// Distance to the nearest and second-nearest moving feature point.
vec2 worley(vec2 p,float t){
  vec2 cell=floor(p),f=fract(p);
  float d1=8.0,d2=8.0;
  for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){
    vec2 g=vec2(float(x),float(y));
    vec2 o=hash2(cell+g);
    o=0.5+0.45*sin(t+TAU*o);
    float d=length(g+o-f);
    if(d<d1){d2=d1;d1=d;}else if(d<d2)d2=d;
  }
  return vec2(d1,d2);
}
void main(){
  vec2 uv=isf_FragNormCoord;
  vec2 p=(uv-0.5)*vec2(RENDERSIZE.x/RENDERSIZE.y,1.0);
  float t=TIME*travel;
  float bass=energy(0.07),mid=energy(0.35),hi=energy(0.75);
  vec2 q=p*density;
  q+=(form==3?0.15:1.0)*warp*vec2(fbm(q*0.25+t*0.2),fbm(q*0.25-t*0.17+4.0));
  float v=0.0,line=0.0;
  if(form==0){
    vec2 w=worley(q,t);
    v=1.0-w.x;
    line=1.0-smoothstep(0.0,0.02+0.3*(1.0-edge),w.y-w.x);
  }else if(form==1){
    float n=fbm(q*0.35+vec2(t*0.3,-t*0.2));
    v=0.5+0.5*n;
    line=1.0-smoothstep(0.0,0.03+0.25*(1.0-edge),abs(fract(n*4.0+t*0.1)-0.5));
  }else if(form==2){
    // Ridgelines: rows drawn back to front; each filled ridge hides the lines behind it.
    float rows=density*1.5;
    float r=floor((p.y+0.5)*rows);
    float edgeDist=1.0;
    for(int k=1;k>=-8;k--){
      float row=r+float(k);
      float base=(row+0.5)/rows-0.5;
      float spec=energy(fract(abs(p.x)*0.9+row*0.031));
      float h=(0.5+0.5*fbm(vec2(p.x*density*0.35,row*0.7+t*0.25)))*exp(-5.0*p.x*p.x)*(0.5+lift*spec)*3.5/rows;
      float d=base+h-p.y;
      if(d>0.0)edgeDist=d;
    }
    v=0.12;
    line=1.0-smoothstep(0.002,0.005+0.006*(1.0-edge),edgeDist);
  }else{
    // Equilateral triangles from a skewed lattice; each triangle takes one noise value.
    vec2 g=vec2(q.x-q.y*0.57735,q.y*1.1547);
    vec2 c=floor(g),f=fract(g);
    float up=step(1.0,f.x+f.y);
    float n=fbm((c+up*0.5)*0.15+vec2(t*0.25,t*0.1));
    v=0.5+0.5*n;
    float e=min(min(f.x,f.y),abs(1.0-f.x-f.y));
    line=1.0-smoothstep(0.0,0.02+0.08*(1.0-edge),e);
  }
  v=clamp(v+lift*bass*v*v*0.6,0.0,1.0);
  vec3 col=mix(paper(p),ramp(0.2+0.75*v),smoothstep(0.05,0.5,v));
  col=mix(col,ramp(0.75+0.25*hi),line*(0.4+0.6*edge));
  col+=highlight.rgb*glow*0.35*pow(v,4.0)*(0.5+mid);
  gl_FragColor=vec4(col,1.0);
}
`,
);
