// Separately authored ISF instruments. Each source and named control travels with its artwork.
const drawings = {
  orrery: `
  for(int j=0;j<6;j++){
    float i=float(j),r=0.16+i*0.129;
    vec2 orbit=p; orbit.y/=0.6+0.04*i;
    float theta=t*(0.78/(0.7+i*0.35))+i*1.78;
    vec2 planet=r*vec2(cos(theta),sin(theta)*(0.6+0.04*i));
    float band=stroke(abs(length(orbit)-r),0.004);
    float body=1.0-smoothstep(0.014,0.020+0.005*i,length(p-planet));
    col=mix(col,pigment(0.25+0.06*i),band*0.80);
    col=mix(col,pigment(0.91),body);
    col+=shine.rgb*exp(-length(p-planet)*(60.0-shape*24.0))*0.38;
  }
  col+=shine.rgb*exp(-length(p)*24.0)*0.7;`,
  braid: `
  for(int k=0;k<5;k++){
    float z=float(k)*1.2566,ph=p.x*(3.0+shape*3.0)-t+z;
    float y=0.33*sin(ph)+0.10*sin(2.2*p.x+t*0.22);
    float dy=abs(p.y-y),halfWidth=0.034+0.038*(0.5+0.5*cos(ph));
    float strip=1.0-smoothstep(halfWidth,halfWidth+aa,dy);
    float bevel=1.0-smoothstep(0.0,halfWidth,abs(p.y-y+halfWidth*0.35));
    float fibers=0.1*cos((p.y-y)*245.0);
    col=mix(col,pigment(0.31+0.38*bevel+fibers+0.11*cos(ph)),strip);
  }`,
  fan: `
  vec2 q=p-vec2(0.0,-0.60); float radius=length(q), angle=atan(q.x,q.y);
  float open=0.97+0.28*sin(t*0.62), stops=12.0+floor(shape*15.0);
  float fold=fract((angle/open*0.5+0.5)*stops);
  float edge=0.95+0.052*cos(angle/open*stops*3.14159);
  float leaf=(1.0-smoothstep(open-aa,open+aa,abs(angle)))*(1.0-smoothstep(edge-aa,edge+aa,radius));
  float face=0.17+0.53*(1.0-abs(2.0*fold-1.0))+0.16*radius;
  face+=0.1*stroke(abs(radius-0.79),0.012)+0.2*stroke(min(fold,1.0-fold)*radius,0.012);
  col=mix(col,pigment(face),leaf);
  col=mix(col,shine.rgb,1.0-smoothstep(0.025,0.035,radius));`,
  facets: `
  vec2 uv=p*(3.0+shape*3.0),base=floor(uv),f=fract(uv);
  float nearest=10.0,second=10.0; vec2 delta=vec2(0.0),owner=vec2(0.0);
  for(int j=-1;j<=1;j++)for(int i=-1;i<=1;i++){
    vec2 cell=vec2(float(i),float(j)),id=base+cell;
    vec2 pin=0.5+0.31*sin(vec2(hash(id),hash(id+12.4))*6.283+t*vec2(0.46,0.31));
    vec2 v=cell+pin-f;float d=dot(v,v);
    if(d<nearest){second=nearest;nearest=d;delta=v;owner=id;}else{second=min(second,d);}
  }
  float light=0.34+0.28*hash(owner)+0.25*dot(delta,vec2(0.82,-0.57));
  col=pigment(light); col=mix(col,shine.rgb,0.75*(1.0-smoothstep(0.001,0.055,second-nearest)));`,
  poles: `
  vec2 center=vec2(0.18*sin(t*0.29),0.10*cos(t*0.61));
  vec2 axis=vec2(cos(t*0.27),sin(t*0.27))*(0.31+0.16*shape);
  vec2 a=p-center-axis,b=p-center+axis;
  float field=atan(a.y,a.x)-atan(b.y,b.x);
  float lines=abs(sin(field*(7.0+floor(shape*8.0))));
  float envelope=exp(-0.9*dot(p,p));
  col=mix(col,pigment(0.34+0.40*envelope),stroke(lines,0.052)*envelope);
  float pole=min(length(a),length(b)); col+=shine.rgb*exp(-32.0*pole)*0.86;`,
  chords: `
  vec2 q=p/vec2(1.03,0.67);float rim=stroke(abs(length(q)-1.0),0.006);
  col=mix(col,pigment(0.40),rim);float rays=0.0;
  for(int j=0;j<48;j++){
    float u=float(j)*6.283185/48.0;
    float v=u*(2.0+shape*2.5)+t*0.37;
    vec2 a=vec2(cos(u),sin(u)),b=vec2(cos(v),sin(v));
    rays+=0.22*stroke(seg(q,a,b),0.005);
  }
  col=mix(col,pigment(0.45+0.55*min(1.0,rays)),min(1.0,rays*2.8));`,
  shell: `
  vec2 q=rot(-0.25-t*0.06)*(p-vec2(0.18,-0.03));float r=max(0.003,length(q)),a=atan(q.y,q.x);
  float w=log(r)/log(1.75)-a/6.283185;
  float spiral=abs(fract(w+0.5)-0.5);
  float chambers=0.5+0.5*cos(a*(16.0+floor(shape*11.0))+2.6*log(r));
  float edge=1.05-0.22*cos(a-0.65);
  float mask=1.0-smoothstep(edge-0.025,edge,r);
  float relief=0.24+0.32*(0.5+0.5*cos(w*6.283185))+0.1*chambers;
  relief+=0.23*exp(-spiral*40.0)+0.17*pow(chambers,16.0);
  col=mix(col,pigment(relief),mask);`,
  compass: `
  float pitch=0.17+0.08*shape;vec2 cell=floor(p/pitch+0.5);vec2 q=p/pitch-cell;
  vec2 c=cell*pitch;vec2 vortex=vec2(sin(t*0.44)*0.56,cos(t*0.37)*0.28);
  vec2 v=c-vortex;float ang=atan(v.y,v.x)+1.570796+0.43*sin(4.0*c.x+t*0.18);
  q=rot(-ang)*q;
  float tip=1.0-smoothstep(0.0,aa/pitch,abs(q.y)-(0.37-abs(q.x))*0.39);
  col=mix(col,pigment(q.x<0.0?0.32:0.81),tip);
  col=mix(col,shine.rgb,1.0-smoothstep(0.02,0.055,length(q)));`,
  contours: `
  vec2 q=p*2.0+vec2(t*0.08,0.0);
  float height=sin(q.x+cos(q.y*0.81))*0.53+cos(q.y*1.3-q.x*0.37)*0.32;
  height+=0.15*cos(q.x*2.9+sin(q.y*2.4+t*0.26));
  float slices=(4.0+floor(12.0*shape))*(height+1.0);
  float contour=stroke(abs(fract(slices+0.5)-0.5),0.028);
  float indexLine=stroke(abs(fract(slices*0.2+0.5)-0.5),0.012);
  col=mix(pigment(0.20+0.24*(height+1.0)),shine.rgb,0.42*contour+0.38*indexLine);`,
  transit: `
  vec2 q=p-vec2(0.23*sin(t*0.24),0.08);
  float depth=1.0/max(0.016,abs(q.y));
  vec2 floorUV=vec2(q.x*depth,depth+t*1.4);
  float rails=stroke(abs(abs(floorUV.x)-1.15),0.016*depth);
  float ties=stroke(abs(fract(floorUV.y*0.54+0.5)-0.5),0.023*depth);
  float bridge=step(abs(floorUV.x),1.18)*(0.19+0.7*ties);
  float ceiling=smoothstep(0.0,0.25,q.y);
  col=mix(col,pigment((bridge*0.75+rails)*exp(-depth*0.2)*(1.0-ceiling)),1.0);
  col+=shine.rgb*exp(-length(q)*12.0)*(0.36+shape*0.61);`,
  tessera: `
  vec2 uv=rot(t*0.06)*p*(3.0+floor(shape*6.0));
  vec2 tile=floor(uv),f=fract(uv);
  if(hash(tile)>0.5) f.x=1.0-f.x;
  float arch=min(abs(length(f)-0.5),abs(length(1.0-f)-0.5));
  float band=1.0-smoothstep(0.07,0.08+aa,arch);
  float pulse=0.5+0.5*sin(t*1.1+dot(tile,vec2(0.44,0.31)));
  vec3 ceramic=pigment(0.18+0.24*hash(tile));
  col=mix(ceramic,pigment(0.62+0.26*pulse),band);`,
  eclipse: `
  vec2 q=p*vec2(1.0,1.26);
  float star=length(q);
  vec2 moon=vec2(0.78*sin(t*0.31),0.16+0.08*cos(t*0.48));
  float mask=smoothstep(0.38,0.39,length(q-moon));
  float disc=1.0-smoothstep(0.43,0.45,star);
  float jets=pow(0.5+0.5*cos(atan(q.y,q.x)*13.0+sin(t*0.3+star*12.0)),4.0);
  float corona=exp(-max(star-0.43,0.0)*(9.0+shape*13.0))*(0.19+0.51*jets);
  col+=mask*(pigment(0.85)*disc+shine.rgb*corona);`,
  sculpture: `
  vec3 ro=vec3(0.,0.,3.0),rd=normalize(vec3(p,-1.7));
  float travel=0.; bool hit=false; vec3 q=ro;
  for(int stepIndex=0;stepIndex<52;stepIndex++){
    q=ro+rd*travel; float d=sculptureDistance(q,t,shape);
    if(d<0.003){hit=true;break;}
    travel+=d;
    if(travel>6.) break;
  }
  if(hit) {
    vec2 e=vec2(.006,0.);
    vec3 n=normalize(vec3(
      sculptureDistance(q+e.xyy,t,shape)-sculptureDistance(q-e.xyy,t,shape),
      sculptureDistance(q+e.yxy,t,shape)-sculptureDistance(q-e.yxy,t,shape),
      sculptureDistance(q+e.yyx,t,shape)-sculptureDistance(q-e.yyx,t,shape)));
    float lighting=.20+.66*max(0.,dot(n,normalize(vec3(-.6,.75,.8))));
    col=pigment(lighting)+.23*pow(1.-abs(dot(n,rd)),3.)*shine.rgb;
  }`,
  spectrum: `
  float row=floor((p.y+.92)*12.);
  float fy=fract((p.y+.92)*12.);
  float center=(row+.5)/24.;
  float hz=.012+center*center*.42;
  float energy=IMG_NORM_PIXEL(fft,vec2(hz,.5)).r;
  float value=.18+.45*energy+.10*sin(t*1.5+row*.68);
  float span=.12+energy*(.65+shape)+.12*sin(t+row*.73);
  float inside=step(0.,row)*step(row,22.)*step(.15,fy)*step(fy,.81);
  float lit=inside*(1.-smoothstep(span,span+.035,abs(p.x)));
  float ticks=step(.20,fract(abs(p.x)*14.));
  col=mix(col,pigment(value+fy*.17),lit*(.55+.45*ticks));`,
};
export function studyShader(id, name, shapeLabel) {
  const rgba = (x) => [x, x, x, 1];
  const inputs = [
    { NAME: 'speed', LABEL: 'Travel speed', TYPE: 'float', MIN: 0, MAX: 3, DEFAULT: 1 },
    { NAME: 'shape', LABEL: shapeLabel, TYPE: 'float', MIN: 0, MAX: 1, DEFAULT: 0.55 },
    { NAME: 'magnify', LABEL: 'Magnification', TYPE: 'float', MIN: 0.35, MAX: 2, DEFAULT: 1 },
    ...[
      ['ground', 'Ground', 0.02],
      ['ink', 'Pigment', 0.45],
      ['shine', 'Highlight', 0.95],
    ].map(([NAME, LABEL, x]) => ({ NAME, LABEL, TYPE: 'color', DEFAULT: rgba(x) })),
  ];
  if (id === 'spectrum') inputs.push({ NAME: 'fft', TYPE: 'audioFFT' });
  return (
    '/*' +
    JSON.stringify({ ISFVSN: '2', DESCRIPTION: name, INPUTS: inputs }) +
    '*/\n' +
    `
float hash(vec2 a){return fract(sin(dot(a,vec2(127.1,311.7)))*43758.5453);}
mat2 rot(float a){return mat2(cos(a),sin(a),-sin(a),cos(a));}
float seg(vec2 p,vec2 a,vec2 b){vec2 d=b-a;return length(p-a-d*clamp(dot(p-a,d)/max(dot(d,d),0.000001),0.0,1.0));}
float stroke(float d,float w){return 1.0-smoothstep(w,w+2.0/RENDERSIZE.y,d);}
vec3 pigment(float x){x=clamp(x,0.0,1.0);return x<0.53?mix(ground.rgb,ink.rgb,x/0.53):mix(ink.rgb,shine.rgb,(x-0.53)/0.47);}
${id === 'sculpture' ? `float sculptureDistance(vec3 q,float t,float shape) {
 q.xz=rot(t*.53)*q.xz; q.xy=rot(.27+.21*sin(t*.7))*q.xy;
 vec3 a=abs(q)-vec3(.63,.74,.63);
 float block=length(max(a,0.))+min(max(a.x,max(a.y,a.z)),0.);
 float drill=min(length(q.xy),min(length(q.yz),length(q.xz)))-(.19+shape*.30);
 return max(block,-drill);
}
` : ''}void main(){
 vec2 p=(isf_FragNormCoord-0.5)*2.0*vec2(RENDERSIZE.x/RENDERSIZE.y,1.0)/magnify;
 float t=TIME*speed,aa=2.0/RENDERSIZE.y;
 vec3 col=ground.rgb*(0.86+0.14*exp(-dot(p,p)));` +
    drawings[id] +
    '\n gl_FragColor=vec4(col,1.0);\n}'
  );
}
